import { BILL_STATUS_LABELS, isBillInProjectScope, type BillStatus } from './bill';
import type { DimensionValue } from './dimension';
import type { IsoDate } from './financial-year';
import { INVOICE_STATUS_LABELS, isInvoiceInProjectScope, type InvoiceStatus } from './invoice';
import { partyLabel, partyTypeLabel, type Party, type PartyType } from './party';
import { can, isProjectScoped } from './permissions';
import { projectLabel, projectStatusLabel, type Project, type ProjectStatus } from './project';
import type { CompanyRole } from './users';
import {
  isVoucherDirectlyInProjectScope,
  VOUCHER_STATUS_LABELS,
  voucherTypeLabel,
  type VoucherStatus,
  type VoucherType,
} from './voucher';

export const SEARCH_ENTITY_TYPES = [
  'invoice',
  'bill',
  'party',
  'voucher',
  'employee',
  'project',
  'site',
] as const;

export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];

export const MIN_SEARCH_QUERY_LENGTH = 2;
export const DEFAULT_SEARCH_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 100;

export const SEARCH_ENTITY_LABELS: Record<SearchEntityType, string> = {
  invoice: 'Invoice',
  bill: 'Bill',
  party: 'Contact',
  voucher: 'Voucher',
  employee: 'Employee',
  project: 'Project',
  site: 'Site',
};

export const SEARCH_ENTITY_PLURAL_LABELS: Record<SearchEntityType, string> = {
  invoice: 'Invoices',
  bill: 'Bills',
  party: 'Contacts',
  voucher: 'Vouchers',
  employee: 'Employees',
  project: 'Projects',
  site: 'Sites',
};

export function isSearchEntityType(value: unknown): value is SearchEntityType {
  return (SEARCH_ENTITY_TYPES as readonly string[]).includes(value as string);
}

export interface GlobalSearchResult {
  id: string;
  entityType: SearchEntityType;
  companyId: string;
  companyCode: string;
  companyName: string;
  title: string;
  subtitle: string;
  badgeLabel: string;
  route: string;
  projectId?: string | null;
  date?: IsoDate | null;
  amountPaise?: number | null;
}

export interface GlobalSearchResponse {
  query: string;
  results: GlobalSearchResult[];
  totalCount: number;
}

export interface GlobalSearchCompanyContext {
  id: string;
  code: string;
  legalName: string;
  role: CompanyRole | null;
}

export interface SearchableInvoiceRecord {
  id: string;
  invoiceNumber: string;
  partyName: string;
  narration: string;
  status: InvoiceStatus;
  projectId: string | null;
  invoiceDate: IsoDate;
  totalPaise: number;
}

export interface SearchableBillRecord {
  id: string;
  supplierInvoiceNumber: string;
  partyName: string;
  narration: string;
  status: BillStatus;
  invoiceDate: IsoDate;
  totalPaise: number;
  projectId?: string | null;
  lines: readonly { projectId?: string | null }[];
}

export type SearchablePartyRecord = Pick<
  Party,
  'id' | 'code' | 'name' | 'type' | 'contactName' | 'gstin' | 'pan' | 'phone' | 'email'
>;

export interface SearchableVoucherRecord {
  id: string;
  type: VoucherType;
  status: VoucherStatus;
  number: string | null;
  voucherDate: IsoDate;
  narration: string;
  totalPaise: number;
  lines: readonly { dimensions: { project?: string } }[];
}

export type SearchableProjectRecord = Pick<
  Project,
  'id' | 'code' | 'name' | 'location' | 'status'
> & {
  clientName?: string | null;
  startDate?: IsoDate | null;
  contractValuePaise?: number;
};

export type SearchableSiteRecord = Pick<
  DimensionValue,
  'id' | 'kind' | 'code' | 'name' | 'projectId' | 'location' | 'status'
> & {
  projectCode?: string | null;
  projectName?: string | null;
};

export interface SearchableCompanyRecords {
  company: GlobalSearchCompanyContext;
  assignedProjectIds?: ReadonlySet<string> | null;
  invoices?: readonly SearchableInvoiceRecord[];
  bills?: readonly SearchableBillRecord[];
  parties?: readonly SearchablePartyRecord[];
  vouchers?: readonly SearchableVoucherRecord[];
  projects?: readonly SearchableProjectRecord[];
  sites?: readonly SearchableSiteRecord[];
}

export interface SearchCompanyOptions {
  query: string;
  types?: ReadonlySet<SearchEntityType> | readonly SearchEntityType[] | null;
  limit?: number;
}

