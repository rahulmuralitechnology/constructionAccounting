import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  advanceReturns,
  advanceSettlements,
  billLines,
  bills,
  companyMembers,
  creditNotes,
  customerReceipts,
  debitNotes,
  dimensionValues,
  employeeAdvances,
  invoices,
  ledgers,
  parties,
  partyNettings,
  projectBudgets,
  projectMembers,
  projects,
  reimbursementPayments,
  retentionReleases,
  supplierPayments,
  users,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildProjectCostSummary,
  checkClosedProjectOrSiteForCost,
  checkSiteProjectMatch,
  diffRecords,
  dimensionLabel,
  EMPTY_PROJECT_BUDGETS,
  isInvoiceableParty,
  isProjectScoped,
  normalizeProjectBudgets,
  normalizeProjectInput,
  normalizeProjectSiteInput,
  partyLabel,
  PROJECT_AUDIT_FIELDS,
  PROJECT_COST_CATEGORIES,
  projectStatusLabel,
  toProjectAuditView,
  totalProjectBudgetPaise,
  UNASSIGNED_PROJECT_SITE_FILTER,
  validateProject,
  validateProjectSite,
  type CostProjectRef,
  type CostSiteRef,
  type DimensionValue,
  type Ledger,
  type Party,
  type PermissionAction,
  type Project,
  type ProjectBillingMarkupType,
  type ProjectCategoryBudgets,
  type ProjectCostBillInput,
  type ProjectCostCategory,
  type ProjectCostClaimInput,
  type ProjectCostFilters,
  type ProjectCostOfficeExpenseInput,
  type ProjectCostPettyCashFundInput,
  type ProjectCostReport,
  type ProjectCostVoucherInput,
  type ProjectDetail,
  type ProjectInput,
  type ProjectMember,
  type ProjectSite,
  type ProjectSiteInput,
  type ProjectStatus,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { listExpenseClaimsInTx } from '../claims/routes';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { rowDimensions } from '../dimensions/columns';
import { listOfficeExpensesInTx } from '../expenses/routes';
import { listPettyCashFundsInTx } from '../petty-cash/routes';
import { listAudit, recordAudit } from '../audit/audit';
import {
  AttendanceError,
  createAttendanceInTx,
  createAttendanceWithBillsInTx,
  createLabourBillInTx,
  loadAttendanceByProjectInTx,
  deleteAttendanceInTx,
  toggleAttendanceBillableInTx,
  updateAttendanceInTx,
} from './attendance';
import {
  createMaterialInTx,
  deleteMaterialMovementInTx,
  listMaterialsInTx,
  loadMaterialMovementsByProjectInTx,
  MaterialError,
  recordMaterialIssueInTx,
  recordMaterialReceiptInTx,
  toggleMaterialIssueBillableInTx,
  updateMaterialInTx,
  updateMaterialMovementInTx,
} from './materials';
import {
  EquipmentHireError,
  loadEquipmentHiresByProjectInTx,
  recordEquipmentHireInTx,
  deleteEquipmentHireInTx,
  toggleEquipmentHireBillableInTx,
  updateEquipmentHireInTx,
} from './equipment-hires';
import {
  allocateProjectOverheadInTx,
  deleteProjectOverheadInTx,
  loadOverheadsByProjectInTx,
  loadProjectProfitabilityInTx,
  OverheadError,
  updateProjectOverheadInTx,
} from './overheads';
import {
  AgreedRateError,
  createAgreedRateInvoiceInTx,
  createRateScheduleInTx,
  createWorkEntryInTx,
  deleteWorkEntryInTx,
  loadRateSchedulesByProjectInTx,
  loadWorkEntriesByProjectInTx,
  toggleWorkEntryBillableInTx,
  updateRateScheduleInTx,
  updateWorkEntryInTx,
} from './agreed-rates';
import {
  createMilestoneInTx,
  createMilestoneInvoiceInTx,
  deleteMilestoneInTx,
  loadMilestonesByProjectInTx,
  MilestoneError,
  updateMilestoneInTx,
} from './milestones';
import {
  createVariationInTx,
  createVariationInvoiceInTx,
  deleteVariationInTx,
  loadVariationsByProjectInTx,
  VariationError,
} from './variations';
import {
  createProjectPeriodInvoiceInTx,
  loadProjectPeriodPreviewInTx,
  PeriodBillingError,
} from './period-billing';
import {
  countDimensionValueReferencesInTx,
  reassignDimensionValueReferencesInTx,
} from './default-site';
import { PeriodBillLockError } from './period-lock';

export interface ProjectRouteOptions {
  db: Database;
  /** requireSession followed by the company context check. */
  companyAccess: preHandlerHookHandler[];
}

const budgetBody = z
  .object({
    labour: z.number().optional(),
    subcontractor: z.number().optional(),
    material: z.number().optional(),
    equipment: z.number().optional(),
    travel: z.number().optional(),
    other: z.number().optional(),
  })
  .partial();

const siteBody = z.object({
  code: z.string().max(100).default(''),
  name: z.string().max(500).default(''),
  location: z.string().max(500).optional(),
  managerUserId: z.string().max(100).nullable().optional(),
  status: z.string().max(30).optional(),
});

const projectBody = z.object({
  code: z.string().max(100).optional(),
  name: z.string().max(500).default(''),
  clientId: z.string().max(100).nullable().optional(),
  location: z.string().max(500).optional(),
  managerUserId: z.string().max(100).nullable().optional(),
  contractValuePaise: z.number().optional(),
  billingMarkupType: z.string().max(30).optional(),
  billingMarkupRateBp: z.number().optional(),
  billingMarkupFixedPaise: z.number().optional(),
  startDate: z.string().max(30).nullable().optional(),
  endDate: z.string().max(30).nullable().optional(),
  status: z.string().max(30).optional(),
  notes: z.string().max(5000).optional(),
  budgets: budgetBody.optional(),
  sites: z.array(siteBody).max(100).optional(),
});

const projectParams = z.object({ companyId: z.uuid(), projectId: z.uuid() });
const siteParams = projectParams.extend({ siteId: z.uuid() });
const memberParams = projectParams.extend({ userId: z.uuid() });
const memberBody = z.object({ userId: z.uuid() });

const isoDateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

const projectCostQuery = z.object({
  siteId: z.union([z.uuid(), z.literal(UNASSIGNED_PROJECT_SITE_FILTER)]).optional(),
  category: z
    .enum(
      PROJECT_COST_CATEGORIES.map((c) => c.value) as [
        ProjectCostCategory,
        ...ProjectCostCategory[],
      ],
    )
    .optional(),
  fromDate: isoDateParam.optional(),
  toDate: isoDateParam.optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project not found.' };
const SITE_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Site not found.' };
const NOT_ASSIGNED: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You are not assigned to this project.',
};

const projectManagerAlias = alias(users, 'project_manager_user');
const siteManagerAlias = alias(users, 'site_manager_user');

export function toProject(
  row: typeof projects.$inferSelect,
  extras?: {
    clientName?: string | null;
    managerName?: string | null;
    budgets?: ProjectCategoryBudgets;
    siteCount?: number;
  },
): Project {
  const budgets = extras?.budgets ?? { ...EMPTY_PROJECT_BUDGETS };
  return {
    id: row.id,
    companyId: row.companyId,
    code: row.code,
    name: row.name,
    status: row.status,
    clientId: row.clientId,
    clientName: extras?.clientName ?? null,
    location: row.location,
    managerUserId: row.managerUserId,
    managerName: extras?.managerName ?? null,
    contractValuePaise: row.contractValuePaise,
    billingMarkupType: (row.billingMarkupType ?? 'none') as ProjectBillingMarkupType,
    billingMarkupRateBp: row.billingMarkupRateBp ?? 0,
    billingMarkupFixedPaise: row.billingMarkupFixedPaise ?? 0,
    startDate: row.startDate,
    endDate: row.endDate,
    notes: row.notes,
    budgets,
    totalBudgetPaise: totalProjectBudgetPaise(budgets),
    siteCount: extras?.siteCount ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function stripProjectDetail(detail: ProjectDetail): Project {
  return {
    id: detail.id,
    companyId: detail.companyId,
    code: detail.code,
    name: detail.name,
    status: detail.status,
    clientId: detail.clientId,
    clientName: detail.clientName,
    location: detail.location,
    managerUserId: detail.managerUserId,
    managerName: detail.managerName,
    contractValuePaise: detail.contractValuePaise,
    billingMarkupType: detail.billingMarkupType ?? 'none',
    billingMarkupRateBp: detail.billingMarkupRateBp ?? 0,
    billingMarkupFixedPaise: detail.billingMarkupFixedPaise ?? 0,
    startDate: detail.startDate,
    endDate: detail.endDate,
    notes: detail.notes,
    budgets: detail.budgets,
    totalBudgetPaise: detail.totalBudgetPaise,
    siteCount: detail.siteCount,
    createdAt: detail.createdAt,
    ...(detail.updatedAt ? { updatedAt: detail.updatedAt } : {}),
  };
}

const memberColumns = {
  userId: users.id,
  displayName: users.displayName,
  email: users.email,
  role: companyMembers.role,
};

/** People with access to the current company who can be added to a project team or assigned as manager. */
export function companyPeople(tx: Transaction, companyId: string) {
  return tx
    .select(memberColumns)
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), ne(users.status, 'disabled')))
    .orderBy(asc(users.displayName));
}

