import type { ProjectRateSchedule, ProjectWorkEntry } from './agreed-rate';
import type { LabourAttendance } from './labour';
import type { EquipmentHire } from './equipment';
import type { MaterialMovement } from './material';
import type { ProjectMilestone } from './milestone';
import type { ProjectOverheadAllocation } from './project-profitability';
import type { ProjectVariation } from './variation';
import type { IsoDate } from './financial-year';
import { lastDayOfMonth } from './financial-year';
import { formatPaise } from './money';
import type { CompanyRole } from './users';

export const PROJECT_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'closed', label: 'Closed' },
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]['value'];

export const isProjectStatus = (value: unknown): value is ProjectStatus =>
  PROJECT_STATUSES.some((option) => option.value === value);

export const projectStatusLabel = (status: ProjectStatus): string =>
  PROJECT_STATUSES.find((option) => option.value === status)?.label ?? status;

export const PROJECT_COST_CATEGORIES = [
  { value: 'labour', label: 'Labour' },
  { value: 'subcontractor', label: 'Subcontractor' },
  { value: 'material', label: 'Material' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'travel', label: 'Travel' },
  { value: 'other', label: 'Other' },
] as const;

export type ProjectCostCategory = (typeof PROJECT_COST_CATEGORIES)[number]['value'];

export const isProjectCostCategory = (value: unknown): value is ProjectCostCategory =>
  PROJECT_COST_CATEGORIES.some((option) => option.value === value);

export const projectCostCategoryLabel = (category: ProjectCostCategory): string =>
  PROJECT_COST_CATEGORIES.find((option) => option.value === category)?.label ?? category;

export type ProjectCategoryBudgets = Record<ProjectCostCategory, number>;

export const EMPTY_PROJECT_BUDGETS: ProjectCategoryBudgets = {
  labour: 0,
  subcontractor: 0,
  material: 0,
  equipment: 0,
  travel: 0,
  other: 0,
};

export const MAX_PROJECT_PAISE = 10_000_000_000_000;

export const PROJECT_BILLING_MARKUP_TYPES = [
  { value: 'none', label: 'None' },
  { value: 'percent', label: 'Percentage (%)' },
  { value: 'fixed', label: 'Fixed amount (INR)' },
] as const;

export type ProjectBillingMarkupType = (typeof PROJECT_BILLING_MARKUP_TYPES)[number]['value'];

/** Highest percentage markup allowed on a project contract, in basis points (1,000%). */
export const MAX_BILLING_MARKUP_RATE_BP = 100_000;

export const isProjectBillingMarkupType = (value: unknown): value is ProjectBillingMarkupType =>
  PROJECT_BILLING_MARKUP_TYPES.some((option) => option.value === value);

export const projectBillingMarkupTypeLabel = (type: ProjectBillingMarkupType): string =>
  PROJECT_BILLING_MARKUP_TYPES.find((option) => option.value === type)?.label ?? type;

/** "10%", "12.5%". */
export const formatBillingMarkupRate = (rateBp: number): string => `${rateBp / 100}%`;

