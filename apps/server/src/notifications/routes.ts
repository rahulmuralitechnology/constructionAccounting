import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  projectBudgets,
  projects,
  projectVariations,
  userAlertPreferences,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  buildAlertDigest,
  buildEmailAlertDigest,
  can,
  evaluateBudgetOverrunAlerts,
  evaluateLowPettyCashAlerts,
  evaluateOverduePayableAlerts,
  evaluateOverdueReceivableAlerts,
  evaluatePendingApprovalAlerts,
  isAlertType,
  isProjectScoped,
  mergeAlertPreferenceUpdates,
  normalizeProjectBudgets,
  normalizeUserAlertPreferences,
  partyLabel,
  todayInIndia,
  validateAlertPreferenceUpdate,
  type AlertItem,
  type AlertType,
  type BudgetOverrunProjectInput,
  type CompanySummary,
  type EmailDigestResult,
  type IsoDate,
  type NotificationsResponse,
  type OverduePayableAlertInput,
  type OverdueReceivableAlertInput,
  type PendingVariationAlertInput,
  type ProjectCostCategory,
  type UpdateAlertPreferenceInput,
  type UserAlertPreference,
  type VariationStatus,
} from '@ledgerworks/domain';
import { listPendingEditRequestsInTx } from '../approvals/edit-request-store';
import { pendingRequests } from '../approvals/engine';
import {
  accessibleCompanies,
  mapWithConcurrency,
  withCompany,
  type Transaction,
} from '../companies/context';
import type { Mailer } from '../mailer';
import { listPettyCashFundsInTx } from '../petty-cash/routes';
import { loadProjectCategoryEntriesByProjectInTx } from '../projects/cost-totals';
import { assignedProjectSet } from '../projects/routes';
import type { Database } from '../services';

export interface NotificationRouteOptions {
  db: Database;
  mailer: Mailer;
  publicUrl: string;
  requireSession: preHandlerHookHandler;
}

const uuidSchema = z.uuid();

const companyFilterQuerySchema = z.object({
  companyId: z.string().max(100).optional(),
  companyIds: z.union([z.string().max(10_000), z.array(z.string().max(100))]).optional(),
});

const notificationsListQuerySchema = companyFilterQuerySchema.extend({
  preview: z.coerce.number().int().min(1).max(200).optional(),
});

const preferenceUpdateItemSchema = z.object({
  alertType: z.string().max(60),
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  lowPettyCashPercent: z.number().optional(),
});

const updatePreferencesBodySchema = z.union([
  z.object({
    preferences: z.array(preferenceUpdateItemSchema).min(1).max(20),
    companyId: z.string().max(100).optional(),
    companyIds: z.union([z.string().max(10_000), z.array(z.string().max(100))]).optional(),
  }),
  preferenceUpdateItemSchema.extend({
    companyId: z.string().max(100).optional(),
    companyIds: z.union([z.string().max(10_000), z.array(z.string().max(100))]).optional(),
  }),
]);

const digestBodySchema = z
  .object({
    companyId: z.string().max(100).optional(),
    companyIds: z.union([z.string().max(10_000), z.array(z.string().max(100))]).optional(),
  })
  .optional();

interface OverdueReceivableSqlRow {
  id: string;
  invoiceNumber: string;
  partyCode: string;
  partyName: string;
  dueDate: IsoDate;
  projectId: string | null;
  totalPaise: number | string;
  retentionPaise: number | string;
  receivedPaise: number | string;
  creditNotePaise: number | string;
  retentionReleasedPaise: number | string;
  nettedPaise: number | string;
}

interface OverduePayableSqlRow {
  id: string;
  partyCode: string;
  partyName: string;
  supplierInvoiceNumber: string;
  dueDate: IsoDate;
  totalPaise: number | string;
  tdsPaise: number | string;
  deductionsPaise: number | string;
  retentionReleasedPaise: number | string;
  paidPaise: number | string;
  debitNotePaise: number | string;
  nettedPaise: number | string;
}

/**
 * Loads overdue posted client invoices using CTE hash-aggregates instead of
 * correlated scalar subqueries per row.
 */