/** Project IDs assigned to `userId` within the active `withCompany` transaction. */
export async function assignedProjectSet(tx: Transaction, userId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId));
  return new Set(rows.map((row) => row.projectId));
}

/** Generates a unique project code (`PRJ-001`, `PRJ-002`, ...) within the active `withCompany` transaction. */
export async function generateUniqueProjectCodeInTx(
  tx: Transaction,
  useRandomFallback = false,
): Promise<string> {
  if (!useRandomFallback) {
    const existingRows = await tx.select({ code: projects.code }).from(projects);
    const existingCodes = new Set(existingRows.map((row) => row.code.toUpperCase()));
    for (let seq = 1; seq <= existingRows.length + 1000; seq += 1) {
      const candidate = `PRJ-${String(seq).padStart(3, '0')}`;
      if (!existingCodes.has(candidate)) {
        return candidate;
      }
    }
  }
  return `PRJ-${uuidv7().replace(/-/g, '').slice(-8).toUpperCase()}`;
}

/** Loads enriched `ProjectDetail` rows within an active `withCompany` transaction. */
export async function loadProjectDetailsInTx(
  tx: Transaction,
  filterProjectIds?: readonly string[],
): Promise<ProjectDetail[]> {
  if (filterProjectIds && filterProjectIds.length === 0) return [];

  const projectRows = await tx
    .select({
      project: projects,
      clientCode: parties.code,
      clientPartyName: parties.name,
      managerName: projectManagerAlias.displayName,
    })
    .from(projects)
    .leftJoin(parties, eq(parties.id, projects.clientId))
    .leftJoin(projectManagerAlias, eq(projectManagerAlias.id, projects.managerUserId))
    .where(filterProjectIds ? inArray(projects.id, [...filterProjectIds]) : undefined)
    .orderBy(asc(projects.name));

  if (projectRows.length === 0) return [];
  const projectIds = projectRows.map(({ project }) => project.id);

  const [
    budgetRows,
    memberRows,
    siteRows,
    attendanceByProject,
    materialsByProject,
    hiresByProject,
    overheadsByProject,
    rateSchedulesByProject,
    workEntriesByProject,
    milestonesByProject,
    variationsByProject,
  ] = await Promise.all([
    tx.select().from(projectBudgets).where(inArray(projectBudgets.projectId, projectIds)),
    tx
      .select({
        projectId: projectMembers.projectId,
        userId: users.id,
        displayName: users.displayName,
        email: users.email,
        role: companyMembers.role,
      })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .innerJoin(
        companyMembers,
        and(
          eq(companyMembers.userId, projectMembers.userId),
          eq(companyMembers.companyId, projectMembers.companyId),
        ),
      )
      .where(inArray(projectMembers.projectId, projectIds))
      .orderBy(asc(users.displayName)),
    tx
      .select({
        site: dimensionValues,
        managerName: siteManagerAlias.displayName,
      })
      .from(dimensionValues)
      .leftJoin(siteManagerAlias, eq(siteManagerAlias.id, dimensionValues.managerUserId))
      .where(and(eq(dimensionValues.kind, 'site'), inArray(dimensionValues.projectId, projectIds)))
      .orderBy(asc(dimensionValues.code)),
    loadAttendanceByProjectInTx(tx, projectIds),
    loadMaterialMovementsByProjectInTx(tx, projectIds),
    loadEquipmentHiresByProjectInTx(tx, projectIds),
    loadOverheadsByProjectInTx(tx, projectIds),
    loadRateSchedulesByProjectInTx(tx, projectIds),
    loadWorkEntriesByProjectInTx(tx, projectIds),
    loadMilestonesByProjectInTx(tx, projectIds),
    loadVariationsByProjectInTx(tx, projectIds),
  ]);

  const budgetsByProject = new Map<string, Partial<Record<ProjectCostCategory, number>>>();
  for (const row of budgetRows) {
    const map = budgetsByProject.get(row.projectId) ?? {};
    map[row.category] = row.budgetPaise;
    budgetsByProject.set(row.projectId, map);
  }

  const membersByProject = new Map<string, ProjectMember[]>();
  for (const row of memberRows) {
    const list = membersByProject.get(row.projectId) ?? [];
    list.push({
      userId: row.userId,
      displayName: row.displayName,
      email: row.email,
      role: row.role,
    });
    membersByProject.set(row.projectId, list);
  }

  const sitesByProject = new Map<string, ProjectSite[]>();
  for (const { site, managerName } of siteRows) {
    if (!site.projectId) continue;
    const list = sitesByProject.get(site.projectId) ?? [];
    list.push({
      id: site.id,
      projectId: site.projectId,
      code: site.code,
      name: site.name,
      location: site.location,
      managerUserId: site.managerUserId,
      managerName: managerName ?? null,
      status: site.status,
      active: site.active,
      createdAt: site.createdAt.toISOString(),
    });
    sitesByProject.set(site.projectId, list);
  }

  return projectRows.map(({ project, clientCode, clientPartyName, managerName }) => {
    const budgets = normalizeProjectBudgets(budgetsByProject.get(project.id));
    const sites = sitesByProject.get(project.id) ?? [];
    const members = membersByProject.get(project.id) ?? [];
    const clientName =
      clientCode && clientPartyName
        ? `${clientCode} · ${clientPartyName}`
        : (clientPartyName ?? null);
    return {
      ...toProject(project, {
        clientName,
        managerName: managerName ?? null,
        budgets,
        siteCount: sites.length,
      }),
      members,
      sites,
      attendance: attendanceByProject.get(project.id) ?? [],
      materialMovements: materialsByProject.get(project.id) ?? [],
      equipmentHires: hiresByProject.get(project.id) ?? [],
      overheads: overheadsByProject.get(project.id) ?? [],
      rateSchedules: rateSchedulesByProject.get(project.id) ?? [],
      workEntries: workEntriesByProject.get(project.id) ?? [],
      milestones: milestonesByProject.get(project.id) ?? [],
      variations: variationsByProject.get(project.id) ?? [],
    };
  });
}

