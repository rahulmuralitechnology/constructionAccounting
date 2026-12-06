import { randomBytes } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';
import type {
  ApiErrorBody,
  AuthUser,
  BridgeRequest,
  BridgeResponse,
  HealthResponse,
  LoginResponse,
  SessionInfo,
} from '@ledgerworks/core';
import {
  billTotals,
  billToDocumentPdf,
  buildFixedRateClaimLines,
  buildOfflineAgeingReport,
  buildOfflineAlerts,
  buildOfflineApprovalInbox,
  buildOfflineBalanceSheet,
  buildOfflineBillableCosts,
  buildOfflineBillSummaries,
  buildOfflineCashFlow,
  buildOfflineConsolidatedCashFlow,
  buildOfflineEmployeeAdvanceSummaries,
  buildOfflineEmployeeReimbursementSummaries,
  buildOfflineExpenseClaimSummaries,
  buildOfflineExpenseReport,
  buildOfflineGlobalSearch,
  buildOfflineInvoiceSummaries,
  buildOfflineLedgers,
  buildOfflineLedgerStatement,
  buildOfflineNettingOpenItems,
  buildOfflineNettingSummaries,
  buildOfflineOfficeExpenseSummaries,
  buildOfflineOpenBills,
  buildOfflineOpenInvoices,
  buildOfflineOwnerDashboard,
  buildOfflinePartyLedger,
  buildOfflinePayableClaims,
  buildOfflinePayables,
  buildOfflinePaymentSummaries,
  buildOfflinePettyCashFundSummaries,
  buildOfflineProfitLoss,
  buildOfflineProjectCosts,
  buildOfflineProjectProfitability,
  buildOfflineProjectReportPack,
  buildOfflineProjects,
  buildOfflineReceiptSummaries,
  buildOfflineRecurringDetail,
  buildOfflineRecurringReminders,
  buildOfflineTrialBalance,
  buildOfflineVoucherSummaries,
  can,
  checkClosedProjectOrSiteForCost,
  checkOfflineVoucherRolePermission,
  checkSiteProjectMatch,
  CLAIM_STATUS_LABELS,
  claimApprovalTitle,
  claimToDocumentPdf,
  claimTotals,
  closedPeriodMessage,
  DEFAULT_APPROVAL_STEPS,
  DEFAULT_NUMBER_PADDING,
  DEFAULT_SEARCH_LIMIT,
  defaultVoucherPrefix,
  describeBillDuplicate,
  describeDimensions,
  describeDuplicate,
  DIMENSIONS,
  documentCategoryLabel,
  duplicateBillMessage,
  duplicatePartyMessage,
  effectiveFixedRatesForClaim,
  employeeGradeLabel,
  EMPTY_PARTY,
  evaluateClaimPolicy,
  evaluateOfflineLimitState,
  evaluateOfficeExpensePolicy,
  exceedsOfflineApprovalLimit,
  expenseApprovalTitle,
  expensePayeeLabel,
  expensePolicyTargetLabel,
  expenseTotals,
  EXPORTABLE_REPORT_KINDS,
  filterOfflineAudit,
  findBillDuplicates,
  findPartyDuplicates,
  fixedRateAllowanceAmounts,
  forbiddenMessage,
  formatDeviceVoucherNumber,
  formatIsoDate,
  generateOfflineId,
  inactivePartyMessage,
  invoiceTotals,
  invoiceToDocumentPdf,
  isAdvanceStatus,
  isActualExpenseLineType,
  isBillableCostSourceType,
  isBillableCostView,
  isClaimEditable,
  isDimensionKey,
  isExpenseReportStatus,
  isInterState,
  isInvoiceableParty,
  isLineMissingReceipt,
  isProjectCostCategory,
  isProjectScoped,
  isSearchEntityType,
  lineAmount,
  lineTax,
  lockedPeriodMessage,
  MAX_SEARCH_LIMIT,
  missingDimensions,
  nextClaimNumber,
  nextExpenseNumber,
  nextInvoiceNumber,
  normalizeBillableStatus,
  normalizeEmployeeGradeInput,
  normalizeExpensePolicyInput,
  normalizeGstin,
  normalizePartyInput,
  OFFICE_EXPENSE_STATUS_LABELS,
  offlinePostingBlockedError,
  offlineReadOnlyError,
  partyLabel,
  PRINTABLE_DOCUMENT_TYPES,
  REPORT_EXPORT_FORMATS,
  resolveDocumentMimeType,
  resolvePlaceOfSupply,
  routeApprovalSteps,
  serializeReportExport,
  sortEmployeeGrades,
  sortExpenseCategories,
  sortExpensePolicies,
  splitGst,
  todayInIndia,
  validateAlertPreferenceUpdate,
  validateBill,
  validateDocumentUpload,
  validateEmployeeGrade,
  validateEmployeeGradeUpdate,
  validateExpenseCategory,
  validateExpenseCategoryUpdate,
  validateExpenseClaim,
  validateExpensePolicyInput,
  validateExpensePolicyUpdate,
  validateInvoice,
  validateOfficeExpense,
  validateLabourAttendance,
  normalizeLabourAttendanceInput,
  buildLabourAttendance,
  sortLabourAttendance,
  formatHoursCenti,
  validateParty,
  validateVoucher,
  VOUCHER_TYPES,
  voucherApprovalTitle,
  voucherTotals,
  voucherToDocumentPdf,
  voucherTypeLabel,
  type ActualExpenseLineType,
  type AlertType,
  type ApprovalDocumentType,
  type ApprovalRequest,
  type AuditAction,
  type AuditChange,
  type AuditEntityType,
  type Bill,
  type BillableStatus,
  type BillInput,
  type ClaimLine,
  type ClaimMethod,
  type CompanyAuditEntry,
  type DocumentCategory,
  type EmployeeGrade,
  type EmployeeGradeInput,
  type EmployeeGradeUpdateInput,
  type ExpenseCategory,
  type ExpenseCategoryInput,
  type ExpenseCategoryUpdateInput,
  type ExpenseClaim,
  type ExpenseClaimInput,
  type ExpensePolicyInput,
  type ExpensePolicyRule,
  type ExpensePolicyScopeType,
  type ExpensePolicyUpdateInput,
  type ExportableReportKind,
  type Invoice,
  type InvoiceInput,
  type IsoDate,
  type LineDimensions,
  type OfficeExpense,
  type OfficeExpenseInput,
  type LabourAttendanceInput,
  type Material,
  type ProjectDetail,
  type OfflineLimitState,
  type OutboxCommand,
  type Party,
  type PartyInput,
  type PermissionAction,
  type PermissionArea,
  type PrintableDocumentType,
  type ReportExportFormat,
  type ReportExportPayload,
  type SearchEntityType,
  type StoredDocument,
  type SyncAttachmentEntity,
  type SyncCommandType,
  type SyncCompanyData,
  type SyncedAuditRecord,
  type TaxSignoffState,
  type UpdateAlertPreferenceInput,
  type Voucher,
  type VoucherInput,
} from '@ledgerworks/domain';
import type { OfflineStore, SyncIssueStoredPayload } from './store';
import type { SyncManager } from './sync';

class RollbackResolutionError extends Error {
  constructor(readonly response: BridgeResponse) {
    super('Rollback sync issue resolution');
  }
}

const OFFLINE_IDLE_TIMEOUT_MINUTES = 480;
const OFFLINE_IDLE_TIMEOUT_MS = OFFLINE_IDLE_TIMEOUT_MINUTES * 60_000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60_000;

const ARGON_PARAMS = { memorySize: 19_456, iterations: 2, parallelism: 1, hashLength: 32 };
let dummyHashPromise: Promise<string> | undefined;

async function verifyPasswordOffline(hash: string | null, password: string): Promise<boolean> {
  if (!hash) {
    dummyHashPromise ??= argon2id({
      ...ARGON_PARAMS,
      password: randomBytes(16).toString('hex'),
      salt: randomBytes(16),
      outputType: 'encoded',
    });
    const dummy = await dummyHashPromise;
    await argon2Verify({ hash: dummy, password }).catch(() => false);
    return false;
  }
  try {
    return await argon2Verify({ hash, password });
  } catch {
    return false;
  }
}

interface OfflineSession {
  user: AuthUser;
  expiresAt: number;
}

const ok = (body: unknown, status = 200): BridgeResponse => ({ status, body });
const err = (status: number, body: ApiErrorBody): BridgeResponse => ({ status, body });

function checkOfflineCostDimensions(
  data: SyncCompanyData,
  pairs: readonly {
    projectId?: string | null;
    siteId?: string | null;
    projectField?: string;
    siteField?: string;
  }[],
  includeLinesField = false,
): BridgeResponse | null {
  const projectsById = new Map(data.projects.map((project) => [project.id, project]));
  const sitesById = new Map(
    data.dimensionValues.filter((val) => val.kind === 'site').map((val) => [val.id, val]),
  );

  for (const pair of pairs) {
    if (!pair.siteId) continue;
    const site = sitesById.get(pair.siteId);
    const mismatch = checkSiteProjectMatch(pair.projectId, site);
    if (mismatch) {
      const fieldErrors: Record<string, string> = {};
      if (includeLinesField) fieldErrors.lines = mismatch;
      if (pair.siteField) fieldErrors[pair.siteField] = mismatch;
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: mismatch,
        ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
      });
    }
  }

  const block = checkClosedProjectOrSiteForCost({
    projectIds: pairs.map((pair) => pair.projectId),
    siteIds: pairs.map((pair) => pair.siteId),
    projectsById,
    sitesById,
  });
  if (!block) return null;

  const fieldErrors: Record<string, string> = {};
  if (includeLinesField) fieldErrors.lines = block.message;
  for (const pair of pairs) {
    if (block.target === 'project' && pair.projectId === block.id && pair.projectField) {
      fieldErrors[pair.projectField] = block.message;
      break;
    }
    if (block.target === 'site' && pair.siteId === block.id && pair.siteField) {
      fieldErrors[pair.siteField] = block.message;
      break;
    }
  }

  return err(409, {
    code: 'PROJECT_CLOSED',
    message: block.message,
    ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
  });
}

const UNAUTHENTICATED: BridgeResponse = err(401, {
  code: 'UNAUTHENTICATED',
  message: 'Please sign in.',
});

const NO_COMPANY_ACCESS: BridgeResponse = err(403, {
  code: 'FORBIDDEN',
  message: 'You do not have access to this company.',
});