/** Splits `"CODE · Name"` party/project labels into searchable parts while keeping the full text. */
export function splitSearchTextParts(value: string | null | undefined): string[] {
  if (!value) return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(' · ')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? [trimmed, ...parts] : [trimmed];
}

/**
 * Scores candidate fields against a search query.
 * - Exact match: 3000 + field priority
 * - Prefix match: 2000 + field priority
 * - Substring match: 1000 + field priority
 * Returns 0 when no field matches.
 */
export function matchSearchQuery(
  query: string,
  fields: readonly (string | null | undefined)[],
): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;

  let best = 0;
  for (let index = 0; index < fields.length; index++) {
    const raw = fields[index];
    if (!raw) continue;
    const value = raw.trim().toLowerCase();
    if (!value) continue;

    const fieldBonus = Math.max(0, 100 - index * 5);
    let score = 0;
    if (value === q) {
      score = 3000 + fieldBonus;
    } else if (value.startsWith(q)) {
      score = 2000 + fieldBonus;
    } else if (value.includes(q)) {
      score = 1000 + fieldBonus;
    }

    if (score > best) best = score;
  }
  return best;
}

export function formatInvoiceSearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  invoice: {
    id: string;
    invoiceNumber: string;
    partyName: string;
    narration: string;
    status: InvoiceStatus;
    projectId: string | null;
    invoiceDate: IsoDate;
    totalPaise: number;
  },
): GlobalSearchResult {
  return {
    id: invoice.id,
    entityType: 'invoice',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: invoice.invoiceNumber,
    subtitle: [invoice.partyName, invoice.narration].filter(Boolean).join(' · '),
    badgeLabel: INVOICE_STATUS_LABELS[invoice.status],
    route: `/c/${company.id}/invoices/${invoice.id}`,
    projectId: invoice.projectId ?? null,
    date: invoice.invoiceDate,
    amountPaise: invoice.totalPaise,
  };
}

export function formatBillSearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  bill: {
    id: string;
    supplierInvoiceNumber: string;
    partyName: string;
    narration: string;
    status: BillStatus;
    projectId?: string | null;
    invoiceDate: IsoDate;
    totalPaise: number;
  },
): GlobalSearchResult {
  return {
    id: bill.id,
    entityType: 'bill',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: bill.supplierInvoiceNumber,
    subtitle: [bill.partyName, bill.narration].filter(Boolean).join(' · '),
    badgeLabel: BILL_STATUS_LABELS[bill.status],
    route: `/c/${company.id}/bills/${bill.id}`,
    projectId: bill.projectId ?? null,
    date: bill.invoiceDate,
    amountPaise: bill.totalPaise,
  };
}

export function formatPartySearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  party: {
    id: string;
    code: string;
    name: string;
    type: PartyType;
    contactName: string;
    gstin: string;
    pan: string;
    phone: string;
    email: string;
  },
): GlobalSearchResult {
  const isEmployee = party.type === 'employee';
  const taxParts = isEmployee
    ? []
    : [party.gstin, party.pan && !party.gstin.includes(party.pan) ? party.pan : ''];
  const subtitleParts = [party.contactName, ...taxParts, party.phone, party.email].filter(Boolean);
  return {
    id: party.id,
    entityType: isEmployee ? 'employee' : 'party',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: partyLabel({ code: party.code, name: party.name }),
    subtitle: subtitleParts.join(' · ') || (isEmployee ? 'Employee' : partyTypeLabel(party.type)),
    badgeLabel: isEmployee ? 'Employee' : partyTypeLabel(party.type),
    route: `/c/${company.id}/parties/${party.id}`,
    projectId: null,
    date: null,
    amountPaise: null,
  };
}

export function formatVoucherSearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  voucher: {
    id: string;
    type: VoucherType;
    status: VoucherStatus;
    number: string | null;
    voucherDate: IsoDate;
    narration: string;
    totalPaise: number;
  },
): GlobalSearchResult {
  const typeLabel = voucherTypeLabel(voucher.type);
  return {
    id: voucher.id,
    entityType: 'voucher',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: voucher.number || 'Draft voucher',
    subtitle: [typeLabel, voucher.narration].filter(Boolean).join(' · '),
    badgeLabel: `${typeLabel} · ${VOUCHER_STATUS_LABELS[voucher.status]}`,
    route: `/c/${company.id}/vouchers/${voucher.id}`,
    projectId: null,
    date: voucher.voucherDate,
    amountPaise: voucher.totalPaise,
  };
}