async function loadOverdueReceivablesInTx(
  tx: Transaction,
  asAtDate: IsoDate,
  limit: number,
): Promise<OverdueReceivableAlertInput[]> {
  const result = await tx.execute(sql`
    with
      ra as (
        select invoice_id, coalesce(sum(amount_paise), 0)::bigint as received_paise
        from receipt_allocations
        group by invoice_id
      ),
      cn as (
        select invoice_id, coalesce(sum(total_paise), 0)::bigint as credit_note_paise
        from credit_notes
        group by invoice_id
      ),
      rr as (
        select invoice_id, coalesce(sum(amount_paise), 0)::bigint as retention_released_paise
        from retention_releases
        group by invoice_id
      ),
      pn as (
        select invoice_id, coalesce(sum(amount_paise), 0)::bigint as netted_paise
        from party_nettings
        where status = 'posted' and invoice_id is not null
        group by invoice_id
      )
    select
      i.id::text as id,
      i.invoice_number as "invoiceNumber",
      p.code as "partyCode",
      p.name as "partyName",
      to_char(i.due_date, 'YYYY-MM-DD') as "dueDate",
      i.project_id::text as "projectId",
      i.total_paise as "totalPaise",
      i.retention_paise as "retentionPaise",
      coalesce(ra.received_paise, 0) as "receivedPaise",
      coalesce(cn.credit_note_paise, 0) as "creditNotePaise",
      coalesce(rr.retention_released_paise, 0) as "retentionReleasedPaise",
      coalesce(pn.netted_paise, 0) as "nettedPaise"
    from invoices i
    inner join parties p on p.id = i.party_id
    left join ra on ra.invoice_id = i.id
    left join cn on cn.invoice_id = i.id
    left join rr on rr.invoice_id = i.id
    left join pn on pn.invoice_id = i.id
    where i.status = 'posted'
      and i.due_date < ${asAtDate}::date
      and (
        i.total_paise
        - greatest(0, i.retention_paise - coalesce(rr.retention_released_paise, 0))
        - coalesce(cn.credit_note_paise, 0)
        - coalesce(ra.received_paise, 0)
        - coalesce(pn.netted_paise, 0)
      ) > 0
    order by i.due_date asc, i.invoice_number asc
    limit ${limit}
  `);
  return ((result.rows ?? []) as unknown as OverdueReceivableSqlRow[]).map((row) => ({
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    dueDate: row.dueDate,
    projectId: row.projectId,
    status: 'posted',
    totalPaise: Number(row.totalPaise),
    retentionPaise: Number(row.retentionPaise),
    receivedPaise: Number(row.receivedPaise),
    creditNotePaise: Number(row.creditNotePaise),
    retentionReleasedPaise: Number(row.retentionReleasedPaise),
    nettedPaise: Number(row.nettedPaise),
  }));
}

/**
 * Loads overdue posted supplier bills using CTE hash-aggregates instead of
 * correlated scalar subqueries per row.
 */
async function loadOverduePayablesInTx(
  tx: Transaction,
  asAtDate: IsoDate,
  limit: number,
): Promise<OverduePayableAlertInput[]> {
  const result = await tx.execute(sql`
    with
      paid as (
        select bill_id, coalesce(sum(amount_paise), 0)::bigint as paid_paise
        from payment_allocations
        group by bill_id
      ),
      debited as (
        select bill_id, coalesce(sum(total_paise), 0)::bigint as debit_note_paise
        from debit_notes
        group by bill_id
      ),
      released as (
        select bill_id, coalesce(sum(amount_paise), 0)::bigint as retention_released_paise
        from payable_retention_releases
        group by bill_id
      ),
      netted as (
        select bill_id, coalesce(sum(amount_paise), 0)::bigint as netted_paise
        from party_nettings
        where status = 'posted' and bill_id is not null
        group by bill_id
      )
    select
      b.id::text as id,
      p.code as "partyCode",
      p.name as "partyName",
      b.supplier_invoice_number as "supplierInvoiceNumber",
      to_char(b.due_date, 'YYYY-MM-DD') as "dueDate",
      b.total_paise as "totalPaise",
      b.tds_paise as "tdsPaise",
      b.deductions_paise as "deductionsPaise",
      coalesce(rel.retention_released_paise, 0) as "retentionReleasedPaise",
      coalesce(pd.paid_paise, 0) as "paidPaise",
      coalesce(db.debit_note_paise, 0) as "debitNotePaise",
      coalesce(nt.netted_paise, 0) as "nettedPaise"
    from bills b
    inner join parties p on p.id = b.party_id
    left join paid pd on pd.bill_id = b.id
    left join debited db on db.bill_id = b.id
    left join released rel on rel.bill_id = b.id
    left join netted nt on nt.bill_id = b.id
    where b.status = 'posted'
      and b.due_date < ${asAtDate}::date
      and (
        b.total_paise
        - b.tds_paise
        - b.deductions_paise
        + coalesce(rel.retention_released_paise, 0)
        - coalesce(db.debit_note_paise, 0)
        - coalesce(pd.paid_paise, 0)
        - coalesce(nt.netted_paise, 0)
      ) > 0
    order by b.due_date asc, b.supplier_invoice_number asc
    limit ${limit}
  `);
  return ((result.rows ?? []) as unknown as OverduePayableSqlRow[]).map((row) => ({
    id: row.id,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    supplierInvoiceNumber: row.supplierInvoiceNumber,
    dueDate: row.dueDate,
    status: 'posted',
    totalPaise: Number(row.totalPaise),
    tdsPaise: Number(row.tdsPaise),
    deductionsPaise: Number(row.deductionsPaise),
    retentionReleasedPaise: Number(row.retentionReleasedPaise),
    paidPaise: Number(row.paidPaise),
    debitNotePaise: Number(row.debitNotePaise),
    nettedPaise: Number(row.nettedPaise),
  }));
}

