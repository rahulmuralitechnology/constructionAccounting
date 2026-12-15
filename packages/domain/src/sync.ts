import {
  isAdvanceInProjectScope,
  type AdvanceStatus,
  type EmployeeAdvance,
  type EmployeeAdvanceSummary,
} from './advance';
import {
  buildAlertDigest,
  evaluateBudgetOverrunAlerts,
  evaluateLowPettyCashAlerts,
  evaluateOverduePayableAlerts,
  evaluateOverdueReceivableAlerts,
  normalizeUserAlertPreferences,
  type AlertItem,
  type BudgetOverrunProjectInput,
  type NotificationsResponse,
  type UserAlertPreference,
} from './alerts';
import {
  isPettyCashFundInProjectScope,
  toPettyCashFundSummary,
  type PettyCashFund,
  type PettyCashFundSummary,
} from './petty-cash';
import {
  buildPayablesAgeing,
  buildReceivablesAgeing,
  type AgeingBillInput,
  type AgeingInvoiceInput,
  type AgeingReport,
} from './ageing';
import type { AuditEntityType, AuditEntry } from './audit';
import { buildBalanceSheet, type BalanceSheet } from './balance-sheet';
import {
  buildCompanyCashFlow,
  buildConsolidatedCashFlow,
  computeGroupPathNames,
  resolveCashFlowDateRange,
  type CashFlowCompanyInfo,
  type CompanyCashFlowReport,
  type ConsolidatedCashFlowReport,
} from './cash-flow';
import { BILL_STATUS_LABELS, isBillInProjectScope, type Bill, type BillSummary } from './bill';
import {
  billLineToBillableCostItem,
  buildBillableCostsResponse,
  equipmentHireToBillableCostItem,
  expenseClaimToBillableCostItem,
  materialIssueToBillableCostItem,
  normalizeBillableStatus,
  officeExpenseToBillableCostItem,
  pettyCashEntryToBillableCostItem,
  type BillableCostFilter,
  type BillableCostsResponse,
} from './billable';
import type { LedgerGroup } from './chart';
import {
  claimSettlementPayablePaise,
  isClaimInProjectScope,
  type ClaimStatus,
  type EmployeeGrade,
  type ExpenseClaim,
  type ExpenseClaimSummary,
} from './claim';
import type { Company, CompanySummary } from './company';
import type { RetentionReleaseDetail } from './credit-note';
import { billOutstanding } from './debit-note';
import type { DeviceInfo, OfflineLimitState, OfflineTimeLimits } from './device';
import { DIMENSIONS, type DimensionKey, type DimensionValue } from './dimension';
import {
  isExpenseInProjectScope,
  type ExpenseCategory,
  type OfficeExpense,
  type OfficeExpenseStatus,
  type OfficeExpenseSummary,
} from './expense';
import {
  evaluateClaimPolicy,
  evaluateOfficeExpensePolicy,
  type ExpensePolicyRule,
} from './expense-policy';
import {
  buildExpenseReport,
  resolveExpenseReportDateRange,
  scopeExpenseReportInputsToProjects,
  type ExpenseReport,
  type ExpenseReportFilters,
  type ExpenseReportInputs,
} from './expense-report';
import {
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  previousFinancialYear,
  previousMonth,
  type FinancialYear,
  type IsoDate,
  type ReportRange,
} from './financial-year';
import {
  buildOwnerDashboard,
  type OwnerDashboardCompanyOption,
  type OwnerDashboardCompanySnapshot,
  type OwnerDashboardProjectSummary,
  type OwnerDashboardResponse,
} from './owner-dashboard';
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  mergeGlobalSearchResults,
  MIN_SEARCH_QUERY_LENGTH,
  searchCompanyRecords,
  type GlobalSearchResponse,
  type GlobalSearchResult,
  type SearchEntityType,
} from './global-search';
import { resolveStoredGstSplit } from './gst';
import {
  invoiceOutstanding,
  isInvoiceInProjectScope,
  type Invoice,
  type InvoiceSummary,
} from './invoice';
import type { Ledger, LedgerEntry, LedgerFilter, LedgerNature, LedgerStatement } from './ledger';
import {
  openPayableKey,
  openReceivableKey,
  type Netting,
  type NettingOpenItems,
  type NettingSummary,
  type OpenPayableItem,
  type OpenReceivableItem,
} from './netting';
import type { OpeningBalances, TrialBalance, TrialBalanceRow } from './opening-balance';
import { partyLabel, type Party } from './party';
import type { DocumentCategory, StoredDocument } from './party-document';
import { buildPartyLedger, partySide, type PartyAccountSide, type PartyLedger } from './party-ledger';
import type { PayableBill } from './payables';
import type { OpenBill, Payment, PaymentSummary } from './payment';
import type { PeriodClose } from './period-close';
import { can, isProjectScoped, type PermissionAction, type PermissionArea } from './permissions';
import { buildProfitLoss, type Movement, type ProfitLoss } from './profit-loss';
import {
  normalizeProjectBudgets,
  totalProjectBudgetPaise,
  type Project,
  type ProjectDetail,
  type ProjectMember,
} from './project';
import {
  buildProjectCostSummary,
  UNASSIGNED_PROJECT_SITE_FILTER,
  type ProjectCostFilters,
  type ProjectCostReport,
} from './project-cost';
import {
  buildProjectProfitability,
  type ProjectProfitabilityCreditNote,
  type ProjectProfitabilityInvoice,
  type ProjectProfitabilityReport,
} from './project-profitability';
import {
  buildEmptyProjectReportPack,
  buildProjectReportPack,
  resolveProjectReportDateRange,
  type ProjectReportFilters,
  type ProjectReportPack,
} from './project-report';
import { computeApprovedVariationsPaise } from './variation';
import { receiptUnallocated, type OpenInvoice, type Receipt, type ReceiptSummary } from './receipt';
import {
  recurringReminder,
  type RecurringBill,
  type RecurringBillDetail,
  type RecurringBillReminder,
} from './recurring-bill';
import {
  isClaimReimbursementPayable,
  isReimbursementInProjectScope,
  type EmployeeReimbursement,
  type EmployeeReimbursementSummary,
  type PayableClaim,
} from './reimbursement';
import {
  canRolePostOffline,
  isVoucherBefore,
  isVoucherDirectlyInProjectScope,
  voucherTotals,
  type NumberingRule,
  type Voucher,
  type VoucherPartyBalance,
  type VoucherSummary,
} from './voucher';
import type { CompanyRole } from './users';

export interface SyncStatus {
  /** True when the desktop app cannot reach any configured LedgerWorks server. */
  offline: boolean;
  /** True when an active device has downloaded data and can sign in offline. */
  offlineReady: boolean;
  /** True while a sync download or outbox push is running. */
  syncing: boolean;
  /** Number of offline commands queued in the local outbox waiting to be replayed on reconnect. */
  pendingCount: number;
  /** Distinct unsynced posted entries per company currently included in local accounting reports. */
  unsyncedPostedByCompany: Record<string, number>;
  /** Number of locally saved attachments waiting to be uploaded in the background. */
  pendingAttachmentsCount: number;
  /** Number of rejected offline sync items waiting for user resolution in the Sync issues inbox. */
  issuesCount: number;
  /** ISO timestamp of the last completed sync on this installation, if any. */
  lastSyncedAt: string | null;
  /** Monotonic server change sequence reached by the last sync on this installation, if any. */
  serverSeq: number | null;
  /** Number of permitted companies cached locally for the active or last-synced user. */
  companiesCount: number;
  /** Error from the most recent sync attempt, if it failed. */
  error: string | null;
  /** Error from the most recent attachment background upload attempt, if any attachment is retrying. */
  lastAttachmentError: string | null;
  /** Evaluated offline time-limit stage and configured thresholds for this device. */
  offlineLimitState: OfflineLimitState;
  /** True when an administrator de-registered this device, local offline data was wiped, and fresh registration is required. */
  wipedByAdmin?: boolean;
  /** ISO timestamp when the local database was wiped after de-registration, if applicable. */
  wipedAt?: string | null;
  /** Current installation device ID (rotated to a clean UUID after remote wipe). */
  deviceId?: string | null;
}

export const SYNC_ATTACHMENT_ENTITIES = [
  'party',
  'bill',
  'invoice',
  'expense',
  'claim',
  'petty_cash',
] as const;

export type SyncAttachmentEntity = (typeof SYNC_ATTACHMENT_ENTITIES)[number];

export interface QueuedAttachment {
  /** Client-generated UUIDv7; unique per attachment for idempotent background upload. */
  attachmentId: string;
  companyId: string;
  userId: string;
  entityType: SyncAttachmentEntity;
  entityId: string;
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  nextRetryAt: string | null;
}

export interface SyncAttachmentUploadRequest {
  attachmentId: string;
  companyId: string;
  userId: string;
  entityType: SyncAttachmentEntity;
  entityId: string;
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  dataBase64: string;
  createdAt?: string;
}

export interface SyncAttachmentUploadResponse {
  status: 'uploaded';
  idempotent: boolean;
  document: StoredDocument;
}

/** Bounded exponential retry delay (1s, 2s, 4s, 8s, 16s, capped at 30s) for transient upload failures. */
export function attachmentRetryDelayMs(attempts: number): number {
  const exponent = Math.max(0, Math.min(10, Math.floor(attempts) - 1));
  return Math.min(30_000, 1_000 * 2 ** exponent);
}

export const SYNC_COMMAND_TYPES = [
  'bill.create',
  'bill.update',
  'voucher.create',
  'voucher.update',
  'voucher.delete',
  'voucher.post',
  'invoice.create',
  'invoice.update',
  'party.create',
  'party.update',
  'expense_category.create',
  'expense_category.update',
  'expense_policy.create',
  'expense_policy.update',
  'employee_grade.create',
  'employee_grade.update',
  'expense.create',
  'expense.update',
  'claim.create',
  'claim.update',
  'attendance.create',
] as const;

export type SyncCommandType = (typeof SYNC_COMMAND_TYPES)[number];