export function formatProjectSearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  project: {
    id: string;
    code: string;
    name: string;
    location: string;
    status: ProjectStatus;
    clientName?: string | null;
    startDate?: IsoDate | null;
    contractValuePaise?: number | null;
  },
): GlobalSearchResult {
  const contractValue = project.contractValuePaise ?? 0;
  return {
    id: project.id,
    entityType: 'project',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: projectLabel({ code: project.code, name: project.name }),
    subtitle: [project.location, project.clientName].filter(Boolean).join(' · ') || 'Project',
    badgeLabel: projectStatusLabel(project.status),
    route: `/c/${company.id}/projects/${project.id}`,
    projectId: project.id,
    date: project.startDate ?? null,
    amountPaise: contractValue > 0 ? contractValue : null,
  };
}

export function formatSiteSearchResult(
  company: Pick<GlobalSearchCompanyContext, 'id' | 'code' | 'legalName'>,
  site: {
    id: string;
    code: string;
    name: string;
    projectId?: string | null;
    projectCode?: string | null;
    projectName?: string | null;
    location?: string;
    status?: ProjectStatus;
  },
): GlobalSearchResult {
  const projectText = site.projectId
    ? site.projectCode && site.projectName
      ? projectLabel({ code: site.projectCode, name: site.projectName })
      : (site.projectName ?? 'Project site')
    : 'Company-wide site';
  return {
    id: site.id,
    entityType: 'site',
    companyId: company.id,
    companyCode: company.code,
    companyName: company.legalName,
    title: `${site.code} · ${site.name}`,
    subtitle: [projectText, site.location].filter(Boolean).join(' · '),
    badgeLabel: site.status ? projectStatusLabel(site.status) : 'Site',
    route: site.projectId
      ? `/c/${company.id}/projects/${site.projectId}`
      : `/c/${company.id}/dimensions`,
    projectId: site.projectId ?? null,
    date: null,
    amountPaise: null,
  };
}

interface RankedSearchCandidate {
  result: GlobalSearchResult;
  score: number;
}

function singleLineProjectId(lines: readonly { projectId?: string | null }[]): string | null {
  const projectIds = new Set(lines.map((line) => line.projectId).filter((id): id is string => Boolean(id)));
  if (projectIds.size === 1) {
    return [...projectIds][0] ?? null;
  }
  return null;
}

function compareRanked(a: RankedSearchCandidate, b: RankedSearchCandidate): number {
  if (b.score !== a.score) return b.score - a.score;
  const dateA = a.result.date ?? '';
  const dateB = b.result.date ?? '';
  if (dateB !== dateA) return dateB.localeCompare(dateA);
  return (
    a.result.companyCode.localeCompare(b.result.companyCode, 'en-IN', { sensitivity: 'base' }) ||
    a.result.title.localeCompare(b.result.title, 'en-IN', { sensitivity: 'base' }) ||
    a.result.entityType.localeCompare(b.result.entityType) ||
    a.result.id.localeCompare(b.result.id)
  );
}

/**
 * Searches one company's records according to the user's role permissions and project scope.
 */