const OFFLINE_WRITE_UNAVAILABLE: BridgeResponse = err(503, {
  code: 'OFFLINE_UNAVAILABLE',
  message: 'This action requires a connection to the LedgerWorks server.',
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const CONTENT_TYPE_PATTERN = /^[\w.+-]+\/[\w.+-]+$/;

export class LocalOfflineApi {
  private readonly store: OfflineStore;
  private readonly syncManager: SyncManager;
  private readonly now: () => Date;
  private session: OfflineSession | null = null;
  private readonly failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

  constructor(store: OfflineStore, syncManager: SyncManager, now: () => Date = () => new Date()) {
    this.store = store;
    this.syncManager = syncManager;
    this.now = now;
  }

  private nowMs(): number {
    return this.now().getTime();
  }

  private nowIso(): string {
    return this.now().toISOString();
  }

  private nextId(): string {
    return generateOfflineId(this.nowMs());
  }

  private async currentOfflineLimitState(): Promise<OfflineLimitState> {
    const offline = await this.syncManager.isOffline();
    const meta = this.store.getSyncMeta(this.getActiveUserId());
    return evaluateOfflineLimitState(meta.lastSyncedAt, this.nowIso(), offline, meta.offlineLimits);
  }

  clearSession(): void {
    this.session = null;
  }

  resetForWipe(): void {
    this.session = null;
    this.failedAttempts.clear();
  }

  setOnlineUser(user: AuthUser): void {
    this.session = { user, expiresAt: this.nowMs() + OFFLINE_IDLE_TIMEOUT_MS };
  }

  getActiveUser(): AuthUser | undefined {
    if (!this.session || this.session.expiresAt <= this.nowMs()) return undefined;
    return this.session.user;
  }

  getActiveUserId(): string | undefined {
    return this.getActiveUser()?.id;
  }

  private resolveSession(
    now = this.nowMs(),
    options?: { allowUnapproved?: boolean },
  ): BridgeResponse | AuthUser {
    if (!this.session) return UNAUTHENTICATED;
    if (this.session.expiresAt <= now) {
      this.session = null;
      return err(401, {
        code: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      });
    }
    if (!options?.allowUnapproved && !this.store.isOfflineReady()) {
      this.session = null;
      return UNAUTHENTICATED;
    }
    this.session.expiresAt = now + OFFLINE_IDLE_TIMEOUT_MS;
    return this.session.user;
  }

  private toSessionInfo(user: AuthUser, expiresAtMs: number): SessionInfo {
    return {
      user,
      expiresAt: new Date(expiresAtMs).toISOString(),
      idleTimeoutMinutes: OFFLINE_IDLE_TIMEOUT_MINUTES,
    };
  }

  async handle(request: BridgeRequest): Promise<BridgeResponse> {
    const parsedUrl = new URL(request.path, 'http://offline.local');
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.searchParams;
    const method = request.method;

    if (method === 'GET' && pathname === '/sync/status') {
      return ok(await this.syncManager.status());
    }
    if (method === 'POST' && pathname === '/sync/now') {
      return OFFLINE_WRITE_UNAVAILABLE;
    }
    if (method === 'GET' && pathname === '/health') {
      const health: HealthResponse = {
        status: 'ok',
        services: { localStore: { status: 'healthy', latencyMs: 0 } },
      };
      return ok(health);
    }

    if (method === 'POST' && pathname === '/auth/login') {
      return this.handleLogin(request.body);
    }
    if (method === 'POST' && (pathname === '/auth/logout' || pathname === '/auth/logout-all')) {
      this.clearSession();
      return ok(null, 204);
    }
    if (method === 'GET' && pathname === '/auth/session') {
      const resolved = this.resolveSession();
      if ('status' in resolved) return resolved;
      return ok(this.toSessionInfo(resolved, this.session!.expiresAt));
    }

    if (method === 'GET' && pathname === '/sync/issues') {
      const resolvedIssuesUser = this.resolveSession(this.nowMs(), { allowUnapproved: true });
      if ('status' in resolvedIssuesUser) return resolvedIssuesUser;
      return ok(this.store.listSyncIssues(resolvedIssuesUser.id));
    }

    const syncIssueActionMatch = pathname.match(
      /^\/sync\/issues\/([^/]+)\/(redate|overwrite|discard)$/,
    );
    if (method === 'POST' && syncIssueActionMatch) {
      const issueId = decodeURIComponent(syncIssueActionMatch[1]!);
      const action = syncIssueActionMatch[2] as 'redate' | 'overwrite' | 'discard';
      const resolvedIssuesUser = this.resolveSession(this.nowMs(), {
        allowUnapproved: action === 'discard',
      });
      if ('status' in resolvedIssuesUser) return resolvedIssuesUser;
      const limitState = await this.currentOfflineLimitState();
      return this.handleSyncIssueAction(
        resolvedIssuesUser,
        issueId,
        action,
        request.body,
        limitState,
      );
    }

    const resolved = this.resolveSession();
    if ('status' in resolved) return resolved;
    const user = resolved;

    if (method === 'POST' && pathname === '/devices/register') {
      const device = this.store.getDevice();
      if (!device) return OFFLINE_WRITE_UNAVAILABLE;
      return ok(device, 200);
    }

    if (method === 'GET' && pathname === '/devices') {
      if (!user.isOwner) {
        return err(403, { code: 'FORBIDDEN', message: 'Only the owner can manage devices.' });
      }
      const device = this.store.getDevice();
      return ok(device ? [device] : []);
    }

    if (method === 'GET' && pathname === '/devices/settings') {
      if (!user.isOwner) {
        return err(403, { code: 'FORBIDDEN', message: 'Only the owner can manage devices.' });
      }
      return ok(this.store.getOfflineLimits());
    }

    if (method === 'GET' && pathname === '/me/companies') {
      return ok(this.store.listUserCompanies(user.id));
    }

    if (method === 'GET' && pathname === '/companies') {
      if (!user.isOwner) {
        return err(403, { code: 'FORBIDDEN', message: 'Only the owner can manage companies.' });
      }
      return ok(this.store.listOwnerCompanies(user.id));
    }

    const companyAdminMatch = pathname.match(/^\/companies\/([^/]+)(\/history)?$/);
    if (method === 'GET' && companyAdminMatch) {
      if (!user.isOwner) {
        return err(403, { code: 'FORBIDDEN', message: 'Only the owner can manage companies.' });
      }
      const companyId = decodeURIComponent(companyAdminMatch[1]!);
      const data = this.store.loadCompanyData(user.id, companyId);
      if (!data) return err(404, { code: 'NOT_FOUND', message: 'Company not found.' });
      if (companyAdminMatch[2] === '/history') {
        return ok(filterOfflineAudit(data, 'company', companyId));
      }
      return ok(data.profile);
    }

    if (method === 'GET' && pathname === '/owner/dashboard') {
      if (!user.isOwner) {
        return err(403, {
          code: 'FORBIDDEN',
          message: 'Only the group owner can view the owner dashboard.',
        });
      }
      const isValidDateParam = (value: string | null) => {
        if (value === null) return true;
        if (!ISO_DATE.test(value)) return false;
        const parsed = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
      };
      const fromParam = query.get('from');
      const toParam = query.get('to');
      const asAtParam = query.get('asAt');
      if (
        !isValidDateParam(fromParam) ||
        !isValidDateParam(toParam) ||
        !isValidDateParam(asAtParam)
      ) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Check the company and date filter parameters (use YYYY-MM-DD).',
        });
      }
      const companyIdsRaw = query.getAll('companyIds');
      let selectedCompanyIds: string[] | undefined;
      if (companyIdsRaw.length > 0) {
        const parts = companyIdsRaw
          .flatMap((item) => item.split(','))
          .map((item) => item.trim())
          .filter(Boolean);
        selectedCompanyIds = [...new Set(parts)];
      }
      const companyDataList = this.store
        .listUserCompanies(user.id)
        .map((summary) => this.store.loadCompanyData(user.id, summary.id))
        .filter((item): item is SyncCompanyData => item !== null);
      const result = buildOfflineOwnerDashboard(
        companyDataList,
        {
          selectedCompanyIds,
          fromDate: (fromParam as IsoDate | null) ?? undefined,
          toDate: (toParam as IsoDate | null) ?? undefined,
          asAtDate: (asAtParam as IsoDate | null) ?? undefined,
        },
        todayInIndia(this.now()),
        user.id,
      );
      if (result.kind === 'invalid-companies' || result.kind === 'invalid-range') {
        return err(400, { code: 'VALIDATION_FAILED', message: result.message });
      }
      return ok(result.report);
    }

    if (method === 'GET' && pathname === '/group/cash-flow') {
      if (!user.isOwner) {
        return err(403, {
          code: 'FORBIDDEN',
          message: 'Only the group owner can view consolidated cash flow.',
        });
      }
      const isValidDateParam = (value: string | null) => {
        if (value === null) return true;
        if (!ISO_DATE.test(value)) return false;
        const parsed = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
      };
      const fromParam = query.get('from');
      const toParam = query.get('to');
      if (!isValidDateParam(fromParam) || !isValidDateParam(toParam)) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Check the company and date filter parameters (use YYYY-MM-DD).',
        });
      }
      const companyIdsRaw = query.getAll('companyIds');
      let selectedCompanyIds: string[] | undefined;
      if (companyIdsRaw.length > 0) {
        const parts = companyIdsRaw
          .flatMap((item) => item.split(','))
          .map((item) => item.trim())
          .filter(Boolean);
        selectedCompanyIds = [...new Set(parts)];
      }
      const companyDataList = this.store
        .listUserCompanies(user.id)
        .map((summary) => this.store.loadCompanyData(user.id, summary.id))
        .filter((item): item is SyncCompanyData => item !== null);
      const result = buildOfflineConsolidatedCashFlow(
        companyDataList,
        {
          selectedCompanyIds,
          from: (fromParam as IsoDate | null) ?? undefined,
          to: (toParam as IsoDate | null) ?? undefined,
        },
        todayInIndia(this.now()),
      );
      if (result.kind === 'invalid-companies' || result.kind === 'invalid-range') {
        return err(400, { code: 'VALIDATION_FAILED', message: result.message });
      }
      return ok(result.report);
    }

    if (method === 'GET' && pathname === '/search') {
      const q = (query.get('q') ?? '').trim();
      const companyIdParam = query.get('companyId')?.trim() || null;
      const typeParam = query.get('type')?.trim() || null;
      const limitParam = query.get('limit')?.trim() || null;

      if (companyIdParam !== null && !UUID_RE.test(companyIdParam)) {
        return err(400, { code: 'VALIDATION_FAILED', message: 'Choose a valid company.' });
      }
      if (typeParam !== null && typeParam !== 'all' && !isSearchEntityType(typeParam)) {
        return err(400, { code: 'VALIDATION_FAILED', message: 'Choose a valid search type.' });
      }
      let limit = DEFAULT_SEARCH_LIMIT;
      if (limitParam !== null) {
        const parsedLimit = Number(limitParam);
        if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_SEARCH_LIMIT) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: `Limit must be a whole number between 1 and ${MAX_SEARCH_LIMIT}.`,
          });
        }
        limit = parsedLimit;
      }

      const permittedSummaries = this.store.listUserCompanies(user.id);
      const permittedById = new Map(permittedSummaries.map((summary) => [summary.id, summary]));
      if (companyIdParam !== null && !permittedById.has(companyIdParam)) {
        return NO_COMPANY_ACCESS;
      }

      const targetIds = companyIdParam
        ? [companyIdParam]
        : permittedSummaries.map((summary) => summary.id);
      const companyDataList = targetIds
        .map((id) => this.store.loadCompanyData(user.id, id))
        .filter((item): item is SyncCompanyData => item !== null);

      return ok(
        buildOfflineGlobalSearch(companyDataList, {
          query: q,
          userId: user.id,
          type: typeParam && typeParam !== 'all' ? (typeParam as SearchEntityType) : null,
          limit,
        }),
      );
    }

    if (method === 'GET' && pathname === '/notifications') {
      const companiesOutcome = this.resolveNotificationCompanyData(user, query);
      if ('status' in companiesOutcome) return companiesOutcome;
      const preferences = this.store.getUserAlertPreferences(user.id);
      return ok(
        buildOfflineAlerts(
          companiesOutcome.companyDataList,
          preferences,
          todayInIndia(this.now()),
          user.id,
        ),
      );
    }

    if (method === 'PUT' && pathname === '/notifications/preferences') {
      const rawBody = (request.body ?? {}) as {
        preferences?: unknown;
        alertType?: unknown;
        inAppEnabled?: unknown;
        emailEnabled?: unknown;
        lowPettyCashPercent?: unknown;
        companyId?: unknown;
        companyIds?: unknown;
      };
      const rawItems = Array.isArray(rawBody.preferences) ? rawBody.preferences : [rawBody];
      if (rawItems.length === 0 || rawItems.length > 20) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Provide valid alert preference settings.',
        });
      }
      const updates: UpdateAlertPreferenceInput[] = [];
      for (const item of rawItems) {
        if (!item || typeof item !== 'object') {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: 'Provide valid alert preference settings.',
          });
        }
        const candidate = item as Record<string, unknown>;
        const update: UpdateAlertPreferenceInput = {
          alertType: (typeof candidate.alertType === 'string'
            ? candidate.alertType
            : '') as AlertType,
          ...(typeof candidate.inAppEnabled === 'boolean'
            ? { inAppEnabled: candidate.inAppEnabled }
            : {}),
          ...(typeof candidate.emailEnabled === 'boolean'
            ? { emailEnabled: candidate.emailEnabled }
            : {}),
          ...(typeof candidate.lowPettyCashPercent === 'number'
            ? { lowPettyCashPercent: candidate.lowPettyCashPercent }
            : {}),
        };
        const fieldErrors = validateAlertPreferenceUpdate(update);
        if (Object.keys(fieldErrors).length > 0) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: Object.values(fieldErrors)[0] ?? 'Check the highlighted alert settings.',
            fieldErrors,
          });
        }
        updates.push(update);
      }

      const companiesOutcome = this.resolveNotificationCompanyData(user, query, rawBody);
      if ('status' in companiesOutcome) return companiesOutcome;

      const updatedPrefs = this.store.updateUserAlertPreferences(user.id, updates, this.nowIso(), {
        pendingSync: true,
      });
      return ok(
        buildOfflineAlerts(
          companiesOutcome.companyDataList,
          updatedPrefs,
          todayInIndia(this.now()),
          user.id,
        ),
      );
    }

    if (method === 'POST' && pathname === '/notifications/send-email-digest') {
      return OFFLINE_WRITE_UNAVAILABLE;
    }

    const limitState = method !== 'GET' ? await this.currentOfflineLimitState() : null;

    if (pathname.startsWith('/c/')) {
      return this.handleCompanyRoute(user, method, pathname, query, request.body, limitState);
    }

    if (method !== 'GET') {
      if (limitState?.stage === 'read_only') {
        return err(403, {
          code: 'OFFLINE_READ_ONLY',
          message: offlineReadOnlyError(limitState.limits),
        });
      }
      return OFFLINE_WRITE_UNAVAILABLE;
    }
    return err(404, { code: 'NOT_FOUND', message: 'Offline resource not found.' });
  }

  private resolveNotificationCompanyData(
    user: AuthUser,
    query: URLSearchParams,
    body?: { companyId?: unknown; companyIds?: unknown },
  ): BridgeResponse | { companyDataList: SyncCompanyData[] } {
    const rawValues: string[] = [];
    const queryCompanyId = query.get('companyId');
    if (queryCompanyId !== null) rawValues.push(queryCompanyId);
    rawValues.push(...query.getAll('companyIds'));
    if (typeof body?.companyId === 'string') rawValues.push(body.companyId);
    if (typeof body?.companyIds === 'string') rawValues.push(body.companyIds);
    else if (Array.isArray(body?.companyIds)) {
      for (const item of body.companyIds) {
        if (typeof item === 'string') rawValues.push(item);
      }
    }

    const requestedIds = [
      ...new Set(
        rawValues
          .flatMap((entry) => entry.split(','))
          .map((entry) => entry.trim())
          .filter(Boolean),
      ),
    ];
    for (const id of requestedIds) {
      if (!UUID_RE.test(id)) {
        return err(400, { code: 'VALIDATION_FAILED', message: 'Choose valid companies.' });
      }
    }

    const permittedSummaries = this.store.listUserCompanies(user.id);
    const permittedById = new Map(permittedSummaries.map((summary) => [summary.id, summary]));
    if (requestedIds.length > 0) {
      for (const id of requestedIds) {
        if (!permittedById.has(id)) {
          return NO_COMPANY_ACCESS;
        }
      }
    }

    const targetIds =
      requestedIds.length > 0
        ? requestedIds
        : permittedSummaries
            .filter((summary) => summary.status === 'active')
            .map((summary) => summary.id);

    const companyDataList = targetIds
      .map((id) => this.store.loadCompanyData(user.id, id))
      .filter((item): item is SyncCompanyData => item !== null && item.summary.status === 'active');

    return { companyDataList };
  }

  private async handleLogin(rawBody: unknown): Promise<BridgeResponse> {
    if (!this.store.isOfflineReady()) {
      return err(403, {
        code: 'DEVICE_NOT_APPROVED',
        message: 'Sign in while connected first so this computer can download offline data.',
      });
    }

    const body = (rawBody ?? {}) as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !email.includes('@') || !password || password.length > 1024) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Enter a valid email address and your password.',
      });
    }

    const now = this.nowMs();
    const record = this.failedAttempts.get(email);
    if (record && record.lockedUntil > now) {
      const minutes = Math.max(1, Math.ceil((record.lockedUntil - now) / 60_000));
      return err(429, {
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed sign-in attempts. Try again in ${minutes} minutes.`,
      });
    }

    const cachedUser = this.store.findUserByEmail(email);
    const matches = await verifyPasswordOffline(cachedUser?.passwordHash ?? null, password);
    if (!cachedUser || !matches) {
      const count = (record && record.lockedUntil <= now ? 0 : (record?.count ?? 0)) + 1;
      this.failedAttempts.set(email, {
        count,
        lockedUntil: count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0,
      });
      return err(401, {
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect email or password.',
      });
    }

    this.failedAttempts.delete(email);
    const authUser: AuthUser = {
      id: cachedUser.id,
      email: cachedUser.email,
      displayName: cachedUser.displayName,
      isOwner: cachedUser.isOwner,
      mfaEnabled: cachedUser.mfaEnabled,
      mfaSetupRequired: false,
    };
    const expiresAt = now + OFFLINE_IDLE_TIMEOUT_MS;
    this.session = { user: authUser, expiresAt };
    this.syncManager.setActiveUserId(authUser.id);

    const response: LoginResponse = {
      mfaRequired: false,
      session: this.toSessionInfo(authUser, expiresAt),
    };
    return ok(response, 200);
  }

  private checkPermission(
    data: SyncCompanyData,
    area: PermissionArea,
    action: PermissionAction,
  ): BridgeResponse | null {
    if (can(data.summary.role, area, action)) return null;
    return err(403, {
      code: 'FORBIDDEN',
      message: forbiddenMessage(data.summary.role!, area, action),
    });
  }

  private handleCompanyRoute(
    user: AuthUser,
    method: string,
    pathname: string,
    query: URLSearchParams,
    body: unknown,
    limitState: OfflineLimitState | null,
  ): BridgeResponse {
    const segments = pathname
      .slice('/c/'.length)
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
    const companyId = segments[0];
    if (!companyId) return NO_COMPANY_ACCESS;

    const data = this.store.loadCompanyData(user.id, companyId);
    if (!data) return NO_COMPANY_ACCESS;

    const sub = segments.slice(1);
    if (method === 'GET' && sub.length === 0) {
      return ok(data.summary);
    }

    // Bills & RecurringBills loaders invoke `POST /recurring-bills/run` on page open; offline it is a safe no-op.
    if (method === 'POST' && sub[0] === 'recurring-bills' && sub[1] === 'run' && sub.length === 2) {
      const denied = this.checkPermission(data, 'accounting', 'view');
      if (denied) return denied;
      const input = (body ?? {}) as { asOf?: unknown };
      const asOf =
        typeof input.asOf === 'string' && ISO_DATE.test(input.asOf)
          ? input.asOf
          : todayInIndia(this.now());
      return ok({ asOf, created: [] });
    }

    if (method !== 'GET') {
      return this.handleCompanyMutation(user, companyId, data, method, sub, body, limitState);
    }

    const today = todayInIndia(this.now());

    // Projects & People (`projects` permission area)
    if (sub[0] === 'projects') {
      const denied = this.checkPermission(data, 'projects', 'view');
      if (denied) return denied;
      if (sub.length === 1) return ok(buildOfflineProjects(data, user.id));
      const projectId = sub[1]!;
      const detail = data.projects.find((item) => item.id === projectId);
      if (!detail) return err(404, { code: 'NOT_FOUND', message: 'Project not found.' });
      if (
        isProjectScoped(data.summary.role) &&
        !detail.members.some((member) => member.userId === user.id)
      ) {
        return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
      }
      if (sub.length === 2) return ok(detail);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'project', projectId));
      }
      if (sub.length === 3 && sub[2] === 'costs') {
        const fromParam = query.get('fromDate');
        const toParam = query.get('toDate');
        const categoryParam = query.get('category');
        if ((fromParam && !ISO_DATE.test(fromParam)) || (toParam && !ISO_DATE.test(toParam))) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: 'Enter dates as YYYY-MM-DD and choose valid cost filters.',
          });
        }
        if (categoryParam !== null && !isProjectCostCategory(categoryParam)) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: 'Enter dates as YYYY-MM-DD and choose valid cost filters.',
          });
        }
        const result = buildOfflineProjectCosts(
          data,
          projectId,
          {
            siteId: query.get('siteId') ?? null,
            category: categoryParam,
            fromDate: (fromParam as IsoDate | null) ?? null,
            toDate: (toParam as IsoDate | null) ?? null,
          },
          user.id,
        );
        if (result.kind === 'not-found') {
          return err(404, { code: 'NOT_FOUND', message: result.message });
        }
        if (result.kind === 'forbidden') {
          return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
        }
        if (result.kind === 'invalid-range') {
          return err(400, { code: 'VALIDATION_FAILED', message: result.message });
        }
        return ok(result.report);
      }
      if (sub.length === 3 && sub[2] === 'profitability') {
        const result = buildOfflineProjectProfitability(data, projectId, user.id);
        if (result.kind === 'not-found') {
          return err(404, { code: 'NOT_FOUND', message: result.message });
        }
        if (result.kind === 'forbidden') {
          return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
        }
        return ok(result.report);
      }
      return err(404, { code: 'NOT_FOUND', message: 'Project not found.' });
    }

    // Material master offline (F5.06): derived from the cached projects' material movements.
    if (sub[0] === 'materials' && sub.length === 1) {
      const denied = this.checkPermission(data, 'projects', 'view');
      if (denied) return denied;
      const byId = new Map<string, Material>();
      for (const project of data.projects) {
        for (const m of project.materialMovements ?? []) {
          byId.set(m.materialId, {
            id: m.materialId,
            code: m.materialCode,
            name: m.materialName,
            unit: m.unit,
            active: true,
          });
        }
      }
      return ok([...byId.values()].sort((a, b) => a.code.localeCompare(b.code)));
    }

    if (sub[0] === 'people' && sub.length === 1) {
      const denied = this.checkPermission(data, 'projects', 'edit');
      if (denied) return denied;
      return ok(data.people);
    }

    if (sub[0] === 'project-reports' && sub.length === 1) {
      const denied = this.checkPermission(data, 'projects', 'view');
      if (denied) return denied;
      const fromParam = query.get('fromDate');
      const toParam = query.get('toDate');
      if ((fromParam && !ISO_DATE.test(fromParam)) || (toParam && !ISO_DATE.test(toParam))) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid project report filters.',
        });
      }
      const result = buildOfflineProjectReportPack(
        data,
        {
          projectId: query.get('projectId') ?? null,
          siteId: query.get('siteId') ?? null,
          periodId: query.get('periodId') ?? null,
          fromDate: (fromParam as IsoDate | null) ?? null,
          toDate: (toParam as IsoDate | null) ?? null,
        },
        user.id,
      );
      if (result.kind === 'not-found') {
        return err(404, { code: 'NOT_FOUND', message: result.message });
      }
      if (result.kind === 'forbidden') {
        return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
      }
      if (result.kind === 'invalid-range') {
        return err(400, { code: 'VALIDATION_FAILED', message: result.message });
      }
      return ok(result.report);
    }

    // All remaining read routes require `accounting: view`.
    const denied = this.checkPermission(data, 'accounting', 'view');
    if (denied) return denied;

    if (sub[0] === 'ledger-groups' && sub.length === 1) {
      return ok(data.ledgerGroups);
    }

    if (sub[0] === 'ledgers') {
      const ledgers = buildOfflineLedgers(data);
      if (sub.length === 1) return ok(ledgers);
      const ledgerId = sub[1]!;
      const found = ledgers.find((item) => item.id === ledgerId);
      if (!found) return err(404, { code: 'NOT_FOUND', message: 'Ledger not found.' });
      if (sub.length === 2) return ok(found);
      if (sub.length === 3 && sub[2] === 'entries') {
        const dimParam = query.get('dimension');
        const statement = buildOfflineLedgerStatement(data, ledgerId, {
          from: query.get('from'),
          to: query.get('to'),
          dimension: dimParam && isDimensionKey(dimParam) ? dimParam : null,
          value: query.get('value'),
          today,
        });
        return statement
          ? ok(statement)
          : err(404, { code: 'NOT_FOUND', message: 'Ledger not found.' });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'ledger', ledgerId));
      }
    }

    if (sub[0] === 'financial-years') {
      if (sub.length === 1) return ok(data.financialYears);
      const yearId = sub[1]!;
      const found = data.financialYears.find((item) => item.id === yearId);
      if (!found) return err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'financial_year', yearId));
      }
    }

    if (sub[0] === 'periods' && sub.length === 3) {
      const periodId = sub[1]!;
      if (sub[2] === 'close') {
        const found = data.periodCloses.find((item) => item.period.id === periodId);
        return found
          ? ok(found)
          : err(404, { code: 'NOT_FOUND', message: 'Accounting period not found.' });
      }
      if (sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'accounting_period', periodId));
      }
    }

    if (sub[0] === 'voucher-numbering' && sub.length === 2) {
      const fyId = sub[1]!;
      const existing = data.numberingRules[fyId];
      if (existing) return ok(existing);
      const year = data.financialYears.find((item) => item.id === fyId);
      if (!year) return err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
      return ok(
        VOUCHER_TYPES.map(({ value }) => ({
          financialYearId: year.id,
          voucherType: value,
          prefix: defaultVoucherPrefix(value, year.startDate, year.endDate),
          padding: DEFAULT_NUMBER_PADDING,
          nextNumber: 1,
        })),
      );
    }

    if (sub[0] === 'opening-balances') {
      if (sub.length === 1) return ok(data.openingBalances);
      if (sub.length === 2 && sub[1] === 'history') {
        const yearId = data.openingBalances.year?.id;
        return ok(yearId ? filterOfflineAudit(data, 'opening_balances', yearId) : []);
      }
    }

    if (sub[0] === 'dimensions' && sub.length === 1) {
      return ok(data.dimensionValues);
    }

    if (sub[0] === 'vouchers') {
      if (sub.length === 1) return ok(buildOfflineVoucherSummaries(data));
      const voucherId = sub[1]!;
      const voucher = data.vouchers.find((item) => item.id === voucherId);
      if (!voucher) return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
      if (sub.length === 2) return ok(voucher);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'voucher', voucherId));
      }
    }

    if (sub[0] === 'parties') {
      if (sub.length === 1) return ok(data.parties);
      const partyId = sub[1]!;
      const party = data.parties.find((item) => item.id === partyId);
      if (!party) return err(404, { code: 'NOT_FOUND', message: 'Party not found.' });
      if (sub.length === 2) return ok(party);
      if (sub.length === 3 && sub[2] === 'ledger') {
        return ok(buildOfflinePartyLedger(data, partyId)!);
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'party', partyId));
      }
      if (sub.length === 3 && sub[2] === 'documents') {
        const docDenied = this.checkPermission(data, 'documents', 'view');
        if (docDenied) return docDenied;
        return ok(data.partyDocuments[partyId] ?? []);
      }
      if (sub.length === 5 && sub[2] === 'documents' && sub[4] === 'content') {
        const docDenied = this.checkPermission(data, 'documents', 'view');
        if (docDenied) return docDenied;
        const documentId = sub[3]!;
        const exists = (data.partyDocuments[partyId] ?? []).some((doc) => doc.id === documentId);
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Document not found.' });
        const blob = this.store.readAttachmentBlob(companyId, documentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'bills') {
      if (sub.length === 1) return ok(buildOfflineBillSummaries(data));
      if (sub.length === 2 && sub[1] === 'defaults') {
        return ok({
          companyStateCode: data.profile.stateCode,
          companyGstin: data.profile.gstin,
        });
      }
      const billId = sub[1]!;
      const bill = data.bills.find((item) => item.id === billId);
      if (!bill) return err(404, { code: 'NOT_FOUND', message: 'Bill not found.' });
      if (sub.length === 2) return ok(bill);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'bill', billId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok(data.billAttachments[billId] ?? []);
      }
      if (sub.length === 5 && sub[2] === 'attachments' && sub[4] === 'content') {
        const attachmentId = sub[3]!;
        const exists = (data.billAttachments[billId] ?? []).some((doc) => doc.id === attachmentId);
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Attachment not found.' });
        const blob = this.store.readAttachmentBlob(companyId, attachmentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'payables' && sub.length === 1) {
      return ok(buildOfflinePayables(data));
    }

    if (sub[0] === 'payments') {
      if (sub.length === 1) return ok(buildOfflinePaymentSummaries(data));
      if (sub.length === 2 && sub[1] === 'open-bills') {
        const partyId = query.get('partyId');
        return ok(partyId ? buildOfflineOpenBills(data, partyId) : []);
      }
      const paymentId = sub[1]!;
      const payment = data.payments.find((item) => item.id === paymentId);
      if (!payment) return err(404, { code: 'NOT_FOUND', message: 'Payment not found.' });
      if (sub.length === 2) return ok(payment);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'payment', paymentId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok([]);
      }
    }

    if (sub[0] === 'recurring-bills') {
      if (sub.length === 1) return ok(data.recurringBills);
      if (sub.length === 2 && sub[1] === 'reminders') {
        const asOfParam = query.get('asOf');
        const asOf = (asOfParam && ISO_DATE.test(asOfParam) ? asOfParam : today) as IsoDate;
        return ok(buildOfflineRecurringReminders(data, asOf));
      }
      const recurringId = sub[1]!;
      if (sub.length === 2) {
        const detail = buildOfflineRecurringDetail(data, recurringId);
        return detail
          ? ok(detail)
          : err(404, { code: 'NOT_FOUND', message: 'Recurring bill not found.' });
      }
    }

    if (sub[0] === 'invoices') {
      if (sub.length === 1) return ok(buildOfflineInvoiceSummaries(data));
      if (sub.length === 2 && sub[1] === 'defaults') {
        return ok({
          companyStateCode: data.profile.stateCode,
          companyGstin: data.profile.gstin,
        });
      }
      const invoiceId = sub[1]!;
      const invoice = data.invoices.find((item) => item.id === invoiceId);
      if (!invoice) return err(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
      if (sub.length === 2) return ok(invoice);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'invoice', invoiceId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok(data.invoiceAttachments[invoiceId] ?? []);
      }
      if (sub.length === 5 && sub[2] === 'attachments' && sub[4] === 'content') {
        const attachmentId = sub[3]!;
        const exists = (data.invoiceAttachments[invoiceId] ?? []).some(
          (doc) => doc.id === attachmentId,
        );
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Attachment not found.' });
        const blob = this.store.readAttachmentBlob(companyId, attachmentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'retention-releases') {
      const releaseId = sub[1] ?? '';
      const release = data.retentionReleases.find((item) => item.id === releaseId);
      if (!release) {
        return err(404, { code: 'NOT_FOUND', message: 'Retention release not found.' });
      }
      if (sub.length === 2) return ok(release);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'retention_release', releaseId));
      }
    }

    if (sub[0] === 'receipts') {
      if (sub.length === 1) {
        return ok(
          buildOfflineReceiptSummaries(data, {
            partyId: query.get('partyId') ?? undefined,
            unallocatedOnly: query.get('unallocatedOnly') === 'true',
          }),
        );
      }
      if (sub.length === 2 && sub[1] === 'open-invoices') {
        const partyId = query.get('partyId');
        return ok(partyId ? buildOfflineOpenInvoices(data, partyId) : []);
      }
      const receiptId = sub[1]!;
      const receipt = data.receipts.find((item) => item.id === receiptId);
      if (!receipt) return err(404, { code: 'NOT_FOUND', message: 'Receipt not found.' });
      if (sub.length === 2) return ok(receipt);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'receipt', receiptId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok([]);
      }
    }

    if (sub[0] === 'netting') {
      if (sub.length === 1) {
        return ok(buildOfflineNettingSummaries(data, query.get('partyId') ?? undefined));
      }
      if (sub.length === 2 && sub[1] === 'open-items') {
        const partyId = query.get('partyId');
        return ok(
          partyId ? buildOfflineNettingOpenItems(data, partyId) : { payables: [], receivables: [] },
        );
      }
      const nettingId = sub[1]!;
      const netting = data.nettings.find((item) => item.id === nettingId);
      if (!netting) return err(404, { code: 'NOT_FOUND', message: 'Netting not found.' });
      if (sub.length === 2) return ok(netting);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'netting', nettingId));
      }
    }

    if (sub[0] === 'expense-categories') {
      if (sub.length === 1) return ok(sortExpenseCategories(data.expenseCategories));
      const categoryId = sub[1]!;
      const category = data.expenseCategories.find((item) => item.id === categoryId);
      if (!category) {
        return err(404, { code: 'NOT_FOUND', message: 'Expense category not found.' });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'expense_category', categoryId));
      }
    }

    if (sub[0] === 'expense-policies') {
      if (sub.length === 1) return ok(sortExpensePolicies(data.expensePolicies ?? []));
      const policyId = sub[1]!;
      const policy = (data.expensePolicies ?? []).find((item) => item.id === policyId);
      if (!policy) {
        return err(404, { code: 'NOT_FOUND', message: 'Expense policy rule not found.' });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'expense_policy', policyId));
      }
    }

    if (sub[0] === 'tada-grades') {
      if (sub.length === 1) return ok(sortEmployeeGrades(data.employeeGrades));
      const gradeId = sub[1]!;
      const grade = data.employeeGrades.find((item) => item.id === gradeId);
      if (!grade) {
        return err(404, { code: 'NOT_FOUND', message: 'TA/DA grade not found.' });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'employee_grade', gradeId));
      }
    }

    if (sub[0] === 'expenses') {
      if (sub.length === 1) {
        const statusParam = query.get('status') ?? undefined;
        return ok(
          buildOfflineOfficeExpenseSummaries(data, {
            categoryId: query.get('categoryId') ?? undefined,
            status:
              statusParam && statusParam in OFFICE_EXPENSE_STATUS_LABELS
                ? (statusParam as OfficeExpense['status'])
                : undefined,
          }),
        );
      }
      if (sub.length === 2 && sub[1] === 'defaults') {
        return ok({
          companyStateCode: data.profile.stateCode,
          companyGstin: data.profile.gstin,
        });
      }
      const expenseId = sub[1]!;
      const expense = data.officeExpenses.find((item) => item.id === expenseId);
      if (!expense) return err(404, { code: 'NOT_FOUND', message: 'Office expense not found.' });
      if (sub.length === 2) {
        const attachmentCount = data.expenseAttachments[expenseId]?.length ?? 0;
        const policyFlags = evaluateOfficeExpensePolicy(
          expense,
          data.expensePolicies ?? [],
          attachmentCount,
        ).flags;
        return ok({
          ...expense,
          attachmentCount,
          policyFlags,
          approval: expense.approval ? { ...expense.approval, policyFlags } : null,
        });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'expense', expenseId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok(data.expenseAttachments[expenseId] ?? []);
      }
      if (sub.length === 5 && sub[2] === 'attachments' && sub[4] === 'content') {
        const attachmentId = sub[3]!;
        const exists = (data.expenseAttachments[expenseId] ?? []).some(
          (doc) => doc.id === attachmentId,
        );
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Attachment not found.' });
        const blob = this.store.readAttachmentBlob(companyId, attachmentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'claims') {
      if (sub.length === 1) {
        const statusParam = query.get('status') ?? undefined;
        return ok(
          buildOfflineExpenseClaimSummaries(data, {
            employeeId: query.get('employeeId') ?? undefined,
            status:
              statusParam && statusParam in CLAIM_STATUS_LABELS
                ? (statusParam as ExpenseClaim['status'])
                : undefined,
          }),
        );
      }
      const claimId = sub[1]!;
      const claim = data.expenseClaims.find((item) => item.id === claimId);
      if (!claim) return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
      if (sub.length === 2) {
        const policyFlags = evaluateClaimPolicy(
          claim,
          claim.employeeGradeId,
          data.expensePolicies ?? [],
        ).flags;
        return ok({
          ...claim,
          policyFlags,
          approval: claim.approval ? { ...claim.approval, policyFlags } : null,
        });
      }
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'claim', claimId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        return ok(data.claimAttachments[claimId] ?? []);
      }
      if (sub.length === 5 && sub[2] === 'attachments' && sub[4] === 'content') {
        const attachmentId = sub[3]!;
        const exists = (data.claimAttachments[claimId] ?? []).some(
          (doc) => doc.id === attachmentId,
        );
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Attachment not found.' });
        const blob = this.store.readAttachmentBlob(companyId, attachmentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'employee-advances') {
      if (sub.length === 1) {
        const statusParam = query.get('status') ?? undefined;
        return ok(
          buildOfflineEmployeeAdvanceSummaries(data, {
            employeeId: query.get('employeeId') ?? undefined,
            status: isAdvanceStatus(statusParam) ? statusParam : undefined,
          }),
        );
      }
      const advanceId = sub[1]!;
      const advance = data.employeeAdvances.find((item) => item.id === advanceId);
      if (!advance) {
        return err(404, { code: 'NOT_FOUND', message: 'Employee advance not found.' });
      }
      if (sub.length === 2) return ok(advance);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'employee_advance', advanceId));
      }
    }

    if (sub[0] === 'reimbursements') {
      if (sub.length === 1) {
        return ok(
          buildOfflineEmployeeReimbursementSummaries(data, {
            employeeId: query.get('employeeId') ?? undefined,
          }),
        );
      }
      if (sub.length === 2 && sub[1] === 'payable-claims') {
        return ok(
          buildOfflinePayableClaims(data, {
            employeeId: query.get('employeeId') ?? undefined,
          }),
        );
      }
      const reimbursementId = sub[1]!;
      const reimbursement = data.reimbursementPayments.find((item) => item.id === reimbursementId);
      if (!reimbursement) {
        return err(404, { code: 'NOT_FOUND', message: 'Employee reimbursement not found.' });
      }
      if (sub.length === 2) return ok(reimbursement);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'reimbursement_payment', reimbursementId));
      }
    }

    if (sub[0] === 'petty-cash') {
      if (sub.length === 1) {
        return ok(
          buildOfflinePettyCashFundSummaries(data, {
            custodianId: query.get('custodianId') ?? undefined,
            activeOnly: query.get('activeOnly') === 'true',
          }),
        );
      }
      const fundId = sub[1]!;
      const fund = (data.pettyCashFunds ?? []).find((item) => item.id === fundId);
      if (!fund) {
        return err(404, { code: 'NOT_FOUND', message: 'Petty cash fund not found.' });
      }
      if (sub.length === 2) return ok(fund);
      if (sub.length === 3 && sub[2] === 'history') {
        return ok(filterOfflineAudit(data, 'petty_cash', fundId));
      }
      if (sub.length === 3 && sub[2] === 'attachments') {
        const entryIds = new Set(fund.entries.map((entry) => entry.id));
        const byEntry = Object.fromEntries(
          Object.entries(data.pettyCashAttachments ?? {}).filter(([entryId]) =>
            entryIds.has(entryId),
          ),
        );
        return ok(byEntry);
      }
      if (sub.length === 5 && sub[2] === 'vouchers' && sub[4] === 'attachments') {
        const entryId = sub[3]!;
        if (!fund.entries.some((entry) => entry.id === entryId)) {
          return err(404, { code: 'NOT_FOUND', message: 'Petty cash voucher not found.' });
        }
        return ok(data.pettyCashAttachments?.[entryId] ?? []);
      }
      if (
        sub.length === 7 &&
        sub[2] === 'vouchers' &&
        sub[4] === 'attachments' &&
        sub[6] === 'content'
      ) {
        const entryId = sub[3]!;
        const attachmentId = sub[5]!;
        if (!fund.entries.some((entry) => entry.id === entryId)) {
          return err(404, { code: 'NOT_FOUND', message: 'Petty cash voucher not found.' });
        }
        const exists = (data.pettyCashAttachments?.[entryId] ?? []).some(
          (doc) => doc.id === attachmentId,
        );
        if (!exists) return err(404, { code: 'NOT_FOUND', message: 'Attachment not found.' });
        const blob = this.store.readAttachmentBlob(companyId, attachmentId);
        return blob ? ok(blob) : OFFLINE_WRITE_UNAVAILABLE;
      }
    }

    if (sub[0] === 'billable-costs' && sub.length === 1) {
      const viewParam = query.get('view');
      const sourceParam = query.get('sourceType');
      return ok(
        buildOfflineBillableCosts(data, {
          view: isBillableCostView(viewParam) ? viewParam : 'billable',
          clientId: query.get('clientId') ?? undefined,
          projectId: query.get('projectId') ?? undefined,
          sourceType: isBillableCostSourceType(sourceParam) ? sourceParam : undefined,
          readyOnly: query.get('readyOnly') === 'true',
        }),
      );
    }

    if (sub[0] === 'approval-workflows' && sub.length === 1) {
      return ok(data.approvalWorkflows);
    }

    if (sub[0] === 'approvals' && sub.length === 1) {
      return ok(buildOfflineApprovalInbox(data, user.id));
    }

    if (sub[0] === 'trial-balance' && sub.length === 1) {
      const report = buildOfflineTrialBalance(
        data,
        query.get('year') ?? undefined,
        query.get('period') ?? undefined,
        today,
      );
      return report
        ? ok(report)
        : err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
    }

    if (sub[0] === 'profit-and-loss' && sub.length === 1) {
      const compare = query.get('compare') === 'previous' ? 'previous' : undefined;
      const report = buildOfflineProfitLoss(
        data,
        {
          year: query.get('year') ?? undefined,
          period: query.get('period') ?? undefined,
          compare,
        },
        today,
      );
      return report
        ? ok(report)
        : err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
    }

    if (sub[0] === 'balance-sheet' && sub.length === 1) {
      const asAtParam = query.get('asAt');
      const asAt = (asAtParam && ISO_DATE.test(asAtParam) ? asAtParam : today) as IsoDate;
      return ok(buildOfflineBalanceSheet(data, asAt));
    }

    if (sub[0] === 'cash-flow' && sub.length === 1) {
      const fromParam = query.get('from');
      const toParam = query.get('to');
      if ((fromParam && !ISO_DATE.test(fromParam)) || (toParam && !ISO_DATE.test(toParam))) {
        return err(400, { code: 'VALIDATION_FAILED', message: 'Enter dates as YYYY-MM-DD.' });
      }
      const result = buildOfflineCashFlow(
        data,
        {
          from: (fromParam as IsoDate | null) ?? undefined,
          to: (toParam as IsoDate | null) ?? undefined,
        },
        today,
      );
      if (result.kind === 'invalid-range') {
        return err(400, { code: 'VALIDATION_FAILED', message: result.message });
      }
      return ok(result.report);
    }

    if (sub[0] === 'ageing' && sub.length === 1) {
      const asAtParam = query.get('asAt');
      const asAt = (asAtParam && ISO_DATE.test(asAtParam) ? asAtParam : today) as IsoDate;
      const result = buildOfflineAgeingReport(
        data,
        {
          asAt,
          projectId: query.get('projectId') ?? undefined,
          partyId: query.get('partyId') ?? undefined,
        },
        user.id,
      );
      if (result.kind === 'not-found') {
        return err(404, { code: 'NOT_FOUND', message: 'Project not found.' });
      }
      if (result.kind === 'forbidden') {
        return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
      }
      return ok(result.report);
    }

    if (sub[0] === 'expense-reports' && sub.length === 1) {
      const fromParam = query.get('fromDate');
      const toParam = query.get('toDate');
      const statusParam = query.get('status');
      if ((fromParam && !ISO_DATE.test(fromParam)) || (toParam && !ISO_DATE.test(toParam))) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid report filters.',
        });
      }
      if (statusParam !== null && !isExpenseReportStatus(statusParam)) {
        return err(400, {
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid report filters.',
        });
      }
      const result = buildOfflineExpenseReport(
        data,
        {
          periodId: query.get('periodId') ?? null,
          fromDate: (fromParam as IsoDate | null) ?? null,
          toDate: (toParam as IsoDate | null) ?? null,
          employeeId: query.get('employeeId') ?? null,
          categoryId: query.get('categoryId') ?? null,
          projectId: query.get('projectId') ?? null,
          siteId: query.get('siteId') ?? null,
          status: statusParam,
        },
        user.id,
      );
      if (result.kind === 'not-found') {
        return err(404, { code: 'NOT_FOUND', message: result.message });
      }
      if (result.kind === 'forbidden') {
        return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
      }
      if (result.kind === 'invalid-range') {
        return err(400, { code: 'VALIDATION_FAILED', message: result.message });
      }
      return ok(result.report);
    }

    if (sub[0] === 'tax-signoff') {
      if (sub.length === 1) {
        return ok({
          status: 'pending',
          warningRequired: false,
          latestSignoff: null,
          latestTaxConfigUpdatedAt: null,
          signoffs: [],
          history: [],
        } satisfies TaxSignoffState);
      }
      if (sub.length === 2 && sub[1] === 'history') {
        return ok([]);
      }
    }

    if (sub[0] === 'audit' && sub.length === 1) {
      return ok(this.filterCompanyAuditOffline(data, query));
    }

    if (sub[0] === 'exports' && sub.length === 2) {
      if (sub[1] === 'audit') {
        const exportQuery = new URLSearchParams(query);
        exportQuery.set('action', 'export');
        return ok(this.filterCompanyAuditOffline(data, exportQuery));
      }
      if (sub[1] === 'report') {
        return this.exportReportOffline(user, companyId, data, query, today);
      }
      if (sub[1] === 'document') {
        return this.exportDocumentOffline(user, companyId, data, query);
      }
    }

    return err(404, { code: 'NOT_FOUND', message: 'Offline resource not found.' });
  }

  private filterCompanyAuditOffline(
    data: SyncCompanyData,
    query: URLSearchParams,
  ): CompanyAuditEntry[] {
    const actionFilter = query.get('action');
    const entityTypeFilter = query.get('entityType');
    const entityIdFilter = query.get('entityId');
    const limitRaw = Number(query.get('limit') ?? 100);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500)
      : 100;

    return data.auditEntries
      .filter(
        (rec) =>
          (!actionFilter || rec.entry.action === actionFilter) &&
          (!entityTypeFilter || rec.entityType === entityTypeFilter) &&
          (!entityIdFilter || rec.entityId === entityIdFilter),
      )
      .sort((a, b) => b.entry.occurredAt.localeCompare(a.entry.occurredAt))
      .slice(0, limit)
      .map((rec) => ({
        ...rec.entry,
        entityType: rec.entityType,
        entityId: rec.entityId,
        actorId: null,
      }));
  }

  private recordOfflineExportAudit(
    user: AuthUser,
    companyId: string,
    entityType: AuditEntityType,
    entityId: string,
    summary: string,
  ): void {
    const auditId = this.nextId();
    const auditRecord: SyncedAuditRecord = {
      id: auditId,
      entityType,
      entityId,
      entry: {
        id: auditId,
        action: 'export',
        actorName: user.displayName,
        occurredAt: this.nowIso(),
        changes: [],
        summary,
      },
    };
    this.store.upsertCompanyRecord(companyId, 'auditEntries', auditId, auditRecord);
  }

  private exportReportOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    query: URLSearchParams,
    today: IsoDate,
  ): BridgeResponse {
    const exportDenied = this.checkPermission(data, 'accounting', 'export');
    if (exportDenied) return exportDenied;

    const reportParam = query.get('report');
    const formatParam = query.get('format') ?? 'pdf';
    if (
      !reportParam ||
      !(EXPORTABLE_REPORT_KINDS as readonly string[]).includes(reportParam) ||
      !(REPORT_EXPORT_FORMATS as readonly string[]).includes(formatParam)
    ) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Specify a valid report and format (csv, xlsx, pdf).',
      });
    }

    const kind = reportParam as ExportableReportKind;
    const format = formatParam as ReportExportFormat;
    const company = data.profile;
    let payload: ReportExportPayload;
    let entityId = companyId;

    switch (kind) {
      case 'trial-balance': {
        const report = buildOfflineTrialBalance(
          data,
          query.get('year') ?? undefined,
          query.get('period') ?? undefined,
          today,
        );
        if (!report) return err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
        payload = { kind: 'trial-balance', company, report };
        break;
      }
      case 'profit-and-loss': {
        const compare = query.get('compare') === 'previous' ? 'previous' : undefined;
        const report = buildOfflineProfitLoss(
          data,
          {
            year: query.get('year') ?? undefined,
            period: query.get('period') ?? undefined,
            compare,
          },
          today,
        );
        if (!report) return err(404, { code: 'NOT_FOUND', message: 'Financial year not found.' });
        payload = { kind: 'profit-and-loss', company, report };
        break;
      }
      case 'balance-sheet': {
        const asAtParam = query.get('asAt');
        const asAt = (asAtParam && ISO_DATE.test(asAtParam) ? asAtParam : today) as IsoDate;
        const report = buildOfflineBalanceSheet(data, asAt);
        payload = { kind: 'balance-sheet', company, report };
        break;
      }
      case 'general-ledger': {
        const ledgerId = query.get('ledgerId');
        if (!ledgerId) {
          return err(400, { code: 'VALIDATION_FAILED', message: 'Choose a ledger to export.' });
        }
        const ledger = buildOfflineLedgers(data).find((item) => item.id === ledgerId);
        if (!ledger) return err(404, { code: 'NOT_FOUND', message: 'Ledger not found.' });
        const dimParam = query.get('dimension');
        const statement = buildOfflineLedgerStatement(data, ledgerId, {
          from: query.get('from'),
          to: query.get('to'),
          dimension: dimParam && isDimensionKey(dimParam) ? dimParam : null,
          value: query.get('value'),
          today,
        });
        if (!statement) return err(404, { code: 'NOT_FOUND', message: 'Ledger not found.' });
        entityId = ledger.id;
        payload = { kind: 'general-ledger', company, ledger, statement };
        break;
      }
      case 'ageing': {
        const asAtParam = query.get('asAt');
        const asAt = (asAtParam && ISO_DATE.test(asAtParam) ? asAtParam : today) as IsoDate;
        const result = buildOfflineAgeingReport(
          data,
          {
            asAt,
            projectId: query.get('projectId') ?? undefined,
            partyId: query.get('partyId') ?? undefined,
          },
          user.id,
        );
        if (result.kind === 'not-found') {
          return err(404, { code: 'NOT_FOUND', message: 'Project not found.' });
        }
        if (result.kind === 'forbidden') {
          return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
        }
        payload = { kind: 'ageing', company, report: result.report };
        break;
      }
      case 'expense-reports': {
        const fromParam = query.get('fromDate');
        const toParam = query.get('toDate');
        const statusParam = query.get('status');
        if (statusParam !== null && !isExpenseReportStatus(statusParam)) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose valid expense report filters.',
          });
        }
        const result = buildOfflineExpenseReport(
          data,
          {
            periodId: query.get('periodId') ?? null,
            fromDate: (fromParam as IsoDate | null) ?? null,
            toDate: (toParam as IsoDate | null) ?? null,
            employeeId: query.get('employeeId') ?? null,
            categoryId: query.get('categoryId') ?? null,
            projectId: query.get('projectId') ?? null,
            siteId: query.get('siteId') ?? null,
            status: statusParam,
          },
          user.id,
        );
        if (result.kind === 'not-found') {
          return err(404, { code: 'NOT_FOUND', message: result.message });
        }
        if (result.kind === 'forbidden') {
          return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
        }
        if (result.kind === 'invalid-range') {
          return err(400, { code: 'VALIDATION_FAILED', message: result.message });
        }
        payload = { kind: 'expense-reports', company, report: result.report };
        break;
      }
      case 'project-reports': {
        const fromParam = query.get('fromDate');
        const toParam = query.get('toDate');
        const result = buildOfflineProjectReportPack(
          data,
          {
            projectId: query.get('projectId') ?? null,
            siteId: query.get('siteId') ?? null,
            periodId: query.get('periodId') ?? null,
            fromDate: (fromParam as IsoDate | null) ?? null,
            toDate: (toParam as IsoDate | null) ?? null,
          },
          user.id,
        );
        if (result.kind === 'not-found') {
          return err(404, { code: 'NOT_FOUND', message: result.message });
        }
        if (result.kind === 'forbidden') {
          return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
        }
        if (result.kind === 'invalid-range') {
          return err(400, { code: 'VALIDATION_FAILED', message: result.message });
        }
        entityId = result.report.project?.id ?? companyId;
        payload = { kind: 'project-reports', company, report: result.report };
        break;
      }
      case 'cash-flow': {
        const fromParam = query.get('from');
        const toParam = query.get('to');
        const result = buildOfflineCashFlow(
          data,
          {
            from: (fromParam as IsoDate | null) ?? undefined,
            to: (toParam as IsoDate | null) ?? undefined,
          },
          today,
        );
        if (result.kind === 'invalid-range') {
          return err(400, { code: 'VALIDATION_FAILED', message: result.message });
        }
        payload = { kind: 'cash-flow', company, report: result.report };
        break;
      }
    }

    const file = serializeReportExport(payload, format);
    this.recordOfflineExportAudit(
      user,
      companyId,
      'report',
      entityId,
      `Exported ${kind} (${format.toUpperCase()}) offline`,
    );
    return ok({
      filename: file.filename,
      contentType: file.contentType,
      contentBase64: Buffer.from(file.bytes).toString('base64'),
    });
  }

  private exportDocumentOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    query: URLSearchParams,
  ): BridgeResponse {
    const exportDenied = this.checkPermission(data, 'accounting', 'export');
    if (exportDenied) return exportDenied;

    const typeParam = query.get('type');
    const id = query.get('id');
    if (!typeParam || !id || !(PRINTABLE_DOCUMENT_TYPES as readonly string[]).includes(typeParam)) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Specify document type (invoice, bill, voucher) and document ID.',
      });
    }

    const type = typeParam as PrintableDocumentType;
    const company = data.profile;

    if (type === 'invoice') {
      const invoice = data.invoices.find((item) => item.id === id);
      if (!invoice) return err(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
      const party = data.parties.find((p) => p.id === invoice.partyId) ?? null;
      const file = invoiceToDocumentPdf(invoice, company, { party });
      this.recordOfflineExportAudit(
        user,
        companyId,
        'invoice',
        id,
        `Exported PDF for Invoice ${invoice.invoiceNumber} offline`,
      );
      return ok({
        filename: file.filename,
        contentType: file.contentType,
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      });
    }

    if (type === 'bill') {
      const bill = data.bills.find((item) => item.id === id);
      if (!bill) return err(404, { code: 'NOT_FOUND', message: 'Bill not found.' });
      const party = data.parties.find((p) => p.id === bill.partyId) ?? null;
      const file = billToDocumentPdf(bill, company, { party });
      this.recordOfflineExportAudit(
        user,
        companyId,
        'bill',
        id,
        `Exported PDF for Bill ${bill.supplierInvoiceNumber} offline`,
      );
      return ok({
        filename: file.filename,
        contentType: file.contentType,
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      });
    }

    if (type === 'claim') {
      const claim = data.expenseClaims.find((item) => item.id === id);
      if (!claim) return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
      const file = claimToDocumentPdf(claim, company);
      this.recordOfflineExportAudit(
        user,
        companyId,
        'claim',
        id,
        `Exported PDF for TA/DA Claim ${claim.claimNumber} offline`,
      );
      return ok({
        filename: file.filename,
        contentType: file.contentType,
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      });
    }

    const voucher = data.vouchers.find((item) => item.id === id);
    if (!voucher) return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
    const file = voucherToDocumentPdf(voucher, company);
    this.recordOfflineExportAudit(
      user,
      companyId,
      'voucher',
      id,
      `Exported PDF for ${voucherTypeLabel(voucher.type)} voucher ${voucher.number ?? voucher.id} offline`,
    );
    return ok({
      filename: file.filename,
      contentType: file.contentType,
      contentBase64: Buffer.from(file.bytes).toString('base64'),
    });
  }

  private handleCompanyMutation(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    method: string,
    sub: string[],
    body: unknown,
    limitState: OfflineLimitState | null,
  ): BridgeResponse {
    if (sub[0] === 'parties' && method === 'POST' && sub.length === 2 && sub[1] === 'duplicates') {
      const denied = this.checkPermission(data, 'accounting', 'view');
      if (denied) return denied;
      const raw = (body ?? {}) as Record<string, unknown>;
      const excludeId = typeof raw.excludeId === 'string' ? raw.excludeId : undefined;
      const input = normalizePartyInput({
        ...EMPTY_PARTY,
        name: typeof raw.name === 'string' ? raw.name : '',
        pan: typeof raw.pan === 'string' ? raw.pan : '',
        gstin: typeof raw.gstin === 'string' ? raw.gstin : '',
        phone: typeof raw.phone === 'string' ? raw.phone : '',
      });
      return ok(findPartyDuplicates(input, data.parties, excludeId));
    }

    if (limitState?.stage === 'read_only') {
      return err(403, {
        code: 'OFFLINE_READ_ONLY',
        message: offlineReadOnlyError(limitState.limits),
      });
    }

    if (sub[0] === 'bills') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveBillOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.saveBillOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'submit') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.submitBillOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'attachments') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveAttachmentLocally(user, companyId, data, 'bill', sub[1]!, body, 'invoice');
      }
    }

    if (sub[0] === 'vouchers') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveVoucherOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.saveVoucherOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'DELETE' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.deleteVoucherOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'post') {
        if (limitState?.stage === 'posting_blocked') {
          return err(403, {
            code: 'OFFLINE_POSTING_BLOCKED',
            message: offlinePostingBlockedError(limitState.limits),
          });
        }
        return this.postVoucherOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'submit') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.submitVoucherOffline(user, companyId, data, sub[1]!);
      }
    }

    if (sub[0] === 'invoices') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveInvoiceOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.saveInvoiceOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'submit') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.submitInvoiceOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'attachments') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveAttachmentLocally(
          user,
          companyId,
          data,
          'invoice',
          sub[1]!,
          body,
          'invoice',
        );
      }
    }

    if (sub[0] === 'parties') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.savePartyOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.savePartyOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'documents') {
        const viewDenied = this.checkPermission(data, 'accounting', 'view');
        if (viewDenied) return viewDenied;
        const docDenied = this.checkPermission(data, 'documents', 'create');
        if (docDenied) return docDenied;
        return this.saveAttachmentLocally(user, companyId, data, 'party', sub[1]!, body, undefined);
      }
    }

    if (sub[0] === 'expense-categories') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.createExpenseCategoryOffline(user, companyId, data, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.updateExpenseCategoryOffline(user, companyId, data, sub[1]!, body);
      }
    }

    if (sub[0] === 'expense-policies') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.createExpensePolicyOffline(user, companyId, data, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.updateExpensePolicyOffline(user, companyId, data, sub[1]!, body);
      }
    }

    if (sub[0] === 'projects' && method === 'POST' && sub.length === 3 && sub[2] === 'attendance') {
      const denied = this.checkPermission(data, 'projects', 'edit');
      if (denied) return denied;
      return this.recordAttendanceOffline(user, companyId, data, sub[1]!, body);
    }

    if (sub[0] === 'tada-grades') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.createEmployeeGradeOffline(user, companyId, data, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.updateEmployeeGradeOffline(user, companyId, data, sub[1]!, body);
      }
    }

    if (sub[0] === 'expenses') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveOfficeExpenseOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.saveOfficeExpenseOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'submit') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.submitOfficeExpenseOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'attachments') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveAttachmentLocally(
          user,
          companyId,
          data,
          'expense',
          sub[1]!,
          body,
          'receipt',
        );
      }
    }

    if (sub[0] === 'claims') {
      if (method === 'POST' && sub.length === 1) {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveExpenseClaimOffline(user, companyId, data, null, body);
      }
      if (method === 'PUT' && sub.length === 2) {
        const denied = this.checkPermission(data, 'accounting', 'edit');
        if (denied) return denied;
        return this.saveExpenseClaimOffline(user, companyId, data, sub[1]!, body);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'submit') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.submitExpenseClaimOffline(user, companyId, data, sub[1]!);
      }
      if (method === 'POST' && sub.length === 3 && sub[2] === 'attachments') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        return this.saveAttachmentLocally(user, companyId, data, 'claim', sub[1]!, body, 'receipt');
      }
      if (method === 'POST' && sub.length === 5 && sub[2] === 'lines' && sub[4] === 'receipt') {
        const denied = this.checkPermission(data, 'accounting', 'create');
        if (denied) return denied;
        const lineNo = Number(sub[3]!);
        if (!Number.isInteger(lineNo) || lineNo < 1) {
          return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
        }
        return this.attachClaimLineReceiptOffline(user, companyId, data, sub[1]!, lineNo, body);
      }
    }

    return OFFLINE_WRITE_UNAVAILABLE;
  }

  private saveAttachmentLocally(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    entityType: SyncAttachmentEntity,
    entityId: string,
    rawBody: unknown,
    defaultCategory?: DocumentCategory,
  ): BridgeResponse {
    const parentExists =
      entityType === 'bill'
        ? data.bills.some((item) => item.id === entityId)
        : entityType === 'invoice'
          ? data.invoices.some((item) => item.id === entityId)
          : entityType === 'expense'
            ? data.officeExpenses.some((item) => item.id === entityId)
            : entityType === 'claim'
              ? data.expenseClaims.some((item) => item.id === entityId)
              : data.parties.some((item) => item.id === entityId);
    if (!parentExists) {
      const label =
        entityType === 'bill'
          ? 'Bill'
          : entityType === 'invoice'
            ? 'Invoice'
            : entityType === 'expense'
              ? 'Office expense'
              : entityType === 'claim'
                ? 'TA/DA claim'
                : 'Party';
      return err(404, { code: 'NOT_FOUND', message: `${label} not found.` });
    }

    const input = (rawBody ?? {}) as Record<string, unknown>;
    const rawCategory = typeof input.category === 'string' ? input.category : '';
    const rawFileName = typeof input.fileName === 'string' ? input.fileName : '';
    const rawContentType = typeof input.contentType === 'string' ? input.contentType : '';
    const rawDataBase64 = typeof input.dataBase64 === 'string' ? input.dataBase64 : '';

    const category = rawCategory || defaultCategory || '';
    const fileName = rawFileName.trim();
    const base64Valid =
      rawFileName.length <= 1000 &&
      rawCategory.length <= 30 &&
      rawContentType.length <= 200 &&
      BASE64_PATTERN.test(rawDataBase64);
    const contentBuffer = base64Valid ? Buffer.from(rawDataBase64, 'base64') : null;

    const fieldErrors: Record<string, string> = contentBuffer
      ? validateDocumentUpload({ category, fileName, sizeBytes: contentBuffer.length })
      : { file: 'The file could not be read.' };
    if (Object.keys(fieldErrors).length > 0 || !contentBuffer) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.file ?? fieldErrors.category ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const normalizedType = rawContentType.trim().toLowerCase();
    const resolvedMime = resolveDocumentMimeType({ contentType: normalizedType, fileName });
    const contentType =
      CONTENT_TYPE_PATTERN.test(normalizedType) && normalizedType !== 'application/octet-stream'
        ? normalizedType
        : (resolvedMime ??
          (CONTENT_TYPE_PATTERN.test(normalizedType)
            ? normalizedType
            : 'application/octet-stream'));
    const canonicalBase64 = contentBuffer.toString('base64');
    const attachmentId = this.nextId();
    const createdAt = this.nowIso();
    const typedCategory = category as DocumentCategory;
    const auditSummary =
      entityType === 'party'
        ? `${documentCategoryLabel(typedCategory)} document added`
        : `Attached ${fileName}`;

    const stored = this.store.enqueueAttachment(
      {
        attachmentId,
        companyId,
        userId: user.id,
        uploadedBy: user.displayName,
        entityType,
        entityId,
        category: typedCategory,
        fileName,
        contentType,
        sizeBytes: contentBuffer.length,
        createdAt,
        attempts: 0,
        lastError: null,
        nextRetryAt: null,
      },
      {
        fileName,
        contentType,
        dataBase64: canonicalBase64,
      },
      auditSummary,
    );

    return ok(stored, 201);
  }

  private recordAuditAndCommand(
    companyId: string,
    user: AuthUser,
    commandType: SyncCommandType,
    entityId: string,
    payload: unknown,
    audit: {
      entityType: AuditEntityType;
      action: AuditAction;
      changes?: AuditChange[];
      summary?: string | null;
    },
    nowIso: string,
  ) {
    const commandId = this.nextId();
    const auditRecord: SyncedAuditRecord = {
      id: commandId,
      entityType: audit.entityType,
      entityId,
      entry: {
        id: commandId,
        action: audit.action,
        actorName: user.displayName,
        occurredAt: nowIso,
        changes: audit.changes ?? [],
        summary: audit.summary ?? null,
      },
    };
    this.store.upsertCompanyRecord(companyId, 'auditEntries', commandId, auditRecord);

    const command: OutboxCommand = {
      commandId,
      companyId,
      userId: user.id,
      commandType,
      entityId,
      payload,
      createdAt: nowIso,
    };
    this.store.enqueueOutboxCommand(command);
  }

  private baseUpdatedAtForExisting(
    companyId: string,
    entityId: string,
    updatedAt: string | undefined,
  ): string | null {
    if (!updatedAt) return null;
    if (this.store.hasPendingCreateCommand(companyId, entityId)) return null;
    return updatedAt;
  }

  private runAtomicResolution(work: () => BridgeResponse): BridgeResponse {
    try {
      return this.store.runInTransaction(() => work());
    } catch (error) {
      if (error instanceof RollbackResolutionError) {
        return error.response;
      }
      throw error;
    }
  }

  private handleSyncIssueAction(
    user: AuthUser,
    issueId: string,
    action: 'redate' | 'overwrite' | 'discard',
    rawBody: unknown,
    limitState: OfflineLimitState,
  ): BridgeResponse {
    const issue = this.store.getSyncIssue(user.id, issueId);
    if (!issue) {
      return err(404, { code: 'NOT_FOUND', message: 'Sync issue not found.' });
    }

    if (action === 'discard') {
      if (
        issue.createdOffline &&
        issue.entityType !== 'voucher' &&
        issue.entityType !== 'expense_category' &&
        issue.entityType !== 'expense_policy' &&
        issue.entityType !== 'employee_grade' &&
        issue.entityType !== 'attendance'
      ) {
        this.store.removeQueuedAttachmentsForEntity(
          issue.companyId,
          issue.entityType,
          issue.entityId,
        );
      }
      if (issue.entityType === 'attendance') {
        this.discardLocalAttendance(user.id, issue.companyId, issue.entityId);
      }
      this.store.removeSyncIssue(issue.id);
      return ok({ resolved: true, action: 'discard', issueId: issue.id });
    }

    if (limitState.stage === 'read_only') {
      return err(403, {
        code: 'OFFLINE_READ_ONLY',
        message: offlineReadOnlyError(limitState.limits),
      });
    }

    if (
      action === 'redate' &&
      issue.commandType === 'voucher.post' &&
      limitState.stage === 'posting_blocked'
    ) {
      return err(403, {
        code: 'OFFLINE_POSTING_BLOCKED',
        message: offlinePostingBlockedError(limitState.limits),
      });
    }

    if (action === 'overwrite') {
      if (!issue.availableFixes.includes('overwrite')) {
        return err(409, {
          code: 'CONFLICT',
          message: 'This sync issue cannot be resolved by overwriting the server record.',
        });
      }
      const data = this.store.loadCompanyData(user.id, issue.companyId);
      if (!data) return NO_COMPANY_ACCESS;

      const deniedEdit = this.checkPermission(data, 'accounting', 'edit');
      if (deniedEdit) return deniedEdit;
      if (issue.submitAfterSave) {
        const deniedCreate = this.checkPermission(data, 'accounting', 'create');
        if (deniedCreate) return deniedCreate;
      }

      const storedPayload = (issue.payload ?? null) as SyncIssueStoredPayload | null;
      const input = storedPayload?.input;

      return this.runAtomicResolution(() => {
        if (issue.entityType === 'bill') {
          const saveRes = this.saveBillOffline(user, issue.companyId, data, issue.entityId, input);
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
          if (issue.submitAfterSave) {
            const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
            const subRes = this.submitBillOffline(user, issue.companyId, fresh, issue.entityId);
            if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
          }
        } else if (issue.entityType === 'voucher') {
          const saveRes = this.saveVoucherOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
          if (issue.submitAfterSave) {
            const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
            const subRes = this.submitVoucherOffline(user, issue.companyId, fresh, issue.entityId);
            if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
          }
        } else if (issue.entityType === 'invoice') {
          const saveRes = this.saveInvoiceOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
          if (issue.submitAfterSave) {
            const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
            const subRes = this.submitInvoiceOffline(user, issue.companyId, fresh, issue.entityId);
            if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
          }
        } else if (issue.entityType === 'expense') {
          const saveRes = this.saveOfficeExpenseOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
          if (issue.submitAfterSave) {
            const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
            const subRes = this.submitOfficeExpenseOffline(
              user,
              issue.companyId,
              fresh,
              issue.entityId,
            );
            if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
          }
        } else if (issue.entityType === 'expense_category') {
          const saveRes = this.updateExpenseCategoryOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
        } else if (issue.entityType === 'expense_policy') {
          const saveRes = this.updateExpensePolicyOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
        } else if (issue.entityType === 'employee_grade') {
          const saveRes = this.updateEmployeeGradeOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
        } else if (issue.entityType === 'claim') {
          const saveRes = this.saveExpenseClaimOffline(
            user,
            issue.companyId,
            data,
            issue.entityId,
            input,
          );
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
          if (issue.submitAfterSave) {
            const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
            const subRes = this.submitExpenseClaimOffline(
              user,
              issue.companyId,
              fresh,
              issue.entityId,
            );
            if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
          }
        } else {
          const saveRes = this.savePartyOffline(user, issue.companyId, data, issue.entityId, input);
          if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);
        }

        this.store.removeSyncIssue(issue.id);
        return ok({ resolved: true, action: 'overwrite', issueId: issue.id });
      });
    }

    // action === 'redate'
    if (!issue.availableFixes.includes('redate') || issue.entityType !== 'voucher') {
      return err(409, {
        code: 'CONFLICT',
        message: 'This sync issue cannot be resolved by re-dating.',
      });
    }

    const body = (rawBody ?? {}) as { newDate?: unknown };
    const newDate = typeof body.newDate === 'string' ? body.newDate.trim() : '';
    if (!ISO_DATE.test(newDate)) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a valid voucher date.',
        fieldErrors: { newDate: 'Choose a valid voucher date.' },
      });
    }

    const data = this.store.loadCompanyData(user.id, issue.companyId);
    if (!data) return NO_COMPANY_ACCESS;

    const existingVoucher = data.vouchers.find((v) => v.id === issue.entityId) ?? null;
    const denied = this.checkPermission(data, 'accounting', existingVoucher ? 'edit' : 'create');
    if (denied) return denied;

    const storedPayload = (issue.payload ?? null) as SyncIssueStoredPayload | null;
    const baseInput =
      storedPayload?.input && typeof storedPayload.input === 'object'
        ? (storedPayload.input as Record<string, unknown>)
        : {};
    const updatedInput = {
      ...baseInput,
      voucherDate: newDate,
    };

    return this.runAtomicResolution(() => {
      const saveRes = this.saveVoucherOffline(
        user,
        issue.companyId,
        data,
        existingVoucher ? issue.entityId : null,
        updatedInput,
        existingVoucher ? undefined : issue.entityId,
      );
      if (saveRes.status >= 400) throw new RollbackResolutionError(saveRes);

      const fresh = this.store.loadCompanyData(user.id, issue.companyId)!;
      if (issue.commandType === 'voucher.post') {
        const postRes = this.postVoucherOffline(
          user,
          issue.companyId,
          fresh,
          issue.entityId,
          issue.voucherNumber,
        );
        if (postRes.status >= 400) throw new RollbackResolutionError(postRes);
      } else if (issue.commandType === 'voucher.submit' || issue.submitAfterSave) {
        const subRes = this.submitVoucherOffline(user, issue.companyId, fresh, issue.entityId);
        if (subRes.status >= 400) throw new RollbackResolutionError(subRes);
      } else {
        const savedVoucher = fresh.vouchers.find((v) => v.id === issue.entityId);
        if (savedVoucher) {
          const check = this.validateVoucherForOfflinePosting(fresh, savedVoucher);
          if (!check.ok) throw new RollbackResolutionError(check.response);
        }
      }

      this.store.removeSyncIssue(issue.id);
      return ok({
        resolved: true,
        action: 'redate',
        issueId: issue.id,
        voucherDate: newDate,
      });
    });
  }

  private saveBillOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = existingId ? data.bills.find((bill) => bill.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Bill not found.' });
    }
    if (existing && existing.status !== 'draft') {
      return err(409, { code: 'CONFLICT', message: 'Only draft bills can be edited.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const allowDuplicate = raw.allowDuplicate === true;
    const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
    const input: BillInput = {
      partyId: typeof raw.partyId === 'string' ? raw.partyId : '',
      supplierInvoiceNumber:
        typeof raw.supplierInvoiceNumber === 'string' ? raw.supplierInvoiceNumber.trim() : '',
      invoiceDate: typeof raw.invoiceDate === 'string' ? raw.invoiceDate : '',
      dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : '',
      narration: typeof raw.narration === 'string' ? raw.narration.trim() : '',
      lines: rawLines.map((entry) => {
        const line = (entry ?? {}) as Record<string, unknown>;
        return {
          description: typeof line.description === 'string' ? line.description.trim() : '',
          ledgerId: typeof line.ledgerId === 'string' ? line.ledgerId : '',
          quantityMilli: typeof line.quantityMilli === 'number' ? line.quantityMilli : Number.NaN,
          ratePaise: typeof line.ratePaise === 'number' ? line.ratePaise : Number.NaN,
          taxRate: typeof line.taxRate === 'number' ? line.taxRate : Number.NaN,
          projectId: typeof line.projectId === 'string' && line.projectId ? line.projectId : null,
          siteId: typeof line.siteId === 'string' && line.siteId ? line.siteId : null,
          costCategory:
            typeof line.costCategory === 'string' && line.costCategory.trim()
              ? (line.costCategory.trim() as BillInput['lines'][number]['costCategory'])
              : null,
          ...(typeof line.billableStatus === 'string'
            ? { billableStatus: line.billableStatus.trim() as BillableStatus }
            : {}),
          clientId: typeof line.clientId === 'string' && line.clientId ? line.clientId : null,
        };
      }),
      tdsSection:
        typeof raw.tdsSection === 'string' && raw.tdsSection
          ? (raw.tdsSection as BillInput['tdsSection'])
          : null,
      tdsRateBp: typeof raw.tdsRateBp === 'number' ? raw.tdsRateBp : 0,
      ...(typeof raw.supplierGstin === 'string'
        ? { supplierGstin: normalizeGstin(raw.supplierGstin) }
        : {}),
      ...(typeof raw.placeOfSupply === 'string' ? { placeOfSupply: raw.placeOfSupply.trim() } : {}),
      inputTaxEligible: typeof raw.inputTaxEligible === 'boolean' ? raw.inputTaxEligible : true,
      inputTaxIneligibleReason:
        typeof raw.inputTaxEligible === 'boolean' && !raw.inputTaxEligible
          ? typeof raw.inputTaxIneligibleReason === 'string'
            ? raw.inputTaxIneligibleReason.trim()
            : ''
          : '',
    };

    const fieldErrors = validateBill(input);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.lines ?? fieldErrors.partyId ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const billableTypes = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);
    const party = data.parties.find((candidate) => candidate.id === input.partyId);
    if (!party) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose the supplier.',
        fieldErrors: { partyId: 'Choose the supplier.' },
      });
    }
    if (!party.active) {
      const message = inactivePartyMessage(party);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { partyId: message },
      });
    }
    if (!billableTypes.has(party.type)) {
      const message = 'Bills are entered for suppliers, subcontractors and contractors.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { partyId: message },
      });
    }

    const partyById = new Map(data.parties.map((p) => [p.id, p]));
    const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
    const projectIds = new Set(data.projects.map((project) => project.id));
    const siteIds = new Set(
      data.dimensionValues.filter((val) => val.kind === 'site').map((val) => val.id),
    );
    for (let index = 0; index < input.lines.length; index++) {
      const line = input.lines[index]!;
      if (
        !ledgerById.has(line.ledgerId) ||
        (line.projectId && !projectIds.has(line.projectId)) ||
        (line.siteId && !siteIds.has(line.siteId))
      ) {
        const message = 'Choose the supplier, ledgers, projects and sites from this company.';
        return err(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { lines: message },
        });
      }
      if (line.clientId) {
        const client = partyById.get(line.clientId);
        if (!client) {
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose a client from this company.',
            fieldErrors: { [`lines.${index}.clientId`]: 'Choose a client from this company.' },
          });
        }
        if (!client.active) {
          const msg = inactivePartyMessage(client);
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: msg,
            fieldErrors: { [`lines.${index}.clientId`]: msg },
          });
        }
        if (!isInvoiceableParty(client.type)) {
          const msg = 'Choose a customer party as the client.';
          return err(400, {
            code: 'VALIDATION_FAILED',
            message: msg,
            fieldErrors: { [`lines.${index}.clientId`]: msg },
          });
        }
      }
    }
    const closedBillCost = checkOfflineCostDimensions(
      data,
      input.lines.map((line, index) => ({
        projectId: line.projectId ?? null,
        siteId: line.siteId ?? null,
        projectField: `lines.${index}.projectId`,
        siteField: `lines.${index}.siteId`,
      })),
      true,
    );
    if (closedBillCost) return closedBillCost;

    const resolvedSupplierGstin =
      input.supplierGstin !== undefined
        ? normalizeGstin(input.supplierGstin)
        : normalizeGstin(party.gstin);
    const resolvedPlaceOfSupply =
      input.placeOfSupply !== undefined
        ? input.placeOfSupply.trim()
        : resolvePlaceOfSupply(undefined, party.stateCode, data.profile.stateCode);
    const interState = isInterState(data.profile.stateCode, resolvedPlaceOfSupply);
    const inputTaxEligible = input.inputTaxEligible ?? true;
    const inputTaxIneligibleReason = inputTaxEligible
      ? ''
      : (input.inputTaxIneligibleReason ?? '').trim();
    const totals = billTotals(input.lines, input.tdsRateBp, undefined, {
      interState,
      inputTaxEligible,
    });
    const sameSupplier = data.bills.filter((bill) => bill.partyId === input.partyId);
    const duplicates = findBillDuplicates(
      { ...input, totalPaise: totals.totalPaise },
      sameSupplier,
      existing?.id,
    );
    if (duplicates.length > 0 && !allowDuplicate) {
      return err(409, {
        code: 'POSSIBLE_DUPLICATE',
        message: duplicateBillMessage(duplicates),
      });
    }
    const note =
      duplicates.length > 0
        ? `Saved after reviewing a possible duplicate: ${duplicates.map(describeBillDuplicate).join('; ')}`
        : null;

    const nowIso = this.nowIso();
    const id = existing?.id ?? this.nextId();
    const saved: Bill = {
      id,
      companyGstin: data.profile.gstin,
      partyId: party.id,
      partyName: partyLabel(party),
      supplierInvoiceNumber: input.supplierInvoiceNumber,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      status: 'draft',
      supplierGstin: resolvedSupplierGstin,
      placeOfSupply: resolvedPlaceOfSupply,
      interState,
      inputTaxEligible,
      inputTaxIneligibleReason,
      ...totals,
      paidPaise: existing?.paidPaise ?? 0,
      debitNotePaise: existing?.debitNotePaise ?? 0,
      nettedPaise: existing?.nettedPaise ?? 0,
      narration: input.narration,
      tdsSection: input.tdsSection,
      tdsRateBp: input.tdsRateBp,
      recurringBillId: existing?.recurringBillId ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      ...(existing?.updatedAt ? { updatedAt: existing.updatedAt } : {}),
      approval: existing?.approval ?? null,
      voucher: null,
      payments: existing?.payments ?? [],
      debitNotes: existing?.debitNotes ?? [],
      nettings: existing?.nettings ?? [],
      lines: input.lines.map((line, index) => {
        const amountPaise = lineAmount(line);
        const billableStatus = normalizeBillableStatus(line.billableStatus);
        const clientId = billableStatus === 'non_billable' ? null : (line.clientId ?? null);
        const client = clientId ? partyById.get(clientId) : undefined;
        return {
          id: existing?.lines[index]?.id ?? this.nextId(),
          lineNo: index + 1,
          description: line.description,
          ledgerId: line.ledgerId,
          ledgerName: ledgerById.get(line.ledgerId)!.name,
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: line.taxRate,
          amountPaise,
          taxPaise: lineTax(amountPaise, line.taxRate),
          projectId: line.projectId ?? null,
          siteId: line.siteId ?? null,
          costCategory: line.costCategory ?? null,
          billableStatus,
          clientId,
          clientName: client ? partyLabel(client) : null,
          billedInvoiceId: existing?.lines[index]?.billedInvoiceId ?? null,
          billedInvoiceNumber: existing?.lines[index]?.billedInvoiceNumber ?? null,
        };
      }),
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'bills', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'bill.update' : 'bill.create',
        id,
        existing ? { ...input, allowDuplicate, baseUpdatedAt } : { ...input, allowDuplicate },
        {
          entityType: 'bill',
          action: existing ? 'edit' : 'create',
          summary: note,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private buildOfflineApprovalRequest(
    data: SyncCompanyData,
    documentType: ApprovalDocumentType,
    documentId: string,
    title: string,
    amountPaise: number,
    projectIds: string[],
    actor: AuthUser,
    nowIso: string,
  ): ApprovalRequest {
    const workflow = data.approvalWorkflows.find((item) => item.documentType === documentType);
    const configuredSteps = workflow?.steps ?? DEFAULT_APPROVAL_STEPS;
    const routed = routeApprovalSteps(configuredSteps, { amountPaise, projectIds });
    return {
      id: this.nextId(),
      documentType,
      documentId,
      title,
      amountPaise,
      status: 'pending',
      currentStep: 0,
      steps: routed.length > 0 ? routed : DEFAULT_APPROVAL_STEPS,
      submittedById: actor.id,
      submittedByName: actor.displayName,
      submittedAt: nowIso,
      events: [
        {
          action: 'submit',
          stepName: null,
          actorName: actor.displayName,
          comment: '',
          at: nowIso,
        },
      ],
    };
  }

  private submitBillOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    billId: string,
  ): BridgeResponse {
    const existing = data.bills.find((bill) => bill.id === billId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Bill not found.' });
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft bills can be submitted for approval.',
      });
    }
    const closedBillSubmit = checkOfflineCostDimensions(
      data,
      existing.lines.map((line) => ({ projectId: line.projectId, siteId: line.siteId })),
    );
    if (closedBillSubmit) return closedBillSubmit;

    const nowIso = this.nowIso();
    const approval = this.buildOfflineApprovalRequest(
      data,
      'bill',
      existing.id,
      `${existing.partyName} — ${existing.supplierInvoiceNumber}`,
      existing.totalPaise,
      [...new Set(existing.lines.flatMap((line) => (line.projectId ? [line.projectId] : [])))],
      user,
      nowIso,
    );
    const updated: Bill = { ...existing, status: 'submitted', approval };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'approvalRequests', approval.id, approval);
      this.store.upsertCompanyRecord(companyId, 'bills', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'bill.submit',
        updated.id,
        baseUpdatedAt ? { baseUpdatedAt } : {},
        {
          entityType: 'bill',
          action: 'submit',
          summary: 'Submitted for approval',
        },
        nowIso,
      );
    });

    return ok(updated, 200);
  }

  private saveVoucherOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
    forcedCreateId?: string,
  ): BridgeResponse {
    const existing = existingId ? data.vouchers.find((voucher) => voucher.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
    }
    if (existing && existing.status === 'posted') {
      return err(409, {
        code: 'VOUCHER_POSTED',
        message: 'Posted vouchers cannot be edited. Reverse the voucher instead.',
      });
    }
    if (existing && existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft vouchers can be edited.',
      });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
    const input = {
      type: typeof raw.type === 'string' ? raw.type : '',
      voucherDate: typeof raw.voucherDate === 'string' ? raw.voucherDate : '',
      narration: typeof raw.narration === 'string' ? raw.narration.trim() : '',
      lines: rawLines.map((entry) => {
        const line = (entry ?? {}) as Record<string, unknown>;
        const dimensions: LineDimensions = {};
        if (line.dimensions && typeof line.dimensions === 'object') {
          for (const [key, value] of Object.entries(line.dimensions as Record<string, unknown>)) {
            if (isDimensionKey(key) && typeof value === 'string' && value) {
              dimensions[key] = value;
            }
          }
        }
        return {
          ledgerId: typeof line.ledgerId === 'string' ? line.ledgerId : '',
          debitPaise: typeof line.debitPaise === 'number' ? line.debitPaise : 0,
          creditPaise: typeof line.creditPaise === 'number' ? line.creditPaise : 0,
          dimensions,
          partyId: typeof line.partyId === 'string' && line.partyId ? line.partyId : null,
        };
      }),
    } as VoucherInput;

    const fieldErrors = validateVoucher(input);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.lines ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
    const partyById = new Map(data.parties.map((party) => [party.id, party]));
    const projectById = new Map(data.projects.map((project) => [project.id, project]));
    const dimById = new Map(data.dimensionValues.map((val) => [val.id, val]));

    for (let index = 0; index < input.lines.length; index++) {
      const line = input.lines[index]!;
      if (!ledgerById.has(line.ledgerId)) {
        const message = 'Choose ledgers, dimensions and parties from this company.';
        return err(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { lines: message },
        });
      }
      if (line.partyId) {
        const party = partyById.get(line.partyId);
        if (!party) {
          const message = 'Choose ledgers, dimensions and parties from this company.';
          return err(400, {
            code: 'VALIDATION_FAILED',
            message,
            fieldErrors: { lines: message },
          });
        }
        if (!party.active) {
          const message = inactivePartyMessage(party);
          return err(400, {
            code: 'VALIDATION_FAILED',
            message,
            fieldErrors: { lines: message, [`lines.${index}.partyId`]: message },
          });
        }
      }
      for (const [key, id] of Object.entries(line.dimensions ?? {})) {
        if (!id) continue;
        if (key === 'project') {
          if (!projectById.has(id)) {
            const message = 'Choose ledgers, dimensions and parties from this company.';
            return err(400, {
              code: 'VALIDATION_FAILED',
              message,
              fieldErrors: { lines: message },
            });
          }
        } else {
          const foundDim = dimById.get(id);
          if (!foundDim || foundDim.kind !== key) {
            const message = 'Choose ledgers, dimensions and parties from this company.';
            return err(400, {
              code: 'VALIDATION_FAILED',
              message,
              fieldErrors: { lines: message },
            });
          }
        }
      }
    }

    const closedVoucherCost = checkOfflineCostDimensions(
      data,
      input.lines.map((line, index) => ({
        projectId: line.dimensions?.project ?? null,
        siteId: line.dimensions?.site ?? null,
        projectField: `lines.${index}.dimensions.project`,
        siteField: `lines.${index}.dimensions.site`,
      })),
      true,
    );
    if (closedVoucherCost) return closedVoucherCost;

    const nowIso = this.nowIso();
    const id = existing?.id ?? forcedCreateId ?? this.nextId();
    const lines: Voucher['lines'] = input.lines.map((line, index) => {
      const party = line.partyId ? partyById.get(line.partyId) : undefined;
      const tags = DIMENSIONS.flatMap<NonNullable<Voucher['lines'][number]['tags']>[number]>(
        ({ value: dimension }) => {
          const dimId = line.dimensions?.[dimension];
          if (!dimId) return [];
          if (dimension === 'project') {
            const project = projectById.get(dimId);
            return project
              ? [{ dimension, id: dimId, code: project.code, name: project.name }]
              : [];
          }
          const dim = dimById.get(dimId);
          return dim ? [{ dimension, id: dimId, code: dim.code, name: dim.name }] : [];
        },
      );
      return {
        lineNo: index + 1,
        ledgerId: line.ledgerId,
        ledgerName: ledgerById.get(line.ledgerId)!.name,
        debitPaise: line.debitPaise,
        creditPaise: line.creditPaise,
        dimensions: line.dimensions ?? {},
        tags,
        partyId: line.partyId ?? null,
        partyName: party ? partyLabel(party) : null,
      };
    });

    const saved: Voucher = {
      id,
      type: input.type,
      status: 'draft',
      number: null,
      voucherDate: input.voucherDate,
      narration: input.narration,
      totalPaise: voucherTotals(lines).debit,
      postedAt: null,
      reversalOf: null,
      reversedBy: null,
      lateEntry: existing?.lateEntry ?? null,
      ...(existing?.updatedAt ? { updatedAt: existing.updatedAt } : {}),
      lines,
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'vouchers', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'voucher.update' : 'voucher.create',
        id,
        existing ? { ...input, baseUpdatedAt } : input,
        {
          entityType: 'voucher',
          action: existing ? 'edit' : 'create',
          summary: existing
            ? null
            : `${voucherTypeLabel(input.type)} draft dated ${input.voucherDate}`,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private deleteVoucherOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    voucherId: string,
  ): BridgeResponse {
    const existing = data.vouchers.find((voucher) => voucher.id === voucherId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
    if (existing.status === 'posted') {
      return err(409, {
        code: 'VOUCHER_POSTED',
        message: 'Posted vouchers cannot be deleted. Reverse the voucher instead.',
      });
    }
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft vouchers can be deleted.',
      });
    }

    const nowIso = this.nowIso();
    this.store.runInTransaction(() => {
      this.store.deleteCompanyRecord(companyId, 'vouchers', existing.id);
      this.recordAuditAndCommand(
        companyId,
        user,
        'voucher.delete',
        existing.id,
        {},
        {
          entityType: 'voucher',
          action: 'delete',
          summary: `${voucherTypeLabel(existing.type)} draft dated ${existing.voucherDate}`,
        },
        nowIso,
      );
    });

    return ok(null, 204);
  }

  private validateVoucherForOfflinePosting(
    data: SyncCompanyData,
    voucher: Voucher,
  ):
    | { ok: true; totalPaise: number; year: SyncCompanyData['financialYears'][number] }
    | { ok: false; response: BridgeResponse } {
    const totals = voucherTotals(voucher.lines);
    if (voucher.lines.length < 2 || !totals.balanced) {
      return {
        ok: false,
        response: err(422, {
          code: 'VOUCHER_UNBALANCED',
          message: 'Total debits must equal total credits before the voucher can be posted.',
        }),
      };
    }

    const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
    const partyById = new Map(data.parties.map((party) => [party.id, party]));
    const orderedLines = [...voucher.lines].sort((a, b) => a.lineNo - b.lineNo);

    for (const line of orderedLines) {
      const ledger = ledgerById.get(line.ledgerId);
      const missing = missingDimensions(
        (ledger?.requiredDimensions ?? []).filter(isDimensionKey),
        line.dimensions,
      );
      if (ledger && missing.length > 0) {
        return {
          ok: false,
          response: err(422, {
            code: 'DIMENSION_REQUIRED',
            message: `Line ${line.lineNo} (${ledger.name}) needs ${describeDimensions(missing)} before the voucher can be posted.`,
          }),
        };
      }
      if (line.partyId) {
        const party = partyById.get(line.partyId);
        if (party && !party.active) {
          return {
            ok: false,
            response: err(422, {
              code: 'VALIDATION_FAILED',
              message: inactivePartyMessage(party),
            }),
          };
        }
      }
    }

    if (!voucher.reversalOf) {
      const closedVoucherPost = checkOfflineCostDimensions(
        data,
        orderedLines.map((line) => ({
          projectId: line.dimensions.project ?? null,
          siteId: line.dimensions.site ?? null,
        })),
      );
      if (closedVoucherPost) {
        return { ok: false, response: closedVoucherPost };
      }
    }

    const year = data.financialYears.find(
      (candidate) =>
        candidate.startDate <= voucher.voucherDate && candidate.endDate >= voucher.voucherDate,
    );
    const period = year?.periods.find(
      (candidate) =>
        candidate.startDate <= voucher.voucherDate && candidate.endDate >= voucher.voucherDate,
    );

    if (period?.status === 'closed') {
      return {
        ok: false,
        response: err(422, {
          code: 'YEAR_CLOSED',
          message: lockedPeriodMessage(period.label, formatIsoDate(voucher.voucherDate)),
        }),
      };
    }
    if (period && period.status !== 'open' && !voucher.lateEntry?.approvedAt) {
      return {
        ok: false,
        response: err(422, {
          code: 'PERIOD_CLOSED',
          message: closedPeriodMessage(period.label, formatIsoDate(voucher.voucherDate)),
        }),
      };
    }
    if (!year) {
      return {
        ok: false,
        response: err(422, {
          code: 'OUTSIDE_FINANCIAL_YEAR',
          message: `The posting date ${voucher.voucherDate} is not in any financial year of this company.`,
        }),
      };
    }

    return { ok: true, totalPaise: totals.debit, year };
  }

  private queueVoucherForApprovalOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    voucher: Voucher,
    totalPaise: number,
    summary: string,
  ): BridgeResponse {
    const nowIso = this.nowIso();
    const projectIds = [
      ...new Set(
        voucher.lines.flatMap((line) => (line.dimensions.project ? [line.dimensions.project] : [])),
      ),
    ];
    const approval = this.buildOfflineApprovalRequest(
      data,
      'journal',
      voucher.id,
      voucherApprovalTitle({
        type: voucher.type,
        voucherDate: voucher.voucherDate,
        narration: voucher.narration,
      }),
      totalPaise,
      projectIds,
      user,
      nowIso,
    );
    const updated: Voucher = {
      ...voucher,
      status: 'submitted',
      number: null,
      postedAt: null,
      approval,
    };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, voucher.id, voucher.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'approvalRequests', approval.id, approval);
      this.store.upsertCompanyRecord(companyId, 'vouchers', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'voucher.submit',
        updated.id,
        baseUpdatedAt ? { baseUpdatedAt } : {},
        {
          entityType: 'voucher',
          action: 'submit',
          summary,
          changes: [{ field: 'status', label: 'Status', before: 'Draft', after: 'Submitted' }],
        },
        nowIso,
      );
    });

    return ok(updated, 200);
  }

  private submitVoucherOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    voucherId: string,
  ): BridgeResponse {
    const existing = data.vouchers.find((voucher) => voucher.id === voucherId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
    if (existing.status === 'submitted') return ok(existing, 200);
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft vouchers can be submitted for approval.',
      });
    }
    const validation = this.validateVoucherForOfflinePosting(data, existing);
    if (!validation.ok) return validation.response;
    return this.queueVoucherForApprovalOffline(
      user,
      companyId,
      data,
      existing,
      validation.totalPaise,
      'Submitted for approval',
    );
  }

  private postVoucherOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    voucherId: string,
    preferredNumber?: string | null,
  ): BridgeResponse {
    const device = this.store.getDevice();
    if (!device || device.status !== 'approved' || !device.numberPrefix) {
      return err(403, {
        code: 'DEVICE_NOT_APPROVED',
        message:
          'An administrator needs to approve this computer and assign a device number prefix before vouchers can be posted offline.',
      });
    }

    const existing = data.vouchers.find((voucher) => voucher.id === voucherId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Voucher not found.' });
    if (existing.status === 'posted') {
      return err(409, {
        code: 'VOUCHER_ALREADY_POSTED',
        message: 'This voucher is already posted.',
      });
    }
    if (existing.status === 'submitted') {
      return err(409, {
        code: 'CONFLICT',
        message: 'This voucher is waiting for approval before it can be posted.',
      });
    }
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft vouchers can be posted offline.',
      });
    }

    const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
    const roleError = checkOfflineVoucherRolePermission(
      data.summary.role,
      existing.type,
      existing.lines,
      ledgerById,
      data.ledgerGroups,
    );
    if (roleError) {
      return err(403, { code: 'FORBIDDEN', message: roleError });
    }

    const validation = this.validateVoucherForOfflinePosting(data, existing);
    if (!validation.ok) return validation.response;

    if (
      exceedsOfflineApprovalLimit({
        role: data.summary.role,
        memberApprovalLimitPaise: data.summary.approvalLimitPaise ?? null,
        workflows: data.approvalWorkflows,
        voucherType: existing.type,
        amountPaise: validation.totalPaise,
      })
    ) {
      return this.queueVoucherForApprovalOffline(
        user,
        companyId,
        data,
        existing,
        validation.totalPaise,
        'Queued for approval (exceeded offline approval limit)',
      );
    }

    const yearRules = data.numberingRules[validation.year.id] ?? [];
    const rule = yearRules.find((candidate) => candidate.voucherType === existing.type) ?? {
      prefix: defaultVoucherPrefix(
        existing.type,
        validation.year.startDate,
        validation.year.endDate,
      ),
      padding: DEFAULT_NUMBER_PADDING,
    };

    const existingNumbers = new Set(
      data.vouchers
        .map((voucher) => voucher.number)
        .filter((num): num is string => typeof num === 'string' && num.length > 0),
    );
    const expectedPrefix = `${device.numberPrefix!}-${rule.prefix}`;
    const canReusePreferred =
      typeof preferredNumber === 'string' &&
      preferredNumber.startsWith(expectedPrefix) &&
      !existingNumbers.has(preferredNumber);
    const nowIso = this.nowIso();

    const posted = this.store.runInTransaction(() => {
      let number: string;
      if (canReusePreferred) {
        number = preferredNumber;
      } else {
        do {
          const seq = this.store.nextDeviceVoucherSeq(companyId, validation.year.id, existing.type);
          number = formatDeviceVoucherNumber(device.numberPrefix!, rule, seq);
        } while (existingNumbers.has(number));
      }

      const updated: Voucher = {
        ...existing,
        status: 'posted',
        number,
        postedAt: nowIso,
        approval: existing.approval ?? null,
      };
      this.store.upsertCompanyRecord(companyId, 'vouchers', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'voucher.post',
        updated.id,
        { number, postedAt: nowIso },
        {
          entityType: 'voucher',
          action: 'post',
          summary: `Posted offline on device ${device.numberPrefix}`,
          changes: [{ field: 'number', label: 'Voucher number', before: null, after: number }],
        },
        nowIso,
      );
      return updated;
    });

    return ok(posted, 200);
  }

  private saveInvoiceOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = existingId ? data.invoices.find((inv) => inv.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
    }
    if (existing && existing.status !== 'draft') {
      return err(409, { code: 'CONFLICT', message: 'Only draft invoices can be edited.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
    const input: InvoiceInput = {
      partyId: typeof raw.partyId === 'string' ? raw.partyId : '',
      invoiceDate: typeof raw.invoiceDate === 'string' ? raw.invoiceDate : '',
      dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : '',
      projectId: typeof raw.projectId === 'string' && raw.projectId ? raw.projectId : null,
      siteId: typeof raw.siteId === 'string' && raw.siteId ? raw.siteId : null,
      ...(typeof raw.customerGstin === 'string'
        ? { customerGstin: normalizeGstin(raw.customerGstin) }
        : {}),
      placeOfSupply: typeof raw.placeOfSupply === 'string' ? raw.placeOfSupply.trim() : '',
      narration: typeof raw.narration === 'string' ? raw.narration.trim() : '',
      retentionRateBp: typeof raw.retentionRateBp === 'number' ? raw.retentionRateBp : 0,
      retentionReleaseDate:
        typeof raw.retentionReleaseDate === 'string' && raw.retentionReleaseDate.trim()
          ? raw.retentionReleaseDate.trim()
          : null,
      lines: rawLines.map((entry) => {
        const line = (entry ?? {}) as Record<string, unknown>;
        return {
          description: typeof line.description === 'string' ? line.description.trim() : '',
          ledgerId: typeof line.ledgerId === 'string' ? line.ledgerId : '',
          quantityMilli: typeof line.quantityMilli === 'number' ? line.quantityMilli : Number.NaN,
          ratePaise: typeof line.ratePaise === 'number' ? line.ratePaise : Number.NaN,
          taxRate: typeof line.taxRate === 'number' ? line.taxRate : Number.NaN,
        };
      }),
    };

    const fieldErrors = validateInvoice(input);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.lines ?? fieldErrors.partyId ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const party = data.parties.find((candidate) => candidate.id === input.partyId);
    if (!party) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose the customer.',
        fieldErrors: { partyId: 'Choose the customer.' },
      });
    }
    if (!party.active) {
      const message = inactivePartyMessage(party);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { partyId: message },
      });
    }
    if (!isInvoiceableParty(party.type)) {
      const message = 'Invoices are raised for customers.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { partyId: message },
      });
    }

    const ledgerById = new Map(data.ledgers.map((ledger) => [ledger.id, ledger]));
    const project = input.projectId
      ? data.projects.find((item) => item.id === input.projectId)
      : undefined;
    const site = input.siteId
      ? data.dimensionValues.find((item) => item.id === input.siteId && item.kind === 'site')
      : undefined;
    if (
      (input.projectId && !project) ||
      (input.siteId && !site) ||
      input.lines.some((line) => !ledgerById.has(line.ledgerId))
    ) {
      const message = 'Choose the customer, income ledgers, project and site from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { lines: message },
      });
    }

    const incomeErrors: Record<string, string> = {};
    input.lines.forEach((line, index) => {
      const ledger = ledgerById.get(line.ledgerId);
      if (ledger && ledger.nature !== 'income') {
        incomeErrors[`lines.${index}.ledgerId`] = 'Choose an income ledger.';
      }
    });
    if (Object.keys(incomeErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Invoice lines are credited to income ledgers.',
        fieldErrors: { ...incomeErrors, lines: 'Invoice lines are credited to income ledgers.' },
      });
    }

    const interState = isInterState(data.profile.stateCode, input.placeOfSupply);
    const retentionRateBp = input.retentionRateBp ?? 0;
    const totals = invoiceTotals(input.lines, interState, retentionRateBp);
    if (existing) {
      const isLockedAgreedRate =
        existing.billingMode === 'agreed_rate' || (existing.billedWorkEntries?.length ?? 0) > 0;
      const isLockedMilestone =
        existing.billingMode === 'milestone' || (existing.billedMilestones?.length ?? 0) > 0;
      const isLockedVariation =
        existing.billingMode === 'variation' || (existing.billedVariations?.length ?? 0) > 0;
      if (isLockedAgreedRate || isLockedMilestone || isLockedVariation) {
        const linesMatch =
          input.lines.length === existing.lines.length &&
          input.lines.every(
            (line, index) =>
              line.quantityMilli === existing.lines[index]!.quantityMilli &&
              line.ratePaise === existing.lines[index]!.ratePaise,
          );
        if (
          input.partyId !== existing.partyId ||
          input.projectId !== existing.projectId ||
          !linesMatch ||
          totals.subtotalPaise !== existing.subtotalPaise
        ) {
          return err(409, {
            code: 'CONFLICT',
            message: isLockedVariation
              ? 'This variation invoice is locked to approved project variations. Customer, project, quantities, and amounts cannot be changed.'
              : isLockedMilestone
                ? 'This milestone invoice is locked to approved contract milestones. Customer, project, quantities, and amounts cannot be changed.'
                : 'This agreed-rate invoice is locked to approved work entries. Customer, project, quantities, and rates cannot be changed.',
          });
        }
      }
    }
    const gst = splitGst(totals.taxPaise, interState);
    const customerGstin =
      input.customerGstin !== undefined
        ? normalizeGstin(input.customerGstin)
        : normalizeGstin(party.gstin);
    const nowIso = this.nowIso();
    const id = existing?.id ?? this.nextId();
    const invoiceNumber =
      existing?.invoiceNumber ??
      nextInvoiceNumber(data.invoices.map((invoice) => invoice.invoiceNumber));

    const saved: Invoice = {
      id,
      companyGstin: data.profile.gstin,
      invoiceNumber,
      partyId: party.id,
      partyName: partyLabel(party),
      customerGstin,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      projectId: input.projectId,
      projectName: project ? `${project.code} · ${project.name}` : null,
      siteId: input.siteId,
      siteName: site ? `${site.code} · ${site.name}` : null,
      placeOfSupply: input.placeOfSupply,
      interState,
      status: 'draft',
      billingMode: existing?.billingMode ?? 'standard',
      billingMarkupType: existing?.billingMarkupType ?? 'none',
      billingMarkupRateBp: existing?.billingMarkupRateBp ?? 0,
      markupPaise: existing?.markupPaise ?? 0,
      narration: input.narration,
      subtotalPaise: totals.subtotalPaise,
      taxPaise: totals.taxPaise,
      totalPaise: totals.totalPaise,
      ...gst,
      retentionRateBp,
      retentionPaise: totals.retentionPaise,
      retentionReleaseDate: retentionRateBp > 0 ? (input.retentionReleaseDate ?? null) : null,
      retentionReleasedPaise: existing?.retentionReleasedPaise ?? 0,
      retentionLedgerId: existing?.retentionLedgerId ?? null,
      retentionLedgerName: existing?.retentionLedgerName ?? null,
      receivedPaise: existing?.receivedPaise ?? 0,
      creditNotePaise: existing?.creditNotePaise ?? 0,
      nettedPaise: existing?.nettedPaise ?? 0,
      createdAt: existing?.createdAt ?? nowIso,
      ...(existing?.updatedAt ? { updatedAt: existing.updatedAt } : {}),
      approval: existing?.approval ?? null,
      voucher: null,
      receipts: existing?.receipts ?? [],
      creditNotes: existing?.creditNotes ?? [],
      retentionReleases: existing?.retentionReleases ?? [],
      nettings: existing?.nettings ?? [],
      ...(existing?.billedCosts ? { billedCosts: existing.billedCosts } : {}),
      ...(existing?.billedWorkEntries ? { billedWorkEntries: existing.billedWorkEntries } : {}),
      ...(existing?.billedMilestones ? { billedMilestones: existing.billedMilestones } : {}),
      ...(existing?.billedVariations ? { billedVariations: existing.billedVariations } : {}),
      lines: input.lines.map((line, index) => {
        const amountPaise = lineAmount(line);
        return {
          lineNo: index + 1,
          description: line.description,
          ledgerId: line.ledgerId,
          ledgerName: ledgerById.get(line.ledgerId)!.name,
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: line.taxRate,
          amountPaise,
          taxPaise: lineTax(amountPaise, line.taxRate),
        };
      }),
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'invoices', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'invoice.update' : 'invoice.create',
        id,
        existing ? { ...input, baseUpdatedAt } : input,
        {
          entityType: 'invoice',
          action: existing ? 'edit' : 'create',
          summary: existing ? null : `Invoice ${saved.invoiceNumber} created`,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private submitInvoiceOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    invoiceId: string,
  ): BridgeResponse {
    const existing = data.invoices.find((invoice) => invoice.id === invoiceId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft invoices can be submitted for approval.',
      });
    }

    const nowIso = this.nowIso();
    const approval = this.buildOfflineApprovalRequest(
      data,
      'invoice',
      existing.id,
      `${existing.invoiceNumber} — ${existing.partyName}`,
      existing.totalPaise,
      existing.projectId ? [existing.projectId] : [],
      user,
      nowIso,
    );
    const updated: Invoice = { ...existing, status: 'submitted', approval };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'approvalRequests', approval.id, approval);
      this.store.upsertCompanyRecord(companyId, 'invoices', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'invoice.submit',
        updated.id,
        baseUpdatedAt ? { baseUpdatedAt } : {},
        {
          entityType: 'invoice',
          action: 'submit',
          summary: 'Submitted for approval',
        },
        nowIso,
      );
    });

    return ok(updated, 200);
  }

  private savePartyOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = existingId ? data.parties.find((party) => party.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Party not found.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const allowDuplicate = raw.allowDuplicate === true;
    const input = normalizePartyInput({
      code: typeof raw.code === 'string' ? raw.code : '',
      name: typeof raw.name === 'string' ? raw.name : '',
      type: (typeof raw.type === 'string' ? raw.type : '') as PartyInput['type'],
      contactName: typeof raw.contactName === 'string' ? raw.contactName : '',
      phone: typeof raw.phone === 'string' ? raw.phone : '',
      email: typeof raw.email === 'string' ? raw.email : '',
      address: typeof raw.address === 'string' ? raw.address : '',
      stateCode: typeof raw.stateCode === 'string' ? raw.stateCode : '',
      pincode: typeof raw.pincode === 'string' ? raw.pincode : '',
      pan: typeof raw.pan === 'string' ? raw.pan : '',
      gstin: typeof raw.gstin === 'string' ? raw.gstin : '',
      paymentTermsDays: typeof raw.paymentTermsDays === 'number' ? raw.paymentTermsDays : null,
      creditLimitPaise: typeof raw.creditLimitPaise === 'number' ? raw.creditLimitPaise : null,
      gradeId: typeof raw.gradeId === 'string' && raw.gradeId.trim() ? raw.gradeId.trim() : null,
      defaultTaxCodeId:
        typeof raw.defaultTaxCodeId === 'string' && raw.defaultTaxCodeId.trim()
          ? raw.defaultTaxCodeId.trim()
          : null,
      defaultTdsSection:
        typeof raw.defaultTdsSection === 'string' && raw.defaultTdsSection.trim()
          ? raw.defaultTdsSection.trim().toUpperCase()
          : null,
    });

    const fieldErrors = validateParty(input);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    if (input.gradeId) {
      const grade = data.employeeGrades.find((g) => g.id === input.gradeId);
      if (!grade) {
        const message = 'Choose a TA/DA grade from this company.';
        return err(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { gradeId: message },
        });
      }
      if (!grade.active && grade.id !== existing?.gradeId) {
        const message = `${employeeGradeLabel(grade)} is inactive, so it cannot be assigned.`;
        return err(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { gradeId: message },
        });
      }
    }

    const sameCode = data.parties.find(
      (party) => party.code === input.code && party.id !== existing?.id,
    );
    if (sameCode) {
      const message = `This company already has a party with code ${input.code}.`;
      return err(409, {
        code: 'CONFLICT',
        message,
        fieldErrors: { code: message },
      });
    }

    const duplicates = findPartyDuplicates(input, data.parties, existing?.id);
    if (duplicates.length > 0 && !allowDuplicate) {
      return err(409, {
        code: 'POSSIBLE_DUPLICATE',
        message: duplicatePartyMessage(duplicates),
      });
    }
    const note =
      duplicates.length > 0
        ? `Saved after reviewing possible duplicates: ${duplicates.map(describeDuplicate).join('; ')}`
        : null;

    const nowIso = this.nowIso();
    const id = existing?.id ?? this.nextId();
    const saved: Party = {
      id,
      ...input,
      gradeId: input.gradeId ?? null,
      active: existing?.active ?? true,
      createdAt: existing?.createdAt ?? nowIso,
      ...(existing?.updatedAt ? { updatedAt: existing.updatedAt } : {}),
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'parties', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'party.update' : 'party.create',
        id,
        existing ? { ...input, allowDuplicate, baseUpdatedAt } : { ...input, allowDuplicate },
        {
          entityType: 'party',
          action: existing ? 'edit' : 'create',
          summary: note,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private createExpenseCategoryOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    rawBody: unknown,
  ): BridgeResponse {
    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const input: ExpenseCategoryInput = {
      name: typeof raw.name === 'string' ? raw.name.trim() : '',
      defaultLedgerId:
        typeof raw.defaultLedgerId === 'string' && raw.defaultLedgerId ? raw.defaultLedgerId : null,
      defaultDepartmentId:
        typeof raw.defaultDepartmentId === 'string' && raw.defaultDepartmentId
          ? raw.defaultDepartmentId
          : null,
      defaultProjectId:
        typeof raw.defaultProjectId === 'string' && raw.defaultProjectId
          ? raw.defaultProjectId
          : null,
      defaultSiteId:
        typeof raw.defaultSiteId === 'string' && raw.defaultSiteId ? raw.defaultSiteId : null,
    };

    const fieldErrors = validateExpenseCategory(input, []);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.name ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const duplicate = data.expenseCategories.find(
      (cat) => cat.name.toLowerCase() === input.name.toLowerCase(),
    );
    if (duplicate) {
      const message = `An expense category named "${duplicate.name}" already exists.`;
      return err(409, {
        code: 'CONFLICT',
        message,
        fieldErrors: { name: message },
      });
    }

    const ledger = input.defaultLedgerId
      ? data.ledgers.find((item) => item.id === input.defaultLedgerId)
      : undefined;
    if (input.defaultLedgerId && (!ledger || ledger.nature !== 'expense')) {
      const message = 'Choose an expense ledger from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { defaultLedgerId: message },
      });
    }

    const dept = input.defaultDepartmentId
      ? data.dimensionValues.find(
          (item) => item.id === input.defaultDepartmentId && item.kind === 'department',
        )
      : undefined;
    if (input.defaultDepartmentId && !dept) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a department from this company.',
        fieldErrors: { defaultDepartmentId: 'Choose a department from this company.' },
      });
    }

    const proj = input.defaultProjectId
      ? data.projects.find((item) => item.id === input.defaultProjectId)
      : undefined;
    if (input.defaultProjectId && !proj) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a project from this company.',
        fieldErrors: { defaultProjectId: 'Choose a project from this company.' },
      });
    }

    const site = input.defaultSiteId
      ? data.dimensionValues.find((item) => item.id === input.defaultSiteId && item.kind === 'site')
      : undefined;
    if (input.defaultSiteId && !site) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a site from this company.',
        fieldErrors: { defaultSiteId: 'Choose a site from this company.' },
      });
    }

    const nowIso = this.nowIso();
    const id = this.nextId();
    const saved: ExpenseCategory = {
      id,
      name: input.name,
      isSystem: false,
      active: true,
      defaultLedgerId: ledger?.id ?? null,
      defaultLedgerName: ledger?.name ?? null,
      defaultDepartmentId: dept?.id ?? null,
      defaultDepartmentName: dept ? `${dept.code} · ${dept.name}` : null,
      defaultProjectId: proj?.id ?? null,
      defaultProjectName: proj ? `${proj.code} · ${proj.name}` : null,
      defaultSiteId: site?.id ?? null,
      defaultSiteName: site ? `${site.code} · ${site.name}` : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expenseCategories', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'expense_category.create',
        id,
        input,
        {
          entityType: 'expense_category',
          action: 'create',
          summary: `Custom expense category "${input.name}" created`,
        },
        nowIso,
      );
    });

    return ok(saved, 201);
  }

  private updateExpenseCategoryOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    categoryId: string,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = data.expenseCategories.find((cat) => cat.id === categoryId);
    if (!existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Expense category not found.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const updateInput: ExpenseCategoryUpdateInput = {
      ...(typeof raw.name === 'string' ? { name: raw.name.trim() } : {}),
      ...('defaultLedgerId' in raw
        ? {
            defaultLedgerId:
              typeof raw.defaultLedgerId === 'string' && raw.defaultLedgerId
                ? raw.defaultLedgerId
                : null,
          }
        : {}),
      ...('defaultDepartmentId' in raw
        ? {
            defaultDepartmentId:
              typeof raw.defaultDepartmentId === 'string' && raw.defaultDepartmentId
                ? raw.defaultDepartmentId
                : null,
          }
        : {}),
      ...('defaultProjectId' in raw
        ? {
            defaultProjectId:
              typeof raw.defaultProjectId === 'string' && raw.defaultProjectId
                ? raw.defaultProjectId
                : null,
          }
        : {}),
      ...('defaultSiteId' in raw
        ? {
            defaultSiteId:
              typeof raw.defaultSiteId === 'string' && raw.defaultSiteId ? raw.defaultSiteId : null,
          }
        : {}),
      ...(typeof raw.active === 'boolean' ? { active: raw.active } : {}),
    };

    const otherNames = data.expenseCategories
      .filter((cat) => cat.id !== existing.id)
      .map((cat) => cat.name);
    const fieldErrors = validateExpenseCategoryUpdate(existing, updateInput, otherNames);
    if (Object.keys(fieldErrors).length > 0) {
      if (fieldErrors.name === 'A category with this name already exists.') {
        return err(409, {
          code: 'CONFLICT',
          message: fieldErrors.name,
          fieldErrors,
        });
      }
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: fieldErrors.name ?? fieldErrors.active ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const nextDefaultLedgerId =
      updateInput.defaultLedgerId !== undefined
        ? updateInput.defaultLedgerId
        : existing.defaultLedgerId;
    const nextDefaultDepartmentId =
      updateInput.defaultDepartmentId !== undefined
        ? updateInput.defaultDepartmentId
        : existing.defaultDepartmentId;
    const nextDefaultProjectId =
      updateInput.defaultProjectId !== undefined
        ? updateInput.defaultProjectId
        : existing.defaultProjectId;
    const nextDefaultSiteId =
      updateInput.defaultSiteId !== undefined ? updateInput.defaultSiteId : existing.defaultSiteId;

    const ledger = nextDefaultLedgerId
      ? data.ledgers.find((item) => item.id === nextDefaultLedgerId)
      : undefined;
    if (nextDefaultLedgerId && (!ledger || ledger.nature !== 'expense')) {
      const message = 'Choose an expense ledger from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { defaultLedgerId: message },
      });
    }

    const dept = nextDefaultDepartmentId
      ? data.dimensionValues.find(
          (item) => item.id === nextDefaultDepartmentId && item.kind === 'department',
        )
      : undefined;
    if (nextDefaultDepartmentId && !dept) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a department from this company.',
        fieldErrors: { defaultDepartmentId: 'Choose a department from this company.' },
      });
    }

    const proj = nextDefaultProjectId
      ? data.projects.find((item) => item.id === nextDefaultProjectId)
      : undefined;
    if (nextDefaultProjectId && !proj) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a project from this company.',
        fieldErrors: { defaultProjectId: 'Choose a project from this company.' },
      });
    }

    const site = nextDefaultSiteId
      ? data.dimensionValues.find((item) => item.id === nextDefaultSiteId && item.kind === 'site')
      : undefined;
    if (nextDefaultSiteId && !site) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a site from this company.',
        fieldErrors: { defaultSiteId: 'Choose a site from this company.' },
      });
    }

    const nowIso = this.nowIso();
    const nextName = updateInput.name !== undefined ? updateInput.name : existing.name;
    const nextActive = updateInput.active !== undefined ? updateInput.active : existing.active;
    const saved: ExpenseCategory = {
      id: existing.id,
      name: nextName,
      isSystem: existing.isSystem,
      active: nextActive,
      defaultLedgerId: ledger?.id ?? null,
      defaultLedgerName: ledger?.name ?? null,
      defaultDepartmentId: dept?.id ?? null,
      defaultDepartmentName: dept ? `${dept.code} · ${dept.name}` : null,
      defaultProjectId: proj?.id ?? null,
      defaultProjectName: proj ? `${proj.code} · ${proj.name}` : null,
      defaultSiteId: site?.id ?? null,
      defaultSiteName: site ? `${site.code} · ${site.name}` : null,
      createdAt: existing.createdAt,
      ...(existing.updatedAt ? { updatedAt: existing.updatedAt } : {}),
    };

    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expenseCategories', existing.id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'expense_category.update',
        existing.id,
        {
          ...updateInput,
          ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
        },
        {
          entityType: 'expense_category',
          action:
            existing.active !== nextActive ? (nextActive ? 'reactivate' : 'deactivate') : 'edit',
          summary: `Updated mapping for "${saved.name}"`,
        },
        nowIso,
      );
    });

    return ok(saved, 200);
  }

  private saveOfficeExpenseOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = existingId ? data.officeExpenses.find((exp) => exp.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Office expense not found.' });
    }
    if (existing && existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft office expenses can be edited.',
      });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const input: OfficeExpenseInput = {
      expenseDate: typeof raw.expenseDate === 'string' ? raw.expenseDate : '',
      categoryId: typeof raw.categoryId === 'string' ? raw.categoryId : '',
      expenseLedgerId: typeof raw.expenseLedgerId === 'string' ? raw.expenseLedgerId : '',
      partyId: typeof raw.partyId === 'string' && raw.partyId ? raw.partyId : null,
      vendorName: typeof raw.vendorName === 'string' ? raw.vendorName.trim() : '',
      reference: typeof raw.reference === 'string' ? raw.reference.trim() : '',
      description: typeof raw.description === 'string' ? raw.description.trim() : '',
      narration: typeof raw.narration === 'string' ? raw.narration.trim() : '',
      amountPaise: typeof raw.amountPaise === 'number' ? raw.amountPaise : Number.NaN,
      taxRate: typeof raw.taxRate === 'number' ? raw.taxRate : 0,
      ...(typeof raw.vendorGstin === 'string'
        ? { vendorGstin: normalizeGstin(raw.vendorGstin) }
        : {}),
      ...(typeof raw.placeOfSupply === 'string' ? { placeOfSupply: raw.placeOfSupply.trim() } : {}),
      inputTaxEligible: typeof raw.inputTaxEligible === 'boolean' ? raw.inputTaxEligible : true,
      inputTaxIneligibleReason:
        typeof raw.inputTaxEligible === 'boolean' && !raw.inputTaxEligible
          ? typeof raw.inputTaxIneligibleReason === 'string'
            ? raw.inputTaxIneligibleReason.trim()
            : ''
          : '',
      departmentId:
        typeof raw.departmentId === 'string' && raw.departmentId ? raw.departmentId : null,
      projectId: typeof raw.projectId === 'string' && raw.projectId ? raw.projectId : null,
      siteId: typeof raw.siteId === 'string' && raw.siteId ? raw.siteId : null,
      costCategory:
        typeof raw.costCategory === 'string' && raw.costCategory.trim()
          ? (raw.costCategory.trim() as OfficeExpenseInput['costCategory'])
          : null,
      ...(typeof raw.billableStatus === 'string'
        ? { billableStatus: raw.billableStatus.trim() as BillableStatus }
        : {}),
      clientId: typeof raw.clientId === 'string' && raw.clientId ? raw.clientId : null,
    };

    const fieldErrors = validateOfficeExpense(input);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message:
          fieldErrors.categoryId ??
          fieldErrors.expenseLedgerId ??
          fieldErrors.description ??
          fieldErrors.amountPaise ??
          fieldErrors.billableStatus ??
          fieldErrors.clientId ??
          fieldErrors.projectId ??
          'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const category = data.expenseCategories.find((cat) => cat.id === input.categoryId);
    if (!category || !category.active) {
      const message = 'Choose an active expense category from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { categoryId: message },
      });
    }

    const ledger = data.ledgers.find((item) => item.id === input.expenseLedgerId);
    if (!ledger || ledger.nature !== 'expense') {
      const message = 'Choose an expense ledger from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { expenseLedgerId: message },
      });
    }

    const party = input.partyId
      ? data.parties.find((candidate) => candidate.id === input.partyId)
      : undefined;
    if (input.partyId && !party) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a party from this company.',
        fieldErrors: { partyId: 'Choose a party from this company.' },
      });
    }
    if (party && !party.active) {
      const message = inactivePartyMessage(party);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { partyId: message },
      });
    }

    const dept = input.departmentId
      ? data.dimensionValues.find(
          (item) => item.id === input.departmentId && item.kind === 'department',
        )
      : undefined;
    if (input.departmentId && !dept) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a department from this company.',
        fieldErrors: { departmentId: 'Choose a department from this company.' },
      });
    }

    const proj = input.projectId
      ? data.projects.find((item) => item.id === input.projectId)
      : undefined;
    if (input.projectId && !proj) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a project from this company.',
        fieldErrors: { projectId: 'Choose a project from this company.' },
      });
    }

    const site = input.siteId
      ? data.dimensionValues.find((item) => item.id === input.siteId && item.kind === 'site')
      : undefined;
    if (input.siteId && !site) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a site from this company.',
        fieldErrors: { siteId: 'Choose a site from this company.' },
      });
    }
    const closedExpenseCost = checkOfflineCostDimensions(data, [
      {
        projectId: input.projectId ?? null,
        siteId: input.siteId ?? null,
        projectField: 'projectId',
        siteField: 'siteId',
      },
    ]);
    if (closedExpenseCost) return closedExpenseCost;

    const client = input.clientId
      ? data.parties.find((candidate) => candidate.id === input.clientId)
      : undefined;
    if (input.clientId && !client) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a client from this company.',
        fieldErrors: { clientId: 'Choose a client from this company.' },
      });
    }
    if (client && !client.active) {
      const message = inactivePartyMessage(client);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { clientId: message },
      });
    }
    if (client && !isInvoiceableParty(client.type)) {
      const message = 'Choose a customer party as the client.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { clientId: message },
      });
    }

    const resolvedVendorGstin =
      input.vendorGstin !== undefined
        ? normalizeGstin(input.vendorGstin)
        : normalizeGstin(party?.gstin);
    const resolvedPlaceOfSupply =
      input.placeOfSupply !== undefined
        ? input.placeOfSupply.trim()
        : resolvePlaceOfSupply(undefined, party?.stateCode, data.profile.stateCode);
    const interState = isInterState(data.profile.stateCode, resolvedPlaceOfSupply);
    const inputTaxEligible = input.inputTaxEligible ?? true;
    const inputTaxIneligibleReason = inputTaxEligible
      ? ''
      : (input.inputTaxIneligibleReason ?? '').trim();
    const totals = expenseTotals(input.amountPaise, input.taxRate, null, {
      interState,
      inputTaxEligible,
    });
    const nowIso = this.nowIso();
    const id = existing?.id ?? this.nextId();
    const expenseNumber =
      existing?.expenseNumber ??
      nextExpenseNumber(data.officeExpenses.map((exp) => exp.expenseNumber));

    const partyDisplayName = party ? partyLabel(party) : null;
    const saved: OfficeExpense = {
      id,
      companyGstin: data.profile.gstin,
      expenseNumber,
      expenseDate: input.expenseDate,
      categoryId: category.id,
      categoryName: category.name,
      expenseLedgerId: ledger.id,
      expenseLedgerName: ledger.name,
      partyId: party?.id ?? null,
      partyName: partyDisplayName,
      vendorName: input.vendorName,
      payeeLabel: expensePayeeLabel({
        partyName: partyDisplayName,
        vendorName: input.vendorName,
      }),
      reference: input.reference,
      description: input.description,
      narration: input.narration,
      amountPaise: totals.amountPaise,
      taxRate: input.taxRate,
      taxPaise: totals.taxPaise,
      vendorGstin: resolvedVendorGstin,
      placeOfSupply: resolvedPlaceOfSupply,
      interState,
      cgstPaise: totals.cgstPaise ?? 0,
      sgstPaise: totals.sgstPaise ?? 0,
      igstPaise: totals.igstPaise ?? 0,
      inputTaxEligible,
      inputTaxIneligibleReason,
      eligibleInputTaxPaise: totals.eligibleInputTaxPaise ?? totals.taxPaise,
      ineligibleInputTaxPaise: totals.ineligibleInputTaxPaise ?? 0,
      totalPaise: totals.totalPaise,
      departmentId: dept?.id ?? null,
      departmentName: dept ? `${dept.code} · ${dept.name}` : null,
      projectId: proj?.id ?? null,
      projectName: proj ? `${proj.code} · ${proj.name}` : null,
      siteId: site?.id ?? null,
      siteName: site ? `${site.code} · ${site.name}` : null,
      costCategory: input.costCategory ?? null,
      billableStatus: normalizeBillableStatus(input.billableStatus),
      clientId: client?.id ?? null,
      clientName: client ? partyLabel(client) : null,
      billedInvoiceId: existing?.billedInvoiceId ?? null,
      billedInvoiceNumber: existing?.billedInvoiceNumber ?? null,
      status: 'draft',
      paidFromLedgerId: existing?.paidFromLedgerId ?? null,
      paidFromLedgerName: existing?.paidFromLedgerName ?? null,
      taxLedgerId: existing?.taxLedgerId ?? null,
      taxLedgerName: existing?.taxLedgerName ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      ...(existing?.updatedAt ? { updatedAt: existing.updatedAt } : {}),
      approval: existing?.approval ?? null,
      voucher: null,
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'officeExpenses', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'expense.update' : 'expense.create',
        id,
        existing ? { ...input, baseUpdatedAt } : input,
        {
          entityType: 'expense',
          action: existing ? 'edit' : 'create',
          summary: existing
            ? null
            : `Office expense ${saved.expenseNumber} (${category.name}) recorded`,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private submitOfficeExpenseOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    expenseId: string,
  ): BridgeResponse {
    const existing = data.officeExpenses.find((exp) => exp.id === expenseId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'Office expense not found.' });
    if (existing.status !== 'draft') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft office expenses can be submitted for approval.',
      });
    }
    const closedExpenseSubmit = checkOfflineCostDimensions(data, [
      { projectId: existing.projectId, siteId: existing.siteId },
    ]);
    if (closedExpenseSubmit) return closedExpenseSubmit;

    const attachmentCount = data.expenseAttachments[existing.id]?.length ?? 0;
    const policyEval = evaluateOfficeExpensePolicy(
      existing,
      data.expensePolicies ?? [],
      attachmentCount,
    );
    if (!policyEval.canSubmit) {
      return err(400, {
        code: 'POLICY_VIOLATION',
        message: policyEval.blockingReasons[0]!,
        fieldErrors: { policy: policyEval.blockingReasons.join(' ') },
      });
    }

    const nowIso = this.nowIso();
    const rawApproval = this.buildOfflineApprovalRequest(
      data,
      'expense',
      existing.id,
      expenseApprovalTitle(existing),
      existing.totalPaise,
      existing.projectId ? [existing.projectId] : [],
      user,
      nowIso,
    );
    const approval: ApprovalRequest = { ...rawApproval, policyFlags: policyEval.flags };
    const updated: OfficeExpense = {
      ...existing,
      attachmentCount,
      policyFlags: policyEval.flags,
      status: 'submitted',
      approval,
    };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'approvalRequests', approval.id, approval);
      this.store.upsertCompanyRecord(companyId, 'officeExpenses', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'expense.submit',
        updated.id,
        baseUpdatedAt ? { baseUpdatedAt } : {},
        {
          entityType: 'expense',
          action: 'submit',
          summary: 'Submitted for approval',
        },
        nowIso,
      );
    });

    return ok(updated, 200);
  }

  private createExpensePolicyOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    rawBody: unknown,
  ): BridgeResponse {
    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const rawInput: ExpensePolicyInput = {
      scopeType: (typeof raw.scopeType === 'string'
        ? raw.scopeType.trim()
        : '') as ExpensePolicyScopeType,
      claimLineType:
        typeof raw.claimLineType === 'string' && raw.claimLineType.trim()
          ? (raw.claimLineType.trim() as ActualExpenseLineType)
          : null,
      gradeId: typeof raw.gradeId === 'string' && raw.gradeId.trim() ? raw.gradeId.trim() : null,
      categoryId:
        typeof raw.categoryId === 'string' && raw.categoryId.trim() ? raw.categoryId.trim() : null,
      limitPaise: typeof raw.limitPaise === 'number' ? raw.limitPaise : null,
      receiptRequired: typeof raw.receiptRequired === 'boolean' ? raw.receiptRequired : false,
      receiptThresholdPaise:
        typeof raw.receiptThresholdPaise === 'number' ? raw.receiptThresholdPaise : 0,
    };

    const existingPolicies = data.expensePolicies ?? [];
    const fieldErrors = validateExpensePolicyInput(rawInput, existingPolicies);
    if (Object.keys(fieldErrors).length > 0) {
      if (fieldErrors.target) {
        return err(409, { code: 'CONFLICT', message: fieldErrors.target, fieldErrors });
      }
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const normalized = normalizeExpensePolicyInput(rawInput);
    const grade = normalized.gradeId
      ? (data.employeeGrades.find((g) => g.id === normalized.gradeId) ?? null)
      : null;
    if (normalized.gradeId && !grade) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a TA/DA grade from this company.',
        fieldErrors: { gradeId: 'Choose a TA/DA grade from this company.' },
      });
    }
    const category = normalized.categoryId
      ? (data.expenseCategories.find((c) => c.id === normalized.categoryId) ?? null)
      : null;
    if (normalized.categoryId && !category) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose an expense category from this company.',
        fieldErrors: { categoryId: 'Choose an expense category from this company.' },
      });
    }

    const nowIso = this.nowIso();
    const id = this.nextId();
    const saved: ExpensePolicyRule = {
      id,
      scopeType: normalized.scopeType,
      claimLineType: normalized.claimLineType,
      gradeId: normalized.gradeId,
      gradeCode: grade?.code ?? null,
      gradeName: grade?.name ?? null,
      categoryId: normalized.categoryId,
      categoryName: category?.name ?? null,
      limitPaise: normalized.limitPaise,
      receiptRequired: normalized.receiptRequired,
      receiptThresholdPaise: normalized.receiptThresholdPaise,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expensePolicies', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'expense_policy.create',
        id,
        normalized,
        {
          entityType: 'expense_policy',
          action: 'create',
          summary: `Expense policy rule for ${expensePolicyTargetLabel(saved)} created`,
        },
        nowIso,
      );
    });

    return ok(saved, 201);
  }

  private updateExpensePolicyOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    policyId: string,
    rawBody: unknown,
  ): BridgeResponse {
    const existingPolicies = data.expensePolicies ?? [];
    const existing = existingPolicies.find((p) => p.id === policyId);
    if (!existing) {
      return err(404, { code: 'NOT_FOUND', message: 'Expense policy rule not found.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const update: ExpensePolicyUpdateInput = {
      ...(typeof raw.scopeType === 'string'
        ? { scopeType: raw.scopeType.trim() as ExpensePolicyScopeType }
        : {}),
      ...(raw.claimLineType !== undefined
        ? {
            claimLineType:
              typeof raw.claimLineType === 'string' && raw.claimLineType.trim()
                ? (raw.claimLineType.trim() as ActualExpenseLineType)
                : null,
          }
        : {}),
      ...(raw.gradeId !== undefined
        ? {
            gradeId:
              typeof raw.gradeId === 'string' && raw.gradeId.trim() ? raw.gradeId.trim() : null,
          }
        : {}),
      ...(raw.categoryId !== undefined
        ? {
            categoryId:
              typeof raw.categoryId === 'string' && raw.categoryId.trim()
                ? raw.categoryId.trim()
                : null,
          }
        : {}),
      ...(raw.limitPaise !== undefined
        ? { limitPaise: typeof raw.limitPaise === 'number' ? raw.limitPaise : null }
        : {}),
      ...(typeof raw.receiptRequired === 'boolean' ? { receiptRequired: raw.receiptRequired } : {}),
      ...(typeof raw.receiptThresholdPaise === 'number'
        ? { receiptThresholdPaise: raw.receiptThresholdPaise }
        : {}),
      ...(typeof raw.active === 'boolean' ? { active: raw.active } : {}),
    };

    const fieldErrors = validateExpensePolicyUpdate(existing, update, existingPolicies);
    if (Object.keys(fieldErrors).length > 0) {
      if (fieldErrors.target) {
        return err(409, { code: 'CONFLICT', message: fieldErrors.target, fieldErrors });
      }
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const nextScopeType = update.scopeType ?? existing.scopeType;
    const normalized = normalizeExpensePolicyInput({
      scopeType: nextScopeType,
      claimLineType:
        nextScopeType === 'claim_line'
          ? update.claimLineType !== undefined
            ? update.claimLineType
            : existing.scopeType === 'claim_line'
              ? existing.claimLineType
              : null
          : null,
      gradeId:
        nextScopeType === 'claim_line'
          ? update.gradeId !== undefined
            ? update.gradeId
            : existing.scopeType === 'claim_line'
              ? existing.gradeId
              : null
          : null,
      categoryId:
        nextScopeType === 'expense_category'
          ? update.categoryId !== undefined
            ? update.categoryId
            : existing.scopeType === 'expense_category'
              ? existing.categoryId
              : null
          : null,
      limitPaise: update.limitPaise !== undefined ? update.limitPaise : existing.limitPaise,
      receiptRequired:
        update.receiptRequired !== undefined ? update.receiptRequired : existing.receiptRequired,
      receiptThresholdPaise:
        update.receiptThresholdPaise !== undefined
          ? update.receiptThresholdPaise
          : existing.receiptThresholdPaise,
    });

    const grade = normalized.gradeId
      ? (data.employeeGrades.find((g) => g.id === normalized.gradeId) ?? null)
      : null;
    if (normalized.gradeId && !grade) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a TA/DA grade from this company.',
        fieldErrors: { gradeId: 'Choose a TA/DA grade from this company.' },
      });
    }
    const category = normalized.categoryId
      ? (data.expenseCategories.find((c) => c.id === normalized.categoryId) ?? null)
      : null;
    if (normalized.categoryId && !category) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose an expense category from this company.',
        fieldErrors: { categoryId: 'Choose an expense category from this company.' },
      });
    }

    const nowIso = this.nowIso();
    const saved: ExpensePolicyRule = {
      id: existing.id,
      scopeType: normalized.scopeType,
      claimLineType: normalized.claimLineType,
      gradeId: normalized.gradeId,
      gradeCode: grade?.code ?? null,
      gradeName: grade?.name ?? null,
      categoryId: normalized.categoryId,
      categoryName: category?.name ?? null,
      limitPaise: normalized.limitPaise,
      receiptRequired: normalized.receiptRequired,
      receiptThresholdPaise: normalized.receiptThresholdPaise,
      active: update.active !== undefined ? update.active : existing.active,
      createdAt: existing.createdAt,
      ...(existing.updatedAt ? { updatedAt: existing.updatedAt } : {}),
    };

    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);
    const action: AuditAction =
      existing.active !== saved.active ? (saved.active ? 'reactivate' : 'deactivate') : 'edit';

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expensePolicies', existing.id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'expense_policy.update',
        existing.id,
        baseUpdatedAt ? { ...update, baseUpdatedAt } : update,
        {
          entityType: 'expense_policy',
          action,
          summary: null,
        },
        nowIso,
      );
    });

    return ok(saved, 200);
  }

  private recordAttendanceOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    projectId: string,
    rawBody: unknown,
  ): BridgeResponse {
    const project = data.projects.find((item) => item.id === projectId);
    if (!project) return err(404, { code: 'NOT_FOUND', message: 'Project not found.' });
    if (
      isProjectScoped(data.summary.role) &&
      !project.members.some((member) => member.userId === user.id)
    ) {
      return err(403, { code: 'FORBIDDEN', message: 'You are not assigned to this project.' });
    }
    if (project.status === 'closed') {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: `Project ${project.code} · ${project.name} is closed and cannot record attendance.`,
      });
    }
    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const input: LabourAttendanceInput = normalizeLabourAttendanceInput({
      siteId: typeof raw.siteId === 'string' ? raw.siteId : '',
      contractorId: typeof raw.contractorId === 'string' ? raw.contractorId : '',
      workDate: typeof raw.workDate === 'string' ? raw.workDate : '',
      activity: typeof raw.activity === 'string' ? raw.activity : '',
      workers: typeof raw.workers === 'number' ? raw.workers : Number.NaN,
      hoursCenti: typeof raw.hoursCenti === 'number' ? raw.hoursCenti : Number.NaN,
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      isBillable: raw.isBillable === true,
      ratePaise: typeof raw.ratePaise === 'number' ? raw.ratePaise : 0,
      otWorkers: typeof raw.otWorkers === 'number' ? raw.otWorkers : 0,
      otHoursCenti: typeof raw.otHoursCenti === 'number' ? raw.otHoursCenti : 0,
      otRatePaise: typeof raw.otRatePaise === 'number' ? raw.otRatePaise : 0,
    });
    const fieldErrors = validateLabourAttendance(input, project.sites, data.parties);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      });
    }
    const site = project.sites.find((item) => item.id === input.siteId)!;
    const party = data.parties.find((item) => item.id === input.contractorId)!;
    const nowIso = this.nowIso();
    const id = this.nextId();
    const record = buildLabourAttendance(id, project.id, input, site, party, nowIso);
    const updated: ProjectDetail = {
      ...project,
      attendance: sortLabourAttendance([record, ...(project.attendance ?? [])]),
    };
    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'projects', project.id, updated);
      const auditId = this.nextId();
      const auditRecord: SyncedAuditRecord = {
        id: auditId,
        entityType: 'project',
        entityId: project.id,
        entry: {
          id: auditId,
          action: 'edit',
          actorName: user.displayName,
          occurredAt: nowIso,
          changes: [],
          summary: `Recorded attendance on ${record.workDate}: ${party.code} · ${party.name} at ${site.code}, ${record.activity}, ${record.workers} workers, ${formatHoursCenti(record.hoursCenti)} hours.`,
        },
      };
      this.store.upsertCompanyRecord(companyId, 'auditEntries', auditId, auditRecord);
      const command: OutboxCommand = {
        commandId: this.nextId(),
        companyId,
        userId: user.id,
        commandType: 'attendance.create',
        entityId: id,
        payload: { ...input, projectId: project.id },
        createdAt: nowIso,
      };
      this.store.enqueueOutboxCommand(command);
    });
    return ok(updated, 201);
  }

  /** Removes an offline attendance entry whose sync was rejected and then discarded. */
  private discardLocalAttendance(userId: string, companyId: string, attendanceId: string): void {
    const data = this.store.loadCompanyData(userId, companyId);
    if (!data) return;
    const project = data.projects.find((item) =>
      (item.attendance ?? []).some((entry) => entry.id === attendanceId),
    );
    if (!project) return;
    this.store.upsertCompanyRecord(companyId, 'projects', project.id, {
      ...project,
      attendance: project.attendance.filter((entry) => entry.id !== attendanceId),
    });
  }

  private createEmployeeGradeOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    rawBody: unknown,
  ): BridgeResponse {
    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const input: EmployeeGradeInput = normalizeEmployeeGradeInput({
      code: typeof raw.code === 'string' ? raw.code : '',
      name: typeof raw.name === 'string' ? raw.name : '',
      perKmRatePaise: typeof raw.perKmRatePaise === 'number' ? raw.perKmRatePaise : Number.NaN,
      dailyAllowancePaise:
        typeof raw.dailyAllowancePaise === 'number' ? raw.dailyAllowancePaise : Number.NaN,
      allowActual: typeof raw.allowActual === 'boolean' ? raw.allowActual : false,
      allowRate: typeof raw.allowRate === 'boolean' ? raw.allowRate : false,
    });

    const fieldErrors = validateEmployeeGrade(
      input,
      data.employeeGrades.map((g) => g.code),
    );
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const nowIso = this.nowIso();
    const id = this.nextId();
    const saved: EmployeeGrade = {
      id,
      code: input.code,
      name: input.name,
      perKmRatePaise: input.perKmRatePaise,
      dailyAllowancePaise: input.dailyAllowancePaise,
      allowActual: input.allowActual,
      allowRate: input.allowRate,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'employeeGrades', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'employee_grade.create',
        id,
        input,
        {
          entityType: 'employee_grade',
          action: 'create',
          summary: `TA/DA grade ${employeeGradeLabel(saved)} created`,
        },
        nowIso,
      );
    });

    return ok(saved, 201);
  }

  private updateEmployeeGradeOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    gradeId: string,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = data.employeeGrades.find((g) => g.id === gradeId);
    if (!existing) {
      return err(404, { code: 'NOT_FOUND', message: 'TA/DA grade not found.' });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const input: EmployeeGradeUpdateInput = {
      ...(typeof raw.code === 'string' ? { code: raw.code.trim().toUpperCase() } : {}),
      ...(typeof raw.name === 'string' ? { name: raw.name.trim() } : {}),
      ...(typeof raw.perKmRatePaise === 'number'
        ? { perKmRatePaise: Math.trunc(raw.perKmRatePaise) }
        : {}),
      ...(typeof raw.dailyAllowancePaise === 'number'
        ? { dailyAllowancePaise: Math.trunc(raw.dailyAllowancePaise) }
        : {}),
      ...(typeof raw.allowActual === 'boolean' ? { allowActual: raw.allowActual } : {}),
      ...(typeof raw.allowRate === 'boolean' ? { allowRate: raw.allowRate } : {}),
      ...(typeof raw.active === 'boolean' ? { active: raw.active } : {}),
    };

    const otherCodes = data.employeeGrades.filter((g) => g.id !== existing.id).map((g) => g.code);
    const fieldErrors = validateEmployeeGradeUpdate(existing, input, otherCodes);
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const nowIso = this.nowIso();
    const saved: EmployeeGrade = {
      id: existing.id,
      code: input.code !== undefined ? input.code : existing.code,
      name: input.name !== undefined ? input.name : existing.name,
      perKmRatePaise:
        input.perKmRatePaise !== undefined ? input.perKmRatePaise : existing.perKmRatePaise,
      dailyAllowancePaise:
        input.dailyAllowancePaise !== undefined
          ? input.dailyAllowancePaise
          : existing.dailyAllowancePaise,
      allowActual: input.allowActual !== undefined ? input.allowActual : existing.allowActual,
      allowRate: input.allowRate !== undefined ? input.allowRate : existing.allowRate,
      active: input.active !== undefined ? input.active : existing.active,
      createdAt: existing.createdAt,
      ...(existing.updatedAt ? { updatedAt: existing.updatedAt } : {}),
    };

    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);
    const action: AuditAction =
      existing.active !== saved.active ? (saved.active ? 'reactivate' : 'deactivate') : 'edit';

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'employeeGrades', existing.id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        'employee_grade.update',
        existing.id,
        baseUpdatedAt ? { ...input, baseUpdatedAt } : input,
        {
          entityType: 'employee_grade',
          action,
          summary: null,
        },
        nowIso,
      );
    });

    return ok(saved, 200);
  }

  private saveExpenseClaimOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    existingId: string | null,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = existingId ? data.expenseClaims.find((clm) => clm.id === existingId) : null;
    if (existingId && !existing) {
      return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
    }
    if (existing && !isClaimEditable(existing.status)) {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft or returned TA/DA claims can be edited.',
      });
    }

    const raw = (rawBody ?? {}) as Record<string, unknown>;
    const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
    const input: ExpenseClaimInput = {
      employeeId: typeof raw.employeeId === 'string' ? raw.employeeId.trim() : '',
      method: (typeof raw.method === 'string' ? raw.method.trim() : 'actual') as ClaimMethod,
      fromDate: typeof raw.fromDate === 'string' ? raw.fromDate.trim() : '',
      toDate: typeof raw.toDate === 'string' ? raw.toDate.trim() : '',
      purpose: typeof raw.purpose === 'string' ? raw.purpose.trim() : '',
      origin: typeof raw.origin === 'string' ? raw.origin.trim() : '',
      destination: typeof raw.destination === 'string' ? raw.destination.trim() : '',
      departmentId:
        typeof raw.departmentId === 'string' && raw.departmentId.trim()
          ? raw.departmentId.trim()
          : null,
      projectId:
        typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : null,
      siteId: typeof raw.siteId === 'string' && raw.siteId.trim() ? raw.siteId.trim() : null,
      ...(typeof raw.billableStatus === 'string'
        ? { billableStatus: raw.billableStatus.trim() as BillableStatus }
        : {}),
      clientId:
        typeof raw.clientId === 'string' && raw.clientId.trim() ? raw.clientId.trim() : null,
      narration: typeof raw.narration === 'string' ? raw.narration.trim() : '',
      lines: rawLines.map((item) => {
        const l = (item ?? {}) as Record<string, unknown>;
        return {
          expenseDate: typeof l.expenseDate === 'string' ? l.expenseDate.trim() : '',
          lineType: (typeof l.lineType === 'string'
            ? l.lineType.trim()
            : '') as ActualExpenseLineType,
          description: typeof l.description === 'string' ? l.description.trim() : '',
          amountPaise: typeof l.amountPaise === 'number' ? l.amountPaise : Number.NaN,
          ledgerId: typeof l.ledgerId === 'string' && l.ledgerId.trim() ? l.ledgerId.trim() : null,
          receiptAttachmentId:
            typeof l.receiptAttachmentId === 'string' && l.receiptAttachmentId.trim()
              ? l.receiptAttachmentId.trim()
              : null,
        };
      }),
      ...(typeof raw.distanceKmMilli === 'number'
        ? { distanceKmMilli: Math.trunc(raw.distanceKmMilli) }
        : {}),
      ...(typeof raw.daysMilli === 'number' ? { daysMilli: Math.trunc(raw.daysMilli) } : {}),
      rateExpenseLedgerId:
        typeof raw.rateExpenseLedgerId === 'string' && raw.rateExpenseLedgerId.trim()
          ? raw.rateExpenseLedgerId.trim()
          : null,
    };

    if (!input.employeeId) {
      const baseErrors = validateExpenseClaim(input);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(baseErrors)[0] ?? 'Select an employee.',
        fieldErrors: baseErrors,
      });
    }

    const employee = data.parties.find((candidate) => candidate.id === input.employeeId);
    if (!employee) {
      const message = 'Select an employee from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { employeeId: message },
      });
    }
    if (!employee.active) {
      const message = inactivePartyMessage(employee);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { employeeId: message },
      });
    }
    if (employee.type !== 'employee') {
      const message = 'TA/DA claims can only be recorded for an employee party.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { employeeId: message },
      });
    }

    const grade = employee.gradeId
      ? (data.employeeGrades.find((g) => g.id === employee.gradeId) ?? null)
      : null;
    if (
      grade &&
      !grade.active &&
      input.method === 'rate' &&
      (!existing || existing.employeeId !== employee.id || existing.method !== 'rate')
    ) {
      const message = `${employeeGradeLabel(grade)} is inactive, so new fixed-rate claims cannot use it.`;
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { method: message },
      });
    }

    const effectiveRates = effectiveFixedRatesForClaim(grade, existing, employee.id);
    const fieldErrors = validateExpenseClaim(input, {
      grade,
      enforceGradeRules: true,
      effectiveRates,
    });
    if (Object.keys(fieldErrors).length > 0) {
      return err(400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      });
    }

    const dept = input.departmentId
      ? data.dimensionValues.find(
          (item) => item.id === input.departmentId && item.kind === 'department',
        )
      : undefined;
    if (input.departmentId && !dept) {
      const message = 'Choose a department from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { departmentId: message },
      });
    }

    const proj = input.projectId
      ? data.projects.find((item) => item.id === input.projectId)
      : undefined;
    if (input.projectId && !proj) {
      const message = 'Choose a project from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { projectId: message },
      });
    }

    const site = input.siteId
      ? data.dimensionValues.find((item) => item.id === input.siteId && item.kind === 'site')
      : undefined;
    if (input.siteId && !site) {
      const message = 'Choose a site from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { siteId: message },
      });
    }
    const closedClaimCost = checkOfflineCostDimensions(data, [
      {
        projectId: input.projectId ?? null,
        siteId: input.siteId ?? null,
        projectField: 'projectId',
        siteField: 'siteId',
      },
    ]);
    if (closedClaimCost) return closedClaimCost;

    const claimClient = input.clientId
      ? data.parties.find((candidate) => candidate.id === input.clientId)
      : undefined;
    if (input.clientId && !claimClient) {
      const message = 'Choose a client from this company.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { clientId: message },
      });
    }
    if (claimClient && !claimClient.active) {
      const message = inactivePartyMessage(claimClient);
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { clientId: message },
      });
    }
    if (claimClient && !isInvoiceableParty(claimClient.type)) {
      const message = 'Choose a customer party as the client.';
      return err(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { clientId: message },
      });
    }

    const nowIso = this.nowIso();
    const id = existing?.id ?? this.nextId();
    const claimNumber =
      existing?.claimNumber ?? nextClaimNumber(data.expenseClaims.map((clm) => clm.claimNumber));

    let mappedLines: ClaimLine[];
    let distanceKmMilli = 0;
    let daysMilli = 0;
    let perKmRatePaise = 0;
    let dailyAllowancePaise = 0;
    let kmAllowancePaise = 0;
    let dailyAllowanceTotalPaise = 0;

    if (input.method === 'rate') {
      const rateLedgerId = input.rateExpenseLedgerId?.trim() || null;
      const rateLedger = rateLedgerId
        ? data.ledgers.find((item) => item.id === rateLedgerId)
        : null;
      if (rateLedgerId && (!rateLedger || rateLedger.nature !== 'expense')) {
        const message = 'Choose an expense ledger from this company.';
        return err(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { rateExpenseLedgerId: message },
        });
      }

      distanceKmMilli = input.distanceKmMilli ?? 0;
      daysMilli = input.daysMilli ?? 0;
      perKmRatePaise = effectiveRates.perKmRatePaise;
      dailyAllowancePaise = effectiveRates.dailyAllowancePaise;
      const amounts = fixedRateAllowanceAmounts({
        distanceKmMilli,
        daysMilli,
        perKmRatePaise,
        dailyAllowancePaise,
      });
      kmAllowancePaise = amounts.kmAllowancePaise;
      dailyAllowanceTotalPaise = amounts.dailyAllowanceTotalPaise;

      const generated = buildFixedRateClaimLines({
        expenseDate: input.toDate,
        distanceKmMilli,
        daysMilli,
        perKmRatePaise,
        dailyAllowancePaise,
        ledgerId: rateLedger?.id ?? null,
      });
      mappedLines = generated.map((line, idx) => ({
        id: existing?.lines[idx]?.id ?? this.nextId(),
        lineNo: idx + 1,
        expenseDate: line.expenseDate,
        lineType: line.lineType,
        description: line.description,
        amountPaise: line.amountPaise,
        ledgerId: rateLedger?.id ?? null,
        ledgerName: rateLedger?.name ?? null,
        receiptAttachmentId: null,
        receiptFileName: null,
        receiptContentType: null,
        receiptSizeBytes: null,
        missingReceipt: false,
      }));
    } else {
      for (let i = 0; i < input.lines.length; i += 1) {
        const lid = input.lines[i]!.ledgerId;
        if (!lid) continue;
        const led = data.ledgers.find((item) => item.id === lid);
        if (!led || led.nature !== 'expense') {
          const message = 'Choose an expense ledger from this company.';
          return err(400, {
            code: 'VALIDATION_FAILED',
            message,
            fieldErrors: { [`lines.${i}.ledgerId`]: message },
          });
        }
      }

      const knownAttachments = new Map(
        (data.claimAttachments[id] ?? []).map((doc) => [doc.id, doc]),
      );

      mappedLines = input.lines.map((line, idx) => {
        const led = line.ledgerId ? data.ledgers.find((item) => item.id === line.ledgerId) : null;
        const doc = line.receiptAttachmentId
          ? knownAttachments.get(line.receiptAttachmentId)
          : undefined;
        const resolvedReceiptId = doc ? doc.id : null;
        return {
          id: existing?.lines[idx]?.id ?? this.nextId(),
          lineNo: idx + 1,
          expenseDate: line.expenseDate,
          lineType: line.lineType,
          description: line.description,
          amountPaise: line.amountPaise,
          ledgerId: led?.id ?? null,
          ledgerName: led?.name ?? null,
          receiptAttachmentId: resolvedReceiptId,
          receiptFileName: doc?.fileName ?? null,
          receiptContentType: doc?.contentType ?? null,
          receiptSizeBytes: doc?.sizeBytes ?? null,
          missingReceipt: isLineMissingReceipt(
            { receiptAttachmentId: resolvedReceiptId },
            input.method,
          ),
        };
      });
    }

    const totals = claimTotals(mappedLines, input.method);
    const saved: ExpenseClaim = {
      id,
      companyId,
      claimNumber,
      employeeId: employee.id,
      employeeCode: employee.code,
      employeeName: employee.name,
      employeeGradeId: grade?.id ?? null,
      employeeGradeCode: grade?.code ?? null,
      employeeGradeName: grade?.name ?? null,
      method: input.method,
      fromDate: input.fromDate,
      toDate: input.toDate,
      purpose: input.purpose,
      origin: input.origin,
      destination: input.destination,
      departmentId: dept?.id ?? null,
      departmentName: dept ? `${dept.code} · ${dept.name}` : null,
      projectId: proj?.id ?? null,
      projectName: proj ? `${proj.code} · ${proj.name}` : null,
      siteId: site?.id ?? null,
      siteName: site ? `${site.code} · ${site.name}` : null,
      billableStatus: normalizeBillableStatus(input.billableStatus),
      clientId: claimClient?.id ?? null,
      clientName: claimClient ? partyLabel(claimClient) : null,
      billedInvoiceId: existing?.billedInvoiceId ?? null,
      billedInvoiceNumber: existing?.billedInvoiceNumber ?? null,
      narration: input.narration ?? '',
      distanceKmMilli,
      daysMilli,
      perKmRatePaise,
      dailyAllowancePaise,
      kmAllowancePaise,
      dailyAllowanceTotalPaise,
      totalPaise: totals.totalPaise,
      advanceAppliedPaise: existing?.advanceAppliedPaise ?? 0,
      lineCount: totals.lineCount,
      missingReceiptCount: totals.missingReceiptCount,
      missingReceiptLineNos: totals.missingReceiptLineNos,
      lines: mappedLines,
      status: existing?.status ?? 'draft',
      paidFromLedgerId: existing?.paidFromLedgerId ?? null,
      paidFromLedgerName: existing?.paidFromLedgerName ?? null,
      paidFromLedgerNature: existing?.paidFromLedgerNature ?? null,
      settledFromLedgerId: existing?.settledFromLedgerId ?? null,
      settledFromLedgerName: existing?.settledFromLedgerName ?? null,
      settlementDate: existing?.settlementDate ?? null,
      settlementMode: existing?.settlementMode ?? null,
      settlementReference: existing?.settlementReference ?? '',
      settledAt: existing?.settledAt ?? null,
      advanceSettlement: existing?.advanceSettlement ?? null,
      reimbursementPayment: existing?.reimbursementPayment ?? null,
      approval: existing?.approval ?? null,
      voucher: existing?.voucher ?? null,
      settlementVoucher: existing?.settlementVoucher ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: existing?.updatedAt ?? nowIso,
    };

    const baseUpdatedAt = existing
      ? this.baseUpdatedAtForExisting(companyId, id, existing.updatedAt)
      : null;

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expenseClaims', id, saved);
      this.recordAuditAndCommand(
        companyId,
        user,
        existing ? 'claim.update' : 'claim.create',
        id,
        existing ? { ...input, baseUpdatedAt } : input,
        {
          entityType: 'claim',
          action: existing ? 'edit' : 'create',
          summary: existing ? null : `TA/DA claim ${saved.claimNumber} (${employee.name}) recorded`,
        },
        nowIso,
      );
    });

    return ok(saved, existing ? 200 : 201);
  }

  private attachClaimLineReceiptOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    claimId: string,
    lineNo: number,
    rawBody: unknown,
  ): BridgeResponse {
    const existing = data.expenseClaims.find((clm) => clm.id === claimId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
    if (!isClaimEditable(existing.status)) {
      return err(409, {
        code: 'CONFLICT',
        message:
          'Receipts on lines can only be changed while the claim is in draft or returned for correction.',
      });
    }
    if (existing.method !== 'actual') {
      return err(409, {
        code: 'CONFLICT',
        message: 'Receipts are only attached to lines on actual-bill TA/DA claims.',
      });
    }
    const targetLine = existing.lines.find((line) => line.lineNo === lineNo);
    if (!targetLine) {
      return err(404, {
        code: 'NOT_FOUND',
        message: `Expense line ${lineNo} was not found on this claim.`,
      });
    }

    const attachmentRes = this.saveAttachmentLocally(
      user,
      companyId,
      data,
      'claim',
      claimId,
      rawBody,
      'receipt',
    );
    if (attachmentRes.status >= 400) return attachmentRes;
    const attachment = attachmentRes.body as StoredDocument;

    const updatedLines: ClaimLine[] = existing.lines.map((line) =>
      line.lineNo === lineNo
        ? {
            ...line,
            receiptAttachmentId: attachment.id,
            receiptFileName: attachment.fileName,
            receiptContentType: attachment.contentType,
            receiptSizeBytes: attachment.sizeBytes,
            missingReceipt: false,
          }
        : line,
    );
    const totals = claimTotals(updatedLines, existing.method);
    const updatedClaim: ExpenseClaim = {
      ...existing,
      lines: updatedLines,
      missingReceiptCount: totals.missingReceiptCount,
      missingReceiptLineNos: totals.missingReceiptLineNos,
    };

    const updateInput: ExpenseClaimInput = {
      employeeId: updatedClaim.employeeId,
      method: updatedClaim.method,
      fromDate: updatedClaim.fromDate,
      toDate: updatedClaim.toDate,
      purpose: updatedClaim.purpose,
      origin: updatedClaim.origin,
      destination: updatedClaim.destination,
      departmentId: updatedClaim.departmentId,
      projectId: updatedClaim.projectId,
      siteId: updatedClaim.siteId,
      billableStatus: updatedClaim.billableStatus,
      clientId: updatedClaim.clientId,
      narration: updatedClaim.narration,
      lines: updatedClaim.lines
        .filter((line): line is ClaimLine & { lineType: ActualExpenseLineType } =>
          isActualExpenseLineType(line.lineType),
        )
        .map((line) => ({
          expenseDate: line.expenseDate,
          lineType: line.lineType,
          description: line.description,
          amountPaise: line.amountPaise,
          ledgerId: line.ledgerId,
          receiptAttachmentId: line.receiptAttachmentId,
        })),
    };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, claimId, existing.updatedAt);
    const nowIso = this.nowIso();

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'expenseClaims', claimId, updatedClaim);
      this.recordAuditAndCommand(
        companyId,
        user,
        'claim.update',
        claimId,
        baseUpdatedAt ? { ...updateInput, baseUpdatedAt } : updateInput,
        {
          entityType: 'claim',
          action: 'upload',
          summary: `Attached receipt ${attachment.fileName} to line ${lineNo}`,
        },
        nowIso,
      );
    });

    return ok({ claim: updatedClaim, attachment }, 201);
  }

  private submitExpenseClaimOffline(
    user: AuthUser,
    companyId: string,
    data: SyncCompanyData,
    claimId: string,
  ): BridgeResponse {
    const existing = data.expenseClaims.find((clm) => clm.id === claimId);
    if (!existing) return err(404, { code: 'NOT_FOUND', message: 'TA/DA claim not found.' });
    if (!isClaimEditable(existing.status)) {
      return err(409, {
        code: 'CONFLICT',
        message: 'Only draft or returned TA/DA claims can be submitted for approval.',
      });
    }
    const closedClaimSubmit = checkOfflineCostDimensions(data, [
      { projectId: existing.projectId, siteId: existing.siteId },
    ]);
    if (closedClaimSubmit) return closedClaimSubmit;

    const policyEval = evaluateClaimPolicy(
      existing,
      existing.employeeGradeId,
      data.expensePolicies ?? [],
    );
    if (!policyEval.canSubmit) {
      return err(400, {
        code: 'POLICY_VIOLATION',
        message: policyEval.blockingReasons[0]!,
        fieldErrors: { policy: policyEval.blockingReasons.join(' ') },
      });
    }

    const nowIso = this.nowIso();
    const rawApproval = this.buildOfflineApprovalRequest(
      data,
      'claim',
      existing.id,
      claimApprovalTitle(existing),
      existing.totalPaise,
      existing.projectId ? [existing.projectId] : [],
      user,
      nowIso,
    );
    const approval: ApprovalRequest = { ...rawApproval, policyFlags: policyEval.flags };
    const updated: ExpenseClaim = {
      ...existing,
      policyFlags: policyEval.flags,
      status: 'submitted',
      approval,
    };
    const baseUpdatedAt = this.baseUpdatedAtForExisting(companyId, existing.id, existing.updatedAt);

    this.store.runInTransaction(() => {
      this.store.upsertCompanyRecord(companyId, 'approvalRequests', approval.id, approval);
      this.store.upsertCompanyRecord(companyId, 'expenseClaims', updated.id, updated);
      this.recordAuditAndCommand(
        companyId,
        user,
        'claim.submit',
        updated.id,
        baseUpdatedAt ? { baseUpdatedAt } : {},
        {
          entityType: 'claim',
          action: 'submit',
          summary: 'Submitted for approval',
        },
        nowIso,
      );
    });

    return ok(updated, 200);
  }
}