export function isSyncCommandType(value: string): value is SyncCommandType {
  return (SYNC_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Permission checked both locally before queueing and on the server when replaying the command. */
export function syncCommandPermission(type: SyncCommandType): {
  area: PermissionArea;
  action: PermissionAction;
} {
  switch (type) {
    case 'bill.create':
    case 'voucher.create':
    case 'invoice.create':
    case 'party.create':
    case 'expense_category.create':
    case 'expense_policy.create':
    case 'employee_grade.create':
    case 'expense.create':
    case 'claim.create':
      return { area: 'accounting', action: 'create' };
    case 'attendance.create':
      return { area: 'projects', action: 'edit' };
    case 'bill.update':
    case 'voucher.update':
    case 'voucher.delete':
    case 'invoice.update':
    case 'party.update':
    case 'expense_category.update':
    case 'expense_policy.update':
    case 'employee_grade.update':
    case 'expense.update':
    case 'claim.update':
      return { area: 'accounting', action: 'edit' };
    case 'voucher.post':
      return { area: 'accounting', action: 'post' };
  }
}

/** Role gate for sync outbox commands (`voucher.post` checks `canRolePostOffline`). */
export function canExecuteSyncCommand(role: CompanyRole | null, type: SyncCommandType): boolean {
  if (type === 'voucher.post') {
    return canRolePostOffline(role);
  }
  const { area, action } = syncCommandPermission(type);
  return can(role, area, action);
}

export interface OutboxCommand {
  /** Client-generated UUIDv7; unique per command on this device for idempotent server replay. */
  commandId: string;
  companyId: string;
  userId: string;
  commandType: SyncCommandType;
  /** Client-assigned or targeted entity UUID so references created offline remain stable. */
  entityId: string;
  payload: unknown;
  createdAt: string;
}

/**
 * Counts distinct unsynced posted entries per company from queued outbox commands.
 * Creating and posting a voucher offline enqueues both `voucher.create` and `voucher.post`
 * for the same `entityId`, which counts as 1 unsynced posted entry; unposted drafts
 * (`voucher.create`, `bill.*`, `invoice.*`, `party.*`)
 * do not affect posted accounting reports and are excluded.
 */
export function countUnsyncedPostedByCompany(
  commands: readonly Pick<OutboxCommand, 'companyId' | 'commandType' | 'entityId'>[],
  excludedEntityKeys?: ReadonlySet<string>,
): Record<string, number> {
  const seenByCompany = new Map<string, Set<string>>();
  for (const cmd of commands) {
    if (cmd.commandType !== 'voucher.post') continue;
    if (excludedEntityKeys?.has(`${cmd.companyId}:${cmd.entityId}`)) continue;
    let ids = seenByCompany.get(cmd.companyId);
    if (!ids) {
      ids = new Set<string>();
      seenByCompany.set(cmd.companyId, ids);
    }
    ids.add(cmd.entityId);
  }
  const counts: Record<string, number> = {};
  for (const [companyId, ids] of seenByCompany) {
    if (ids.size > 0) {
      counts[companyId] = ids.size;
    }
  }
  return counts;
}

export function formatUnsyncedReportMessage(count: number): string | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  if (count === 1) {
    return 'This report includes 1 unsynced entry posted offline on this device.';
  }
  return `This report includes ${count} unsynced entries posted offline on this device.`;
}

export type SyncCommandOutcomeStatus = 'applied' | 'rejected';

export interface SyncCommandResult {
  commandId: string;
  companyId: string;
  commandType: SyncCommandType;
  entityId: string;
  status: SyncCommandOutcomeStatus;
  /** True when `(deviceId, commandId)` was already processed and its stored outcome was returned. */
  idempotent: boolean;
  result: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  fieldErrors?: Record<string, string>;
  appliedAt: string;
}

export interface SyncPushRequest {
  commands: OutboxCommand[];
}

export interface SyncPushResponse {
  results: SyncCommandResult[];
}

export type SyncIssueCategory =
  'closed_period' | 'draft_conflict' | 'revoked_permission' | 'validation_failed';

export const SYNC_ISSUE_CATEGORY_LABELS: Record<SyncIssueCategory, string> = {
  closed_period: 'Closed period',
  draft_conflict: 'Draft edit conflict',
  revoked_permission: 'Permission revoked',
  validation_failed: 'Validation failed',
};

export type SyncIssueFixAction = 'redate' | 'overwrite' | 'discard';

export type SyncIssueEntityType =
  | 'voucher'
  | 'bill'
  | 'invoice'
  | 'party'
  | 'expense'
  | 'expense_category'
  | 'expense_policy'
  | 'employee_grade'
  | 'claim'
  | 'attendance';

export interface SyncIssue {
  /** Stable issue identifier (the terminal rejected `commandId`). */
  id: string;
  companyId: string;
  companyName: string;
  userId: string;
  commandType: SyncCommandType;
  entityType: SyncIssueEntityType;
  entityId: string;
  /** Human-readable label shown in the Sync issues inbox. */
  entityTitle: string;
  /** Document date (`YYYY-MM-DD`) when applicable (e.g. voucherDate / invoiceDate). */
  documentDate: IsoDate | null;
  /** Document total in paise when applicable. */
  amountPaise: number | null;
  /** Device-assigned voucher number when an offline-posted voucher was rejected. */
  voucherNumber: string | null;
  category: SyncIssueCategory;
  errorCode: string;
  reason: string;
  fieldErrors?: Record<string, string>;
  availableFixes: SyncIssueFixAction[];
  /** True when the entity was originally created offline in the rejected batch. */
  createdOffline: boolean;
  /** Original input/command data needed to re-date or overwrite and retry. */
  payload: unknown;
  /** Brief human-readable summary of the user's offline version (for conflicts). */
  offlineSummary: string | null;
  /** Brief human-readable summary of the current server version (for conflicts). */
  serverSummary: string | null;
  createdAt: string;
  rejectedAt: string;
}

export function syncCommandEntityType(type: SyncCommandType): SyncIssueEntityType {
  if (type.startsWith('bill.')) return 'bill';
  if (type.startsWith('voucher.')) return 'voucher';
  if (type.startsWith('invoice.')) return 'invoice';
  if (type.startsWith('expense_category.')) return 'expense_category';
  if (type.startsWith('expense_policy.')) return 'expense_policy';
  if (type.startsWith('employee_grade.')) return 'employee_grade';
  if (type.startsWith('expense.')) return 'expense';
  if (type.startsWith('claim.')) return 'claim';
  if (type.startsWith('attendance.')) return 'attendance';
  return 'party';
}

export function classifySyncRejection(options: {
  errorCode: string | null;
  commandType: SyncCommandType;
  serverStillDraft?: boolean;
}): {
  category: SyncIssueCategory;
  availableFixes: SyncIssueFixAction[];
} {
  const { errorCode, commandType, serverStillDraft = true } = options;
  if (
    errorCode === 'PERIOD_CLOSED' ||
    errorCode === 'YEAR_CLOSED' ||
    errorCode === 'OUTSIDE_FINANCIAL_YEAR'
  ) {
    const canRedate =
      commandType === 'voucher.post' ||
      commandType === 'voucher.create' ||
      commandType === 'voucher.update';
    return {
      category: 'closed_period',
      availableFixes: canRedate ? ['redate', 'discard'] : ['discard'],
    };
  }
  if (errorCode === 'DRAFT_CONFLICT') {
    const canOverwrite =
      serverStillDraft &&
      (commandType === 'bill.update' ||
        commandType === 'voucher.update' ||
        commandType === 'invoice.update' ||
        commandType === 'party.update' ||
        commandType === 'expense_category.update' ||
        commandType === 'expense_policy.update' ||
        commandType === 'employee_grade.update' ||
        commandType === 'expense.update' ||
        commandType === 'claim.update');
    return {
      category: 'draft_conflict',
      availableFixes: canOverwrite ? ['overwrite', 'discard'] : ['discard'],
    };
  }
  if (errorCode === 'FORBIDDEN') {
    return {
      category: 'revoked_permission',
      availableFixes: ['discard'],
    };
  }
  return {
    category: 'validation_failed',
    availableFixes: ['discard'],
  };
}

/**
 * Generates an RFC 9562 UUIDv7 using Web Crypto so offline IDs sort chronologically and never
 * collide across devices.
 */
export function generateOfflineId(timestampMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  const webCrypto = (
    globalThis as unknown as {
      crypto: { getRandomValues<T extends Uint8Array>(array: T): T };
    }
  ).crypto;
  webCrypto.getRandomValues(bytes);

  let timestamp = BigInt(timestampMs);
  for (let index = 5; index >= 0; index--) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface SyncedUserCredentials {
  id: string;
  email: string;
  displayName: string;
  isOwner: boolean;
  mfaEnabled: boolean;
  mfaSetupRequired: boolean;
  /** Argon2id password hash, kept encrypted in the Electron main process only. */
  passwordHash: string;
}

export interface SyncedAuditRecord {
  id: string;
  entityType: AuditEntityType;
  entityId: string;
  entry: AuditEntry;
}

export interface SyncCompanyData {
  summary: CompanySummary;
  profile: Company;
  /** Assigned project IDs when the user's role is project-scoped, otherwise null. */
  assignedProjectIds: string[] | null;
  ledgerGroups: LedgerGroup[];
  ledgers: Ledger[];
  financialYears: FinancialYear[];
  periodCloses: PeriodClose[];
  numberingRules: Record<string, NumberingRule[]>;
  openingBalances: OpeningBalances;
  dimensionValues: DimensionValue[];
  projects: ProjectDetail[];
  people: ProjectMember[];
  parties: Party[];
  partyDocuments: Record<string, StoredDocument[]>;
  vouchers: Voucher[];
  bills: Bill[];
  billAttachments: Record<string, StoredDocument[]>;
  payments: Payment[];
  recurringBills: RecurringBill[];
  invoices: Invoice[];
  invoiceAttachments: Record<string, StoredDocument[]>;
  retentionReleases: RetentionReleaseDetail[];
  receipts: Receipt[];
  nettings: Netting[];
  expenseCategories: ExpenseCategory[];
  expensePolicies: ExpensePolicyRule[];
  employeeGrades: EmployeeGrade[];
  officeExpenses: OfficeExpense[];
  expenseAttachments: Record<string, StoredDocument[]>;
  expenseClaims: ExpenseClaim[];
  claimAttachments: Record<string, StoredDocument[]>;
  employeeAdvances: EmployeeAdvance[];
  reimbursementPayments: EmployeeReimbursement[];
  pettyCashFunds: PettyCashFund[];
  pettyCashAttachments: Record<string, StoredDocument[]>;
  auditEntries: SyncedAuditRecord[];
}

export interface SyncBootstrapResponse {
  syncedAt: string;
  serverSeq: number;
  user: SyncedUserCredentials;
  device: DeviceInfo;
  offlineLimits?: OfflineTimeLimits;
  alertPreferences?: UserAlertPreference[];
  companies: SyncCompanyData[];
}

export const SYNC_ENTITY_COLLECTIONS = [
  'ledgerGroups',
  'ledgers',
  'financialYears',
  'periodCloses',
  'dimensionValues',
  'projects',
  'people',
  'parties',
  'vouchers',
  'bills',
  'payments',
  'recurringBills',
  'invoices',
  'retentionReleases',
  'receipts',
  'nettings',
  'expenseCategories',
  'expensePolicies',
  'employeeGrades',
  'officeExpenses',
  'expenseClaims',
  'employeeAdvances',
  'reimbursementPayments',
  'pettyCashFunds',
  'auditEntries',
] as const;

export type SyncEntityCollection = (typeof SYNC_ENTITY_COLLECTIONS)[number];

export function isSyncEntityCollection(value: string): value is SyncEntityCollection {
  return (SYNC_ENTITY_COLLECTIONS as readonly string[]).includes(value);
}

export interface SyncCompanyMeta {
  profile: Company;
  openingBalances: OpeningBalances;
  numberingRules: Record<string, NumberingRule[]>;
  partyDocuments: Record<string, StoredDocument[]>;
  billAttachments: Record<string, StoredDocument[]>;
  invoiceAttachments: Record<string, StoredDocument[]>;
  expenseAttachments: Record<string, StoredDocument[]>;
  claimAttachments: Record<string, StoredDocument[]>;
  pettyCashAttachments: Record<string, StoredDocument[]>;
}

export interface SyncCompanyMembershipUpdate {
  summary: CompanySummary;
  assignedProjectIds: string[] | null;
  /** Included when company-level metadata (`meta` collection) changed since `since`. */
  meta?: SyncCompanyMeta;
}

export type SyncEntityChange =
  | {
      companyId: string;
      collection: SyncEntityCollection;
      entityId: string;
      op: 'upsert';
      record: unknown;
    }
  | {
      companyId: string;
      collection: SyncEntityCollection;
      entityId: string;
      op: 'delete';
    };

export interface SyncChangesResponse {
  syncedAt: string;
  serverSeq: number;
  user: SyncedUserCredentials;
  device: DeviceInfo;
  offlineLimits?: OfflineTimeLimits;
  alertPreferences?: UserAlertPreference[];
  /** Newly granted companies (or full company refreshes when role/project scope changed). */
  addedCompanies: SyncCompanyData[];
  /** Previously cached companies the user is no longer permitted to open. */
  removedCompanyIds: string[];
  /** Updated membership summaries, project scopes, and optional company metadata for known companies. */
  companyUpdates: SyncCompanyMembershipUpdate[];
  /** Deduplicated entity-level changes since `since` for permitted companies and projects only. */
  changes: SyncEntityChange[];
}

export { isBillInProjectScope, isInvoiceInProjectScope, isVoucherDirectlyInProjectScope };

export function isRecurringBillInProjectScope(
  template: Pick<RecurringBill, 'projectId'>,
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return template.projectId !== null && assignedProjectIds.has(template.projectId);
}

/**
 * Restricts a company sync snapshot to the user's role permissions and (when project-scoped)
 * strictly to records belonging to their assigned projects.
 */
export function scopeCompanyDataToProjects(data: SyncCompanyData): SyncCompanyData {
  const canViewDocuments = can(data.summary.role, 'documents', 'view');
  if (data.assignedProjectIds === null || !isProjectScoped(data.summary.role)) {
    if (canViewDocuments) return data;
    return { ...data, partyDocuments: {} };
  }

  const assigned = new Set(data.assignedProjectIds);
  const projects = data.projects.filter((project) => assigned.has(project.id));
  const dimensionValues = data.dimensionValues.filter(
    (value) => !value.projectId || assigned.has(value.projectId),
  );
  const bills = data.bills.filter((bill) => isBillInProjectScope(bill, assigned));
  const inScopeBillIds = new Set(bills.map((bill) => bill.id));
  const inScopeDebitNoteIds = new Set(
    bills.flatMap((bill) => bill.debitNotes.map((note) => note.id)),
  );

  const invoices = data.invoices.filter((invoice) => isInvoiceInProjectScope(invoice, assigned));
  const inScopeInvoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const inScopeCreditNoteIds = new Set(
    invoices.flatMap((invoice) => invoice.creditNotes.map((note) => note.id)),
  );

  const recurringBills = data.recurringBills.filter((template) =>
    isRecurringBillInProjectScope(template, assigned),
  );
  const inScopeRecurringIds = new Set(recurringBills.map((template) => template.id));

  const payments = data.payments.filter(
    (payment) =>
      (payment.allocations.length > 0 &&
        payment.allocations.every((allocation) => inScopeBillIds.has(allocation.billId))) ||
      (payment.allocations.length === 0 && (payment.advanceAdjustments ?? []).length > 0 &&
        (payment.advanceAdjustments ?? []).every((adj) => inScopeBillIds.has(adj.billId))),
  );
  const inScopePaymentIds = new Set(payments.map((payment) => payment.id));

  const retentionReleases = data.retentionReleases.filter((release) =>
    inScopeInvoiceIds.has(release.invoiceId),
  );
  const inScopeReleaseIds = new Set(retentionReleases.map((release) => release.id));

  const receipts = data.receipts.filter(
    (receipt) =>
      receipt.allocations.length > 0 &&
      receipt.allocations.every((allocation) => inScopeInvoiceIds.has(allocation.invoiceId)),
  );
  const inScopeReceiptIds = new Set(receipts.map((receipt) => receipt.id));

  const directlyInScopeVoucherIds = new Set(
    data.vouchers
      .filter((voucher) => isVoucherDirectlyInProjectScope(voucher, assigned))
      .map((voucher) => voucher.id),
  );

  const nettings = data.nettings.filter((netting) => {
    const payableInScope =
      netting.payable.source === 'bill'
        ? netting.payable.billId !== null && inScopeBillIds.has(netting.payable.billId)
        : netting.payable.voucherId !== null &&
          directlyInScopeVoucherIds.has(netting.payable.voucherId);
    const receivableInScope =
      netting.receivable.source === 'invoice'
        ? netting.receivable.invoiceId !== null &&
          inScopeInvoiceIds.has(netting.receivable.invoiceId)
        : netting.receivable.voucherId !== null &&
          directlyInScopeVoucherIds.has(netting.receivable.voucherId);
    return payableInScope && receivableInScope;
  });
  const inScopeNettingIds = new Set(nettings.map((netting) => netting.id));

  const officeExpenses = data.officeExpenses.filter((expense) =>
    isExpenseInProjectScope(expense, assigned),
  );
  const inScopeExpenseIds = new Set(officeExpenses.map((expense) => expense.id));

  const expenseClaims = data.expenseClaims.filter((claim) =>
    isClaimInProjectScope(claim, assigned),
  );
  const inScopeClaimIds = new Set(expenseClaims.map((claim) => claim.id));

  const employeeAdvances = data.employeeAdvances.filter((advance) =>
    isAdvanceInProjectScope(advance, assigned),
  );
  const inScopeAdvanceIds = new Set(employeeAdvances.map((advance) => advance.id));

  const reimbursementPayments = data.reimbursementPayments.filter((reimbursement) =>
    isReimbursementInProjectScope(reimbursement, inScopeClaimIds),
  );
  const inScopeReimbursementIds = new Set(
    reimbursementPayments.map((reimbursement) => reimbursement.id),
  );

  const pettyCashFunds = data.pettyCashFunds.filter((fund) =>
    isPettyCashFundInProjectScope(fund, assigned),
  );
  const inScopePettyCashFundIds = new Set(pettyCashFunds.map((fund) => fund.id));
  const inScopePettyCashEntryIds = new Set<string>();
  for (const fund of pettyCashFunds) {
    for (const entry of fund.entries) {
      inScopePettyCashEntryIds.add(entry.id);
    }
  }

  const linkedVoucherIds = new Set<string>(directlyInScopeVoucherIds);
  for (const bill of bills) {
    if (bill.voucher) linkedVoucherIds.add(bill.voucher.id);
    for (const note of bill.debitNotes) linkedVoucherIds.add(note.voucher.id);
  }
  for (const invoice of invoices) {
    if (invoice.voucher) linkedVoucherIds.add(invoice.voucher.id);
    for (const note of invoice.creditNotes) linkedVoucherIds.add(note.voucher.id);
  }
  for (const payment of payments) linkedVoucherIds.add(payment.voucher.id);
  for (const release of retentionReleases) linkedVoucherIds.add(release.voucher.id);
  for (const receipt of receipts) linkedVoucherIds.add(receipt.voucher.id);
  for (const netting of nettings) {
    if (netting.voucher) linkedVoucherIds.add(netting.voucher.id);
  }
  for (const expense of officeExpenses) {
    if (expense.voucher) linkedVoucherIds.add(expense.voucher.id);
  }
  for (const claim of expenseClaims) {
    if (claim.voucher) linkedVoucherIds.add(claim.voucher.id);
    if (claim.settlementVoucher) linkedVoucherIds.add(claim.settlementVoucher.id);
  }
  for (const advance of employeeAdvances) {
    linkedVoucherIds.add(advance.voucher.id);
    for (const settlement of advance.settlements ?? []) {
      linkedVoucherIds.add(settlement.voucher.id);
    }
    for (const ret of advance.returns ?? []) {
      linkedVoucherIds.add(ret.voucher.id);
    }
  }
  for (const reimbursement of reimbursementPayments) {
    linkedVoucherIds.add(reimbursement.voucher.id);
  }
  for (const fund of pettyCashFunds) {
    for (const entry of fund.entries) {
      linkedVoucherIds.add(entry.voucher.id);
    }
    for (const rec of fund.reconciliations) {
      if (rec.voucher) linkedVoucherIds.add(rec.voucher.id);
    }
  }

  const vouchers = data.vouchers.filter((voucher) => linkedVoucherIds.has(voucher.id));
  const inScopeVoucherIds = new Set(vouchers.map((voucher) => voucher.id));

  const openingBalances: OpeningBalances = {
    year: data.openingBalances.year,
    lines: data.openingBalances.lines.filter(
      (line) => line.projectId !== null && assigned.has(line.projectId),
    ),
  };

  const billAttachments = Object.fromEntries(
    Object.entries(data.billAttachments).filter(([billId]) => inScopeBillIds.has(billId)),
  );
  const invoiceAttachments = Object.fromEntries(
    Object.entries(data.invoiceAttachments).filter(([invoiceId]) =>
      inScopeInvoiceIds.has(invoiceId),
    ),
  );
  const expenseAttachments = Object.fromEntries(
    Object.entries(data.expenseAttachments).filter(([expenseId]) =>
      inScopeExpenseIds.has(expenseId),
    ),
  );
  const claimAttachments = Object.fromEntries(
    Object.entries(data.claimAttachments).filter(([claimId]) => inScopeClaimIds.has(claimId)),
  );
  const pettyCashAttachments = Object.fromEntries(
    Object.entries(data.pettyCashAttachments ?? {}).filter(([entryId]) =>
      inScopePettyCashEntryIds.has(entryId),
    ),
  );

  const auditEntries = data.auditEntries.filter((record) => {
    switch (record.entityType) {
      case 'project':
        return assigned.has(record.entityId);
      case 'bill':
        return inScopeBillIds.has(record.entityId);
      case 'debit_note':
        return inScopeDebitNoteIds.has(record.entityId);
      case 'invoice':
        return inScopeInvoiceIds.has(record.entityId);
      case 'credit_note':
        return inScopeCreditNoteIds.has(record.entityId);
      case 'recurring_bill':
        return inScopeRecurringIds.has(record.entityId);
      case 'payment':
        return inScopePaymentIds.has(record.entityId);
      case 'retention_release':
        return inScopeReleaseIds.has(record.entityId);
      case 'receipt':
        return inScopeReceiptIds.has(record.entityId);
      case 'netting':
        return inScopeNettingIds.has(record.entityId);
      case 'expense':
        return inScopeExpenseIds.has(record.entityId);
      case 'claim':
        return inScopeClaimIds.has(record.entityId);
      case 'employee_advance':
        return inScopeAdvanceIds.has(record.entityId);
      case 'reimbursement_payment':
        return inScopeReimbursementIds.has(record.entityId);
      case 'petty_cash':
        return (
          inScopePettyCashFundIds.has(record.entityId) ||
          inScopePettyCashEntryIds.has(record.entityId)
        );
      case 'voucher':
        return inScopeVoucherIds.has(record.entityId);
      case 'opening_balances':
      case 'intercompany':
        return false;
      case 'accounting_period':
      case 'company':
      case 'dimension_value':
      case 'employee_grade':
      case 'expense_category':
      case 'expense_policy':
      case 'financial_year':
      case 'ledger':
      case 'ledger_group':
      case 'party':
      case 'tax_code':
      case 'tds_section':
      case 'voucher_series':
        return true;
    }
  });

  const balances = computeLedgerBalances(openingBalances, vouchers);
  const ledgers = data.ledgers.map((ledger) => ({
    ...ledger,
    balancePaise: balances.get(ledger.id) ?? 0,
  }));

  return {
    ...data,
    ledgers,
    openingBalances,
    dimensionValues,
    projects,
    partyDocuments: canViewDocuments ? data.partyDocuments : {},
    vouchers,
    bills,
    billAttachments,
    payments,
    recurringBills,
    invoices,
    invoiceAttachments,
    retentionReleases,
    receipts,
    nettings,
    officeExpenses,
    expenseAttachments,
    expenseClaims,
    claimAttachments,
    employeeAdvances,
    reimbursementPayments,
    pettyCashFunds,
    pettyCashAttachments,
    auditEntries,
  };
}

const NATURE_ORDER: LedgerNature[] = ['asset', 'liability', 'equity', 'income', 'expense'];

/** Opening balances plus posted debits minus posted credits per ledger; drafts are excluded. */
export function computeLedgerBalances(
  openingBalances: OpeningBalances,
  vouchers: readonly Voucher[],
): Map<string, number> {
  const balances = new Map<string, number>();
  for (const line of openingBalances.lines) {
    balances.set(
      line.ledgerId,
      (balances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
    );
  }
  for (const voucher of vouchers) {
    if (voucher.status !== 'posted') continue;
    for (const line of voucher.lines) {
      balances.set(
        line.ledgerId,
        (balances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
    }
  }
  return balances;
}

export function buildOfflineLedgers(data: SyncCompanyData): Ledger[] {
  const balances = computeLedgerBalances(data.openingBalances, data.vouchers);
  return [...data.ledgers]
    .map((ledger) => ({ ...ledger, balancePaise: balances.get(ledger.id) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildOfflineLedgerStatement(
  data: SyncCompanyData,
  ledgerId: string,
  options: {
    from?: string | null;
    to?: string | null;
    dimension?: DimensionKey | null;
    value?: string | null;
    today: IsoDate;
  },
): LedgerStatement | null {
  if (!data.ledgers.some((ledger) => ledger.id === ledgerId)) return null;
  const year =
    currentPeriod(data.financialYears, options.today)?.year ?? data.financialYears.at(-1);
  const from = options.from || year?.startDate || options.today;
  const to = options.to || year?.endDate || options.today;
  const filter: LedgerFilter | null =
    options.dimension && options.value
      ? { dimension: options.dimension, valueId: options.value }
      : null;

  let openingPaise = 0;
  const openingStart = data.openingBalances.year?.startDate;
  if (openingStart && openingStart <= from) {
    for (const line of data.openingBalances.lines) {
      if (line.ledgerId !== ledgerId) continue;
      if (filter) {
        if (filter.dimension !== 'project' || line.projectId !== filter.valueId) continue;
      }
      openingPaise += line.debitPaise - line.creditPaise;
    }
  }

  const posted = data.vouchers
    .filter((voucher) => voucher.status === 'posted')
    .sort(
      (a, b) =>
        a.voucherDate.localeCompare(b.voucherDate) ||
        (a.postedAt ?? '').localeCompare(b.postedAt ?? '') ||
        a.id.localeCompare(b.id),
    );

  const matchingLines: { voucher: Voucher; line: Voucher['lines'][number] }[] = [];
  for (const voucher of posted) {
    for (const line of voucher.lines) {
      if (line.ledgerId !== ledgerId) continue;
      if (filter && line.dimensions[filter.dimension] !== filter.valueId) continue;
      if (voucher.voucherDate < from) {
        openingPaise += line.debitPaise - line.creditPaise;
      } else if (voucher.voucherDate <= to) {
        matchingLines.push({ voucher, line });
      }
    }
  }

  const tagNames = new Map<string, { code: string; name: string }>();
  for (const project of data.projects) {
    tagNames.set(project.id, { code: project.code, name: project.name });
  }
  for (const value of data.dimensionValues) {
    tagNames.set(value.id, { code: value.code, name: value.name });
  }

  let balance = openingPaise;
  const entries: LedgerEntry[] = matchingLines.map(({ voucher, line }) => {
    balance += line.debitPaise - line.creditPaise;
    const tags =
      line.tags && line.tags.length > 0
        ? line.tags
        : DIMENSIONS.flatMap(({ value: dimension }) => {
            const id = line.dimensions[dimension];
            const known = id ? tagNames.get(id) : undefined;
            return id && known ? [{ dimension, id, ...known }] : [];
          });
    return {
      voucherId: voucher.id,
      lineNo: line.lineNo,
      voucherNumber: voucher.number,
      voucherType: voucher.type,
      voucherDate: voucher.voucherDate,
      narration: voucher.narration,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
      balancePaise: balance,
      dimensions: line.dimensions,
      tags,
    };
  });

  return {
    from,
    to,
    filter,
    openingPaise,
    entries,
    closingPaise: balance,
  };
}

export function buildOfflineTrialBalance(
  data: SyncCompanyData,
  yearId: string | undefined,
  periodId: string | undefined,
  today: IsoDate,
): TrialBalance | null {
  const year = yearId
    ? data.financialYears.find((candidate) => candidate.id === yearId)
    : (currentPeriod(data.financialYears, today)?.year ?? data.financialYears[0]);
  if (!year) return null;
  const period = (periodId && year.periods.find((option) => option.id === periodId)) || null;
  const from = period?.startDate ?? year.startDate;
  const to = period?.endDate ?? year.endDate;

  const openingBy = new Map<string, number>();
  const openingStart = data.openingBalances.year?.startDate;
  if (openingStart && openingStart <= year.startDate) {
    for (const line of data.openingBalances.lines) {
      openingBy.set(
        line.ledgerId,
        (openingBy.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
    }
  }

  const movementBy = new Map<string, { debit: number; credit: number }>();
  for (const voucher of data.vouchers) {
    if (voucher.status !== 'posted') continue;
    if (voucher.voucherDate < from) {
      for (const line of voucher.lines) {
        openingBy.set(
          line.ledgerId,
          (openingBy.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
        );
      }
    } else if (voucher.voucherDate <= to) {
      for (const line of voucher.lines) {
        const current = movementBy.get(line.ledgerId) ?? { debit: 0, credit: 0 };
        current.debit += line.debitPaise;
        current.credit += line.creditPaise;
        movementBy.set(line.ledgerId, current);
      }
    }
  }

  const groupNameById = new Map(data.ledgerGroups.map((group) => [group.id, group.name]));
  const rows: TrialBalanceRow[] = data.ledgers
    .map((ledger) => {
      const openingPaise = openingBy.get(ledger.id) ?? 0;
      const { debit, credit } = movementBy.get(ledger.id) ?? { debit: 0, credit: 0 };
      return {
        ledgerId: ledger.id,
        ledgerName: ledger.name,
        groupName: groupNameById.get(ledger.groupId) ?? '',
        nature: ledger.nature,
        openingPaise,
        debitPaise: debit,
        creditPaise: credit,
        closingPaise: openingPaise + debit - credit,
      };
    })
    .filter((row) => row.openingPaise !== 0 || row.debitPaise !== 0 || row.creditPaise !== 0)
    .sort(
      (a, b) =>
        NATURE_ORDER.indexOf(a.nature) - NATURE_ORDER.indexOf(b.nature) ||
        a.groupName.localeCompare(b.groupName) ||
        a.ledgerName.localeCompare(b.ledgerName),
    );

  return { year, period, from, to, rows };
}

export function buildOfflineProfitLoss(
  data: SyncCompanyData,
  options: { year?: string; period?: string; compare?: 'previous' },
  today: IsoDate,
): ProfitLoss | null {
  const year = options.year
    ? data.financialYears.find((candidate) => candidate.id === options.year)
    : (currentPeriod(data.financialYears, today)?.year ?? data.financialYears[0]);
  if (!year) return null;
  const period = year.periods.find((option) => option.id === options.period) ?? null;
  const range: ReportRange = period
    ? { label: period.label, from: period.startDate, to: period.endDate }
    : { label: year.label, from: year.startDate, to: year.endDate };
  const comparison =
    options.compare === 'previous'
      ? period
        ? previousMonth(period.startDate)
        : previousFinancialYear(year.startDate)
      : null;

  const groupNameById = new Map(data.ledgerGroups.map((group) => [group.id, group.name]));
  const incomeExpenseLedgers = data.ledgers
    .filter((ledger) => ledger.nature === 'income' || ledger.nature === 'expense')
    .map((ledger) => ({
      id: ledger.id,
      name: ledger.name,
      nature: ledger.nature,
      groupName: groupNameById.get(ledger.groupId) ?? '',
    }));
  const targetIds = new Set(incomeExpenseLedgers.map((ledger) => ledger.id));

  const movementsInRange = (target: ReportRange): Map<string, Movement> => {
    const map = new Map<string, Movement>();
    for (const voucher of data.vouchers) {
      if (voucher.status !== 'posted') continue;
      if (voucher.voucherDate < target.from || voucher.voucherDate > target.to) continue;
      for (const line of voucher.lines) {
        if (!targetIds.has(line.ledgerId)) continue;
        const current = map.get(line.ledgerId) ?? { debitPaise: 0, creditPaise: 0 };
        current.debitPaise += line.debitPaise;
        current.creditPaise += line.creditPaise;
        map.set(line.ledgerId, current);
      }
    }
    return map;
  };

  const statement = buildProfitLoss(
    incomeExpenseLedgers,
    movementsInRange(range),
    comparison ? movementsInRange(comparison) : null,
  );
  return { year, period, range, comparison, ...statement };
}

export function buildOfflineBalanceSheet(data: SyncCompanyData, asAt: IsoDate): BalanceSheet {
  const year =
    data.financialYears.find((option) => option.startDate <= asAt && asAt <= option.endDate) ??
    null;

  const balances = new Map<string, number>();
  const openingStart = data.openingBalances.year?.startDate;
  if (openingStart && openingStart <= asAt) {
    for (const line of data.openingBalances.lines) {
      balances.set(
        line.ledgerId,
        (balances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
    }
  }

  const natureById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger.nature]));
  let currentYearNet = 0;
  for (const voucher of data.vouchers) {
    if (voucher.status !== 'posted' || voucher.voucherDate > asAt) continue;
    for (const line of voucher.lines) {
      balances.set(
        line.ledgerId,
        (balances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
      if (year && voucher.voucherDate >= year.startDate) {
        const nature = natureById.get(line.ledgerId);
        if (nature === 'income' || nature === 'expense') {
          currentYearNet += line.creditPaise - line.debitPaise;
        }
      }
    }
  }

  const groupNameById = new Map(data.ledgerGroups.map((group) => [group.id, group.name]));
  return buildBalanceSheet(
    asAt,
    year,
    data.ledgers.map((ledger) => ({
      id: ledger.id,
      name: ledger.name,
      nature: ledger.nature,
      groupName: groupNameById.get(ledger.groupId) ?? '',
      balancePaise: balances.get(ledger.id) ?? 0,
    })),
    currentYearNet,
  );
}

export function buildOfflinePartyLedger(
  data: SyncCompanyData,
  partyId: string,
): PartyLedger | null {
  if (!data.parties.some((party) => party.id === partyId)) return null;
  const natureById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger.nature]));
  const nameById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger.name]));
  const projectNameById = new Map(data.projects.map((project) => [project.id, project.name]));
  const invoiceProjectById = new Map(
    data.invoices
      .filter((invoice): invoice is typeof invoice & { projectId: string } =>
        Boolean(invoice.projectId),
      )
      .map((invoice) => [invoice.id, invoice.projectId]),
  );

  const addUniqueText = (map: Map<string, string[]>, key: string, raw: string | null | undefined) => {
    const value = (raw ?? '').trim();
    if (!value) return;
    const list = map.get(key) ?? [];
    const lower = value.toLowerCase();
    if (!list.some((item) => item.toLowerCase() === lower)) {
      list.push(value);
      map.set(key, list);
    }
  };

  const projectNamesByBill = new Map<string, Set<string>>();
  const activitiesByBill = new Map<string, string[]>();
  const workersByBill = new Map<string, number>();

  const addBillProject = (billId: string, name: string | undefined) => {
    if (!name) return;
    const set = projectNamesByBill.get(billId) ?? new Set<string>();
    set.add(name);
    projectNamesByBill.set(billId, set);
  };

  for (const project of data.projects) {
    for (const entry of project.attendance ?? []) {
      if (!entry.billedBillId) continue;
      addBillProject(entry.billedBillId, project.name);
      addUniqueText(activitiesByBill, entry.billedBillId, entry.activity);
      workersByBill.set(entry.billedBillId, (workersByBill.get(entry.billedBillId) ?? 0) + entry.workers);
    }
  }
  for (const bill of data.bills) {
    for (const line of bill.lines) {
      if (line.projectId) {
        addBillProject(bill.id, projectNameById.get(line.projectId));
      }
    }
  }

  const projectNamesByVoucher = new Map<string, Set<string>>();
  const workTypesByVoucher = new Map<string, string[]>();
  const workersByVoucher = new Map<string, number>();

  const addVoucherProject = (voucherId: string | undefined | null, name: string | undefined) => {
    if (!voucherId || !name) return;
    const set = projectNamesByVoucher.get(voucherId) ?? new Set<string>();
    set.add(name);
    projectNamesByVoucher.set(voucherId, set);
  };
  const linkVoucherToBill = (voucherId: string | undefined | null, billId: string | null, includeWorkers: boolean) => {
    if (!voucherId || !billId) return;
    for (const name of projectNamesByBill.get(billId) ?? []) {
      addVoucherProject(voucherId, name);
    }
    for (const activity of activitiesByBill.get(billId) ?? []) {
      addUniqueText(workTypesByVoucher, voucherId, activity);
    }
    if (includeWorkers) {
      const count = workersByBill.get(billId);
      if (count != null) {
        workersByVoucher.set(voucherId, (workersByVoucher.get(voucherId) ?? 0) + count);
      }
    }
  };

  for (const voucher of data.vouchers) {
    if (voucher.status !== 'posted') continue;
    for (const line of voucher.lines) {
      if (line.dimensions.project) {
        addVoucherProject(voucher.id, projectNameById.get(line.dimensions.project));
      }
    }
  }
  for (const bill of data.bills) {
    linkVoucherToBill(bill.voucher?.id, bill.id, true);
  }
  for (const payment of data.payments) {
    for (const allocation of payment.allocations) {
      linkVoucherToBill(payment.voucher?.id, allocation.billId, false);
    }
  }
  for (const invoice of data.invoices) {
    if (invoice.projectId) {
      addVoucherProject(invoice.voucher?.id, projectNameById.get(invoice.projectId));
    }
  }
  for (const receipt of data.receipts) {
    if (receipt.projectId) {
      addVoucherProject(receipt.voucher?.id, projectNameById.get(receipt.projectId));
    }
    for (const allocation of receipt.allocations) {
      const invProjectId = invoiceProjectById.get(allocation.invoiceId);
      if (invProjectId) {
        addVoucherProject(receipt.voucher?.id, projectNameById.get(invProjectId));
      }
    }
  }
  for (const netting of data.nettings) {
    linkVoucherToBill(netting.voucher?.id, netting.payable.billId, false);
    if (netting.receivable.invoiceId) {
      const invProjectId = invoiceProjectById.get(netting.receivable.invoiceId);
      if (invProjectId) {
        addVoucherProject(netting.voucher?.id, projectNameById.get(invProjectId));
      }
    }
  }

  const lines = data.vouchers
    .filter((voucher) => voucher.status === 'posted')
    .flatMap((voucher) => {
      const projectSet = projectNamesByVoucher.get(voucher.id);
      const workTypes = workTypesByVoucher.get(voucher.id);
      const projectName = projectSet && projectSet.size > 0 ? [...projectSet].join(', ') : null;
      const workType = workTypes && workTypes.length > 0 ? workTypes.join(', ') : null;
      const workers = workersByVoucher.get(voucher.id) ?? null;
      return voucher.lines
        .filter((line) => line.partyId === partyId)
        .map((line) => ({
          voucherId: voucher.id,
          voucherNumber: voucher.number,
          voucherType: voucher.type,
          voucherDate: voucher.voucherDate,
          narration: voucher.narration,
          lineNo: line.lineNo,
          ledgerName: nameById.get(line.ledgerId) ?? line.ledgerName,
          ledgerNature: natureById.get(line.ledgerId) ?? ('asset' as LedgerNature),
          debitPaise: line.debitPaise,
          creditPaise: line.creditPaise,
          projectName,
          workType,
          workers,
        }));
    });
  return buildPartyLedger(lines);
}

export function buildOfflineVoucherSummaries(data: SyncCompanyData): VoucherSummary[] {
  return [...data.vouchers]
    .sort((a, b) => b.voucherDate.localeCompare(a.voucherDate) || b.id.localeCompare(a.id))
    .slice(0, 1000)
    .map((voucher) => ({
      id: voucher.id,
      type: voucher.type,
      status: voucher.status,
      number: voucher.number,
      voucherDate: voucher.voucherDate,
      narration: voucher.narration,
      totalPaise: voucherTotals(voucher.lines).debit,
    }));
}

/**
 * Computes Old balance -> Received/Paid -> Total new balance snapshots for party lines on
 * offline receipt and payment vouchers using cached posted vouchers prior to `voucher`.
 */
export function attachOfflineVoucherPartyBalances(
  data: SyncCompanyData,
  voucher: Voucher,
): Voucher {
  if (voucher.type !== 'receipt' && voucher.type !== 'payment') return voucher;
  const ledgerNatureById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger.nature]));
  const partyNameById = new Map(data.parties.map((party) => [party.id, partyLabel(party)]));
  const grouped = new Map<
    string,
    {
      partyId: string;
      partyName: string;
      side: PartyAccountSide;
      voucherDebitPaise: number;
      voucherCreditPaise: number;
    }
  >();

  for (const line of voucher.lines) {
    if (!line.partyId) continue;
    const nature = ledgerNatureById.get(line.ledgerId);
    if (!nature) continue;
    const side = partySide(nature);
    if (side !== 'receivable' && side !== 'payable') continue;
    const key = `${line.partyId}:${side}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.voucherDebitPaise += line.debitPaise;
      existing.voucherCreditPaise += line.creditPaise;
    } else {
      grouped.set(key, {
        partyId: line.partyId,
        partyName: line.partyName ?? partyNameById.get(line.partyId) ?? line.partyId,
        side,
        voucherDebitPaise: line.debitPaise,
        voucherCreditPaise: line.creditPaise,
      });
    }
  }

  if (grouped.size === 0) return voucher;

  const oldBalanceByKey = new Map<string, number>();
  for (const candidate of data.vouchers) {
    if (!isVoucherBefore(candidate, voucher)) continue;
    for (const line of candidate.lines) {
      if (!line.partyId) continue;
      const nature = ledgerNatureById.get(line.ledgerId);
      if (!nature) continue;
      const side = partySide(nature);
      const key = `${line.partyId}:${side}`;
      if (!grouped.has(key)) continue;
      oldBalanceByKey.set(key, (oldBalanceByKey.get(key) ?? 0) + line.debitPaise - line.creditPaise);
    }
  }

  const partyBalances: VoucherPartyBalance[] = [...grouped.entries()].map(([key, item]) => {
    const oldBalancePaise = oldBalanceByKey.get(key) ?? 0;
    return {
      partyId: item.partyId,
      partyName: item.partyName,
      side: item.side,
      oldBalancePaise,
      voucherDebitPaise: item.voucherDebitPaise,
      voucherCreditPaise: item.voucherCreditPaise,
      newBalancePaise: oldBalancePaise + item.voucherDebitPaise - item.voucherCreditPaise,
    };
  });

  return { ...voucher, partyBalances };
}

export function buildOfflineBillSummaries(data: SyncCompanyData): BillSummary[] {
  return [...data.bills]
    .sort(
      (a, b) =>
        b.invoiceDate.localeCompare(a.invoiceDate) || b.createdAt.localeCompare(a.createdAt),
    )
    .map((bill) => ({
      id: bill.id,
      partyId: bill.partyId,
      partyName: bill.partyName,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      dueDate: bill.dueDate,
      status: bill.status,
      supplierGstin: bill.supplierGstin ?? '',
      placeOfSupply: bill.placeOfSupply ?? '',
      interState: bill.interState ?? false,
      ...resolveStoredGstSplit(bill.taxPaise, bill.interState ?? false, bill),
      inputTaxEligible: bill.inputTaxEligible ?? true,
      inputTaxIneligibleReason: bill.inputTaxIneligibleReason ?? '',
      eligibleInputTaxPaise:
        bill.inputTaxEligible === false ? 0 : bill.taxPaise,
      ineligibleInputTaxPaise:
        bill.inputTaxEligible === false ? bill.taxPaise : 0,
      subtotalPaise: bill.subtotalPaise,
      taxPaise: bill.taxPaise,
      totalPaise: bill.totalPaise,
      tdsPaise: bill.tdsPaise,
      paidPaise: bill.paidPaise,
      debitNotePaise: bill.debitNotePaise,
      nettedPaise: bill.nettedPaise,
    }));
}

export function buildOfflinePayables(data: SyncCompanyData): PayableBill[] {
  const partyById = new Map(data.parties.map((party) => [party.id, party]));
  return data.bills
    .filter((bill) => bill.status === 'posted')
    .map((bill): PayableBill => {
      const party = partyById.get(bill.partyId);
      const outstandingPaise = billOutstanding(bill);
      return {
        billId: bill.id,
        partyId: bill.partyId,
        partyName: party ? partyLabel(party) : bill.partyName,
        partyType: party?.type ?? 'supplier',
        supplierInvoiceNumber: bill.supplierInvoiceNumber,
        invoiceDate: bill.invoiceDate,
        dueDate: bill.dueDate,
        totalPaise: bill.totalPaise,
        tdsPaise: bill.tdsPaise,
        paidPaise: bill.paidPaise,
        outstandingPaise,
      };
    })
    .filter((bill) => bill.outstandingPaise > 0);
}

export function buildOfflineOpenBills(data: SyncCompanyData, partyId: string): OpenBill[] {
  const voucherById = new Map(data.vouchers.map((voucher) => [voucher.id, voucher]));
  const projectNameById = new Map(data.projects.map((project) => [project.id, project.name]));
  const attendanceByBillId = new Map<
    string,
    { workers: number; hoursCenti: number; projectNames: Set<string> }
  >();
  for (const project of data.projects) {
    for (const entry of project.attendance ?? []) {
      if (!entry.billedBillId) continue;
      const current = attendanceByBillId.get(entry.billedBillId) ?? {
        workers: 0,
        hoursCenti: 0,
        projectNames: new Set<string>(),
      };
      current.workers += entry.workers;
      current.hoursCenti += entry.hoursCenti;
      if (project.name) current.projectNames.add(project.name);
      attendanceByBillId.set(entry.billedBillId, current);
    }
  }
  return data.bills
    .filter((bill) => bill.status === 'posted' && bill.partyId === partyId)
    .sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceDate.localeCompare(b.invoiceDate),
    )
    .map((bill): OpenBill => {
      const voucher = bill.voucher ? voucherById.get(bill.voucher.id) : undefined;
      const payableLine = voucher?.lines.find(
        (line) => line.creditPaise > 0 && line.partyId === bill.partyId,
      );
      const attendance = attendanceByBillId.get(bill.id);
      const projectNames = new Set<string>(attendance?.projectNames ?? []);
      for (const line of bill.lines) {
        if (!line.projectId) continue;
        const name = projectNameById.get(line.projectId);
        if (name) projectNames.add(name);
      }
      return {
        billId: bill.id,
        partyId: bill.partyId,
        supplierInvoiceNumber: bill.supplierInvoiceNumber,
        invoiceDate: bill.invoiceDate,
        dueDate: bill.dueDate,
        totalPaise: bill.totalPaise,
        paidPaise: bill.paidPaise,
        outstandingPaise: billOutstanding(bill),
        payableLedgerId: payableLine?.ledgerId ?? '',
        projectName: projectNames.size > 0 ? [...projectNames].join(', ') : null,
        totalLabours: attendance ? attendance.workers : null,
        totalHoursCenti: attendance ? attendance.hoursCenti : null,
      };
    })
    .filter((bill) => bill.outstandingPaise > 0);
}

export function buildOfflinePaymentSummaries(data: SyncCompanyData): PaymentSummary[] {
  return [...data.payments]
    .sort(
      (a, b) =>
        b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt),
    )
    .map((payment) => ({
      id: payment.id,
      partyId: payment.partyId,
      partyName: payment.partyName,
      paymentDate: payment.paymentDate,
      mode: payment.mode,
      reference: payment.reference,
      bankReference: payment.bankReference ?? '',
      chequeDate: payment.chequeDate ?? null,
      attachmentCount: payment.attachmentCount ?? 0,
      amountPaise: payment.amountPaise,
      billPaymentPaise: payment.billPaymentPaise ?? payment.amountPaise - (payment.advancePaise ?? 0),
      advancePaise: payment.advancePaise ?? 0,
      advanceAdjustedPaise: payment.advanceAdjustedPaise ?? 0,
      advanceRemainingPaise: payment.advanceRemainingPaise ?? 0,
      voucher: payment.voucher,
    }));
}

export function buildOfflineInvoiceSummaries(data: SyncCompanyData): InvoiceSummary[] {
  return [...data.invoices]
    .sort(
      (a, b) =>
        b.invoiceDate.localeCompare(a.invoiceDate) ||
        b.invoiceNumber.localeCompare(a.invoiceNumber),
    )
    .map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      partyId: invoice.partyId,
      partyName: invoice.partyName,
      customerGstin: invoice.customerGstin ?? '',
      placeOfSupply: invoice.placeOfSupply,
      interState: invoice.interState,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      projectId: invoice.projectId,
      projectName: invoice.projectName,
      status: invoice.status,
      billingMode: invoice.billingMode ?? 'standard',
      billingMarkupType: invoice.billingMarkupType ?? 'none',
      billingMarkupRateBp: invoice.billingMarkupRateBp ?? 0,
      markupPaise: invoice.markupPaise ?? 0,
      subtotalPaise: invoice.subtotalPaise,
      taxPaise: invoice.taxPaise,
      totalPaise: invoice.totalPaise,
      retentionRateBp: invoice.retentionRateBp,
      retentionPaise: invoice.retentionPaise,
      retentionReleaseDate: invoice.retentionReleaseDate,
      retentionReleasedPaise: invoice.retentionReleasedPaise,
      ...resolveStoredGstSplit(invoice.taxPaise, invoice.interState, invoice),
      receivedPaise: invoice.receivedPaise,
      creditNotePaise: invoice.creditNotePaise,
      nettedPaise: invoice.nettedPaise,
    }));
}

export function buildOfflineOpenInvoices(data: SyncCompanyData, partyId: string): OpenInvoice[] {
  const voucherById = new Map(data.vouchers.map((voucher) => [voucher.id, voucher]));
  return data.invoices
    .filter((invoice) => invoice.status === 'posted' && invoice.partyId === partyId)
    .sort(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) ||
        a.invoiceDate.localeCompare(b.invoiceDate) ||
        a.invoiceNumber.localeCompare(b.invoiceNumber),
    )
    .map((invoice): OpenInvoice => {
      const voucher = invoice.voucher ? voucherById.get(invoice.voucher.id) : undefined;
      const receivableLine = voucher?.lines.find(
        (line) => line.debitPaise > 0 && line.partyId === invoice.partyId,
      );
      return {
        invoiceId: invoice.id,
        partyId: invoice.partyId,
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: invoice.invoiceDate,
        dueDate: invoice.dueDate,
        totalPaise: invoice.totalPaise,
        outstandingPaise: invoiceOutstanding(invoice),
        receivableLedgerId: receivableLine?.ledgerId ?? '',
      };
    })
    .filter((invoice) => invoice.outstandingPaise > 0);
}

export function buildOfflineReceiptSummaries(
  data: SyncCompanyData,
  options?: { partyId?: string; unallocatedOnly?: boolean },
): ReceiptSummary[] {
  return [...data.receipts]
    .filter((receipt) => {
      if (options?.partyId && receipt.partyId !== options.partyId) return false;
      if (options?.unallocatedOnly && receipt.unallocatedPaise <= 0) return false;
      return true;
    })
    .sort(
      (a, b) =>
        b.receiptDate.localeCompare(a.receiptDate) || b.createdAt.localeCompare(a.createdAt),
    )
    .map((receipt) => ({
      id: receipt.id,
      partyId: receipt.partyId,
      partyName: receipt.partyName,
      receiptDate: receipt.receiptDate,
      mode: receipt.mode,
      reference: receipt.reference,
      bankReference: receipt.bankReference ?? '',
      chequeDate: receipt.chequeDate ?? null,
      attachmentCount: receipt.attachmentCount ?? 0,
      amountPaise: receipt.amountPaise,
      allocatedPaise: receipt.allocatedPaise,
      unallocatedPaise: receiptUnallocated(receipt.amountPaise, receipt.allocatedPaise),
      voucher: receipt.voucher,
    }));
}

export function buildOfflineNettingSummaries(
  data: SyncCompanyData,
  partyId?: string,
): NettingSummary[] {
  return [...data.nettings]
    .filter((netting) => !partyId || netting.partyId === partyId)
    .sort(
      (a, b) =>
        b.nettingDate.localeCompare(a.nettingDate) ||
        b.nettingNumber.localeCompare(a.nettingNumber),
    )
    .map((netting) => ({
      id: netting.id,
      nettingNumber: netting.nettingNumber,
      partyId: netting.partyId,
      partyName: netting.partyName,
      nettingDate: netting.nettingDate,
      amountPaise: netting.amountPaise,
      status: netting.status,
      payable: {
        source: netting.payable.source,
        billId: netting.payable.billId,
        voucherId: netting.payable.voucherId,
        label: netting.payable.label,
        ledgerName: netting.payable.ledgerName,
      },
      receivable: {
        source: netting.receivable.source,
        invoiceId: netting.receivable.invoiceId,
        voucherId: netting.receivable.voucherId,
        label: netting.receivable.label,
        ledgerName: netting.receivable.ledgerName,
      },
      voucher: netting.voucher,
    }));
}

export function buildOfflineNettingOpenItems(
  data: SyncCompanyData,
  partyId: string,
): NettingOpenItems {
  const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
  const voucherById = new Map(data.vouchers.map((voucher) => [voucher.id, voucher]));
  const payables: OpenPayableItem[] = [];
  const receivables: OpenReceivableItem[] = [];

  for (const bill of data.bills) {
    if (bill.status !== 'posted' || bill.partyId !== partyId) continue;
    const outstandingPaise = billOutstanding(bill);
    if (outstandingPaise <= 0) continue;
    const voucher = bill.voucher ? voucherById.get(bill.voucher.id) : undefined;
    const payableLine = voucher?.lines.find(
      (line) => line.creditPaise > 0 && line.partyId === partyId,
    );
    const ledgerId = payableLine?.ledgerId ?? '';
    const voucherId = bill.voucher?.id ?? '';
    payables.push({
      key: openPayableKey({ source: 'bill', billId: bill.id, voucherId, ledgerId }),
      source: 'bill',
      billId: bill.id,
      voucherId,
      label: `Bill ${bill.supplierInvoiceNumber}`,
      documentNumber: bill.supplierInvoiceNumber,
      documentDate: bill.invoiceDate,
      narration: bill.narration,
      ledgerId,
      ledgerName: ledgerById.get(ledgerId)?.name ?? payableLine?.ledgerName ?? '',
      projectIds: [
        ...new Set(
          bill.lines.map((line) => line.projectId).filter((id): id is string => Boolean(id)),
        ),
      ],
      originalPaise: bill.totalPaise - bill.tdsPaise,
      outstandingPaise,
    });
  }

  for (const invoice of data.invoices) {
    if (invoice.status !== 'posted' || invoice.partyId !== partyId) continue;
    const outstandingPaise = invoiceOutstanding(invoice);
    if (outstandingPaise <= 0) continue;
    const voucher = invoice.voucher ? voucherById.get(invoice.voucher.id) : undefined;
    const receivableLine = voucher?.lines.find(
      (line) => line.debitPaise > 0 && line.partyId === partyId,
    );
    const ledgerId = receivableLine?.ledgerId ?? '';
    const voucherId = invoice.voucher?.id ?? '';
    receivables.push({
      key: openReceivableKey({ source: 'invoice', invoiceId: invoice.id, voucherId, ledgerId }),
      source: 'invoice',
      invoiceId: invoice.id,
      voucherId,
      label: `Invoice ${invoice.invoiceNumber}`,
      documentNumber: invoice.invoiceNumber,
      documentDate: invoice.invoiceDate,
      narration: invoice.narration,
      ledgerId,
      ledgerName: ledgerById.get(ledgerId)?.name ?? receivableLine?.ledgerName ?? '',
      projectIds: invoice.projectId ? [invoice.projectId] : [],
      originalPaise: invoice.totalPaise - invoice.retentionPaise,
      outstandingPaise,
    });
  }

  return { payables, receivables };
}

export function buildOfflineRecurringReminders(
  data: SyncCompanyData,
  asOf: IsoDate,
): RecurringBillReminder[] {
  return data.recurringBills
    .map((template) => recurringReminder(template, asOf))
    .filter((reminder): reminder is RecurringBillReminder => reminder !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

export function buildOfflineRecurringDetail(
  data: SyncCompanyData,
  recurringBillId: string,
): RecurringBillDetail | null {
  const template = data.recurringBills.find((item) => item.id === recurringBillId);
  if (!template) return null;
  const bills = data.bills
    .filter((bill) => bill.recurringBillId === recurringBillId)
    .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))
    .map((bill) => ({
      id: bill.id,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      totalPaise: bill.totalPaise,
      status: bill.status,
      statusLabel: BILL_STATUS_LABELS[bill.status],
    }));
  const history = data.auditEntries
    .filter((item) => item.entityType === 'recurring_bill' && item.entityId === recurringBillId)
    .map((item) => item.entry);
  return { template, bills, history };
}

export function buildOfflineAgeingReport(
  data: SyncCompanyData,
  query: { asAt: IsoDate; projectId?: string; partyId?: string },
  userId: string,
): { kind: 'ok'; report: AgeingReport } | { kind: 'not-found' } | { kind: 'forbidden' } {
  const projectLabels = new Map(
    data.projects.map((project) => [project.id, `${project.code} — ${project.name}`]),
  );
  if (query.projectId) {
    const project = data.projects.find((item) => item.id === query.projectId);
    if (!project) return { kind: 'not-found' };
    if (
      isProjectScoped(data.summary.role) &&
      !project.members.some((member) => member.userId === userId)
    ) {
      return { kind: 'forbidden' };
    }
  }

  const partyById = new Map(data.parties.map((party) => [party.id, party]));
  const { asAt, projectId, partyId } = query;

  const billInputs: AgeingBillInput[] = data.bills
    .filter(
      (bill) =>
        bill.status === 'posted' &&
        bill.invoiceDate <= asAt &&
        (!partyId || bill.partyId === partyId),
    )
    .map((bill) => {
      const party = partyById.get(bill.partyId);
      const paidPaise = bill.payments
        .filter((payment) => payment.paymentDate <= asAt)
        .reduce((sum, payment) => sum + payment.amountPaise, 0);
      const debitNotePaise = bill.debitNotes
        .filter((note) => note.noteDate <= asAt)
        .reduce((sum, note) => sum + note.totalPaise, 0);
      const nettedPaise = bill.nettings
        .filter((netting) => netting.nettingDate <= asAt)
        .reduce((sum, netting) => sum + netting.amountPaise, 0);
      return {
        billId: bill.id,
        partyId: bill.partyId,
        partyName: party ? partyLabel(party) : bill.partyName,
        partyType: party?.type ?? 'supplier',
        supplierInvoiceNumber: bill.supplierInvoiceNumber,
        invoiceDate: bill.invoiceDate,
        dueDate: bill.dueDate,
        totalPaise: bill.totalPaise,
        tdsPaise: bill.tdsPaise,
        paidPaise,
        debitNotePaise,
        nettedPaise,
        lines: bill.lines.map((line) => ({
          lineNo: line.lineNo,
          amountPaise: line.amountPaise,
          taxPaise: line.taxPaise,
          projectId: line.projectId ?? null,
          projectLabel: line.projectId ? (projectLabels.get(line.projectId) ?? null) : null,
        })),
      };
    });

  const invoiceInputs: AgeingInvoiceInput[] = data.invoices
    .filter(
      (invoice) =>
        invoice.status === 'posted' &&
        invoice.invoiceDate <= asAt &&
        (!projectId || invoice.projectId === projectId) &&
        (!partyId || invoice.partyId === partyId),
    )
    .map((invoice) => {
      const party = partyById.get(invoice.partyId);
      const receivedPaise = invoice.receipts
        .filter((receipt) => receipt.receiptDate <= asAt)
        .reduce((sum, receipt) => sum + receipt.amountPaise, 0);
      const creditNotePaise = invoice.creditNotes
        .filter((note) => note.noteDate <= asAt)
        .reduce((sum, note) => sum + note.totalPaise, 0);
      const retentionReleasedPaise = invoice.retentionReleases
        .filter((release) => release.releaseDate <= asAt)
        .reduce((sum, release) => sum + release.amountPaise, 0);
      const nettedPaise = invoice.nettings
        .filter((netting) => netting.nettingDate <= asAt)
        .reduce((sum, netting) => sum + netting.amountPaise, 0);
      return {
        invoiceId: invoice.id,
        partyId: invoice.partyId,
        partyName: party ? partyLabel(party) : invoice.partyName,
        partyType: party?.type ?? 'customer',
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: invoice.invoiceDate,
        dueDate: invoice.dueDate,
        projectId: invoice.projectId,
        projectLabel: invoice.projectId ? (projectLabels.get(invoice.projectId) ?? null) : null,
        totalPaise: invoice.totalPaise,
        retentionPaise: invoice.retentionPaise,
        receivedPaise,
        creditNotePaise,
        retentionReleasedPaise,
        nettedPaise,
      };
    });

  let unallocatedReceiptsPaise = 0;
  if (!projectId) {
    for (const receipt of data.receipts) {
      if (receipt.receiptDate > asAt) continue;
      if (partyId && receipt.partyId !== partyId) continue;
      const allocatedAsAt = receipt.allocations
        .filter((allocation) => allocation.invoiceDate <= asAt)
        .reduce((sum, allocation) => sum + allocation.amountPaise, 0);
      unallocatedReceiptsPaise += Math.max(0, receipt.amountPaise - allocatedAsAt);
    }
  }

  const filter = { projectId: projectId ?? null, partyId: partyId ?? null };
  const payables = buildPayablesAgeing(billInputs, asAt, filter);
  const receivables = buildReceivablesAgeing(invoiceInputs, asAt, filter);
  return {
    kind: 'ok',
    report: {
      asAt,
      projectId: projectId ?? null,
      projectLabel: projectId ? (projectLabels.get(projectId) ?? null) : null,
      payables,
      receivables: {
        ...receivables,
        unallocatedReceiptsPaise,
      },
    },
  };
}

export function buildOfflineProjects(data: SyncCompanyData, userId: string): Project[] {
  const visible = isProjectScoped(data.summary.role)
    ? data.projects.filter((project) => project.members.some((member) => member.userId === userId))
    : data.projects;
  return visible
    .map((project): Project => {
      const budgets = normalizeProjectBudgets(project.budgets);
      return {
        id: project.id,
        companyId: project.companyId,
        code: project.code,
        name: project.name,
        status: project.status,
        clientId: project.clientId ?? null,
        clientName: project.clientName ?? null,
        location: project.location ?? '',
        managerUserId: project.managerUserId ?? null,
        managerName: project.managerName ?? null,
        contractValuePaise: project.contractValuePaise ?? 0,
        billingMarkupType: project.billingMarkupType ?? 'none',
        billingMarkupRateBp: project.billingMarkupRateBp ?? 0,
        billingMarkupFixedPaise: project.billingMarkupFixedPaise ?? 0,
        startDate: project.startDate ?? null,
        endDate: project.endDate ?? null,
        notes: project.notes ?? '',
        budgets,
        totalBudgetPaise: project.totalBudgetPaise ?? totalProjectBudgetPaise(budgets),
        siteCount: project.siteCount ?? project.sites?.length ?? 0,
        createdAt: project.createdAt,
        ...(project.updatedAt ? { updatedAt: project.updatedAt } : {}),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function buildOfflineOfficeExpenseSummaries(
  data: SyncCompanyData,
  filter?: { categoryId?: string; status?: OfficeExpenseStatus },
): OfficeExpenseSummary[] {
  const policies = data.expensePolicies ?? [];
  return [...data.officeExpenses]
    .filter((expense) => {
      if (filter?.categoryId && expense.categoryId !== filter.categoryId) return false;
      if (filter?.status && expense.status !== filter.status) return false;
      return true;
    })
    .sort(
      (a, b) =>
        b.expenseDate.localeCompare(a.expenseDate) ||
        b.expenseNumber.localeCompare(a.expenseNumber),
    )
    .map((expense) => {
      const attachmentCount =
        expense.attachmentCount ?? data.expenseAttachments[expense.id]?.length ?? 0;
      const policyFlags =
        expense.policyFlags ??
        evaluateOfficeExpensePolicy(expense, policies, attachmentCount).flags;
      return {
        id: expense.id,
        expenseNumber: expense.expenseNumber,
        expenseDate: expense.expenseDate,
        categoryId: expense.categoryId,
        categoryName: expense.categoryName,
        expenseLedgerId: expense.expenseLedgerId,
        expenseLedgerName: expense.expenseLedgerName,
        partyId: expense.partyId,
        partyName: expense.partyName,
        vendorName: expense.vendorName,
        payeeLabel: expense.payeeLabel,
        reference: expense.reference,
        description: expense.description,
        status: expense.status,
        amountPaise: expense.amountPaise,
        taxRate: expense.taxRate,
        taxPaise: expense.taxPaise,
        vendorGstin: expense.vendorGstin ?? '',
        placeOfSupply: expense.placeOfSupply ?? '',
        interState: expense.interState ?? false,
        ...resolveStoredGstSplit(expense.taxPaise, expense.interState ?? false, expense),
        inputTaxEligible: expense.inputTaxEligible ?? true,
        inputTaxIneligibleReason: expense.inputTaxIneligibleReason ?? '',
        eligibleInputTaxPaise: expense.inputTaxEligible === false ? 0 : expense.taxPaise,
        ineligibleInputTaxPaise: expense.inputTaxEligible === false ? expense.taxPaise : 0,
        totalPaise: expense.totalPaise,
        departmentId: expense.departmentId,
        departmentName: expense.departmentName,
        projectId: expense.projectId,
        projectName: expense.projectName,
        siteId: expense.siteId,
        siteName: expense.siteId ? expense.siteName : null,
        costCategory: expense.costCategory ?? null,
        billableStatus: normalizeBillableStatus(expense.billableStatus),
        clientId: expense.clientId ?? null,
        clientName: expense.clientName ?? null,
        billedInvoiceId: expense.billedInvoiceId ?? null,
        billedInvoiceNumber: expense.billedInvoiceNumber ?? null,
        attachmentCount,
        policyFlags,
        voucher: expense.voucher,
      };
    });
}

export function buildOfflineExpenseClaimSummaries(
  data: SyncCompanyData,
  filter?: { employeeId?: string; status?: ClaimStatus },
): ExpenseClaimSummary[] {
  const policies = data.expensePolicies ?? [];
  return [...data.expenseClaims]
    .filter((claim) => {
      if (filter?.employeeId && claim.employeeId !== filter.employeeId) return false;
      if (filter?.status && claim.status !== filter.status) return false;
      return true;
    })
    .sort(
      (a, b) => b.fromDate.localeCompare(a.fromDate) || b.claimNumber.localeCompare(a.claimNumber),
    )
    .map((claim) => ({
      id: claim.id,
      claimNumber: claim.claimNumber,
      employeeId: claim.employeeId,
      employeeCode: claim.employeeCode,
      employeeName: claim.employeeName,
      employeeGradeId: claim.employeeGradeId,
      employeeGradeCode: claim.employeeGradeCode,
      employeeGradeName: claim.employeeGradeName,
      method: claim.method,
      fromDate: claim.fromDate,
      toDate: claim.toDate,
      purpose: claim.purpose,
      origin: claim.origin,
      destination: claim.destination,
      departmentId: claim.departmentId,
      departmentName: claim.departmentName,
      projectId: claim.projectId,
      projectName: claim.projectName,
      siteId: claim.siteId,
      siteName: claim.siteId ? claim.siteName : null,
      billableStatus: normalizeBillableStatus(claim.billableStatus),
      clientId: claim.clientId ?? null,
      clientName: claim.clientName ?? null,
      billedInvoiceId: claim.billedInvoiceId ?? null,
      billedInvoiceNumber: claim.billedInvoiceNumber ?? null,
      totalPaise: claim.totalPaise,
      advanceAppliedPaise: claim.advanceAppliedPaise ?? 0,
      lineCount: claim.lineCount,
      missingReceiptCount: claim.missingReceiptCount,
      policyFlags:
        claim.policyFlags ?? evaluateClaimPolicy(claim, claim.employeeGradeId, policies).flags,
      status: claim.status,
      voucher: claim.voucher,
      settlementVoucher: claim.settlementVoucher ?? null,
    }));
}

export function buildOfflineEmployeeAdvanceSummaries(
  data: SyncCompanyData,
  filter?: { employeeId?: string; status?: AdvanceStatus },
): EmployeeAdvanceSummary[] {
  return [...data.employeeAdvances]
    .filter((advance) => {
      if (filter?.employeeId && advance.employeeId !== filter.employeeId) return false;
      if (filter?.status && advance.status !== filter.status) return false;
      return true;
    })
    .sort(
      (a, b) =>
        b.advanceDate.localeCompare(a.advanceDate) ||
        b.advanceNumber.localeCompare(a.advanceNumber),
    )
    .map((advance) => ({
      id: advance.id,
      advanceNumber: advance.advanceNumber,
      employeeId: advance.employeeId,
      employeeCode: advance.employeeCode,
      employeeName: advance.employeeName,
      advanceDate: advance.advanceDate,
      purpose: advance.purpose,
      amountPaise: advance.amountPaise,
      settledPaise: advance.settledPaise,
      outstandingPaise: advance.outstandingPaise,
      status: advance.status,
      mode: advance.mode,
      reference: advance.reference,
      paidFromLedgerId: advance.paidFromLedgerId,
      paidFromLedgerName: advance.paidFromLedgerName,
      advanceLedgerId: advance.advanceLedgerId,
      advanceLedgerName: advance.advanceLedgerName,
      departmentId: advance.departmentId,
      departmentName: advance.departmentName,
      projectId: advance.projectId,
      projectName: advance.projectName,
      siteId: advance.siteId,
      siteName: advance.siteName,
      voucher: advance.voucher,
      createdAt: advance.createdAt,
    }));
}

export function buildOfflineEmployeeReimbursementSummaries(
  data: SyncCompanyData,
  filter?: { employeeId?: string },
): EmployeeReimbursementSummary[] {
  return [...data.reimbursementPayments]
    .filter((item) => !filter?.employeeId || item.employeeId === filter.employeeId)
    .sort(
      (a, b) =>
        b.paymentDate.localeCompare(a.paymentDate) ||
        b.reimbursementNumber.localeCompare(a.reimbursementNumber),
    )
    .map((item) => ({
      id: item.id,
      reimbursementNumber: item.reimbursementNumber,
      employeeId: item.employeeId,
      employeeCode: item.employeeCode,
      employeeName: item.employeeName,
      paymentDate: item.paymentDate,
      mode: item.mode,
      reference: item.reference,
      paidFromLedgerId: item.paidFromLedgerId,
      paidFromLedgerName: item.paidFromLedgerName,
      amountPaise: item.amountPaise,
      claimCount: item.claimCount,
      claimNumbers: item.claimNumbers,
      voucher: item.voucher,
      createdAt: item.createdAt,
    }));
}

export function buildOfflinePayableClaims(
  data: SyncCompanyData,
  filter?: { employeeId?: string },
): PayableClaim[] {
  return [...data.expenseClaims]
    .filter((claim) => {
      if (filter?.employeeId && claim.employeeId !== filter.employeeId) return false;
      return isClaimReimbursementPayable(claim);
    })
    .sort((a, b) => a.toDate.localeCompare(b.toDate) || a.claimNumber.localeCompare(b.claimNumber))
    .map((claim): PayableClaim => ({
      claimId: claim.id,
      claimNumber: claim.claimNumber,
      employeeId: claim.employeeId,
      employeeCode: claim.employeeCode,
      employeeName: claim.employeeName,
      fromDate: claim.fromDate,
      toDate: claim.toDate,
      purpose: claim.purpose,
      origin: claim.origin,
      destination: claim.destination,
      status: claim.status as 'draft' | 'posted',
      totalPaise: claim.totalPaise,
      advanceAppliedPaise: claim.advanceAppliedPaise ?? 0,
      payablePaise: claimSettlementPayablePaise(claim),
      paidFromLedgerId: claim.paidFromLedgerId,
      paidFromLedgerName: claim.paidFromLedgerName,
      anyLineMissingLedger: claim.lines.some((line) => !line.ledgerId),
      projectId: claim.projectId,
      projectName: claim.projectName,
    }));
}

export function buildOfflinePettyCashFundSummaries(
  data: SyncCompanyData,
  filter?: { custodianId?: string; activeOnly?: boolean },
): PettyCashFundSummary[] {
  return [...(data.pettyCashFunds ?? [])]
    .filter((fund) => {
      if (filter?.custodianId && fund.custodianId !== filter.custodianId) return false;
      if (filter?.activeOnly && !fund.active) return false;
      return true;
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
    .map(toPettyCashFundSummary);
}

export function buildOfflineBillableCosts(
  data: SyncCompanyData,
  filter?: BillableCostFilter,
): BillableCostsResponse {
  const expenses = buildOfflineOfficeExpenseSummaries(data).map(officeExpenseToBillableCostItem);
  const claims = buildOfflineExpenseClaimSummaries(data).map(expenseClaimToBillableCostItem);
  const pettyCash = (data.pettyCashFunds ?? []).flatMap((fund) =>
    fund.entries.map((entry) => pettyCashEntryToBillableCostItem(entry, fund)),
  );
  const projectLabelById = new Map(
    data.projects.map((project) => [project.id, `${project.code} · ${project.name}`]),
  );
  const siteLabelById = new Map(
    data.dimensionValues
      .filter((item) => item.kind === 'site')
      .map((item) => [item.id, item.code ? `${item.code} · ${item.name}` : item.name]),
  );
  const billLineItems = data.bills.flatMap((bill) =>
    bill.lines.map((line) =>
      billLineToBillableCostItem(bill, line, {
        projectName: line.projectId ? (projectLabelById.get(line.projectId) ?? null) : null,
        siteName: line.siteId ? (siteLabelById.get(line.siteId) ?? null) : null,
      }),
    ),
  );
  const materialItems = data.projects.flatMap((project) =>
    (project.materialMovements ?? []).map((movement) =>
      materialIssueToBillableCostItem(movement, {
        name: `${project.code} · ${project.name}`,
        clientId: project.clientId ?? null,
        clientName: project.clientName ?? null,
      }),
    ),
  );
  const equipmentItems = data.projects.flatMap((project) =>
    (project.equipmentHires ?? []).map((hire) =>
      equipmentHireToBillableCostItem(hire, {
        name: `${project.code} · ${project.name}`,
        clientId: project.clientId ?? null,
        clientName: project.clientName ?? null,
      }),
    ),
  );
  return buildBillableCostsResponse(
    [...expenses, ...claims, ...pettyCash, ...billLineItems, ...materialItems, ...equipmentItems],
    filter,
  );
}

export function buildOfflineExpenseReport(
  data: SyncCompanyData,
  query: Partial<ExpenseReportFilters>,
  userId: string,
):
  | { kind: 'ok'; report: ExpenseReport }
  | { kind: 'not-found'; message: string }
  | { kind: 'forbidden' }
  | { kind: 'invalid-range'; message: string } {
  const projectId = query.projectId?.trim() || null;
  if (projectId) {
    const project = data.projects.find((item) => item.id === projectId);
    if (!project) {
      return { kind: 'not-found', message: 'Project not found.' };
    }
    if (
      isProjectScoped(data.summary.role) &&
      !project.members.some((member) => member.userId === userId)
    ) {
      return { kind: 'forbidden' };
    }
  }

  const range = resolveExpenseReportDateRange(query, data.financialYears);
  if (range.kind === 'period-not-found') {
    return { kind: 'not-found', message: 'Accounting period not found.' };
  }
  if (range.kind === 'invalid-range') {
    return range;
  }

  const projectLabels = new Map(
    data.projects.map((project) => [project.id, `${project.code} · ${project.name}`]),
  );
  const siteLabels = new Map(
    data.dimensionValues
      .filter((item) => item.kind === 'site')
      .map((item) => [item.id, item.code ? `${item.code} · ${item.name}` : item.name]),
  );

  const rawInputs: ExpenseReportInputs = {
    officeExpenses: buildOfflineOfficeExpenseSummaries(data),
    tadaClaims: buildOfflineExpenseClaimSummaries(data),
    advances: buildOfflineEmployeeAdvanceSummaries(data),
    reimbursements: data.reimbursementPayments ?? [],
    payableClaims: buildOfflinePayableClaims(data),
    pettyCashFunds: data.pettyCashFunds ?? [],
    projectLabels,
    siteLabels,
    periodLabel: range.periodLabel,
  };

  const scopedInputs = isProjectScoped(data.summary.role)
    ? scopeExpenseReportInputsToProjects(
        rawInputs,
        new Set(
          data.projects
            .filter((project) => project.members.some((member) => member.userId === userId))
            .map((project) => project.id),
        ),
      )
    : rawInputs;

  return {
    kind: 'ok',
    report: buildExpenseReport(scopedInputs, {
      ...query,
      periodId: range.periodId,
      fromDate: range.fromDate,
      toDate: range.toDate,
      projectId,
    }),
  };
}

export function buildOfflineProjectCosts(
  data: SyncCompanyData,
  projectId: string,
  query: Partial<ProjectCostFilters>,
  userId: string,
):
  | { kind: 'ok'; report: ProjectCostReport }
  | { kind: 'not-found'; message: string }
  | { kind: 'forbidden' }
  | { kind: 'invalid-range'; message: string } {
  const project = data.projects.find((item) => item.id === projectId);
  if (!project) {
    return { kind: 'not-found', message: 'Project not found.' };
  }
  if (
    isProjectScoped(data.summary.role) &&
    !project.members.some((member) => member.userId === userId)
  ) {
    return { kind: 'forbidden' };
  }

  const fromDate = query.fromDate?.trim() || null;
  const toDate = query.toDate?.trim() || null;
  if (fromDate && toDate && toDate < fromDate) {
    return { kind: 'invalid-range', message: 'End date must be on or after start date.' };
  }

  const siteId = query.siteId?.trim() || null;
  const siteValues = data.dimensionValues.filter((item) => item.kind === 'site');
  if (siteId && siteId !== UNASSIGNED_PROJECT_SITE_FILTER) {
    const belongsToProject =
      project.sites.some((site) => site.id === siteId) ||
      siteValues.some((site) => site.id === siteId && site.projectId === project.id);
    if (!belongsToProject) {
      return { kind: 'not-found', message: 'Project site not found.' };
    }
  }

  const additionalLinkedVoucherIds = new Set<string>();
  for (const invoice of data.invoices) {
    if (invoice.voucher?.id) additionalLinkedVoucherIds.add(invoice.voucher.id);
    for (const note of invoice.creditNotes) {
      if (note.voucher.id) additionalLinkedVoucherIds.add(note.voucher.id);
    }
  }
  for (const payment of data.payments) additionalLinkedVoucherIds.add(payment.voucher.id);
  for (const release of data.retentionReleases) additionalLinkedVoucherIds.add(release.voucher.id);
  for (const receipt of data.receipts) additionalLinkedVoucherIds.add(receipt.voucher.id);
  for (const netting of data.nettings) {
    if (netting.voucher?.id) additionalLinkedVoucherIds.add(netting.voucher.id);
  }
  for (const advance of data.employeeAdvances ?? []) {
    if (advance.voucher?.id) additionalLinkedVoucherIds.add(advance.voucher.id);
    for (const settlement of advance.settlements ?? []) {
      if (settlement.voucher.id) additionalLinkedVoucherIds.add(settlement.voucher.id);
    }
    for (const ret of advance.returns ?? []) {
      if (ret.voucher.id) additionalLinkedVoucherIds.add(ret.voucher.id);
    }
  }
  for (const reimbursement of data.reimbursementPayments ?? []) {
    if (reimbursement.voucher?.id) additionalLinkedVoucherIds.add(reimbursement.voucher.id);
  }

  const report = buildProjectCostSummary(
    {
      project,
      sites: siteValues,
      ledgers: data.ledgers,
      parties: data.parties,
      bills: data.bills,
      officeExpenses: data.officeExpenses,
      expenseClaims: data.expenseClaims,
      pettyCashFunds: data.pettyCashFunds ?? [],
      vouchers: data.vouchers,
      additionalLinkedVoucherIds,
      materialMovements: project.materialMovements ?? [],
      equipmentHires: project.equipmentHires ?? [],
    },
    {
      ...query,
      siteId,
      fromDate,
      toDate,
    },
  );

  return { kind: 'ok', report };
}

export function buildOfflineProjectProfitability(
  data: SyncCompanyData,
  projectId: string,
  userId: string,
):
  | { kind: 'ok'; report: ProjectProfitabilityReport }
  | { kind: 'not-found'; message: string }
  | { kind: 'forbidden' } {
  const project = data.projects.find((item) => item.id === projectId);
  if (!project) {
    return { kind: 'not-found', message: 'Project not found.' };
  }
  const costResult = buildOfflineProjectCosts(data, projectId, {}, userId);
  if (costResult.kind === 'not-found') {
    return { kind: 'not-found', message: costResult.message };
  }
  if (costResult.kind === 'forbidden') {
    return { kind: 'forbidden' };
  }
  if (costResult.kind !== 'ok') {
    return { kind: 'not-found', message: 'Project not found.' };
  }

  const postedInvoices = data.invoices
    .filter((invoice) => invoice.projectId === projectId && invoice.status === 'posted')
    .sort(
      (a, b) =>
        b.invoiceDate.localeCompare(a.invoiceDate) ||
        b.invoiceNumber.localeCompare(a.invoiceNumber),
    );

  const invoiceItems: ProjectProfitabilityInvoice[] = postedInvoices.map((invoice) => ({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    partyName: invoice.partyName,
    subtotalPaise: invoice.subtotalPaise,
    taxPaise: invoice.taxPaise,
    totalPaise: invoice.totalPaise,
  }));

  const creditNoteItems: ProjectProfitabilityCreditNote[] = postedInvoices
    .flatMap((invoice) =>
      invoice.creditNotes.map((note) => ({
        id: note.id,
        invoiceId: note.invoiceId,
        invoiceNumber: invoice.invoiceNumber,
        creditNoteNumber: note.creditNoteNumber,
        noteDate: note.noteDate,
        reason: note.reason,
        amountPaise: note.amountPaise,
        taxPaise: note.taxPaise,
        totalPaise: note.totalPaise,
      })),
    )
    .sort(
      (a, b) =>
        b.noteDate.localeCompare(a.noteDate) ||
        b.creditNoteNumber.localeCompare(a.creditNoteNumber),
    );

  const overheads = [...(project.overheads ?? [])].sort(
    (a, b) =>
      b.allocationDate.localeCompare(a.allocationDate) ||
      b.createdAt.localeCompare(a.createdAt) ||
      b.id.localeCompare(a.id),
  );

  const approvedVariationsPaise = computeApprovedVariationsPaise(project.variations ?? []);

  const summary = buildProjectProfitability({
    contractValuePaise: project.contractValuePaise,
    approvedVariationsPaise,
    postedInvoices: invoiceItems.map((inv) => ({
      id: inv.id,
      status: 'posted',
      subtotalPaise: inv.subtotalPaise,
    })),
    postedCreditNotes: creditNoteItems.map((note) => ({
      id: note.id,
      invoiceId: note.invoiceId,
      amountPaise: note.amountPaise,
    })),
    directCostPaise: costResult.report.totalCostPaise,
    overheads,
  });

  return {
    kind: 'ok',
    report: {
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      ...summary,
      overheads,
      invoices: invoiceItems,
      creditNotes: creditNoteItems,
    },
  };
}

export function buildOfflineProjectReportPack(
  data: SyncCompanyData,
  query: Partial<ProjectReportFilters>,
  userId: string,
):
  | { kind: 'ok'; report: ProjectReportPack }
  | { kind: 'not-found'; message: string }
  | { kind: 'forbidden' }
  | { kind: 'invalid-range'; message: string } {
  const scoped = isProjectScoped(data.summary.role);
  const visibleProjects = [...data.projects]
    .filter((project) => !scoped || project.members.some((member) => member.userId === userId))
    .sort((a, b) => a.code.localeCompare(b.code));

  const requestedProjectId = query.projectId?.trim() || null;
  let project: ProjectDetail | undefined;
  if (requestedProjectId) {
    project = data.projects.find((item) => item.id === requestedProjectId);
    if (!project) {
      return { kind: 'not-found', message: 'Project not found.' };
    }
    if (scoped && !project.members.some((member) => member.userId === userId)) {
      return { kind: 'forbidden' };
    }
  } else {
    project = visibleProjects[0];
  }

  const range = resolveProjectReportDateRange(query, data.financialYears);
  if (range.kind === 'period-not-found') {
    return { kind: 'not-found', message: 'Accounting period not found.' };
  }
  if (range.kind === 'invalid-range') {
    return range;
  }

  const siteId = query.siteId?.trim() || null;
  if (!project) {
    return {
      kind: 'ok',
      report: buildEmptyProjectReportPack(
        {
          projectId: null,
          siteId,
          periodId: range.periodId,
          fromDate: range.fromDate,
          toDate: range.toDate,
        },
        range.periodLabel,
      ),
    };
  }

  const costResult = buildOfflineProjectCosts(
    data,
    project.id,
    {
      siteId,
      fromDate: range.fromDate,
      toDate: range.toDate,
    },
    userId,
  );
  if (costResult.kind !== 'ok') {
    return costResult;
  }

  const readyBillableCosts = buildOfflineBillableCosts(data, {
    view: 'ready_to_bill',
    projectId: project.id,
  }).items;

  const siteValues = data.dimensionValues.filter((item) => item.kind === 'site');

  return {
    kind: 'ok',
    report: buildProjectReportPack(
      {
        project,
        sites: siteValues,
        ledgers: data.ledgers,
        parties: data.parties,
        costSummary: costResult.report,
        bills: data.bills.map((bill) => ({
          id: bill.id,
          partyId: bill.partyId,
          partyName: bill.partyName,
          supplierInvoiceNumber: bill.supplierInvoiceNumber,
          invoiceDate: bill.invoiceDate,
          dueDate: bill.dueDate,
          status: bill.status,
          subtotalPaise: bill.subtotalPaise,
          taxPaise: bill.taxPaise,
          totalPaise: bill.totalPaise,
          tdsPaise: bill.tdsPaise,
          deductions: bill.deductions ?? null,
          paidPaise: bill.paidPaise,
          debitNotePaise: bill.debitNotePaise,
          nettedPaise: bill.nettedPaise,
          retentionReleasedPaise:
            bill.retentionReleasedPaise ??
            (bill.retentionReleases ?? []).reduce((sum, rel) => sum + rel.amountPaise, 0),
          lines: bill.lines.map((line) => ({
            lineNo: line.lineNo,
            description: line.description,
            ledgerId: line.ledgerId,
            ledgerName: line.ledgerName,
            amountPaise: line.amountPaise,
            taxPaise: line.taxPaise,
            projectId: line.projectId ?? null,
            siteId: line.siteId ?? null,
            costCategory: line.costCategory ?? null,
          })),
          debitNotes: bill.debitNotes,
          voucher: bill.voucher ?? null,
        })),
        invoices: data.invoices.map((invoice) => ({
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          invoiceDate: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          partyId: invoice.partyId,
          partyName: invoice.partyName,
          projectId: invoice.projectId,
          siteId: invoice.siteId,
          siteName: invoice.siteName,
          status: invoice.status,
          billingMode: invoice.billingMode ?? 'standard',
          markupPaise: invoice.markupPaise ?? 0,
          subtotalPaise: invoice.subtotalPaise,
          taxPaise: invoice.taxPaise,
          totalPaise: invoice.totalPaise,
          retentionPaise: invoice.retentionPaise,
          retentionReleasedPaise: invoice.retentionReleasedPaise,
          receivedPaise: invoice.receivedPaise,
          creditNotePaise: invoice.creditNotePaise,
          nettedPaise: invoice.nettedPaise,
          creditNotes: invoice.creditNotes.map((note) => ({
            id: note.id,
            creditNoteNumber: note.creditNoteNumber,
            noteDate: note.noteDate,
            reason: note.reason,
            amountPaise: note.amountPaise,
            taxPaise: note.taxPaise,
            totalPaise: note.totalPaise,
          })),
        })),
        readyBillableCosts,
        periodLabel: range.periodLabel,
      },
      {
        siteId,
        periodId: range.periodId,
        fromDate: range.fromDate,
        toDate: range.toDate,
      },
    ),
  };
}

export function filterOfflineAudit(
  data: SyncCompanyData,
  entityType: AuditEntityType,
  entityId: string,
): AuditEntry[] {
  return data.auditEntries
    .filter((item) => item.entityType === entityType && item.entityId === entityId)
    .map((item) => item.entry)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
}

function collectGroupTreeIds(groups: readonly LedgerGroup[], rootNames: readonly string[]): Set<string> {
  const normalizedRoots = new Set(rootNames.map((name) => name.trim().toLowerCase()));
  const childrenByParent = new Map<string, string[]>();
  const matched = new Set<string>();
  const queue: string[] = [];

  for (const group of groups) {
    if (group.parentId) {
      const children = childrenByParent.get(group.parentId) ?? [];
      children.push(group.id);
      childrenByParent.set(group.parentId, children);
    }
    if (group.nature === 'asset' && normalizedRoots.has(group.name.trim().toLowerCase())) {
      matched.add(group.id);
      queue.push(group.id);
    }
  }

  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const childId of childrenByParent.get(id) ?? []) {
      if (!matched.has(childId)) {
        matched.add(childId);
        queue.push(childId);
      }
    }
  }

  return matched;
}

function computeOfflineCashBreakdown(
  data: SyncCompanyData,
  asAtDate: IsoDate,
): { bankPaise: number; cashPaise: number; pettyCashPaise: number; totalPaise: number; accountCount: number } {
  const bankGroupIds = collectGroupTreeIds(data.ledgerGroups, ['Bank Accounts']);
  const cashGroupIds = collectGroupTreeIds(data.ledgerGroups, ['Cash-in-Hand']);
  const pettyCashLedgerIds = new Set(
    (data.pettyCashFunds ?? []).filter((fund) => fund.active).map((fund) => fund.ledgerId),
  );

  const ledgerBalances = new Map<string, number>();
  const openingStart = data.openingBalances.year?.startDate;
  if (openingStart && openingStart <= asAtDate) {
    for (const line of data.openingBalances.lines) {
      ledgerBalances.set(
        line.ledgerId,
        (ledgerBalances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
    }
  }
  for (const voucher of data.vouchers) {
    if (voucher.status !== 'posted' || voucher.voucherDate > asAtDate) continue;
    for (const line of voucher.lines) {
      ledgerBalances.set(
        line.ledgerId,
        (ledgerBalances.get(line.ledgerId) ?? 0) + line.debitPaise - line.creditPaise,
      );
    }
  }

  let bankPaise = 0;
  let cashPaise = 0;
  let pettyCashPaise = 0;
  let accountCount = 0;

  for (const ledger of data.ledgers) {
    if (ledger.nature !== 'asset') continue;
    const balance = ledgerBalances.get(ledger.id) ?? 0;
    if (pettyCashLedgerIds.has(ledger.id)) {
      pettyCashPaise += balance;
      accountCount += 1;
    } else if (bankGroupIds.has(ledger.groupId)) {
      bankPaise += balance;
      accountCount += 1;
    } else if (cashGroupIds.has(ledger.groupId)) {
      cashPaise += balance;
      accountCount += 1;
    }
  }

  return {
    bankPaise,
    cashPaise,
    pettyCashPaise,
    totalPaise: bankPaise + cashPaise + pettyCashPaise,
    accountCount,
  };
}

/**
 * Offline desktop fallback for the owner dashboard (F7.04), computed from cached company stores
 * without requiring group ledger mappings.
 */
export function buildOfflineOwnerDashboard(
  companyDataList: readonly SyncCompanyData[],
  options: {
    selectedCompanyIds?: readonly string[];
    fromDate?: IsoDate;
    toDate?: IsoDate;
    asAtDate?: IsoDate;
  },
  today: IsoDate,
  userId: string,
):
  | { kind: 'ok'; report: OwnerDashboardResponse }
  | { kind: 'invalid-companies'; message: string }
  | { kind: 'invalid-range'; message: string } {
  const activeCompaniesData = companyDataList
    .filter((data) => data.summary.status === 'active')
    .sort((a, b) =>
      a.summary.legalName.localeCompare(b.summary.legalName, 'en-IN', { sensitivity: 'base' }) ||
      a.summary.code.localeCompare(b.summary.code, 'en-IN', { sensitivity: 'base' }),
    );

  const companiesList: OwnerDashboardCompanyOption[] = activeCompaniesData.map((data) => ({
    id: data.summary.id,
    code: data.summary.code,
    legalName: data.summary.legalName,
    status: data.summary.status,
  }));

  const byId = new Map(activeCompaniesData.map((data) => [data.summary.id, data]));
  if (options.selectedCompanyIds !== undefined) {
    for (const id of options.selectedCompanyIds) {
      if (!byId.has(id)) {
        return { kind: 'invalid-companies', message: 'Choose valid active companies.' };
      }
    }
  }

  const selectedSet = options.selectedCompanyIds ? new Set(options.selectedCompanyIds) : null;
  const targetData = selectedSet
    ? activeCompaniesData.filter((data) => selectedSet.has(data.summary.id))
    : activeCompaniesData;

  const fallbackFy = financialYearDates(financialYearStartFor(today, 4), 4);
  const firstYears = targetData[0]?.financialYears ?? [];
  const activeFy = currentPeriod(firstYears, today)?.year ?? firstYears[0] ?? null;

  const fromDate = options.fromDate ?? activeFy?.startDate ?? fallbackFy.startDate;
  const toDate =
    options.toDate ??
    (options.fromDate ? today : today >= fromDate ? today : (activeFy?.endDate ?? fromDate));
  const asAtDate = options.asAtDate ?? today;

  if (fromDate > toDate) {
    return { kind: 'invalid-range', message: 'From date must be on or before To date.' };
  }

  const companySnapshots: OwnerDashboardCompanySnapshot[] = targetData.map((data) => {
    const cashBreakdown = computeOfflineCashBreakdown(data, asAtDate);
    const ageingOutcome = buildOfflineAgeingReport(data, { asAt: asAtDate }, userId);
    const ageing = ageingOutcome.kind === 'ok' ? ageingOutcome.report : null;

    const ledgerNatureById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger.nature]));
    let revenuePaise = 0;
    let expensesPaise = 0;
    for (const voucher of data.vouchers) {
      if (voucher.status !== 'posted') continue;
      if (voucher.voucherDate < fromDate || voucher.voucherDate > toDate) continue;
      for (const line of voucher.lines) {
        const nature = ledgerNatureById.get(line.ledgerId);
        if (nature === 'income') {
          revenuePaise += line.creditPaise - line.debitPaise;
        } else if (nature === 'expense') {
          expensesPaise += line.debitPaise - line.creditPaise;
        }
      }
    }

    const projectSummaries: OwnerDashboardProjectSummary[] = [];
    let activeProjectCount = 0;
    let projectContractValuePaise = 0;
    let projectEffectiveContractValuePaise = 0;
    let projectBilledRevenuePaise = 0;
    let projectDirectCostsPaise = 0;
    let projectAllocatedOverheadsPaise = 0;

    for (const project of data.projects) {
      if (project.status === 'active') activeProjectCount += 1;
      const profOutcome = buildOfflineProjectProfitability(data, project.id, userId);
      if (profOutcome.kind === 'ok') {
        const prof = profOutcome.report;
        projectContractValuePaise += prof.contractValuePaise;
        projectEffectiveContractValuePaise += prof.effectiveContractValuePaise;
        projectBilledRevenuePaise += prof.billedRevenuePaise;
        projectDirectCostsPaise += prof.directCostsPaise;
        projectAllocatedOverheadsPaise += prof.allocatedOverheadsPaise;
        projectSummaries.push({
          projectId: project.id,
          projectCode: project.code,
          projectName: project.name,
          status: project.status,
          contractValuePaise: prof.contractValuePaise,
          effectiveContractValuePaise: prof.effectiveContractValuePaise,
          billedRevenuePaise: prof.billedRevenuePaise,
          directCostsPaise: prof.directCostsPaise,
          allocatedOverheadsPaise: prof.allocatedOverheadsPaise,
          totalCostsPaise: prof.totalCostsPaise,
          marginPaise: prof.marginPaise,
          marginPercent: prof.marginPercent,
        });
      }
    }

    return {
      companyId: data.summary.id,
      companyCode: data.summary.code,
      legalName: data.summary.legalName,
      status: data.summary.status,
      cashAndBankPaise: cashBreakdown.totalPaise,
      cashBreakdown,
      receivablesPaise: ageing?.receivables.totals.totalPaise ?? 0,
      overdueReceivablesPaise: ageing?.receivables.overduePaise ?? 0,
      unallocatedReceiptsPaise: ageing?.receivables.unallocatedReceiptsPaise ?? 0,
      payablesPaise: ageing?.payables.totals.totalPaise ?? 0,
      overduePayablesPaise: ageing?.payables.overduePaise ?? 0,
      revenuePaise,
      expensesPaise,
      activeProjectCount,
      projectCount: data.projects.length,
      projectContractValuePaise,
      projectEffectiveContractValuePaise,
      projectBilledRevenuePaise,
      projectDirectCostsPaise,
      projectAllocatedOverheadsPaise,
      projects: projectSummaries,
    };
  });

  return {
    kind: 'ok',
    report: buildOwnerDashboard({
      companiesList,
      selectedCompanyIds: targetData.map((data) => data.summary.id),
      companySnapshots,
      asAtDate,
      fromDate,
      toDate,
    }),
  };
}

function buildOfflineCompanyCashFlowFromData(
  data: SyncCompanyData,
  fromDate: IsoDate,
  toDate: IsoDate,
): CompanyCashFlowReport {
  const groupById = new Map(data.ledgerGroups.map((group) => [group.id, group]));
  const groupPaths = computeGroupPathNames(data.ledgerGroups);
  const pettyCashLedgerIds = new Set(
    (data.pettyCashFunds ?? []).map((fund) => fund.ledgerId),
  );
  const closingVoucherIds = new Set(
    data.financialYears
      .map((year) => year.closingVoucher?.id)
      .filter((id): id is string => Boolean(id)),
  );

  const openingMap = new Map<string, number>();
  const closingMap = new Map<string, number>();
  const periodDebitMap = new Map<string, number>();
  const periodCreditMap = new Map<string, number>();
  const warnings: string[] = [];

  const openingStart = data.openingBalances.year?.startDate;
  if (openingStart) {
    let hasMidPeriodOpening = false;
    for (const line of data.openingBalances.lines) {
      const signed = line.debitPaise - line.creditPaise;
      if (openingStart <= fromDate) {
        openingMap.set(line.ledgerId, (openingMap.get(line.ledgerId) ?? 0) + signed);
      }
      if (openingStart <= toDate) {
        closingMap.set(line.ledgerId, (closingMap.get(line.ledgerId) ?? 0) + signed);
      }
      if (openingStart > fromDate && openingStart <= toDate && signed !== 0) {
        hasMidPeriodOpening = true;
      }
    }
    if (hasMidPeriodOpening) {
      warnings.push(
        `Opening balances dated ${openingStart} fall inside the selected range; start the report on or after ${openingStart} for an exact movement match.`,
      );
    }
  }

  for (const voucher of data.vouchers) {
    if (voucher.status !== 'posted') continue;
    const isBeforeFrom = voucher.voucherDate < fromDate;
    const isUpToTo = voucher.voucherDate <= toDate;
    const isInRange =
      voucher.voucherDate >= fromDate &&
      voucher.voucherDate <= toDate &&
      !closingVoucherIds.has(voucher.id);

    for (const line of voucher.lines) {
      const signed = line.debitPaise - line.creditPaise;
      if (isBeforeFrom) {
        openingMap.set(line.ledgerId, (openingMap.get(line.ledgerId) ?? 0) + signed);
      }
      if (isUpToTo) {
        closingMap.set(line.ledgerId, (closingMap.get(line.ledgerId) ?? 0) + signed);
      }
      if (isInRange) {
        periodDebitMap.set(
          line.ledgerId,
          (periodDebitMap.get(line.ledgerId) ?? 0) + line.debitPaise,
        );
        periodCreditMap.set(
          line.ledgerId,
          (periodCreditMap.get(line.ledgerId) ?? 0) + line.creditPaise,
        );
      }
    }
  }

  return buildCompanyCashFlow({
    company: {
      id: data.summary.id,
      code: data.summary.code,
      legalName: data.summary.legalName,
      status: data.summary.status,
    },
    fromDate,
    toDate,
    warnings,
    ledgers: data.ledgers.map((ledger) => ({
      id: ledger.id,
      name: ledger.name,
      nature: ledger.nature,
      groupId: ledger.groupId,
      groupName: groupById.get(ledger.groupId)?.name ?? '',
      groupPathNames: groupPaths.get(ledger.groupId),
      isPettyCashFund: pettyCashLedgerIds.has(ledger.id),
      openingPaise: openingMap.get(ledger.id) ?? 0,
      closingPaise: closingMap.get(ledger.id) ?? 0,
      periodDebitPaise: periodDebitMap.get(ledger.id) ?? 0,
      periodCreditPaise: periodCreditMap.get(ledger.id) ?? 0,
    })),
  });
}

/** Offline desktop fallback for single-company Cash Flow Statement (F7.05). */
export function buildOfflineCashFlow(
  data: SyncCompanyData,
  options: { from?: IsoDate; to?: IsoDate },
  today: IsoDate,
): { kind: 'ok'; report: CompanyCashFlowReport } | { kind: 'invalid-range'; message: string } {
  const range = resolveCashFlowDateRange(data.financialYears, options, today);
  if (range.kind === 'invalid-range') return range;
  return {
    kind: 'ok',
    report: buildOfflineCompanyCashFlowFromData(data, range.fromDate, range.toDate),
  };
}

/** Offline desktop fallback for owner Consolidated Cash Flow Statement (F7.05). */
export function buildOfflineConsolidatedCashFlow(
  companyDataList: readonly SyncCompanyData[],
  options: {
    selectedCompanyIds?: readonly string[];
    from?: IsoDate;
    to?: IsoDate;
  },
  today: IsoDate,
):
  | { kind: 'ok'; report: ConsolidatedCashFlowReport }
  | { kind: 'invalid-companies'; message: string }
  | { kind: 'invalid-range'; message: string } {
  const activeData = companyDataList
    .filter((data) => data.summary.status === 'active')
    .sort(
      (a, b) =>
        a.summary.legalName.localeCompare(b.summary.legalName, 'en-IN', { sensitivity: 'base' }) ||
        a.summary.code.localeCompare(b.summary.code, 'en-IN', { sensitivity: 'base' }),
    );
  const companiesList: CashFlowCompanyInfo[] = activeData.map((data) => ({
    id: data.summary.id,
    code: data.summary.code,
    legalName: data.summary.legalName,
    status: data.summary.status,
  }));
  const byId = new Map(activeData.map((data) => [data.summary.id, data]));

  if (options.selectedCompanyIds !== undefined) {
    for (const id of options.selectedCompanyIds) {
      if (!byId.has(id)) {
        return { kind: 'invalid-companies', message: 'Choose valid active companies.' };
      }
    }
  }

  const selectedSet = options.selectedCompanyIds ? new Set(options.selectedCompanyIds) : null;
  const targetData = selectedSet
    ? activeData.filter((data) => selectedSet.has(data.summary.id))
    : activeData;

  const firstYears = targetData[0]?.financialYears ?? activeData[0]?.financialYears ?? [];
  const range = resolveCashFlowDateRange(
    firstYears,
    { from: options.from, to: options.to },
    today,
  );
  if (range.kind === 'invalid-range') return range;

  const companyCashFlows = targetData.map((data) =>
    buildOfflineCompanyCashFlowFromData(data, range.fromDate, range.toDate),
  );
  return {
    kind: 'ok',
    report: buildConsolidatedCashFlow({
      companies: companiesList,
      selectedCompanyIds: targetData.map((data) => data.summary.id),
      companyCashFlows,
      fromDate: range.fromDate,
      toDate: range.toDate,
    }),
  };
}

/** Evaluates all 5 alert types locally from synced company stores for offline desktop parity (F7.08). */
export function buildOfflineAlerts(
  companyDataList: readonly SyncCompanyData[],
  preferences: readonly Partial<UserAlertPreference>[],
  asAtDate: IsoDate,
  userId: string,
): NotificationsResponse {
  const normalizedPreferences = normalizeUserAlertPreferences(preferences);
  const lowPettyCashPercent =
    normalizedPreferences.find((pref) => pref.alertType === 'low_petty_cash')
      ?.lowPettyCashPercent ?? 20;

  const alerts: AlertItem[] = [];

  for (const data of companyDataList) {
    if (data.summary.status !== 'active') continue;

    const company = {
      id: data.summary.id,
      code: data.summary.code,
      legalName: data.summary.legalName,
      role: data.summary.role,
    };

    const assignedProjectIds =
      data.assignedProjectIds !== null
        ? new Set(data.assignedProjectIds)
        : isProjectScoped(data.summary.role)
          ? new Set(
              data.projects
                .filter((project) => project.members.some((member) => member.userId === userId))
                .map((project) => project.id),
            )
          : null;

    alerts.push(
      ...evaluateOverdueReceivableAlerts({
        company,
        asAtDate,
        invoices: data.invoices,
        assignedProjectIds,
      }),
      ...evaluateOverduePayableAlerts({
        company,
        asAtDate,
        bills: data.bills.map((bill) => ({
          ...bill,
          retentionReleasedPaise:
            bill.retentionReleasedPaise ??
            (bill.retentionReleases ?? []).reduce((sum, rel) => sum + rel.amountPaise, 0),
        })),
        assignedProjectIds,
      }),
      ...evaluateLowPettyCashAlerts({
        company,
        funds: data.pettyCashFunds ?? [],
        lowPettyCashPercent,
        assignedProjectIds,
      }),
    );

    if (can(data.summary.role, 'projects', 'view')) {
      const budgetInputs: BudgetOverrunProjectInput[] = [];
      for (const project of data.projects) {
        if (project.status !== 'active') continue;
        if (assignedProjectIds && !assignedProjectIds.has(project.id)) continue;
        const hasBudget = Object.values(project.budgets ?? {}).some(
          (amount) => typeof amount === 'number' && amount > 0,
        );
        if (!hasBudget) continue;
        const costs = buildOfflineProjectCosts(data, project.id, {}, userId);
        if (costs.kind === 'ok') {
          budgetInputs.push({
            id: project.id,
            code: project.code,
            name: project.name,
            status: project.status,
            budgets: project.budgets,
            entries: costs.report.entries,
          });
        }
      }
      if (budgetInputs.length > 0) {
        alerts.push(
          ...evaluateBudgetOverrunAlerts({
            company,
            projects: budgetInputs,
            assignedProjectIds,
          }),
        );
      }
    }
  }

  return buildAlertDigest({
    asAtDate,
    alerts,
    preferences: normalizedPreferences,
  });
}

/** Searches across synced companies locally for offline desktop parity (F7.09). */
export function buildOfflineGlobalSearch(
  companyDataList: readonly SyncCompanyData[],
  options: {
    query: string;
    userId: string;
    type?: SearchEntityType | null;
    limit?: number;
  },
): GlobalSearchResponse {
  const trimmedQuery = options.query.trim();
  const limit = Math.max(
    1,
    Math.min(MAX_SEARCH_LIMIT, options.limit ?? DEFAULT_SEARCH_LIMIT),
  );
  if (trimmedQuery.length < MIN_SEARCH_QUERY_LENGTH) {
    return { query: trimmedQuery, results: [], totalCount: 0 };
  }

  const perCompanyResults: GlobalSearchResult[][] = [];
  for (const data of companyDataList) {
    const assignedProjectIds =
      data.assignedProjectIds !== null
        ? new Set(data.assignedProjectIds)
        : isProjectScoped(data.summary.role)
          ? new Set(
              data.projects
                .filter((project) => project.members.some((member) => member.userId === options.userId))
                .map((project) => project.id),
            )
          : null;

    const projectById = new Map(data.projects.map((project) => [project.id, project]));
    const sites = data.dimensionValues
      .filter((value) => value.kind === 'site')
      .map((site) => {
        const linkedProject = site.projectId ? projectById.get(site.projectId) : undefined;
        return {
          ...site,
          projectCode: linkedProject?.code ?? null,
          projectName: linkedProject?.name ?? null,
        };
      });

    const matches = searchCompanyRecords(
      {
        company: {
          id: data.summary.id,
          code: data.summary.code,
          legalName: data.summary.legalName,
          role: data.summary.role,
        },
        assignedProjectIds,
        invoices: data.invoices,
        bills: data.bills,
        parties: data.parties,
        vouchers: data.vouchers,
        projects: data.projects,
        sites,
      },
      {
        query: trimmedQuery,
        types: options.type ? [options.type] : null,
        limit: MAX_SEARCH_LIMIT,
      },
    );
    if (matches.length > 0) {
      perCompanyResults.push(matches);
    }
  }

  const merged = mergeGlobalSearchResults(perCompanyResults, trimmedQuery, MAX_SEARCH_LIMIT);
  return {
    query: trimmedQuery,
    results: merged.slice(0, limit),
    totalCount: merged.length,
  };
}