export function searchCompanyRecords(
  input: SearchableCompanyRecords,
  options: SearchCompanyOptions,
): GlobalSearchResult[] {
  const trimmedQuery = options.query.trim();
  if (trimmedQuery.length < MIN_SEARCH_QUERY_LENGTH) return [];

  const allowedTypes: ReadonlySet<SearchEntityType> | null = options.types
    ? Array.isArray(options.types)
      ? options.types.length > 0
        ? new Set(options.types)
        : null
      : (options.types as ReadonlySet<SearchEntityType>).size > 0
        ? (options.types as ReadonlySet<SearchEntityType>)
        : null
    : null;
  const wants = (type: SearchEntityType) => !allowedTypes || allowedTypes.has(type);

  const { company } = input;
  const canViewAccounting = can(company.role, 'accounting', 'view');
  const canViewProjects = can(company.role, 'projects', 'view');
  const scoped = isProjectScoped(company.role);
  const assigned = scoped ? (input.assignedProjectIds ?? new Set<string>()) : null;

  const ranked: RankedSearchCandidate[] = [];

  if (canViewAccounting && wants('invoice')) {
    for (const inv of input.invoices ?? []) {
      if (scoped && !isInvoiceInProjectScope(inv, assigned!)) continue;
      const score = matchSearchQuery(trimmedQuery, [
        inv.invoiceNumber,
        ...splitSearchTextParts(inv.partyName),
        inv.narration,
      ]);
      if (score > 0) {
        ranked.push({
          result: formatInvoiceSearchResult(company, inv),
          score,
        });
      }
    }
  }

  if (canViewAccounting && wants('bill')) {
    for (const bill of input.bills ?? []) {
      if (scoped && !isBillInProjectScope(bill, assigned!)) continue;
      const score = matchSearchQuery(trimmedQuery, [
        bill.supplierInvoiceNumber,
        ...splitSearchTextParts(bill.partyName),
        bill.narration,
      ]);
      if (score > 0) {
        ranked.push({
          result: formatBillSearchResult(company, {
            ...bill,
            projectId: bill.projectId ?? singleLineProjectId(bill.lines),
          }),
          score,
        });
      }
    }
  }

  if (wants('party') || wants('employee')) {
    for (const party of input.parties ?? []) {
      const isEmployee = party.type === 'employee';
      if (isEmployee) {
        if (!canViewAccounting && !canViewProjects) continue;
        if (!wants('employee')) continue;
        const score = matchSearchQuery(trimmedQuery, [
          party.code,
          party.name,
          party.contactName,
          party.email,
          party.phone,
        ]);
        if (score > 0) {
          ranked.push({
            result: formatPartySearchResult(company, party),
            score,
          });
        }
      } else {
        if (!canViewAccounting) continue;
        if (!wants('party')) continue;
        const score = matchSearchQuery(trimmedQuery, [
          party.code,
          party.name,
          party.contactName,
          party.gstin,
          party.pan,
          party.phone,
          party.email,
        ]);
        if (score > 0) {
          ranked.push({
            result: formatPartySearchResult(company, party),
            score,
          });
        }
      }
    }
  }

  if (canViewAccounting && wants('voucher')) {
    for (const voucher of input.vouchers ?? []) {
      if (scoped && !isVoucherDirectlyInProjectScope(voucher, assigned!)) continue;
      const score = matchSearchQuery(trimmedQuery, [voucher.number, voucher.narration]);
      if (score > 0) {
        ranked.push({
          result: formatVoucherSearchResult(company, voucher),
          score,
        });
      }
    }
  }

  if (canViewProjects && wants('project')) {
    for (const project of input.projects ?? []) {
      if (scoped && !assigned!.has(project.id)) continue;
      const score = matchSearchQuery(trimmedQuery, [
        project.code,
        project.name,
        project.location,
      ]);
      if (score > 0) {
        ranked.push({
          result: formatProjectSearchResult(company, project),
          score,
        });
      }
    }
  }

  if ((canViewProjects || canViewAccounting) && wants('site')) {
    for (const site of input.sites ?? []) {
      if (site.kind !== 'site') continue;
      if (scoped && (!site.projectId || !assigned!.has(site.projectId))) continue;
      const score = matchSearchQuery(trimmedQuery, [site.code, site.name, site.location]);
      if (score > 0) {
        ranked.push({
          result: formatSiteSearchResult(company, site),
          score,
        });
      }
    }
  }

  ranked.sort(compareRanked);
  const limit =
    options.limit !== undefined
      ? Math.max(1, Math.min(MAX_SEARCH_LIMIT, options.limit))
      : ranked.length;
  return ranked.slice(0, limit).map((item) => item.result);
}

function scoreResultForMerge(result: GlobalSearchResult, query: string): number {
  const fields: string[] = [
    ...splitSearchTextParts(result.title),
    ...splitSearchTextParts(result.subtitle),
  ];
  const score = matchSearchQuery(query, fields);
  // Keep records matched on server/source fields even if not repeated verbatim in title/subtitle.
  return score > 0 ? score : 500;
}

/**
 * Deduplicates, ranks (exact > prefix > substring), and truncates global search results across companies.
 */
export function mergeGlobalSearchResults(
  results: readonly GlobalSearchResult[] | readonly (readonly GlobalSearchResult[])[],
  query: string,
  limit = DEFAULT_SEARCH_LIMIT,
): GlobalSearchResult[] {
  const trimmedQuery = query.trim();
  if (trimmedQuery.length < MIN_SEARCH_QUERY_LENGTH) return [];

  const flat: GlobalSearchResult[] = [];
  for (const item of results) {
    if (Array.isArray(item)) {
      flat.push(...item);
    } else {
      flat.push(item as GlobalSearchResult);
    }
  }

  const deduped = new Map<string, RankedSearchCandidate>();
  for (const result of flat) {
    const isSharedContact =
      result.entityType === 'employee' ||
      (result.entityType === 'party' && result.badgeLabel !== 'Client');
    const key = isSharedContact
      ? `${result.entityType}:${result.id}`
      : `${result.entityType}:${result.companyId}:${result.id}`;
    const score = scoreResultForMerge(result, trimmedQuery);
    const existing = deduped.get(key);
    if (!existing || score > existing.score) {
      deduped.set(key, { result, score });
    }
  }

  const sorted = [...deduped.values()].sort(compareRanked);
  const boundedLimit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, limit));
  return sorted.slice(0, boundedLimit).map((item) => item.result);
}