export async function loadProjectsInTx(
  tx: Transaction,
  filterProjectIds?: readonly string[],
): Promise<Project[]> {
  if (filterProjectIds && filterProjectIds.length === 0) return [];

  const projectRows = await tx
    .select({
      project: projects,
      clientCode: parties.code,
      clientPartyName: parties.name,
      managerName: projectManagerAlias.displayName,
    })
    .from(projects)
    .leftJoin(parties, eq(parties.id, projects.clientId))
    .leftJoin(projectManagerAlias, eq(projectManagerAlias.id, projects.managerUserId))
    .where(filterProjectIds ? inArray(projects.id, [...filterProjectIds]) : undefined)
    .orderBy(asc(projects.name));

  if (projectRows.length === 0) return [];
  const projectIds = projectRows.map(({ project }) => project.id);

  const [budgetRows, siteCountRows] = await Promise.all([
    tx.select().from(projectBudgets).where(inArray(projectBudgets.projectId, projectIds)),
    tx
      .select({
        projectId: dimensionValues.projectId,
        siteCount: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(dimensionValues)
      .where(and(eq(dimensionValues.kind, 'site'), inArray(dimensionValues.projectId, projectIds)))
      .groupBy(dimensionValues.projectId),
  ]);

  const budgetsByProject = new Map<string, Partial<Record<ProjectCostCategory, number>>>();
  for (const row of budgetRows) {
    const map = budgetsByProject.get(row.projectId) ?? {};
    map[row.category] = row.budgetPaise;
    budgetsByProject.set(row.projectId, map);
  }

  const siteCountByProject = new Map<string, number>();
  for (const row of siteCountRows) {
    if (row.projectId) siteCountByProject.set(row.projectId, row.siteCount);
  }

  return projectRows.map(({ project, clientCode, clientPartyName, managerName }) => {
    const budgets = normalizeProjectBudgets(budgetsByProject.get(project.id));
    const clientName =
      clientCode && clientPartyName
        ? `${clientCode} · ${clientPartyName}`
        : (clientPartyName ?? null);
    return toProject(project, {
      clientName,
      managerName: managerName ?? null,
      budgets,
      siteCount: siteCountByProject.get(project.id) ?? 0,
    });
  });
}

export interface CostDimensionCheckResult {
  code: 'PROJECT_CLOSED' | 'VALIDATION_FAILED';
  message: string;
  target: 'project' | 'site';
  id: string;
  projectId: string | null;
  field?: string;
}

/**
 * Checks whether any referenced project or site on a new/submitted/posted cost document is closed
 * (or belongs to a closed project, or pairs a project-linked site with a different project).
 */
export async function findClosedCostBlockInTx(
  tx: Transaction,
  options: {
    projectIds?: readonly (string | null | undefined)[];
    siteIds?: readonly (string | null | undefined)[];
    pairs?: readonly {
      projectId?: string | null;
      siteId?: string | null;
      projectField?: string;
      siteField?: string;
    }[];
  },
): Promise<CostDimensionCheckResult | null> {
  const rawProjectIds = [
    ...(options.projectIds ?? []),
    ...(options.pairs?.map((pair) => pair.projectId) ?? []),
  ];
  const rawSiteIds = [
    ...(options.siteIds ?? []),
    ...(options.pairs?.map((pair) => pair.siteId) ?? []),
  ];

  const uniqueSiteIds = [...new Set(rawSiteIds.filter((id): id is string => Boolean(id)))];
  const siteRows =
    uniqueSiteIds.length > 0
      ? await tx
          .select({
            id: dimensionValues.id,
            code: dimensionValues.code,
            name: dimensionValues.name,
            active: dimensionValues.active,
            status: dimensionValues.status,
            projectId: dimensionValues.projectId,
          })
          .from(dimensionValues)
          .where(and(eq(dimensionValues.kind, 'site'), inArray(dimensionValues.id, uniqueSiteIds)))
      : [];

  const sitesById = new Map<string, CostSiteRef>(siteRows.map((row) => [row.id, row]));

  const uniqueProjectIds = [
    ...new Set(
      [...rawProjectIds, ...siteRows.map((site) => site.projectId)].filter((id): id is string =>
        Boolean(id),
      ),
    ),
  ];
  const projectRows =
    uniqueProjectIds.length > 0
      ? await tx
          .select({
            id: projects.id,
            code: projects.code,
            name: projects.name,
            status: projects.status,
          })
          .from(projects)
          .where(inArray(projects.id, uniqueProjectIds))
      : [];

  const projectsById = new Map<string, CostProjectRef>(projectRows.map((row) => [row.id, row]));

  if (options.pairs) {
    for (const pair of options.pairs) {
      if (!pair.siteId) continue;
      const site = sitesById.get(pair.siteId);
      const mismatch = checkSiteProjectMatch(pair.projectId, site);
      if (mismatch && site) {
        return {
          code: 'VALIDATION_FAILED',
          message: mismatch,
          target: 'site',
          id: site.id,
          projectId: site.projectId ?? null,
          ...(pair.siteField ? { field: pair.siteField } : {}),
        };
      }
    }
  }

  const block = checkClosedProjectOrSiteForCost({
    projectIds: rawProjectIds,
    siteIds: rawSiteIds,
    projectsById,
    sitesById,
  });
  if (!block) return null;

  let matchedField: string | undefined;
  if (options.pairs) {
    for (const pair of options.pairs) {
      if (block.target === 'project' && pair.projectId === block.id) {
        matchedField = pair.projectField;
        break;
      }
      if (block.target === 'site' && pair.siteId === block.id) {
        matchedField = pair.siteField;
        break;
      }
    }
  }

  return {
    code: 'PROJECT_CLOSED',
    message: block.message,
    target: block.target,
    id: block.id,
    projectId: block.projectId,
    ...(matchedField ? { field: matchedField } : {}),
  };
}

async function upsertProjectBudgetsInTx(
  tx: Transaction,
  companyId: string,
  projectId: string,
  budgets: ProjectCategoryBudgets,
) {
  for (const { value: category } of PROJECT_COST_CATEGORIES) {
    const amount = budgets[category] ?? 0;
    if (amount > 0) {
      await tx
        .insert(projectBudgets)
        .values({
          id: uuidv7(),
          companyId,
          projectId,
          category,
          budgetPaise: amount,
        })
        .onConflictDoUpdate({
          target: [projectBudgets.projectId, projectBudgets.category],
          set: { budgetPaise: amount, updatedAt: new Date() },
        });
    } else {
      await tx
        .delete(projectBudgets)
        .where(and(eq(projectBudgets.projectId, projectId), eq(projectBudgets.category, category)));
    }
  }
}

async function ensureManagersOnTeamInTx(
  tx: Transaction,
  companyId: string,
  projectId: string,
  managerUserIds: readonly (string | null | undefined)[],
) {
  const uniqueIds = [...new Set(managerUserIds.filter((id): id is string => Boolean(id)))];
  for (const userId of uniqueIds) {
    await tx.insert(projectMembers).values({ projectId, userId, companyId }).onConflictDoNothing();
  }
}

async function validateProjectForeignKeysInTx(
  tx: Transaction,
  companyId: string,
  input: ReturnType<typeof normalizeProjectInput>,
  existing?: { clientId: string | null; managerUserId: string | null },
): Promise<{
  fieldErrors: Record<string, string>;
  clientLabel: string | null;
  managerLabel: string | null;
}> {
  const fieldErrors: Record<string, string> = {};
  let clientLabel: string | null = null;
  let managerLabel: string | null = null;

  if (input.clientId) {
    const [client] = await tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
        active: parties.active,
      })
      .from(parties)
      .where(eq(parties.id, input.clientId));
    if (
      !client ||
      !isInvoiceableParty(client.type) ||
      (!client.active && existing?.clientId !== client.id)
    ) {
      fieldErrors.clientId = 'Choose an active customer party.';
    } else {
      clientLabel = client.name;
    }
  }

  const people = await companyPeople(tx, companyId);
  const peopleById = new Map(people.map((person) => [person.userId, person]));

  if (input.managerUserId) {
    const manager = peopleById.get(input.managerUserId);
    if (!manager && existing?.managerUserId !== input.managerUserId) {
      fieldErrors.managerUserId = 'Choose a person with access to this company.';
    } else if (manager) {
      managerLabel = manager.displayName;
    } else {
      const [user] = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, input.managerUserId));
      managerLabel = user?.displayName ?? null;
    }
  }

  for (let index = 0; index < input.sites.length; index++) {
    const site = input.sites[index]!;
    if (site.managerUserId && !peopleById.has(site.managerUserId)) {
      fieldErrors[`sites.${index}.managerUserId`] = 'Choose a person with access to this company.';
    }
  }

  return { fieldErrors, clientLabel, managerLabel };
}

export interface CompanyProjectCostInputs {
  sites: Pick<DimensionValue, 'id' | 'code' | 'name' | 'projectId' | 'active'>[];
  ledgers: Pick<Ledger, 'id' | 'name' | 'nature' | 'costCategory'>[];
  parties: Pick<Party, 'id' | 'code' | 'name' | 'type'>[];
  bills: ProjectCostBillInput[];
  officeExpenses: ProjectCostOfficeExpenseInput[];
  expenseClaims: ProjectCostClaimInput[];
  pettyCashFunds: ProjectCostPettyCashFundInput[];
  vouchers: ProjectCostVoucherInput[];
  additionalLinkedVoucherIds: Set<string>;
}

/**
 * Loads all company-wide posted cost sources (bills, debit notes, office expenses, TA/DA claims,
 * petty cash funds, posted vouchers, and linked settlement vouchers) once inside a company RLS
 * transaction so project cost summaries and budget-overrun alerts share identical data without
 * repeating company-wide queries per project.
 */