function parseRequestedCompanyIds(input: {
  companyId?: string;
  companyIds?: string | string[];
}): { kind: 'all' } | { kind: 'selected'; ids: string[] } | null {
  const raw: string[] = [];
  if (input.companyId !== undefined) {
    raw.push(input.companyId);
  }
  if (input.companyIds !== undefined) {
    const items = Array.isArray(input.companyIds) ? input.companyIds : [input.companyIds];
    raw.push(...items);
  }
  if (raw.length === 0) return { kind: 'all' };

  const ids = raw
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (ids.length === 0) return { kind: 'all' };
  for (const id of ids) {
    if (!uuidSchema.safeParse(id).success) return null;
  }
  return { kind: 'selected', ids: [...new Set(ids)] };
}

/** Loads all alert preferences for `userId`, filling any unconfigured alert types with defaults. */
export async function loadUserAlertPreferences(
  db: Database,
  userId: string,
): Promise<UserAlertPreference[]> {
  const rows = await db
    .select()
    .from(userAlertPreferences)
    .where(eq(userAlertPreferences.userId, userId));

  return normalizeUserAlertPreferences(
    rows.map((row) => ({
      alertType: row.alertType,
      inAppEnabled: row.inAppEnabled,
      emailEnabled: row.emailEnabled,
      lowPettyCashPercent: row.lowPettyCashPercent,
      updatedAt: row.updatedAt.toISOString(),
    })),
  );
}