/** Parses "10" or "2.5" percent into basis points; blank is 0, invalid is NaN. */
export function parseBillingMarkupRate(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

export function formatProjectBillingMarkup(project: {
  billingMarkupType?: ProjectBillingMarkupType | null;
  billingMarkupRateBp?: number | null;
  billingMarkupFixedPaise?: number | null;
}): string {
  const type = project.billingMarkupType ?? 'none';
  if (type === 'percent') {
    return `Cost-plus ${formatBillingMarkupRate(project.billingMarkupRateBp ?? 0)} markup`;
  }
  if (type === 'fixed') {
    return `Cost-plus ${formatPaise(project.billingMarkupFixedPaise ?? 0)} fixed markup`;
  }
  return 'None';
}

export function normalizeProjectBudgets(
  input?: Partial<Record<ProjectCostCategory, number | null | undefined>> | null,
): ProjectCategoryBudgets {
  return {
    labour: input?.labour ?? 0,
    subcontractor: input?.subcontractor ?? 0,
    material: input?.material ?? 0,
    equipment: input?.equipment ?? 0,
    travel: input?.travel ?? 0,
    other: input?.other ?? 0,
  };
}

export function totalProjectBudgetPaise(
  budgets: Partial<Record<ProjectCostCategory, number>> | null | undefined,
): number {
  if (!budgets) return 0;
  return PROJECT_COST_CATEGORIES.reduce((sum, { value }) => {
    const amount = budgets[value] ?? 0;
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
}

export interface ProjectSiteInput {
  code: string;
  name: string;
  location?: string;
  managerUserId?: string | null;
  status?: ProjectStatus;
}

export interface NormalizedProjectSiteInput {
  code: string;
  name: string;
  location: string;
  managerUserId: string | null;
  status: ProjectStatus;
}

export interface ProjectSite {
  id: string;
  projectId: string;
  code: string;
  name: string;
  location: string;
  managerUserId: string | null;
  managerName: string | null;
  status: ProjectStatus;
  active: boolean;
  createdAt: string;
}

export interface ProjectInput {
  code: string;
  name: string;
  clientId?: string | null;
  location?: string;
  managerUserId?: string | null;
  contractValuePaise?: number;
  billingMarkupType?: ProjectBillingMarkupType;
  billingMarkupRateBp?: number;
  billingMarkupFixedPaise?: number;
  startDate?: IsoDate | null;
  endDate?: IsoDate | null;
  status?: ProjectStatus;
  notes?: string;
  budgets?: Partial<Record<ProjectCostCategory, number>>;
  sites?: ProjectSiteInput[];
}

export interface NormalizedProjectInput {
  code: string;
  name: string;
  clientId: string | null;
  location: string;
  managerUserId: string | null;
  contractValuePaise: number;
  billingMarkupType: ProjectBillingMarkupType;
  billingMarkupRateBp: number;
  billingMarkupFixedPaise: number;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  status: ProjectStatus;
  notes: string;
  budgets: ProjectCategoryBudgets;
  sites: NormalizedProjectSiteInput[];
}

export interface Project {
  id: string;
  companyId: string;
  code: string;
  name: string;
  status: ProjectStatus;
  clientId: string | null;
  clientName: string | null;
  location: string;
  managerUserId: string | null;
  managerName: string | null;
  contractValuePaise: number;
  billingMarkupType?: ProjectBillingMarkupType;
  billingMarkupRateBp?: number;
  billingMarkupFixedPaise?: number;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  notes: string;
  budgets: ProjectCategoryBudgets;
  totalBudgetPaise: number;
  siteCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectMember {
  userId: string;
  displayName: string;
  email: string;
  role: CompanyRole;
}

export interface ProjectDetail extends Project {
  members: ProjectMember[];
  sites: ProjectSite[];
  /** Daily labour attendance recorded against the project's sites. */
  attendance: LabourAttendance[];
  /** Material receipts (GRN) and issues at the project's sites (F5.06). */
  materialMovements?: MaterialMovement[];
  /** Equipment hires at the project's sites (F5.07). */
  equipmentHires?: EquipmentHire[];
  /** Allocated overheads on this project (F5.09). */
  overheads?: ProjectOverheadAllocation[];
  /** Agreed-rate billing schedules for this contract (F5.12). */
  rateSchedules?: ProjectRateSchedule[];
  /** Agreed-rate work entries recorded against schedules (F5.12). */
  workEntries?: ProjectWorkEntry[];
  /** Contract billing milestones and progress claims (F5.13). */
  milestones?: ProjectMilestone[];
  /** Variations and change orders adjusting contract value (F5.15). */
  variations?: ProjectVariation[];
}

export const projectLabel = (project: Pick<Project, 'code' | 'name'>): string =>
  `${project.code} · ${project.name}`;

export const projectOptionLabel = (project: Pick<Project, 'code' | 'name' | 'status'>): string =>
  project.status === 'closed'
    ? `${project.code} · ${project.name} (Closed)`
    : `${project.code} · ${project.name}`;

export const closedProjectMessage = (project: Pick<Project, 'code' | 'name'>): string =>
  `Project ${projectLabel(project)} is closed and cannot accept new costs.`;

export const closedSiteMessage = (
  site: { code: string; name: string },
  project?: Pick<Project, 'code' | 'name'> | null,
): string =>
  project
    ? `Site ${site.code} · ${site.name} belongs to closed project ${projectLabel(project)} and cannot accept new costs.`
    : `Site ${site.code} · ${site.name} is closed and cannot accept new costs.`;

export interface CostProjectRef {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
}

export interface CostSiteRef {
  id: string;
  code: string;
  name: string;
  active: boolean;
  status?: ProjectStatus;
  projectId?: string | null;
}

export interface ClosedCostBlock {
  target: 'project' | 'site';
  id: string;
  projectId: string | null;
  message: string;
}

/**
 * Checks whether any referenced project or site blocks recording, submitting or posting a new cost.
 * Returns the first blocking closed project or closed/parent-closed site, or `null` when allowed.
 */
export function checkClosedProjectOrSiteForCost(options: {
  projectIds: readonly (string | null | undefined)[];
  siteIds: readonly (string | null | undefined)[];
  projectsById: ReadonlyMap<string, CostProjectRef>;
  sitesById: ReadonlyMap<string, CostSiteRef>;
}): ClosedCostBlock | null {
  const { projectIds, siteIds, projectsById, sitesById } = options;

  for (const rawId of projectIds) {
    if (!rawId) continue;
    const project = projectsById.get(rawId);
    if (project && project.status === 'closed') {
      return {
        target: 'project',
        id: project.id,
        projectId: project.id,
        message: closedProjectMessage(project),
      };
    }
  }

  for (const rawId of siteIds) {
    if (!rawId) continue;
    const site = sitesById.get(rawId);
    if (!site) continue;
    const parentProject = site.projectId ? (projectsById.get(site.projectId) ?? null) : null;
    if (parentProject && parentProject.status === 'closed') {
      return {
        target: 'site',
        id: site.id,
        projectId: parentProject.id,
        message: closedSiteMessage(site, parentProject),
      };
    }
    if (site.status === 'closed' || !site.active) {
      return {
        target: 'site',
        id: site.id,
        projectId: site.projectId ?? null,
        message: closedSiteMessage(site, parentProject),
      };
    }
  }

  return null;
}

/** Returns an error message when a project-linked site is paired with a different project. */
export function checkSiteProjectMatch(
  projectId: string | null | undefined,
  site: CostSiteRef | null | undefined,
): string | null {
  if (!projectId || !site?.projectId) return null;
  if (site.projectId !== projectId) {
    return `Site ${site.code} · ${site.name} belongs to another project.`;
  }
  return null;
}

function isValidCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= lastDayOfMonth(year, month);
}

const cleanNullableId = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

const cleanNullableDate = (value: string | null | undefined): IsoDate | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export function normalizeProjectSiteInput(input: ProjectSiteInput): NormalizedProjectSiteInput {
  return {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    location: (input.location ?? '').trim(),
    managerUserId: cleanNullableId(input.managerUserId),
    status: (input.status ?? 'active') as ProjectStatus,
  };
}

export function validateProjectSite(input: ProjectSiteInput): Record<string, string> {
  const normalized = normalizeProjectSiteInput(input);
  const errors: Record<string, string> = {};
  if (!normalized.code) errors.code = 'Enter a short site code.';
  else if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(normalized.code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  }
  if (!normalized.name) errors.name = 'Enter the site name.';
  else if (normalized.name.length > 120) errors.name = 'Use at most 120 characters.';
  if (normalized.location.length > 200) errors.location = 'Use at most 200 characters.';
  if (!isProjectStatus(normalized.status)) errors.status = 'Choose a valid site status.';
  return errors;
}

export function normalizeProjectInput(input: ProjectInput): NormalizedProjectInput {
  const rawMarkupType = input.billingMarkupType ?? 'none';
  const billingMarkupType = (
    isProjectBillingMarkupType(rawMarkupType) ? rawMarkupType : 'none'
  ) as ProjectBillingMarkupType;
  return {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    clientId: cleanNullableId(input.clientId),
    location: (input.location ?? '').trim(),
    managerUserId: cleanNullableId(input.managerUserId),
    contractValuePaise: input.contractValuePaise ?? 0,
    billingMarkupType,
    billingMarkupRateBp: billingMarkupType === 'percent' ? (input.billingMarkupRateBp ?? 0) : 0,
    billingMarkupFixedPaise:
      billingMarkupType === 'fixed' ? (input.billingMarkupFixedPaise ?? 0) : 0,
    startDate: cleanNullableDate(input.startDate),
    endDate: cleanNullableDate(input.endDate),
    status: (input.status ?? 'active') as ProjectStatus,
    notes: (input.notes ?? '').trim(),
    budgets: normalizeProjectBudgets(input.budgets),
    sites: (input.sites ?? []).map(normalizeProjectSiteInput),
  };
}

export function validateProject(input: ProjectInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const location = (input.location ?? '').trim();
  const notes = (input.notes ?? '').trim();
  const status = input.status ?? 'active';
  const contractValuePaise = input.contractValuePaise ?? 0;
  const billingMarkupType = input.billingMarkupType ?? 'none';
  const startDate = cleanNullableDate(input.startDate);
  const endDate = cleanNullableDate(input.endDate);

  if (!code) errors.code = 'Enter a short project code.';
  else if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  }
  if (!name) errors.name = 'Enter the project name.';
  else if (name.length > 200) errors.name = 'Use at most 200 characters.';
  if (location.length > 200) errors.location = 'Use at most 200 characters.';
  if (notes.length > 1000) errors.notes = 'Use at most 1,000 characters.';
  if (!isProjectStatus(status)) errors.status = 'Choose a valid project status.';

  if (
    !Number.isSafeInteger(contractValuePaise) ||
    contractValuePaise < 0 ||
    contractValuePaise > MAX_PROJECT_PAISE
  ) {
    errors.contractValuePaise = 'Enter a valid contract value.';
  }

  if (!isProjectBillingMarkupType(billingMarkupType)) {
    errors.billingMarkupType = 'Choose a valid cost-plus billing markup type.';
  } else if (billingMarkupType === 'percent') {
    const rateBp = input.billingMarkupRateBp ?? 0;
    if (!Number.isSafeInteger(rateBp) || rateBp <= 0 || rateBp > MAX_BILLING_MARKUP_RATE_BP) {
      errors.billingMarkupRateBp = 'Enter a markup percentage greater than 0% (up to 1,000%).';
    }
  } else if (billingMarkupType === 'fixed') {
    const fixedPaise = input.billingMarkupFixedPaise ?? 0;
    if (!Number.isSafeInteger(fixedPaise) || fixedPaise <= 0 || fixedPaise > MAX_PROJECT_PAISE) {
      errors.billingMarkupFixedPaise = 'Enter a fixed markup amount greater than zero.';
    }
  }

  const startValid = startDate === null || isValidCalendarIsoDate(startDate);
  const endValid = endDate === null || isValidCalendarIsoDate(endDate);
  if (!startValid) errors.startDate = 'Enter a valid start date.';
  if (!endValid) errors.endDate = 'Enter a valid end date.';
  if (startDate && endDate && startValid && endValid && endDate < startDate) {
    errors.endDate = 'End date must be on or after the start date.';
  }

  if (input.budgets) {
    for (const [rawKey, amount] of Object.entries(input.budgets)) {
      if (!isProjectCostCategory(rawKey)) {
        errors.budgets = 'Unknown cost category in project budget.';
        continue;
      }
      if (
        amount !== undefined &&
        (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_PROJECT_PAISE)
      ) {
        errors[`budgets.${rawKey}`] =
          `Enter a valid ${projectCostCategoryLabel(rawKey).toLowerCase()} budget.`;
        errors.budgets ??= 'Enter valid budget amounts.';
      }
    }
  }

  if (input.sites && input.sites.length > 0) {
    if (input.sites.length > 100) {
      errors.sites = 'Add at most 100 sites at a time.';
    }
    const seenCodes = new Set<string>();
    input.sites.forEach((site, index) => {
      const siteErrors = validateProjectSite(site);
      for (const [field, msg] of Object.entries(siteErrors)) {
        errors[`sites.${index}.${field}`] = msg;
      }
      const normCode = site.code.trim().toUpperCase();
      if (normCode && !siteErrors.code) {
        if (seenCodes.has(normCode)) {
          errors[`sites.${index}.code`] = `Duplicate site code ${normCode}.`;
        } else {
          seenCodes.add(normCode);
        }
      }
    });
  }

  return errors;
}

export const PROJECT_AUDIT_FIELDS = {
  code: 'Project code',
  name: 'Project name',
  status: 'Status',
  clientName: 'Client',
  location: 'Location',
  managerName: 'Project manager',
  contractValue: 'Contract value',
  billingMarkup: 'Billing markup',
  startDate: 'Start date',
  endDate: 'End date',
  notes: 'Notes',
  totalBudget: 'Total budget',
  budgetLabour: 'Labour budget',
  budgetSubcontractor: 'Subcontractor budget',
  budgetMaterial: 'Material budget',
  budgetEquipment: 'Equipment budget',
  budgetTravel: 'Travel budget',
  budgetOther: 'Other budget',
} as const;

export function toProjectAuditView(
  project: Pick<
    Project,
    | 'code'
    | 'name'
    | 'status'
    | 'clientName'
    | 'location'
    | 'managerName'
    | 'contractValuePaise'
    | 'billingMarkupType'
    | 'billingMarkupRateBp'
    | 'billingMarkupFixedPaise'
    | 'startDate'
    | 'endDate'
    | 'notes'
    | 'budgets'
  > & { totalBudgetPaise?: number },
): Record<keyof typeof PROJECT_AUDIT_FIELDS, string | null> {
  const totalBudget = project.totalBudgetPaise ?? totalProjectBudgetPaise(project.budgets);
  const billingMarkup =
    project.billingMarkupType === 'percent'
      ? `Percentage (${formatBillingMarkupRate(project.billingMarkupRateBp ?? 0)})`
      : project.billingMarkupType === 'fixed'
        ? `Fixed (${formatPaise(project.billingMarkupFixedPaise ?? 0)})`
        : null;
  return {
    code: project.code,
    name: project.name,
    status: projectStatusLabel(project.status),
    clientName: project.clientName,
    location: project.location || null,
    managerName: project.managerName,
    contractValue: project.contractValuePaise > 0 ? formatPaise(project.contractValuePaise) : null,
    billingMarkup,
    startDate: project.startDate,
    endDate: project.endDate,
    notes: project.notes || null,
    totalBudget: totalBudget > 0 ? formatPaise(totalBudget) : null,
    budgetLabour: project.budgets.labour > 0 ? formatPaise(project.budgets.labour) : null,
    budgetSubcontractor:
      project.budgets.subcontractor > 0 ? formatPaise(project.budgets.subcontractor) : null,
    budgetMaterial: project.budgets.material > 0 ? formatPaise(project.budgets.material) : null,
    budgetEquipment: project.budgets.equipment > 0 ? formatPaise(project.budgets.equipment) : null,
    budgetTravel: project.budgets.travel > 0 ? formatPaise(project.budgets.travel) : null,
    budgetOther: project.budgets.other > 0 ? formatPaise(project.budgets.other) : null,
  };
}