export async function loadCompanyProjectCostInputsInTx(
  tx: Transaction,
): Promise<CompanyProjectCostInputs> {
  const projectTaggedBillFilter = and(
    eq(bills.status, 'posted'),
    sql`exists (select 1 from bill_lines bl where bl.bill_id = ${bills.id} and (bl.project_id is not null or bl.site_id is not null))`,
  );

  const [
    siteRows,
    ledgerRows,
    partyRows,
    postedBillRows,
    billLineRows,
    debitNoteRows,
    officeExpenses,
    expenseClaims,
    pettyCashFunds,
    postedVoucherRows,
    voucherLineRows,
    invoiceVoucherRows,
    creditNoteVoucherRows,
    paymentVoucherRows,
    receiptVoucherRows,
    releaseVoucherRows,
    nettingVoucherRows,
    advanceVoucherRows,
    settlementVoucherRows,
    returnVoucherRows,
    reimbursementVoucherRows,
  ] = await Promise.all([
    tx
      .select({
        id: dimensionValues.id,
        code: dimensionValues.code,
        name: dimensionValues.name,
        projectId: dimensionValues.projectId,
        active: dimensionValues.active,
      })
      .from(dimensionValues)
      .where(eq(dimensionValues.kind, 'site')),
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        costCategory: ledgers.costCategory,
      })
      .from(ledgers),
    tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
      })
      .from(parties),
    tx
      .select({
        bill: bills,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(bills)
      .innerJoin(parties, eq(parties.id, bills.partyId))
      .leftJoin(vouchers, eq(vouchers.id, bills.voucherId))
      .where(projectTaggedBillFilter),
    tx
      .select({
        line: billLines,
        ledgerName: ledgers.name,
      })
      .from(billLines)
      .innerJoin(bills, eq(bills.id, billLines.billId))
      .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
      .where(projectTaggedBillFilter)
      .orderBy(asc(billLines.lineNo)),
    tx
      .select({
        note: debitNotes,
        returnLedgerName: ledgers.name,
        voucherNumber: vouchers.number,
      })
      .from(debitNotes)
      .innerJoin(bills, eq(bills.id, debitNotes.billId))
      .innerJoin(ledgers, eq(ledgers.id, debitNotes.returnLedgerId))
      .innerJoin(vouchers, eq(vouchers.id, debitNotes.voucherId))
      .where(projectTaggedBillFilter)
      .orderBy(asc(debitNotes.noteDate), asc(debitNotes.createdAt)),
    listOfficeExpensesInTx(tx, { status: 'posted' }),
    listExpenseClaimsInTx(tx),
    listPettyCashFundsInTx(tx),
    tx
      .select({
        id: vouchers.id,
        type: vouchers.type,
        status: vouchers.status,
        number: vouchers.number,
        voucherDate: vouchers.voucherDate,
        narration: vouchers.narration,
        reversalOfId: vouchers.reversalOfId,
      })
      .from(vouchers)
      .where(
        and(
          eq(vouchers.status, 'posted'),
          sql`(${vouchers.reversalOfId} is not null or exists (select 1 from voucher_lines vl inner join ledgers l on l.id = vl.ledger_id where vl.voucher_id = ${vouchers.id} and l.nature = 'expense' and (vl.project_id is not null or vl.site_id is not null)))`,
        ),
      ),
    tx
      .select({
        line: voucherLines,
        ledgerName: ledgers.name,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
      .leftJoin(parties, eq(parties.id, voucherLines.partyId))
      .where(
        and(
          eq(vouchers.status, 'posted'),
          eq(ledgers.nature, 'expense'),
          or(isNotNull(voucherLines.projectId), isNotNull(voucherLines.siteId)),
        ),
      )
      .orderBy(asc(voucherLines.lineNo)),
    tx
      .select({ voucherId: invoices.voucherId })
      .from(invoices)
      .where(isNotNull(invoices.voucherId)),
    tx.select({ voucherId: creditNotes.voucherId }).from(creditNotes),
    tx.select({ voucherId: supplierPayments.voucherId }).from(supplierPayments),
    tx.select({ voucherId: customerReceipts.voucherId }).from(customerReceipts),
    tx.select({ voucherId: retentionReleases.voucherId }).from(retentionReleases),
    tx
      .select({ voucherId: partyNettings.voucherId })
      .from(partyNettings)
      .where(isNotNull(partyNettings.voucherId)),
    tx.select({ voucherId: employeeAdvances.voucherId }).from(employeeAdvances),
    tx.select({ voucherId: advanceSettlements.voucherId }).from(advanceSettlements),
    tx.select({ voucherId: advanceReturns.voucherId }).from(advanceReturns),
    tx.select({ voucherId: reimbursementPayments.voucherId }).from(reimbursementPayments),
  ]);

  const linesByBillId = new Map<string, ProjectCostBillInput['lines'][number][]>();
  for (const { line, ledgerName } of billLineRows) {
    const list = linesByBillId.get(line.billId) ?? [];
    list.push({
      lineNo: line.lineNo,
      description: line.description,
      ledgerId: line.ledgerId,
      ledgerName,
      amountPaise: line.amountPaise,
      projectId: line.projectId,
      siteId: line.siteId,
      costCategory: line.costCategory ?? null,
    });
    linesByBillId.set(line.billId, list);
  }

  const debitNotesByBillId = new Map<string, ProjectCostBillInput['debitNotes'][number][]>();
  for (const { note, returnLedgerName, voucherNumber } of debitNoteRows) {
    const list = debitNotesByBillId.get(note.billId) ?? [];
    list.push({
      id: note.id,
      noteDate: note.noteDate,
      reason: note.reason,
      returnLedgerId: note.returnLedgerId,
      returnLedgerName,
      amountPaise: note.amountPaise,
      voucher: { id: note.voucherId, number: voucherNumber },
    });
    debitNotesByBillId.set(note.billId, list);
  }

  const billInputs: ProjectCostBillInput[] = postedBillRows.map(
    ({ bill, partyCode, partyName, voucherNumber }) => ({
      id: bill.id,
      partyId: bill.partyId,
      partyName: partyLabel({ code: partyCode, name: partyName }),
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      status: bill.status,
      lines: linesByBillId.get(bill.id) ?? [],
      debitNotes: debitNotesByBillId.get(bill.id) ?? [],
      voucher: bill.voucherId ? { id: bill.voucherId, number: voucherNumber ?? null } : null,
    }),
  );

  const voucherLinesById = new Map<string, ProjectCostVoucherInput['lines']>();
  for (const { line, ledgerName, partyCode, partyName } of voucherLineRows) {
    const list = voucherLinesById.get(line.voucherId) ?? [];
    list.push({
      lineNo: line.lineNo,
      ledgerId: line.ledgerId,
      ledgerName,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
      dimensions: rowDimensions(line),
      tags: [],
      partyId: line.partyId,
      partyName: partyCode && partyName ? partyLabel({ code: partyCode, name: partyName }) : null,
    });
    voucherLinesById.set(line.voucherId, list);
  }

  const voucherById = new Map(postedVoucherRows.map((row) => [row.id, row]));
  const reversedByMap = new Map<string, { id: string; number: string | null }>();
  for (const row of postedVoucherRows) {
    if (row.reversalOfId) {
      reversedByMap.set(row.reversalOfId, { id: row.id, number: row.number });
    }
  }

  const voucherInputs: ProjectCostVoucherInput[] = postedVoucherRows.map((row) => {
    const reversalTarget = row.reversalOfId ? voucherById.get(row.reversalOfId) : undefined;
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      number: row.number,
      voucherDate: row.voucherDate,
      narration: row.narration,
      reversalOf: row.reversalOfId
        ? { id: row.reversalOfId, number: reversalTarget?.number ?? null }
        : null,
      reversedBy: reversedByMap.get(row.id) ?? null,
      lines: voucherLinesById.get(row.id) ?? [],
    };
  });

  const additionalLinkedVoucherIds = new Set<string>();
  for (const list of [
    invoiceVoucherRows,
    creditNoteVoucherRows,
    paymentVoucherRows,
    receiptVoucherRows,
    releaseVoucherRows,
    nettingVoucherRows,
    advanceVoucherRows,
    settlementVoucherRows,
    returnVoucherRows,
    reimbursementVoucherRows,
  ]) {
    for (const row of list) {
      if (row.voucherId) additionalLinkedVoucherIds.add(row.voucherId);
    }
  }

  return {
    sites: siteRows,
    ledgers: ledgerRows,
    parties: partyRows,
    bills: billInputs,
    officeExpenses,
    expenseClaims,
    pettyCashFunds,
    vouchers: voucherInputs,
    additionalLinkedVoucherIds,
  };
}