async function evaluateCompanyAlertsInTx(
  tx: Transaction,
  options: {
    company: CompanySummary;
    userId: string;
    asAtDate: IsoDate;
    lowPettyCashPercent: number;
  },
): Promise<AlertItem[]> {
  const { company, userId, asAtDate, lowPettyCashPercent } = options;
  const companyCtx = {
    id: company.id,
    code: company.code,
    legalName: company.legalName,
    role: company.role,
  };

  const canViewAccounting = can(company.role, 'accounting', 'view');
  const canViewProjects = can(company.role, 'projects', 'view');
  const canApproveAccounting = can(company.role, 'accounting', 'approve');
  const canApproveProjects = can(company.role, 'projects', 'approve');
  const scoped = isProjectScoped(company.role);

  const overdueLimit = scoped ? 1000 : 200;
  const [
    assignedProjectIds,
    invoiceInputs,
    overdueBills,
    pendingApprovalRows,
    pendingEditRequestRows,
    pendingVariationRows,
    activeFunds,
    activeBudgetedProjectRows,
  ] = await Promise.all([
    scoped ? assignedProjectSet(tx, userId) : Promise.resolve(null),
    canViewAccounting ? loadOverdueReceivablesInTx(tx, asAtDate, overdueLimit) : Promise.resolve([]),
    canViewAccounting ? loadOverduePayablesInTx(tx, asAtDate, overdueLimit) : Promise.resolve([]),
    canApproveAccounting ? pendingRequests(tx) : Promise.resolve([]),
    canApproveAccounting ? listPendingEditRequestsInTx(tx) : Promise.resolve([]),
    canApproveProjects
      ? tx
        .select({
          id: projectVariations.id,
          projectId: projectVariations.projectId,
          projectCode: projects.code,
          projectName: projects.name,
          variationNumber: projectVariations.variationNumber,
          variationDate: projectVariations.variationDate,
          title: projectVariations.title,
          amountPaise: projectVariations.amountPaise,
          status: projectVariations.status,
        })
        .from(projectVariations)
        .innerJoin(projects, eq(projects.id, projectVariations.projectId))
        .where(eq(projectVariations.status, 'pending'))
      : Promise.resolve([]),
    canViewAccounting ? listPettyCashFundsInTx(tx, { activeOnly: true }) : Promise.resolve([]),
    canViewProjects
      ? tx
        .select({
          id: projects.id,
          code: projects.code,
          name: projects.name,
          status: projects.status,
        })
        .from(projects)
        .where(
          and(
            eq(projects.status, 'active'),
            sql`exists (select 1 from project_budgets pb where pb.project_id = ${projects.id} and pb.budget_paise > 0)`,
          ),
        )
        .orderBy(asc(projects.code))
      : Promise.resolve([]),
  ]);

  let billInputs = overdueBills;
  if (scoped && overdueBills.length > 0) {
    const overdueBillIds = overdueBills.map((row) => row.id);
    const lineRows = await tx
      .select({ billId: billLines.billId, projectId: billLines.projectId })
      .from(billLines)
      .where(inArray(billLines.billId, overdueBillIds));
    const billLinesByBillId = new Map<string, { projectId: string | null }[]>();
    for (const line of lineRows) {
      const list = billLinesByBillId.get(line.billId) ?? [];
      list.push({ projectId: line.projectId });
      billLinesByBillId.set(line.billId, list);
    }
    billInputs = overdueBills.map((bill) => ({
      ...bill,
      lines: billLinesByBillId.get(bill.id),
    }));
  }

  const variationInputs: PendingVariationAlertInput[] = pendingVariationRows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    projectCode: row.projectCode,
    projectName: row.projectName,
    variationNumber: row.variationNumber,
    variationDate: row.variationDate as IsoDate,
    title: row.title,
    amountPaise: row.amountPaise,
    status: row.status as VariationStatus,
  }));

  const alerts: AlertItem[] = [
    ...evaluateOverdueReceivableAlerts({
      company: companyCtx,
      asAtDate,
      invoices: invoiceInputs,
      assignedProjectIds,
    }),
    ...evaluateOverduePayableAlerts({
      company: companyCtx,
      asAtDate,
      bills: billInputs,
      assignedProjectIds,
    }),
    ...evaluatePendingApprovalAlerts({
      company: companyCtx,
      userId,
      requests: pendingApprovalRows,
      editRequests: pendingEditRequestRows,
      variations: variationInputs,
      assignedProjectIds,
    }),
    ...evaluateLowPettyCashAlerts({
      company: companyCtx,
      funds: activeFunds,
      lowPettyCashPercent,
      assignedProjectIds,
    }),
  ];

  const scopedBudgetedProjects = assignedProjectIds
    ? activeBudgetedProjectRows.filter((project) => assignedProjectIds.has(project.id))
    : activeBudgetedProjectRows;

  if (scopedBudgetedProjects.length > 0) {
    const budgetedProjectIds = scopedBudgetedProjects.map((project) => project.id);
    const [budgetRows, entriesByProject] = await Promise.all([
      tx
        .select({
          projectId: projectBudgets.projectId,
          category: projectBudgets.category,
          budgetPaise: projectBudgets.budgetPaise,
        })
        .from(projectBudgets)
        .where(inArray(projectBudgets.projectId, budgetedProjectIds)),
      loadProjectCategoryEntriesByProjectInTx(tx, budgetedProjectIds),
    ]);

    const budgetsByProject = new Map<string, Partial<Record<ProjectCostCategory, number>>>();
    for (const row of budgetRows) {
      const current = budgetsByProject.get(row.projectId) ?? {};
      current[row.category] = row.budgetPaise;
      budgetsByProject.set(row.projectId, current);
    }

    const budgetInputs: BudgetOverrunProjectInput[] = scopedBudgetedProjects.map((project) => ({
      id: project.id,
      code: project.code,
      name: project.name,
      status: project.status,
      budgets: normalizeProjectBudgets(budgetsByProject.get(project.id)),
      entries: entriesByProject.get(project.id) ?? [],
    }));

    alerts.push(
      ...evaluateBudgetOverrunAlerts({
        company: companyCtx,
        projects: budgetInputs,
        assignedProjectIds,
      }),
    );
  }

  return alerts;
}