/**
 * Loads all posted project cost entries and category/site summaries for `project` inside a
 * company RLS transaction, guaranteeing zero double-counting across bills, debit notes,
 * office expenses, TA/DA claims, petty cash expense vouchers, and standalone journal/vouchers.
 */
export async function loadProjectCostsInTx(
  tx: Transaction,
  project: ProjectDetail,
  filters?: Partial<ProjectCostFilters>,
): Promise<ProjectCostReport> {
  const inputs = await loadCompanyProjectCostInputsInTx(tx);
  return buildProjectCostSummary(
    {
      project,
      ...inputs,
      materialMovements: project.materialMovements ?? [],
      equipmentHires: project.equipmentHires ?? [],
    },
    filters,
  );
}

export function registerProjectRoutes(app: FastifyInstance, options: ProjectRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('projects', action)],
  });

  /** Loads the project with its team, budgets, and sites, enforcing assignment for project-scoped roles. */
  async function loadProject(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<ProjectDetail | null> {
    const params = projectParams.safeParse(request.params);
    if (!params.success) {
      void reply.code(404).send(NOT_FOUND);
      return null;
    }
    const company = request.company!;
    const [detail] = await withCompany(db, company.id, (tx) =>
      loadProjectDetailsInTx(tx, [params.data.projectId]),
    );
    if (!detail) {
      void reply.code(404).send(NOT_FOUND);
      return null;
    }
    if (
      isProjectScoped(company.role) &&
      !detail.members.some((member) => member.userId === request.auth!.user.id)
    ) {
      void reply.code(403).send(NOT_ASSIGNED);
      return null;
    }
    return detail;
  }

  app.get('/c/:companyId/projects', allowed('view'), async (request) => {
    const company = request.company!;
    return withCompany(db, company.id, async (tx) => {
      if (isProjectScoped(company.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        return loadProjectsInTx(tx, [...assigned]);
      }
      return loadProjectsInTx(tx);
    });
  });

  app.post('/c/:companyId/projects', allowed('create'), async (request, reply) => {
    const parsed = projectBody.safeParse(request.body);
    const rawInput = (parsed.success ? parsed.data : { name: '' }) as ProjectInput;
    const input = normalizeProjectInput(rawInput);
    const fieldErrors = validateProject(rawInput);
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const userSuppliedCode = input.code.length > 0;
    const maxAttempts = userSuppliedCode ? 1 : 4;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const result = await withCompany(db, companyId, async (tx) => {
          const fk = await validateProjectForeignKeysInTx(tx, companyId, input);
          if (Object.keys(fk.fieldErrors).length > 0) {
            return {
              status: 400 as const,
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Check the highlighted fields.',
                fieldErrors: fk.fieldErrors,
              } satisfies ApiErrorBody,
            };
          }

          if (input.sites.length > 0) {
            const existingSites = await tx
              .select({ code: dimensionValues.code })
              .from(dimensionValues)
              .where(
                and(
                  eq(dimensionValues.kind, 'site'),
                  inArray(
                    dimensionValues.code,
                    input.sites.map((site) => site.code),
                  ),
                ),
              );
            if (existingSites.length > 0) {
              const taken = new Set(existingSites.map((site) => site.code));
              const siteErrors: Record<string, string> = {};
              let firstConflictMessage = 'A site with this code already exists.';
              input.sites.forEach((site, index) => {
                if (taken.has(site.code)) {
                  const msg = `This company already has a site with code ${site.code}.`;
                  siteErrors[`sites.${index}.code`] = msg;
                  firstConflictMessage = msg;
                }
              });
              return {
                status: 409 as const,
                error: {
                  code: 'CONFLICT',
                  message: firstConflictMessage,
                  fieldErrors: siteErrors,
                } satisfies ApiErrorBody,
              };
            }
          }

          const effectiveCode = userSuppliedCode
            ? input.code
            : await generateUniqueProjectCodeInTx(tx, attempt > 0);
          const effectiveInput = { ...input, code: effectiveCode };

          const projectId = uuidv7();
          await tx.insert(projects).values({
            id: projectId,
            companyId,
            code: effectiveInput.code,
            name: effectiveInput.name,
            status: effectiveInput.status,
            clientId: effectiveInput.clientId,
            location: effectiveInput.location,
            managerUserId: effectiveInput.managerUserId,
            contractValuePaise: effectiveInput.contractValuePaise,
            billingMarkupType: effectiveInput.billingMarkupType,
            billingMarkupRateBp: effectiveInput.billingMarkupRateBp,
            billingMarkupFixedPaise: effectiveInput.billingMarkupFixedPaise,
            startDate: effectiveInput.startDate,
            endDate: effectiveInput.endDate,
            notes: effectiveInput.notes,
          });

          await upsertProjectBudgetsInTx(tx, companyId, projectId, effectiveInput.budgets);

          for (const site of effectiveInput.sites) {
            const siteId = uuidv7();
            await tx.insert(dimensionValues).values({
              id: siteId,
              companyId,
              kind: 'site',
              code: site.code,
              name: site.name,
              projectId,
              location: site.location,
              managerUserId: site.managerUserId,
              status: site.status,
              active: site.status !== 'closed',
            });
            await recordAudit(tx, {
              companyId,
              entityType: 'dimension_value',
              entityId: siteId,
              action: 'create',
              actor: request.auth!.user,
              summary: `${dimensionLabel('site')} ${site.code} · ${site.name}`,
            });
          }

          await ensureManagersOnTeamInTx(tx, companyId, projectId, [
            effectiveInput.managerUserId,
            ...effectiveInput.sites.map((site) => site.managerUserId),
          ]);

          const auditView = toProjectAuditView({
            ...effectiveInput,
            clientName: fk.clientLabel,
            managerName: fk.managerLabel,
          });
          await recordAudit(tx, {
            companyId,
            entityType: 'project',
            entityId: projectId,
            action: 'create',
            actor: request.auth!.user,
            changes: diffRecords(null, auditView, PROJECT_AUDIT_FIELDS),
            ...(effectiveInput.sites.length > 0
              ? {
                  summary: `Created project ${effectiveInput.name} with ${effectiveInput.sites.length} site${effectiveInput.sites.length === 1 ? '' : 's'}.`,
                }
              : {}),
          });

          const [detail] = await loadProjectDetailsInTx(tx, [projectId]);
          return { status: 201 as const, detail: detail! };
        });

        if ('error' in result) {
          return reply.code(result.status).send(result.error);
        }
        return reply.code(201).send(result.detail);
      } catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
        if (!userSuppliedCode && attempt + 1 < maxAttempts) {
          continue;
        }
        const message = 'This company already has a project with this code.';
        return reply.code(409).send({
          code: 'CONFLICT',
          message,
          fieldErrors: { code: message },
        } satisfies ApiErrorBody);
      }
    }
  });

  app.get('/c/:companyId/projects/:projectId', allowed('view'), async (request, reply) => {
    return (await loadProject(request, reply)) ?? reply;
  });

  app.get('/c/:companyId/projects/:projectId/costs', allowed('view'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;

    const parsed = projectCostQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Enter dates as YYYY-MM-DD and choose valid cost filters.',
      } satisfies ApiErrorBody);
    }

    const { siteId, category, fromDate, toDate } = parsed.data;
    if (fromDate && toDate && toDate < fromDate) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'End date must be on or after start date.',
        fieldErrors: { toDate: 'End date must be on or after start date.' },
      } satisfies ApiErrorBody);
    }

    if (
      siteId &&
      siteId !== UNASSIGNED_PROJECT_SITE_FILTER &&
      !project.sites.some((site) => site.id === siteId)
    ) {
      return reply.code(404).send(SITE_NOT_FOUND);
    }

    return withCompany(db, request.company!.id, (tx) =>
      loadProjectCostsInTx(tx, project, {
        siteId: siteId ?? null,
        category: category ?? null,
        fromDate: fromDate ?? null,
        toDate: toDate ?? null,
      }),
    );
  });

  app.get(
    '/c/:companyId/projects/:projectId/profitability',
    allowed('view'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      return withCompany(db, request.company!.id, (tx) =>
        loadProjectProfitabilityInTx(tx, project),
      );
    },
  );

  app.put('/c/:companyId/projects/:projectId', allowed('edit'), async (request, reply) => {
    const before = await loadProject(request, reply);
    if (!before) return reply;

    const parsed = projectBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
      } satisfies ApiErrorBody);
    }

    const rawCode =
      parsed.data.code !== undefined && parsed.data.code.trim() !== ''
        ? parsed.data.code
        : before.code;

    const rawInput: ProjectInput = {
      code: rawCode,
      name: parsed.data.name,
      clientId: parsed.data.clientId !== undefined ? parsed.data.clientId : before.clientId,
      location: parsed.data.location !== undefined ? parsed.data.location : before.location,
      managerUserId:
        parsed.data.managerUserId !== undefined ? parsed.data.managerUserId : before.managerUserId,
      contractValuePaise:
        parsed.data.contractValuePaise !== undefined
          ? parsed.data.contractValuePaise
          : before.contractValuePaise,
      billingMarkupType: (parsed.data.billingMarkupType ??
        before.billingMarkupType ??
        'none') as ProjectBillingMarkupType,
      billingMarkupRateBp:
        parsed.data.billingMarkupRateBp !== undefined
          ? parsed.data.billingMarkupRateBp
          : (before.billingMarkupRateBp ?? 0),
      billingMarkupFixedPaise:
        parsed.data.billingMarkupFixedPaise !== undefined
          ? parsed.data.billingMarkupFixedPaise
          : (before.billingMarkupFixedPaise ?? 0),
      startDate: parsed.data.startDate !== undefined ? parsed.data.startDate : before.startDate,
      endDate: parsed.data.endDate !== undefined ? parsed.data.endDate : before.endDate,
      status: (parsed.data.status ?? before.status) as ProjectStatus,
      notes: parsed.data.notes !== undefined ? parsed.data.notes : before.notes,
      budgets: parsed.data.budgets !== undefined ? parsed.data.budgets : before.budgets,
    };

    const input = normalizeProjectInput(rawInput);
    const fieldErrors = validateProject(rawInput);
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    try {
      const result = await withCompany(db, companyId, async (tx) => {
        const fk = await validateProjectForeignKeysInTx(tx, companyId, input, {
          clientId: before.clientId,
          managerUserId: before.managerUserId,
        });
        if (Object.keys(fk.fieldErrors).length > 0) {
          return {
            status: 400 as const,
            error: {
              code: 'VALIDATION_FAILED',
              message: 'Check the highlighted fields.',
              fieldErrors: fk.fieldErrors,
            } satisfies ApiErrorBody,
          };
        }

        await tx
          .update(projects)
          .set({
            code: input.code,
            name: input.name,
            status: input.status,
            clientId: input.clientId,
            location: input.location,
            managerUserId: input.managerUserId,
            contractValuePaise: input.contractValuePaise,
            billingMarkupType: input.billingMarkupType,
            billingMarkupRateBp: input.billingMarkupRateBp,
            billingMarkupFixedPaise: input.billingMarkupFixedPaise,
            startDate: input.startDate,
            endDate: input.endDate,
            notes: input.notes,
            updatedAt: new Date(),
          })
          .where(eq(projects.id, before.id));

        await upsertProjectBudgetsInTx(tx, companyId, before.id, input.budgets);
        await ensureManagersOnTeamInTx(tx, companyId, before.id, [input.managerUserId]);

        const beforeAudit = toProjectAuditView(before);
        const afterAudit = toProjectAuditView({
          ...input,
          clientName: fk.clientLabel,
          managerName: fk.managerLabel,
        });
        const changes = diffRecords(beforeAudit, afterAudit, PROJECT_AUDIT_FIELDS);
        if (changes.length > 0) {
          const action =
            before.status !== 'closed' && input.status === 'closed'
              ? 'close'
              : before.status === 'closed' && input.status !== 'closed'
                ? 'reopen'
                : 'edit';
          await recordAudit(tx, {
            companyId,
            entityType: 'project',
            entityId: before.id,
            action,
            actor: request.auth!.user,
            changes,
          });
        }

        const [detail] = await loadProjectDetailsInTx(tx, [before.id]);
        return { status: 200 as const, detail: detail! };
      });

      if ('error' in result) {
        return reply.code(result.status).send(result.error);
      }
      return result.detail;
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
      const message = 'This company already has a project with this code.';
      return reply.code(409).send({
        code: 'CONFLICT',
        message,
        fieldErrors: { code: message },
      } satisfies ApiErrorBody);
    }
  });

  app.post('/c/:companyId/projects/:projectId/close', allowed('edit'), async (request, reply) => {
    const before = await loadProject(request, reply);
    if (!before) return reply;
    if (before.status === 'closed') return before;

    const companyId = request.company!.id;
    return withCompany(db, companyId, async (tx) => {
      await tx
        .update(projects)
        .set({ status: 'closed', updatedAt: new Date() })
        .where(eq(projects.id, before.id));
      await recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: before.id,
        action: 'close',
        actor: request.auth!.user,
        changes: diffRecords(
          toProjectAuditView(before),
          toProjectAuditView({ ...before, status: 'closed' }),
          PROJECT_AUDIT_FIELDS,
        ),
        summary: `Closed project ${before.name}.`,
      });
      const [detail] = await loadProjectDetailsInTx(tx, [before.id]);
      return detail!;
    });
  });

  app.post('/c/:companyId/projects/:projectId/reopen', allowed('edit'), async (request, reply) => {
    const before = await loadProject(request, reply);
    if (!before) return reply;
    if (before.status !== 'closed') return before;

    const companyId = request.company!.id;
    return withCompany(db, companyId, async (tx) => {
      await tx
        .update(projects)
        .set({ status: 'active', updatedAt: new Date() })
        .where(eq(projects.id, before.id));
      await recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: before.id,
        action: 'reopen',
        actor: request.auth!.user,
        changes: diffRecords(
          toProjectAuditView(before),
          toProjectAuditView({ ...before, status: 'active' }),
          PROJECT_AUDIT_FIELDS,
        ),
        summary: `Reopened project ${before.name}.`,
      });
      const [detail] = await loadProjectDetailsInTx(tx, [before.id]);
      return detail!;
    });
  });

  app.post('/c/:companyId/projects/:projectId/sites', allowed('edit'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;

    const parsed = siteBody.safeParse(request.body);
    const rawSite = (parsed.success ? parsed.data : { code: '', name: '' }) as ProjectSiteInput;
    const site = normalizeProjectSiteInput(rawSite);
    const fieldErrors = validateProjectSite(rawSite);
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    try {
      const result = await withCompany(db, companyId, async (tx) => {
        if (site.managerUserId) {
          const people = await companyPeople(tx, companyId);
          if (!people.some((person) => person.userId === site.managerUserId)) {
            return {
              status: 400 as const,
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Check the highlighted fields.',
                fieldErrors: {
                  managerUserId: 'Choose a person with access to this company.',
                },
              } satisfies ApiErrorBody,
            };
          }
        }

        const siteId = uuidv7();
        await tx.insert(dimensionValues).values({
          id: siteId,
          companyId,
          kind: 'site',
          code: site.code,
          name: site.name,
          projectId: project.id,
          location: site.location,
          managerUserId: site.managerUserId,
          status: site.status,
          active: site.status !== 'closed',
        });

        await ensureManagersOnTeamInTx(tx, companyId, project.id, [site.managerUserId]);

        await recordAudit(tx, {
          companyId,
          entityType: 'dimension_value',
          entityId: siteId,
          action: 'create',
          actor: request.auth!.user,
          summary: `${dimensionLabel('site')} ${site.code} · ${site.name}`,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: project.id,
          action: 'edit',
          actor: request.auth!.user,
          summary: `Added site ${site.code} · ${site.name}.`,
        });

        const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
        return { status: 201 as const, detail: detail! };
      });

      if ('error' in result) {
        return reply.code(result.status).send(result.error);
      }
      return reply.code(201).send(result.detail);
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
      const message = `This company already has a site with code ${site.code}.`;
      return reply.code(409).send({
        code: 'CONFLICT',
        message,
        fieldErrors: { code: message },
      } satisfies ApiErrorBody);
    }
  });

  app.put(
    '/c/:companyId/projects/:projectId/sites/:siteId',
    allowed('edit'),
    async (request, reply) => {
      const params = siteParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(SITE_NOT_FOUND);

      const project = await loadProject(request, reply);
      if (!project) return reply;

      const existingSite = project.sites.find((candidate) => candidate.id === params.data.siteId);
      if (!existingSite) return reply.code(404).send(SITE_NOT_FOUND);

      const parsed = siteBody.safeParse(request.body);
      const rawSite: ProjectSiteInput = parsed.success
        ? {
            code: parsed.data.code,
            name: parsed.data.name,
            location: parsed.data.location ?? existingSite.location,
            managerUserId:
              parsed.data.managerUserId !== undefined
                ? parsed.data.managerUserId
                : existingSite.managerUserId,
            status: (parsed.data.status ?? existingSite.status) as ProjectStatus,
          }
        : { code: '', name: '' };

      const site = normalizeProjectSiteInput(rawSite);
      const fieldErrors = validateProjectSite(rawSite);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the highlighted fields.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }

      const companyId = request.company!.id;
      try {
        const result = await withCompany(db, companyId, async (tx) => {
          if (site.managerUserId && site.managerUserId !== existingSite.managerUserId) {
            const people = await companyPeople(tx, companyId);
            if (!people.some((person) => person.userId === site.managerUserId)) {
              return {
                status: 400 as const,
                error: {
                  code: 'VALIDATION_FAILED',
                  message: 'Check the highlighted fields.',
                  fieldErrors: {
                    managerUserId: 'Choose a person with access to this company.',
                  },
                } satisfies ApiErrorBody,
              };
            }
          }

          await tx
            .update(dimensionValues)
            .set({
              code: site.code,
              name: site.name,
              location: site.location,
              managerUserId: site.managerUserId,
              status: site.status,
              active: site.status !== 'closed',
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(dimensionValues.id, existingSite.id),
                eq(dimensionValues.projectId, project.id),
              ),
            );

          await ensureManagersOnTeamInTx(tx, companyId, project.id, [site.managerUserId]);

          await recordAudit(tx, {
            companyId,
            entityType: 'project',
            entityId: project.id,
            action:
              existingSite.status !== 'closed' && site.status === 'closed'
                ? 'close'
                : existingSite.status === 'closed' && site.status !== 'closed'
                  ? 'reopen'
                  : 'edit',
            actor: request.auth!.user,
            summary: `Updated site ${site.code} · ${site.name} (${projectStatusLabel(site.status)}).`,
          });

          const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
          return { status: 200 as const, detail: detail! };
        });

        if ('error' in result) {
          return reply.code(result.status).send(result.error);
        }
        return result.detail;
      } catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
        const message = `This company already has a site with code ${site.code}.`;
        return reply.code(409).send({
          code: 'CONFLICT',
          message,
          fieldErrors: { code: message },
        } satisfies ApiErrorBody);
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/sites/:siteId',
    allowed('edit'),
    async (request, reply) => {
      const params = siteParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(SITE_NOT_FOUND);

      const project = await loadProject(request, reply);
      if (!project) return reply;

      const existingSite = project.sites.find((candidate) => candidate.id === params.data.siteId);
      if (!existingSite) return reply.code(404).send(SITE_NOT_FOUND);

      const query = (request.query ?? {}) as { reassignToSiteId?: unknown };
      const body = (request.body ?? {}) as { reassignToSiteId?: unknown };
      const rawReassign =
        typeof query.reassignToSiteId === 'string'
          ? query.reassignToSiteId
          : typeof body.reassignToSiteId === 'string'
            ? body.reassignToSiteId
            : '';
      const reassignToSiteId = rawReassign.trim() || null;

      const companyId = request.company!.id;
      const result = await withCompany(db, companyId, async (tx) => {
        const [dbSite] = await tx
          .select({
            id: dimensionValues.id,
            code: dimensionValues.code,
            name: dimensionValues.name,
            status: dimensionValues.status,
          })
          .from(dimensionValues)
          .where(
            and(
              eq(dimensionValues.id, existingSite.id),
              eq(dimensionValues.projectId, project.id),
              eq(dimensionValues.kind, 'site'),
            ),
          );
        if (!dbSite) {
          return { status: 404 as const, error: SITE_NOT_FOUND };
        }

        let targetSite: { id: string; code: string; name: string; status: string } | null = null;
        if (reassignToSiteId) {
          if (reassignToSiteId === dbSite.id) {
            return {
              status: 400 as const,
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Choose a different site to move entries into.',
                fieldErrors: {
                  reassignToSiteId: 'Choose a different site to move entries into.',
                },
              } satisfies ApiErrorBody,
            };
          }
          const [candidate] = await tx
            .select({
              id: dimensionValues.id,
              code: dimensionValues.code,
              name: dimensionValues.name,
              status: dimensionValues.status,
            })
            .from(dimensionValues)
            .where(
              and(
                eq(dimensionValues.id, reassignToSiteId),
                eq(dimensionValues.projectId, project.id),
                eq(dimensionValues.kind, 'site'),
              ),
            );
          if (!candidate) {
            return {
              status: 400 as const,
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Target site does not belong to this project.',
                fieldErrors: {
                  reassignToSiteId: 'Target site does not belong to this project.',
                },
              } satisfies ApiErrorBody,
            };
          }
          if (candidate.status === 'closed') {
            return {
              status: 400 as const,
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Choose an active site to move entries into.',
                fieldErrors: {
                  reassignToSiteId: 'Choose an active site to move entries into.',
                },
              } satisfies ApiErrorBody,
            };
          }
          targetSite = candidate;
        }

        const { totalCount: linkedCount, refs } = await countDimensionValueReferencesInTx(
          tx,
          dbSite.id,
        );

        if (linkedCount > 0 && !targetSite) {
          return {
            status: 409 as const,
            error: {
              code: 'CONFLICT',
              message: `Site ${dbSite.code} has ${linkedCount} linked record(s). Choose another active site to move them into before deleting.`,
            } satisfies ApiErrorBody,
          };
        }

        if (linkedCount > 0 && targetSite) {
          await reassignDimensionValueReferencesInTx(tx, refs, dbSite.id, targetSite.id);
        }

        await tx
          .delete(dimensionValues)
          .where(
            and(
              eq(dimensionValues.id, dbSite.id),
              eq(dimensionValues.projectId, project.id),
              eq(dimensionValues.kind, 'site'),
            ),
          );

        const summary =
          linkedCount > 0 && targetSite
            ? `Deleted site ${dbSite.code} · ${dbSite.name} and moved ${linkedCount} linked record(s) to ${targetSite.code} · ${targetSite.name}.`
            : `Deleted site ${dbSite.code} · ${dbSite.name}.`;

        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: project.id,
          action: 'edit',
          actor: request.auth!.user,
          summary,
        });

        const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
        return { status: 200 as const, detail: detail! };
      });

      if ('error' in result) {
        return reply.code(result.status).send(result.error);
      }
      return result.detail;
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/attendance',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, (tx) =>
          createAttendanceInTx(tx, company, request.auth!.user, {
            ...((request.body ?? {}) as object),
            projectId: project.id,
          }),
        );
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.get('/c/:companyId/materials', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) => listMaterialsInTx(tx)),
  );

  app.post('/c/:companyId/materials', allowed('edit'), async (request, reply) => {
    const company = request.company!;
    try {
      const material = await withCompany(db, company.id, (tx) =>
        createMaterialInTx(tx, company, request.auth!.user, request.body),
      );
      return reply.code(201).send(material);
    } catch (error) {
      if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
      throw error;
    }
  });

  app.put('/c/:companyId/materials/:materialId', allowed('edit'), async (request, reply) => {
    const params = z.object({ materialId: z.uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.code(404).send({ code: 'NOT_FOUND', message: 'Material not found.' });
    }
    const company = request.company!;
    try {
      const material = await withCompany(db, company.id, (tx) =>
        updateMaterialInTx(tx, company, request.auth!.user, params.data.materialId, request.body),
      );
      return (
        material ?? reply.code(404).send({ code: 'NOT_FOUND', message: 'Material not found.' })
      );
    } catch (error) {
      if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
      throw error;
    }
  });

  for (const kind of ['receipts', 'issues'] as const) {
    app.post(
      `/c/:companyId/projects/:projectId/materials/${kind}`,
      allowed('edit'),
      async (request, reply) => {
        const project = await loadProject(request, reply);
        if (!project) return reply;
        const company = request.company!;
        try {
          const detail = await withCompany(db, company.id, async (tx) => {
            const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
            return kind === 'receipts'
              ? recordMaterialReceiptInTx(tx, company, request.auth!.user, fresh!, request.body)
              : recordMaterialIssueInTx(tx, company, request.auth!.user, fresh!, request.body);
          });
          return reply.code(201).send(detail);
        } catch (error) {
          if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
          if (error instanceof PeriodBillLockError)
            return reply.code(error.status).send(error.body);
          throw error;
        }
      },
    );
  }

  app.post(
    '/c/:companyId/projects/:projectId/equipment-hires',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return recordEquipmentHireInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof EquipmentHireError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/attendance/:attendanceId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { attendanceId } = request.params as { attendanceId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateAttendanceInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            attendanceId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/attendance/:attendanceId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { attendanceId } = request.params as { attendanceId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteAttendanceInTx(tx, company, request.auth!.user, fresh!, attendanceId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.patch(
    '/c/:companyId/projects/:projectId/attendance/:attendanceId/billable',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { attendanceId } = request.params as { attendanceId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return toggleAttendanceBillableInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            attendanceId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.patch(
    '/c/:companyId/projects/:projectId/materials/issues/:movementId/billable',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { movementId } = request.params as { movementId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return toggleMaterialIssueBillableInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            movementId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/equipment-hires/:hireId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { hireId } = request.params as { hireId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateEquipmentHireInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            hireId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof EquipmentHireError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/equipment-hires/:hireId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { hireId } = request.params as { hireId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteEquipmentHireInTx(tx, company, request.auth!.user, fresh!, hireId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof EquipmentHireError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.patch(
    '/c/:companyId/projects/:projectId/equipment-hires/:hireId/billable',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { hireId } = request.params as { hireId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return toggleEquipmentHireBillableInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            hireId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof EquipmentHireError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/overheads',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return allocateProjectOverheadInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof OverheadError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/overheads/:overheadId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { overheadId } = request.params as { overheadId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateProjectOverheadInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            overheadId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof OverheadError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/overheads/:overheadId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { overheadId } = request.params as { overheadId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteProjectOverheadInTx(tx, company, request.auth!.user, fresh!, overheadId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof OverheadError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/materials/movements/:movementId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { movementId } = request.params as { movementId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateMaterialMovementInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            movementId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/materials/movements/:movementId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { movementId } = request.params as { movementId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteMaterialMovementInTx(tx, company, request.auth!.user, fresh!, movementId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof MaterialError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/work-entries/:entryId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { entryId } = request.params as { entryId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteWorkEntryInTx(tx, company, request.auth!.user, fresh!, entryId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/milestones/:milestoneId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { milestoneId } = request.params as { milestoneId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteMilestoneInTx(tx, company, request.auth!.user, fresh!, milestoneId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof MilestoneError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.delete(
    '/c/:companyId/projects/:projectId/variations/:variationId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { variationId } = request.params as { variationId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return deleteVariationInTx(tx, company, request.auth!.user, fresh!, variationId);
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof VariationError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/labour-bills',
    { preHandler: [...companyAccess, requirePermission('accounting', 'create')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const bill = await withCompany(db, company.id, (tx) =>
          createLabourBillInTx(tx, company, request.auth!.user, project, request.body),
        );
        return reply.code(201).send(bill);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/attendance/with-bills',
    {
      preHandler: [
        ...companyAccess,
        requirePermission('projects', 'edit'),
        requirePermission('accounting', 'create'),
      ],
    },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const result = await withCompany(db, company.id, (tx) =>
          createAttendanceWithBillsInTx(tx, company, request.auth!.user, project, request.body),
        );
        return reply.code(201).send(result);
      } catch (error) {
        if (error instanceof AttendanceError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/rate-schedules',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createRateScheduleInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/rate-schedules/:scheduleId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { scheduleId } = request.params as { scheduleId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateRateScheduleInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            scheduleId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/work-entries',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createWorkEntryInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/work-entries/:entryId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { entryId } = request.params as { entryId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateWorkEntryInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            entryId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.patch(
    '/c/:companyId/projects/:projectId/work-entries/:entryId/billable',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { entryId } = request.params as { entryId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return toggleWorkEntryBillableInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            entryId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/agreed-rate-invoices',
    { preHandler: [...companyAccess, requirePermission('accounting', 'create')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const invoice = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createAgreedRateInvoiceInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(invoice);
      } catch (error) {
        if (error instanceof AgreedRateError) return reply.code(error.status).send(error.body);
        if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/milestones',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createMilestoneInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof MilestoneError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.put(
    '/c/:companyId/projects/:projectId/milestones/:milestoneId',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      const { milestoneId } = request.params as { milestoneId: string };
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return updateMilestoneInTx(
            tx,
            company,
            request.auth!.user,
            fresh!,
            milestoneId,
            request.body,
          );
        });
        return reply.send(detail);
      } catch (error) {
        if (error instanceof MilestoneError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/milestone-invoices',
    { preHandler: [...companyAccess, requirePermission('accounting', 'create')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const invoice = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createMilestoneInvoiceInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(invoice);
      } catch (error) {
        if (error instanceof MilestoneError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/variations',
    allowed('edit'),
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const detail = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createVariationInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof VariationError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/variation-invoices',
    { preHandler: [...companyAccess, requirePermission('accounting', 'create')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const invoice = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createVariationInvoiceInTx(tx, company, request.auth!.user, fresh!, request.body);
        });
        return reply.code(201).send(invoice);
      } catch (error) {
        if (error instanceof VariationError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.get(
    '/c/:companyId/projects/:projectId/period-billing/preview',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const preview = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return loadProjectPeriodPreviewInTx(
            tx,
            company.role,
            request.auth!.user,
            fresh!,
            request.query,
          );
        });
        return reply.send(preview);
      } catch (error) {
        if (error instanceof PeriodBillingError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/projects/:projectId/period-billing/invoices',
    { preHandler: [...companyAccess, requirePermission('accounting', 'create')] },
    async (request, reply) => {
      const project = await loadProject(request, reply);
      if (!project) return reply;
      const company = request.company!;
      try {
        const invoice = await withCompany(db, company.id, async (tx) => {
          const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
          return createProjectPeriodInvoiceInTx(
            tx,
            company,
            company.role,
            request.auth!.user,
            fresh!,
            request.body,
          );
        });
        return reply.code(201).send(invoice);
      } catch (error) {
        if (error instanceof PeriodBillingError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

  app.get('/c/:companyId/projects/:projectId/history', allowed('view'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;
    return withCompany(db, request.company!.id, (tx) => listAudit(tx, 'project', project.id));
  });

  app.get('/c/:companyId/people', allowed('edit'), async (request) =>
    withCompany(db, request.company!.id, (tx) => companyPeople(tx, request.company!.id)),
  );

  app.put('/c/:companyId/projects/:projectId/members', allowed('admin'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;
    const body = memberBody.safeParse(request.body);
    if (!body.success) {
      return reply
        .code(400)
        .send({ code: 'VALIDATION_FAILED', message: 'Choose a person.' } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const added = await withCompany(db, companyId, async (tx) => {
      const people = await companyPeople(tx, companyId);
      const person = people.find((candidate) => candidate.userId === body.data.userId);
      if (!person) return false;
      const inserted = await tx
        .insert(projectMembers)
        .values({ projectId: project.id, userId: person.userId, companyId })
        .onConflictDoNothing()
        .returning();
      if (inserted.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: project.id,
          action: 'assign',
          actor: request.auth!.user,
          summary: `Added ${person.displayName} to the project team.`,
        });
      }
      return true;
    });
    if (!added) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Only people with access to this company can join its projects.',
      } satisfies ApiErrorBody);
    }
    return loadProject(request, reply);
  });

  app.delete(
    '/c/:companyId/projects/:projectId/members/:userId',
    allowed('admin'),
    async (request, reply) => {
      const params = memberParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      await withCompany(db, companyId, async (tx) => {
        const removed = await tx
          .delete(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, params.data.projectId),
              eq(projectMembers.userId, params.data.userId),
            ),
          )
          .returning();
        if (removed.length === 0) return;

        await tx
          .update(projects)
          .set({ managerUserId: null, updatedAt: new Date() })
          .where(
            and(
              eq(projects.id, params.data.projectId),
              eq(projects.managerUserId, params.data.userId),
            ),
          );
        await tx
          .update(dimensionValues)
          .set({ managerUserId: null, updatedAt: new Date() })
          .where(
            and(
              eq(dimensionValues.projectId, params.data.projectId),
              eq(dimensionValues.managerUserId, params.data.userId),
            ),
          );

        const [person] = await tx
          .select({ displayName: users.displayName })
          .from(users)
          .where(eq(users.id, params.data.userId));
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: params.data.projectId,
          action: 'unassign',
          actor: request.auth!.user,
          summary: `Removed ${person?.displayName ?? 'a user'} from the project team.`,
        });
      });
      return reply.code(204).send();
    },
  );
}