async function resolveTargetCompanies(
  db: Database,
  user: AuthUser,
  filter: { kind: 'all' } | { kind: 'selected'; ids: string[] },
): Promise<{ kind: 'ok'; companies: CompanySummary[] } | { kind: 'forbidden' }> {
  const permitted = await accessibleCompanies(db, user);
  const permittedById = new Map(permitted.map((company) => [company.id, company]));
  if (filter.kind === 'selected') {
    for (const id of filter.ids) {
      if (!permittedById.has(id)) {
        return { kind: 'forbidden' };
      }
    }
    return {
      kind: 'ok',
      companies: filter.ids
        .map((id) => permittedById.get(id)!)
        .filter((company) => company.status === 'active'),
    };
  }
  return {
    kind: 'ok',
    companies: permitted.filter((company) => company.status === 'active'),
  };
}

async function loadNotificationsDigest(
  db: Database,
  user: AuthUser,
  targetCompanies: readonly CompanySummary[],
  asAtDate: IsoDate,
): Promise<NotificationsResponse> {
  const preferences = await loadUserAlertPreferences(db, user.id);
  const lowPettyCashPercent =
    preferences.find((pref) => pref.alertType === 'low_petty_cash')?.lowPettyCashPercent ?? 20;

  const perCompanyAlerts = await mapWithConcurrency(targetCompanies, 4, (company) =>
    withCompany(db, company.id, (tx) =>
      evaluateCompanyAlertsInTx(tx, {
        company,
        userId: user.id,
        asAtDate,
        lowPettyCashPercent,
      }),
    ),
  );

  return buildAlertDigest({
    asAtDate,
    alerts: perCompanyAlerts.flat(),
    preferences,
  });
}

export function registerNotificationRoutes(
  app: FastifyInstance,
  options: NotificationRouteOptions,
) {
  const { db, mailer, publicUrl, requireSession } = options;

  app.get('/notifications', { preHandler: requireSession }, async (request, reply) => {
    const parsedQuery = notificationsListQuerySchema.safeParse(request.query);
    const idFilter = parsedQuery.success ? parseRequestedCompanyIds(parsedQuery.data) : null;
    if (!parsedQuery.success || !idFilter) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose valid companies.',
      } satisfies ApiErrorBody);
    }

    const user = request.auth!.user;
    const companyScope = await resolveTargetCompanies(db, user, idFilter);
    if (companyScope.kind === 'forbidden') {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have access to this company.',
      } satisfies ApiErrorBody);
    }

    const digest = await loadNotificationsDigest(db, user, companyScope.companies, todayInIndia());
    const previewLimit = parsedQuery.data.preview;
    return previewLimit !== undefined
      ? { ...digest, alerts: digest.alerts.slice(0, previewLimit) }
      : digest;
  });

  app.put('/notifications/preferences', { preHandler: requireSession }, async (request, reply) => {
    const parsedQuery = companyFilterQuerySchema.safeParse(request.query);
    const parsedBody = updatePreferencesBodySchema.safeParse(request.body);
    if (!parsedQuery.success || !parsedBody.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Provide valid alert preference settings.',
      } satisfies ApiErrorBody);
    }

    const rawUpdates =
      'preferences' in parsedBody.data ? parsedBody.data.preferences : [parsedBody.data];
    const updates: UpdateAlertPreferenceInput[] = [];
    for (const item of rawUpdates) {
      const candidate: UpdateAlertPreferenceInput = {
        alertType: item.alertType as AlertType,
        ...(item.inAppEnabled !== undefined ? { inAppEnabled: item.inAppEnabled } : {}),
        ...(item.emailEnabled !== undefined ? { emailEnabled: item.emailEnabled } : {}),
        ...(item.lowPettyCashPercent !== undefined
          ? { lowPettyCashPercent: item.lowPettyCashPercent }
          : {}),
      };
      const errors = validateAlertPreferenceUpdate(candidate);
      if (Object.keys(errors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: Object.values(errors)[0] ?? 'Check the highlighted alert settings.',
          fieldErrors: errors,
        } satisfies ApiErrorBody);
      }
      updates.push(candidate);
    }

    const idFilter = parseRequestedCompanyIds({
      companyId: parsedBody.data.companyId ?? parsedQuery.data.companyId,
      companyIds: parsedBody.data.companyIds ?? parsedQuery.data.companyIds,
    });
    if (!idFilter) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose valid companies.',
      } satisfies ApiErrorBody);
    }

    const user = request.auth!.user;
    const companyScope = await resolveTargetCompanies(db, user, idFilter);
    if (companyScope.kind === 'forbidden') {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have access to this company.',
      } satisfies ApiErrorBody);
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(userAlertPreferences)
        .where(eq(userAlertPreferences.userId, user.id));

      const currentPrefs = normalizeUserAlertPreferences(
        existingRows.map((row) => ({
          alertType: row.alertType,
          inAppEnabled: row.inAppEnabled,
          emailEnabled: row.emailEnabled,
          lowPettyCashPercent: row.lowPettyCashPercent,
          updatedAt: row.updatedAt.toISOString(),
        })),
      );

      const merged = mergeAlertPreferenceUpdates(currentPrefs, updates, now.toISOString());
      const updatedTypes = new Set(
        updates.map((item) => item.alertType).filter((type) => isAlertType(type)),
      );

      for (const pref of merged) {
        if (!updatedTypes.has(pref.alertType)) continue;
        await tx
          .insert(userAlertPreferences)
          .values({
            id: uuidv7(),
            userId: user.id,
            alertType: pref.alertType,
            inAppEnabled: pref.inAppEnabled,
            emailEnabled: pref.emailEnabled,
            lowPettyCashPercent: pref.lowPettyCashPercent,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [userAlertPreferences.userId, userAlertPreferences.alertType],
            set: {
              inAppEnabled: pref.inAppEnabled,
              emailEnabled: pref.emailEnabled,
              lowPettyCashPercent: pref.lowPettyCashPercent,
              updatedAt: now,
            },
          });
      }
    });

    return loadNotificationsDigest(db, user, companyScope.companies, todayInIndia());
  });

  app.post(
    '/notifications/send-email-digest',
    { preHandler: requireSession },
    async (request, reply) => {
      const parsedQuery = companyFilterQuerySchema.safeParse(request.query);
      const parsedBody = digestBodySchema.safeParse(request.body);
      if (!parsedQuery.success || !parsedBody.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the company filter parameters.',
        } satisfies ApiErrorBody);
      }

      const idFilter = parseRequestedCompanyIds({
        companyId: parsedBody.data?.companyId ?? parsedQuery.data.companyId,
        companyIds: parsedBody.data?.companyIds ?? parsedQuery.data.companyIds,
      });
      if (!idFilter) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose valid companies.',
        } satisfies ApiErrorBody);
      }

      const user = request.auth!.user;
      const companyScope = await resolveTargetCompanies(db, user, idFilter);
      if (companyScope.kind === 'forbidden') {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'You do not have access to this company.',
        } satisfies ApiErrorBody);
      }

      const digestData = await loadNotificationsDigest(
        db,
        user,
        companyScope.companies,
        todayInIndia(),
      );

      const emailDigest = buildEmailAlertDigest({
        user: { email: user.email, displayName: user.displayName },
        alerts: digestData.alerts,
        preferences: digestData.preferences,
        appBaseUrl: publicUrl,
      });

      if (!emailDigest) {
        return {
          sent: false,
          recipient: user.email,
          alertCount: 0,
          subject: null,
          reason: 'No unmuted email alerts to send.',
        } satisfies EmailDigestResult;
      }

      await mailer.send({
        to: emailDigest.to,
        subject: emailDigest.subject,
        text: emailDigest.text,
        html: emailDigest.html,
      });

      return {
        sent: true,
        recipient: emailDigest.to,
        alertCount: emailDigest.alertCount,
        subject: emailDigest.subject,
      } satisfies EmailDigestResult;
    },
  );
}
