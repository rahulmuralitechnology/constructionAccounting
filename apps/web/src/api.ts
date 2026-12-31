import type {
  ApiErrorBody,
  BridgeRequest,
  DesktopBridge,
  HealthResponse,
  LoginResponse,
  MfaEnabled,
  MfaSetup,
  RemoteAccessConfigStatus,
  SessionInfo,
} from '@ledgerworks/core';
import { taxReportExportFilename, taxReportToCsv, taxReportToXlsx } from '@ledgerworks/domain';
import { fetchWithGetRetry } from './networkResilience';
import type {
  AccountTransfer,
  AccountTransferInput,
  AdjustStatementLineRequest,
  AdvanceReturnInput,
  AdvanceStatus,
  AgeingReport,
  AgreedRateBillingInput,
  AuditEntry,
  BalanceSheet,
  BankAccount,
  BankAccountHistory,
  BankAccountInput,
  BankAccountListResponse,
  BankAccountType,
  BankAccountUpdateInput,
  BankReconciliationView,
  BankStatementLineStatus,
  Bill,
  BillableCostFilter,
  BillableCostItem,
  BillableCostsResponse,
  BillableCostSourceType,
  BillInput,
  BillPostingAccounts,
  ChequeCheckResponse,
  ChequeDirection,
  ChequeRegisterFilter,
  ChequeRegisterResponse,
  ClassifyBillableCostInput,
  CostPlusBillingInput,
  ExactCostBillingInput,
  PayableRetentionReleaseInput,
  PayableRetentionRow,
  BackupStatusResponse,
  GitBackupBranchesResponse,
  GitRestoreMode,
  GitRestoreTriggerResponse,
  DebitNoteInput,
  EmailDigestResult,
  EmployeeAdvance,
  EmployeeAdvanceInput,
  EmployeeAdvanceSummary,
  EmployeeReimbursement,
  EmployeeReimbursementInput,
  EmployeeReimbursementSummary,
  OpenBill,
  PayableBill,
  PayableClaim,
  Payment,
  PaymentAdvanceAdjustmentInput,
  PaymentInput,
  PaymentSummary,
  PettyCashEntry,
  PettyCashFund,
  PettyCashFundInput,
  PettyCashFundSummary,
  PettyCashFundUpdateInput,
  PettyCashHandoverInput,
  PettyCashReconciliationInput,
  PettyCashReplenishmentInput,
  PettyCashReturnInput,
  PettyCashVoucherInput,
  BillSummary,
  BulkImportCommitResult,
  BulkImportKind,
  BulkImportPreviewResult,
  MigrationBatchSummary,
  MigrationPreviewResult,
  MigrationReconciliationReport,
  MigrationSourceFormat,
  CreditNoteInput,
  ImportBankStatementRequest,
  Invoice,
  InvoiceInput,
  InvoicePostingAccounts,
  InvoiceSummary,
  MatchStatementLineRequest,
  OpenInvoice,
  Receipt,
  ReceiptAllocationInput,
  ReceiptInput,
  ReceiptSummary,
  RetentionReleaseDetail,
  RetentionReleaseInput,
  Company,
  CompanyCashFlowReport,
  CompanyCashPosition,
  CompanyInput,
  CompanyRole,
  CompanySummary,
  ConsolidatedCashFlowReport,
  ConsolidatedCashPosition,
  ConsolidatedReportResponse,
  ConsolidationCheckResponse,
  CreateGroupReportLineInput,
  DeviceInfo,
  DocumentTemplate,
  DocumentTemplateInput,
  DocumentTemplateType,
  GroupAccountMappingsResponse,
  GroupReportLine,
  LedgerMappingUpdateInput,
  OfflineTimeLimits,
  ExpenseCategory,
  CreatedMcpTokenResponse,
  CreateMcpTokenInput,
  McpCatalogResponse,
  McpTokenSummary,
  ExpenseCategoryInput,
  ExpenseCategoryUpdateInput,
  ExpensePolicyInput,
  ExpensePolicyRule,
  ExpensePolicyUpdateInput,
  ExpenseReport,
  ExpenseReportFilters,
  ExportableReportKind,
  EmployeeGrade,
  EmployeeGradeInput,
  AttendanceWithBillsRequest,
  AttendanceWithBillsResponse,
  LabourAttendanceInput,
  Material,
  MaterialInput,
  MaterialIssueInput,
  MaterialReceiptInput,
  EquipmentHireInput,
  LabourBillRequest,
  EmployeeGradeUpdateInput,
  ClaimStatus,
  CompanyAuditEntry,
  ExpenseClaim,
  ExpenseClaimInput,
  ExpenseClaimSettlementInput,
  ExpenseClaimSummary,
  OfficeExpense,
  OfficeExpenseInput,
  OfficeExpensePostingAccounts,
  OfficeExpenseStatus,
  OfficeExpenseSummary,
  FinancialYear,
  FinancialYearInput,
  GlobalSearchResponse,
  IntercompanyInput,
  IntercompanyStatus,
  IntercompanyTransaction,
  IntercompanyTransactionSummary,
  InvitationInfo,
  InviteUserInput,
  Ledger,
  LedgerGroup,
  LedgerGroupInput,
  LedgerInput,
  LedgerStatement,
  ManagedUser,
  MilestoneBillingInput,
  Netting,
  NettingInput,
  NettingOpenItems,
  NettingSummary,
  NotificationsResponse,
  NumberingRule,
  NumberingRuleInput,
  OwnerDashboardResponse,
  Project,
  ProjectCostFilters,
  ProjectCostReport,
  ProjectDetail,
  ProjectOverheadInput,
  ProjectPeriodBillingInput,
  ProjectPeriodPreviewResponse,
  ProjectProfitabilityReport,
  ProjectReportFilters,
  ProjectReportPack,
  RecurringBill,
  RecurringBillDetail,
  RecurringBillInput,
  RecurringBillReminder,
  RecurringRunResult,
  GeneratedRecurringBill,
  ProjectInput,
  ProjectMember,
  ProjectMilestoneInput,
  ProjectRateScheduleInput,
  ProjectSiteInput,
  ProjectVariationInput,
  ProjectWorkEntryInput,
  VariationBillingInput,
  DimensionValue,
  DimensionValueInput,
  OpeningBalanceLineInput,
  OpeningBalances,
  DocumentContent,
  DocumentUpload,
  Party,
  PartyCreateInput,
  PartyDuplicate,
  PartyInput,
  PartyLedger,
  StoredDocument,
  PeriodClose,
  PrintableDocumentType,
  ProfitLoss,
  ReportExportFormat,
  ReversalInput,
  SearchEntityType,
  TaxCode,
  TaxReport,
  TaxSignoffInput,
  TaxSignoffState,
  AddTaxCodeRateInput,
  CreateTaxCodeInput,
  UpdateTaxCodeInput,
  TdsSectionConfig,
  TdsSectionConfigInput,
  TdsThresholdEvaluation,
  PartyTdsSummaryReport,
  IsoDate,
  TrialBalance,
  UpdateAlertPreferenceInput,
  SyncIssue,
  SyncStatus,
  Voucher,
  VoucherInput,
  VoucherSummary,
  VoucherType,
} from '@ledgerworks/domain';

declare global {
  interface Window {
    /** Present only inside the desktop app. */
    ledgerworks?: DesktopBridge;
  }
}

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function send(
  request: BridgeRequest,
  options?: { signal?: AbortSignal },
): Promise<{ status: number; body: unknown }> {
  if (typeof window !== 'undefined' && window.ledgerworks) return window.ledgerworks.request(request);

  const response = await fetchWithGetRetry({
    method: request.method,
    path: request.path,
    url: `${API_BASE}${request.path}`,
    init: {
      method: request.method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options?.signal,
      headers: request.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
    },
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, body };
}

let onDeviceDeregisteredNavigate: (() => void) | null = null;

export function setDeviceDeregisteredHandler(handler: () => void) {
  onDeviceDeregisteredNavigate = handler;
}

async function call<T>(request: BridgeRequest, options?: { signal?: AbortSignal }): Promise<T> {
  const { status, body } = await send(request, options);
  if (status >= 400) {
    const error = body as Partial<ApiErrorBody> | null;
    if (
      window.ledgerworks &&
      error?.code === 'DEVICE_DEREGISTERED' &&
      request.path !== '/auth/session'
    ) {
      onDeviceDeregisteredNavigate?.();
    }
    throw new ApiError(
      status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Request failed.',
      error?.fieldErrors,
      body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined,
    );
  }
  return body as T;
}

/** A 503 still carries a valid body describing which services are down. */
export async function fetchHealth(): Promise<HealthResponse> {
  const { status, body } = await send({ method: 'GET', path: '/health' });
  if (status !== 200 && status !== 503) throw new Error(`Unexpected health response: ${status}`);
  return body as HealthResponse;
}

export const login = (credentials: { email: string; password: string }) =>
  call<LoginResponse>({ method: 'POST', path: '/auth/login', body: credentials });

export const verifyMfa = (challengeToken: string, code: string) =>
  call<SessionInfo>({ method: 'POST', path: '/auth/mfa/verify', body: { challengeToken, code } });

export const setupMfa = () => call<MfaSetup>({ method: 'POST', path: '/auth/mfa/setup' });

export const enableMfa = (code: string) =>
  call<MfaEnabled>({ method: 'POST', path: '/auth/mfa/enable', body: { code } });

export const disableMfa = (password: string) =>
  call<null>({ method: 'POST', path: '/auth/mfa/disable', body: { password } });

export const getSession = () => call<SessionInfo>({ method: 'GET', path: '/auth/session' });

export const getRemoteAccessConfig = () =>
  call<RemoteAccessConfigStatus>({ method: 'GET', path: '/admin/remote-access' });

export const logout = () => call<null>({ method: 'POST', path: '/auth/logout' });

export const logoutAll = () => call<null>({ method: 'POST', path: '/auth/logout-all' });

export const listCompanies = () => call<Company[]>({ method: 'GET', path: '/companies' });

export const listMyCompanies = () =>
  call<CompanySummary[]>({ method: 'GET', path: '/me/companies' });

const companyPath = (companyId: string) => `/c/${encodeURIComponent(companyId)}`;

export const getCompanySummary = (companyId: string) =>
  call<CompanySummary>({ method: 'GET', path: companyPath(companyId) });

export const listLedgers = (companyId: string, options?: { includeBalances?: boolean }) =>
  call<Ledger[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/ledgers${options?.includeBalances === false ? '?balances=false' : ''}`,
  });

export const ensureDefaultLedgers = (companyId: string) =>
  call<Ledger[]>({
    method: 'POST',
    path: `${companyPath(companyId)}/ledgers/ensure-defaults`,
  });

export const createLedger = (companyId: string, input: LedgerInput) =>
  call<Ledger>({ method: 'POST', path: `${companyPath(companyId)}/ledgers`, body: input });

export const getLedger = (companyId: string, ledgerId: string) =>
  call<Ledger>({
    method: 'GET',
    path: `${companyPath(companyId)}/ledgers/${encodeURIComponent(ledgerId)}`,
  });

export const updateLedger = (companyId: string, ledgerId: string, input: LedgerInput) =>
  call<Ledger>({
    method: 'PUT',
    path: `${companyPath(companyId)}/ledgers/${encodeURIComponent(ledgerId)}`,
    body: input,
  });

export const deleteLedger = (companyId: string, ledgerId: string) =>
  call<null>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/ledgers/${encodeURIComponent(ledgerId)}`,
  });

export const listLedgerGroups = (companyId: string) =>
  call<LedgerGroup[]>({ method: 'GET', path: `${companyPath(companyId)}/ledger-groups` });

export const createLedgerGroup = (companyId: string, input: LedgerGroupInput) =>
  call<LedgerGroup>({
    method: 'POST',
    path: `${companyPath(companyId)}/ledger-groups`,
    body: input,
  });

const yearPath = (companyId: string, yearId: string) =>
  `${companyPath(companyId)}/financial-years/${encodeURIComponent(yearId)}`;

export const closeFinancialYear = (companyId: string, yearId: string) =>
  call<{ year: FinancialYear; profitPaise: number; closingVoucherNumber: string | null }>({
    method: 'POST',
    path: `${yearPath(companyId, yearId)}/close`,
  });

export const reopenFinancialYear = (companyId: string, yearId: string, reason: string) =>
  call<FinancialYear>({
    method: 'POST',
    path: `${yearPath(companyId, yearId)}/reopen`,
    body: { reason },
  });

export const getFinancialYearHistory = (companyId: string, yearId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${yearPath(companyId, yearId)}/history` });

export const listFinancialYears = (companyId: string) =>
  call<FinancialYear[]>({ method: 'GET', path: `${companyPath(companyId)}/financial-years` });

export const createFinancialYear = (companyId: string, input: FinancialYearInput) =>
  call<FinancialYear>({
    method: 'POST',
    path: `${companyPath(companyId)}/financial-years`,
    body: input,
  });

export const listNumberingRules = (companyId: string, financialYearId: string) =>
  call<NumberingRule[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/voucher-numbering/${encodeURIComponent(financialYearId)}`,
  });

export const updateNumberingRule = (
  companyId: string,
  financialYearId: string,
  voucherType: VoucherType,
  input: NumberingRuleInput,
) =>
  call<NumberingRule>({
    method: 'PUT',
    path: `${companyPath(companyId)}/voucher-numbering/${encodeURIComponent(financialYearId)}/${voucherType}`,
    body: input,
  });

export const listVouchers = (companyId: string, options?: { limit?: number }) =>
  call<VoucherSummary[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/vouchers${queryString({
      limit: options?.limit !== undefined ? String(options.limit) : undefined,
    })}`,
  });

export const createVoucher = (companyId: string, input: VoucherInput) =>
  call<Voucher>({ method: 'POST', path: `${companyPath(companyId)}/vouchers`, body: input });

export const getVoucher = (companyId: string, voucherId: string) =>
  call<Voucher>({
    method: 'GET',
    path: `${companyPath(companyId)}/vouchers/${encodeURIComponent(voucherId)}`,
  });

const voucherPath = (companyId: string, voucherId: string) =>
  `${companyPath(companyId)}/vouchers/${encodeURIComponent(voucherId)}`;

export const updateVoucher = (companyId: string, voucherId: string, input: VoucherInput) =>
  call<Voucher>({ method: 'PUT', path: voucherPath(companyId, voucherId), body: input });

export const deleteVoucher = (
  companyId: string,
  voucherId: string,
  options?: { cascade?: boolean },
) =>
  call<null>({
    method: 'DELETE',
    path: `${voucherPath(companyId, voucherId)}${options?.cascade ? '?cascade=true' : ''}`,
  });

export const reverseVoucher = (companyId: string, voucherId: string, input: ReversalInput) =>
  call<Voucher>({
    method: 'POST',
    path: `${voucherPath(companyId, voucherId)}/reverse`,
    body: input,
  });

export const getVoucherHistory = (companyId: string, voucherId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${voucherPath(companyId, voucherId)}/history` });

const periodPath = (companyId: string, periodId: string) =>
  `${companyPath(companyId)}/periods/${encodeURIComponent(periodId)}`;

export const getPeriodClose = (companyId: string, periodId: string) =>
  call<PeriodClose>({ method: 'GET', path: `${periodPath(companyId, periodId)}/close` });

export const setCloseCheck = (companyId: string, periodId: string, key: string, done: boolean) =>
  call<PeriodClose>({
    method: 'PUT',
    path: `${periodPath(companyId, periodId)}/checks/${encodeURIComponent(key)}`,
    body: { done },
  });

export const closePeriod = (companyId: string, periodId: string) =>
  call<PeriodClose>({ method: 'POST', path: `${periodPath(companyId, periodId)}/close` });

export const reopenPeriod = (companyId: string, periodId: string, reason: string) =>
  call<PeriodClose>({
    method: 'POST',
    path: `${periodPath(companyId, periodId)}/reopen`,
    body: { reason },
  });

export const getPeriodHistory = (companyId: string, periodId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${periodPath(companyId, periodId)}/history` });

export const postVoucher = (companyId: string, voucherId: string) =>
  call<Voucher>({
    method: 'POST',
    path: `${companyPath(companyId)}/vouchers/${encodeURIComponent(voucherId)}/post`,
  });

export const getOpeningBalances = (companyId: string) =>
  call<OpeningBalances>({ method: 'GET', path: `${companyPath(companyId)}/opening-balances` });

export const saveOpeningBalances = (companyId: string, lines: OpeningBalanceLineInput[]) =>
  call<OpeningBalances>({
    method: 'PUT',
    path: `${companyPath(companyId)}/opening-balances`,
    body: { lines },
  });

export const getOpeningBalanceHistory = (companyId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${companyPath(companyId)}/opening-balances/history` });

const queryString = (params: Record<string, string | null | undefined>) => {
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
  return query ? `?${query}` : '';
};

export const getLedgerStatement = (
  companyId: string,
  ledgerId: string,
  range: {
    from?: string | null;
    to?: string | null;
    dimension?: string | null;
    value?: string | null;
  },
) =>
  call<LedgerStatement>({
    method: 'GET',
    path: `${companyPath(companyId)}/ledgers/${encodeURIComponent(ledgerId)}/entries${queryString(range)}`,
  });

export const getBalanceSheet = (companyId: string, asAt: string | null) =>
  call<BalanceSheet>({
    method: 'GET',
    path: `${companyPath(companyId)}/balance-sheet${queryString({ asAt })}`,
  });

export const getCompanyCashFlow = (
  companyId: string,
  query: { from?: string | null; to?: string | null } = {},
) =>
  call<CompanyCashFlowReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/cash-flow${queryString(query)}`,
  });

export const getAgeingReport = (
  companyId: string,
  query: { asAt?: string | null; projectId?: string | null; partyId?: string | null } = {},
) =>
  call<AgeingReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/ageing${queryString(query)}`,
  });

export const getExpenseReport = (companyId: string, query: Partial<ExpenseReportFilters> = {}) =>
  call<ExpenseReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/expense-reports${queryString(query)}`,
  });

export const getProjectReport = (companyId: string, query: Partial<ProjectReportFilters> = {}) =>
  call<ProjectReportPack>({
    method: 'GET',
    path: `${companyPath(companyId)}/project-reports${queryString(query)}`,
  });

export const getProfitLoss = (
  companyId: string,
  query: { year?: string | null; period?: string | null; compare?: string | null },
) =>
  call<ProfitLoss>({
    method: 'GET',
    path: `${companyPath(companyId)}/profit-and-loss${queryString(query)}`,
  });

export const getTrialBalance = (
  companyId: string,
  yearId: string | null,
  periodId: string | null = null,
) =>
  call<TrialBalance>({
    method: 'GET',
    path: `${companyPath(companyId)}/trial-balance${queryString({ year: yearId, period: periodId })}`,
  });

export const listDimensionValues = (companyId: string) =>
  call<DimensionValue[]>({ method: 'GET', path: `${companyPath(companyId)}/dimensions` });

export const createDimensionValue = (companyId: string, input: DimensionValueInput) =>
  call<DimensionValue>({
    method: 'POST',
    path: `${companyPath(companyId)}/dimensions`,
    body: input,
  });

export const getLedgerHistory = (companyId: string, ledgerId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/ledgers/${encodeURIComponent(ledgerId)}/history`,
  });

export const getProjectHistory = (companyId: string, projectId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${projectPath(companyId, projectId)}/history` });

export const getCompanyHistory = (id: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `/companies/${encodeURIComponent(id)}/history` });

export const listProjects = (companyId: string) =>
  call<Project[]>({ method: 'GET', path: `${companyPath(companyId)}/projects` });

export const createProject = (companyId: string, input: ProjectInput) =>
  call<ProjectDetail>({ method: 'POST', path: `${companyPath(companyId)}/projects`, body: input });

const projectPath = (companyId: string, projectId: string) =>
  `${companyPath(companyId)}/projects/${encodeURIComponent(projectId)}`;

export const getProject = (companyId: string, projectId: string) =>
  call<ProjectDetail>({ method: 'GET', path: projectPath(companyId, projectId) });

export const getProjectCosts = (
  companyId: string,
  projectId: string,
  filters: Partial<ProjectCostFilters> = {},
) =>
  call<ProjectCostReport>({
    method: 'GET',
    path: `${projectPath(companyId, projectId)}/costs${queryString(filters)}`,
  });

export const getProjectProfitability = (companyId: string, projectId: string) =>
  call<ProjectProfitabilityReport>({
    method: 'GET',
    path: `${projectPath(companyId, projectId)}/profitability`,
  });

export const allocateProjectOverhead = (
  companyId: string,
  projectId: string,
  input: ProjectOverheadInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/overheads`,
    body: input,
  });

export const updateProject = (companyId: string, projectId: string, input: ProjectInput) =>
  call<ProjectDetail>({ method: 'PUT', path: projectPath(companyId, projectId), body: input });

export const closeProject = (companyId: string, projectId: string) =>
  call<ProjectDetail>({ method: 'POST', path: `${projectPath(companyId, projectId)}/close` });

export const reopenProject = (companyId: string, projectId: string) =>
  call<ProjectDetail>({ method: 'POST', path: `${projectPath(companyId, projectId)}/reopen` });

export const createProjectSite = (companyId: string, projectId: string, input: ProjectSiteInput) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/sites`,
    body: input,
  });

export const recordProjectAttendance = (
  companyId: string,
  projectId: string,
  input: LabourAttendanceInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/attendance`,
    body: input,
  });

export const listMaterials = (companyId: string) =>
  call<Material[]>({ method: 'GET', path: `${companyPath(companyId)}/materials` });

export const createMaterial = (companyId: string, input: MaterialInput) =>
  call<Material>({ method: 'POST', path: `${companyPath(companyId)}/materials`, body: input });

export const updateMaterial = (
  companyId: string,
  materialId: string,
  input: Partial<MaterialInput> & { active?: boolean },
) =>
  call<Material>({
    method: 'PUT',
    path: `${companyPath(companyId)}/materials/${encodeURIComponent(materialId)}`,
    body: input,
  });

export const recordMaterialReceipt = (
  companyId: string,
  projectId: string,
  input: MaterialReceiptInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/materials/receipts`,
    body: input,
  });

export const recordMaterialIssue = (
  companyId: string,
  projectId: string,
  input: MaterialIssueInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/materials/issues`,
    body: input,
  });

export const recordEquipmentHire = (
  companyId: string,
  projectId: string,
  input: EquipmentHireInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/equipment-hires`,
    body: input,
  });

export const toggleProjectAttendanceBillable = (
  companyId: string,
  projectId: string,
  attendanceId: string,
  isBillable: boolean,
) =>
  call<ProjectDetail>({
    method: 'PATCH',
    path: `${projectPath(companyId, projectId)}/attendance/${encodeURIComponent(attendanceId)}/billable`,
    body: { isBillable },
  });

export const toggleMaterialIssueBillable = (
  companyId: string,
  projectId: string,
  movementId: string,
  isBillable: boolean,
) =>
  call<ProjectDetail>({
    method: 'PATCH',
    path: `${projectPath(companyId, projectId)}/materials/issues/${encodeURIComponent(movementId)}/billable`,
    body: { isBillable },
  });

export const updateProjectAttendance = (
  companyId: string,
  projectId: string,
  attendanceId: string,
  input: LabourAttendanceInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/attendance/${encodeURIComponent(attendanceId)}`,
    body: input,
  });

export const deleteProjectAttendance = (
  companyId: string,
  projectId: string,
  attendanceId: string,
) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/attendance/${encodeURIComponent(attendanceId)}`,
  });

export const updateProjectEquipmentHire = (
  companyId: string,
  projectId: string,
  hireId: string,
  input: EquipmentHireInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/equipment-hires/${encodeURIComponent(hireId)}`,
    body: input,
  });

export const deleteProjectEquipmentHire = (companyId: string, projectId: string, hireId: string) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/equipment-hires/${encodeURIComponent(hireId)}`,
  });

export const updateProjectMaterialMovement = (
  companyId: string,
  projectId: string,
  movementId: string,
  input: {
    movementDate?: string;
    quantityMilli?: number | null;
    ratePaise?: number | null;
    valuePaise?: number;
    supplierId?: string | null;
    paidFromLedgerId?: string | null;
    pettyCashFundId?: string | null;
    reference?: string;
    activity?: string;
    notes?: string;
    isBillable?: boolean;
  },
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/materials/movements/${encodeURIComponent(movementId)}`,
    body: input,
  });

export const deleteProjectMaterialMovement = (
  companyId: string,
  projectId: string,
  movementId: string,
) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/materials/movements/${encodeURIComponent(movementId)}`,
  });

export const deleteProjectWorkEntry = (companyId: string, projectId: string, entryId: string) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/work-entries/${encodeURIComponent(entryId)}`,
  });

export const deleteProjectMilestone = (companyId: string, projectId: string, milestoneId: string) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
  });

export const deleteProjectVariation = (companyId: string, projectId: string, variationId: string) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/variations/${encodeURIComponent(variationId)}`,
  });

export const updateProjectOverhead = (
  companyId: string,
  projectId: string,
  overheadId: string,
  input: { allocationDate?: string; description?: string; amountPaise?: number; notes?: string },
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/overheads/${encodeURIComponent(overheadId)}`,
    body: input,
  });

export const deleteProjectOverhead = (companyId: string, projectId: string, overheadId: string) =>
  call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/overheads/${encodeURIComponent(overheadId)}`,
  });

export const toggleEquipmentHireBillable = (
  companyId: string,
  projectId: string,
  hireId: string,
  isBillable: boolean,
) =>
  call<ProjectDetail>({
    method: 'PATCH',
    path: `${projectPath(companyId, projectId)}/equipment-hires/${encodeURIComponent(hireId)}/billable`,
    body: { isBillable },
  });

export const createLabourBill = (companyId: string, projectId: string, body: LabourBillRequest) =>
  call<Bill>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/labour-bills`,
    body,
  });

export const recordProjectAttendanceWithBills = (
  companyId: string,
  projectId: string,
  body: AttendanceWithBillsRequest,
) =>
  call<AttendanceWithBillsResponse>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/attendance/with-bills`,
    body,
  });

export const createProjectRateSchedule = (
  companyId: string,
  projectId: string,
  input: ProjectRateScheduleInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/rate-schedules`,
    body: input,
  });

export const updateProjectRateSchedule = (
  companyId: string,
  projectId: string,
  scheduleId: string,
  input: ProjectRateScheduleInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/rate-schedules/${encodeURIComponent(scheduleId)}`,
    body: input,
  });

export const createProjectWorkEntry = (
  companyId: string,
  projectId: string,
  input: ProjectWorkEntryInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/work-entries`,
    body: input,
  });

export const updateProjectWorkEntry = (
  companyId: string,
  projectId: string,
  entryId: string,
  input: ProjectWorkEntryInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/work-entries/${encodeURIComponent(entryId)}`,
    body: input,
  });

export const toggleProjectWorkEntryBillable = (
  companyId: string,
  projectId: string,
  entryId: string,
  isBillable: boolean,
) =>
  call<ProjectDetail>({
    method: 'PATCH',
    path: `${projectPath(companyId, projectId)}/work-entries/${encodeURIComponent(entryId)}/billable`,
    body: { isBillable },
  });

export const createAgreedRateInvoice = (
  companyId: string,
  projectId: string,
  input: AgreedRateBillingInput,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/agreed-rate-invoices`,
    body: input,
  });

export const createProjectMilestone = (
  companyId: string,
  projectId: string,
  input: ProjectMilestoneInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/milestones`,
    body: input,
  });

export const updateProjectMilestone = (
  companyId: string,
  projectId: string,
  milestoneId: string,
  input: ProjectMilestoneInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
    body: input,
  });

export const createMilestoneInvoice = (
  companyId: string,
  projectId: string,
  input: MilestoneBillingInput,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/milestone-invoices`,
    body: input,
  });

export const createProjectVariation = (
  companyId: string,
  projectId: string,
  input: ProjectVariationInput,
) =>
  call<ProjectDetail>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/variations`,
    body: input,
  });

export const createVariationInvoice = (
  companyId: string,
  projectId: string,
  input: VariationBillingInput,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/variation-invoices`,
    body: input,
  });

export const getProjectPeriodBillingPreview = (
  companyId: string,
  projectId: string,
  query: { periodFrom?: string; periodTo?: string; includePrior?: boolean } = {},
) => {
  const params = new URLSearchParams();
  if (query.periodFrom) params.set('periodFrom', query.periodFrom);
  if (query.periodTo) params.set('periodTo', query.periodTo);
  if (query.includePrior !== undefined) {
    params.set('includePrior', query.includePrior ? 'true' : 'false');
  }
  const qs = params.toString();
  return call<ProjectPeriodPreviewResponse>({
    method: 'GET',
    path: `${projectPath(companyId, projectId)}/period-billing/preview${qs ? `?${qs}` : ''}`,
  });
};

export const createProjectPeriodInvoice = (
  companyId: string,
  projectId: string,
  input: ProjectPeriodBillingInput,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${projectPath(companyId, projectId)}/period-billing/invoices`,
    body: input,
  });

export const updateProjectSite = (
  companyId: string,
  projectId: string,
  siteId: string,
  input: ProjectSiteInput,
) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/sites/${encodeURIComponent(siteId)}`,
    body: input,
  });

export const deleteProjectSite = (
  companyId: string,
  projectId: string,
  siteId: string,
  reassignToSiteId?: string | null,
) => {
  const qs = reassignToSiteId ? `?reassignToSiteId=${encodeURIComponent(reassignToSiteId)}` : '';
  return call<ProjectDetail>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/sites/${encodeURIComponent(siteId)}${qs}`,
  });
};

export const listCompanyPeople = (companyId: string) =>
  call<ProjectMember[]>({ method: 'GET', path: `${companyPath(companyId)}/people` });

export const addProjectMember = (companyId: string, projectId: string, userId: string) =>
  call<ProjectDetail>({
    method: 'PUT',
    path: `${projectPath(companyId, projectId)}/members`,
    body: { userId },
  });

export const removeProjectMember = (companyId: string, projectId: string, userId: string) =>
  call<null>({
    method: 'DELETE',
    path: `${projectPath(companyId, projectId)}/members/${encodeURIComponent(userId)}`,
  });

const partyPath = (companyId: string, partyId: string) =>
  `${companyPath(companyId)}/parties/${encodeURIComponent(partyId)}`;

export const listParties = (companyId: string, opts?: { asAt?: string }) =>
  call<Party[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/parties${opts?.asAt ? `?asAt=${encodeURIComponent(opts.asAt)}` : ''}`,
  });

export const getParty = (companyId: string, partyId: string) =>
  call<Party>({ method: 'GET', path: partyPath(companyId, partyId) });

export const getPartyHistory = (companyId: string, partyId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${partyPath(companyId, partyId)}/history` });

export const createParty = (companyId: string, input: PartyCreateInput, allowDuplicate = false) =>
  call<Party>({
    method: 'POST',
    path: `${companyPath(companyId)}/parties`,
    body: { ...input, allowDuplicate },
  });

export const deleteParty = (companyId: string, partyId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/parties/${encodeURIComponent(partyId)}`,
  });

export const updateParty = (
  companyId: string,
  partyId: string,
  input: PartyCreateInput,
  allowDuplicate = false,
) =>
  call<Party>({
    method: 'PUT',
    path: partyPath(companyId, partyId),
    body: { ...input, allowDuplicate },
  });

export const checkPartyDuplicates = (
  companyId: string,
  input: Pick<PartyInput, 'name' | 'pan' | 'gstin' | 'phone'> & { excludeId?: string },
) =>
  call<PartyDuplicate[]>({
    method: 'POST',
    path: `${companyPath(companyId)}/parties/duplicates`,
    body: input,
  });

export const getPartyLedger = (companyId: string, partyId: string) =>
  call<PartyLedger>({ method: 'GET', path: `${partyPath(companyId, partyId)}/ledger` });

export const listPartyDocuments = (companyId: string, partyId: string) =>
  call<StoredDocument[]>({ method: 'GET', path: `${partyPath(companyId, partyId)}/documents` });

export const uploadPartyDocument = (companyId: string, partyId: string, upload: DocumentUpload) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${partyPath(companyId, partyId)}/documents`,
    body: upload,
  });

export const getPartyDocumentContent = (companyId: string, partyId: string, documentId: string) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${partyPath(companyId, partyId)}/documents/${encodeURIComponent(documentId)}/content`,
  });

const billPath = (companyId: string, billId: string) =>
  `${companyPath(companyId)}/bills/${encodeURIComponent(billId)}`;

export const listBills = (companyId: string, options?: { limit?: number }) =>
  call<BillSummary[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/bills${queryString({
      limit: options?.limit !== undefined ? String(options.limit) : undefined,
    })}`,
  });

export const getBillDefaults = (companyId: string) =>
  call<{ companyStateCode: string; companyGstin?: string }>({
    method: 'GET',
    path: `${companyPath(companyId)}/bills/defaults`,
  });

export const getBill = (companyId: string, billId: string) =>
  call<Bill>({ method: 'GET', path: billPath(companyId, billId) });

export const createBill = (companyId: string, input: BillInput, allowDuplicate = false) =>
  call<Bill>({
    method: 'POST',
    path: `${companyPath(companyId)}/bills`,
    body: { ...input, allowDuplicate },
  });

export const deleteBill = (companyId: string, billId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: billPath(companyId, billId),
  });

export const updateBill = (
  companyId: string,
  billId: string,
  input: BillInput,
  allowDuplicate = false,
) =>
  call<Bill>({
    method: 'PUT',
    path: billPath(companyId, billId),
    body: { ...input, allowDuplicate },
  });

export const getBillHistory = (companyId: string, billId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${billPath(companyId, billId)}/history` });

export const listBillAttachments = (companyId: string, billId: string) =>
  call<StoredDocument[]>({ method: 'GET', path: `${billPath(companyId, billId)}/attachments` });

export const uploadBillAttachment = (companyId: string, billId: string, upload: DocumentUpload) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${billPath(companyId, billId)}/attachments`,
    body: upload,
  });

export const getBillAttachmentContent = (companyId: string, billId: string, attachmentId: string) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${billPath(companyId, billId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

export const postBill = (companyId: string, billId: string, accounts: BillPostingAccounts) =>
  call<Bill>({ method: 'POST', path: `${billPath(companyId, billId)}/post`, body: accounts });

export const releaseBillRetention = (
  companyId: string,
  billId: string,
  input: PayableRetentionReleaseInput,
) =>
  call<Bill>({
    method: 'POST',
    path: `${billPath(companyId, billId)}/retention-releases`,
    body: input,
  });

export const listPayableRetention = (companyId: string) =>
  call<PayableRetentionRow[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/payable-retention`,
  });

const paymentsPath = (companyId: string) => `${companyPath(companyId)}/payments`;

export const listPayments = (
  companyId: string,
  filter?: { partyId?: string; unadjustedAdvanceOnly?: boolean },
) => {
  const params = new URLSearchParams();
  if (filter?.partyId) params.set('partyId', filter.partyId);
  if (filter?.unadjustedAdvanceOnly) params.set('unadjustedAdvanceOnly', 'true');
  const qs = params.toString();
  return call<PaymentSummary[]>({
    method: 'GET',
    path: `${paymentsPath(companyId)}${qs ? `?${qs}` : ''}`,
  });
};

export const getPayment = (companyId: string, paymentId: string) =>
  call<Payment>({
    method: 'GET',
    path: `${paymentsPath(companyId)}/${encodeURIComponent(paymentId)}`,
  });

export const getPaymentHistory = (companyId: string, paymentId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${paymentsPath(companyId)}/${encodeURIComponent(paymentId)}/history`,
  });

/** Posted bills from the party with something still to pay, oldest due first. */
export const listOpenBills = (companyId: string, partyId: string) =>
  call<OpenBill[]>({
    method: 'GET',
    path: `${paymentsPath(companyId)}/open-bills?partyId=${encodeURIComponent(partyId)}`,
  });

export const listPayables = (companyId: string) =>
  call<PayableBill[]>({ method: 'GET', path: `${companyPath(companyId)}/payables` });

export const createPayment = (companyId: string, input: PaymentInput) =>
  call<Payment>({ method: 'POST', path: paymentsPath(companyId), body: input });

export const adjustPaymentAdvance = (
  companyId: string,
  paymentId: string,
  input: PaymentAdvanceAdjustmentInput,
) =>
  call<Payment>({
    method: 'POST',
    path: `${paymentPath(companyId, paymentId)}/adjust-advance`,
    body: input,
  });

const paymentPath = (companyId: string, paymentId: string) =>
  `${paymentsPath(companyId)}/${encodeURIComponent(paymentId)}`;

export const listPaymentAttachments = (companyId: string, paymentId: string) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${paymentPath(companyId, paymentId)}/attachments`,
  });

export const uploadPaymentAttachment = (
  companyId: string,
  paymentId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${paymentPath(companyId, paymentId)}/attachments`,
    body: upload,
  });

export const getPaymentAttachmentContent = (
  companyId: string,
  paymentId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${paymentPath(companyId, paymentId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

export const deletePayment = (companyId: string, paymentId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/payments/${encodeURIComponent(paymentId)}`,
  });

export const updatePayment = (
  companyId: string,
  paymentId: string,
  input: {
    paymentDate?: string;
    mode?: string;
    reference?: string;
    bankReference?: string;
    chequeDate?: string | null;
    paidFromLedgerId?: string;
    narration?: string;
    amountPaise?: number;
    projectId?: string | null;
    isBillable?: boolean;
  },
) =>
  call<Payment>({
    method: 'PUT',
    path: `${companyPath(companyId)}/payments/${encodeURIComponent(paymentId)}`,
    body: input,
  });

export const updateReceipt = (
  companyId: string,
  receiptId: string,
  input: {
    receiptDate?: string;
    mode?: string;
    reference?: string;
    bankReference?: string;
    chequeDate?: string | null;
    receivedIntoLedgerId?: string;
    projectId?: string | null;
    narration?: string;
    amountPaise?: number;
  },
) =>
  call<Receipt>({
    method: 'PUT',
    path: `${companyPath(companyId)}/receipts/${encodeURIComponent(receiptId)}`,
    body: input,
  });

export const deleteDebitNote = (companyId: string, billId: string, debitNoteId: string) =>
  call<{ deleted: true; id: string; billId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/bills/${encodeURIComponent(billId)}/debit-notes/${encodeURIComponent(debitNoteId)}`,
  });

export const deletePayableRetentionRelease = (
  companyId: string,
  billId: string,
  releaseId: string,
) =>
  call<{ deleted: true; id: string; billId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/bills/${encodeURIComponent(billId)}/retention-releases/${encodeURIComponent(releaseId)}`,
  });

export const deleteCreditNote = (companyId: string, invoiceId: string, creditNoteId: string) =>
  call<{ deleted: true; id: string; invoiceId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/invoices/${encodeURIComponent(invoiceId)}/credit-notes/${encodeURIComponent(creditNoteId)}`,
  });

export const deleteRetentionRelease = (companyId: string, invoiceId: string, releaseId: string) =>
  call<{ deleted: true; id: string; invoiceId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/invoices/${encodeURIComponent(invoiceId)}/retention-releases/${encodeURIComponent(releaseId)}`,
  });

export const updateEmployeeAdvance = (
  companyId: string,
  advanceId: string,
  input: {
    advanceDate?: string;
    purpose?: string;
    amountPaise?: number;
    mode?: string;
    reference?: string;
    paidFromLedgerId?: string;
    narration?: string;
  },
) =>
  call<EmployeeAdvance>({
    method: 'PUT',
    path: `${companyPath(companyId)}/employee-advances/${encodeURIComponent(advanceId)}`,
    body: input,
  });

export const deleteAdvanceSettlement = (
  companyId: string,
  advanceId: string,
  settlementId: string,
) =>
  call<{ deleted: true; id: string; advanceId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/employee-advances/${encodeURIComponent(advanceId)}/settlements/${encodeURIComponent(settlementId)}`,
  });

export const deleteAdvanceReturn = (companyId: string, advanceId: string, returnId: string) =>
  call<{ deleted: true; id: string; advanceId: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/employee-advances/${encodeURIComponent(advanceId)}/returns/${encodeURIComponent(returnId)}`,
  });

export const updateReimbursement = (
  companyId: string,
  reimbursementId: string,
  input: {
    paymentDate?: string;
    mode?: string;
    reference?: string;
    paidFromLedgerId?: string;
    narration?: string;
  },
) =>
  call<EmployeeReimbursement>({
    method: 'PUT',
    path: `${companyPath(companyId)}/reimbursements/${encodeURIComponent(reimbursementId)}`,
    body: input,
  });

export const updatePettyCashVoucher = (
  companyId: string,
  fundId: string,
  entryId: string,
  input: {
    entryDate?: string;
    amountPaise?: number;
    description?: string;
    reference?: string;
    narration?: string;
    counterpartyLedgerId?: string;
    projectId?: string | null;
    siteId?: string | null;
  },
) =>
  call<{ updated: true; id: string }>({
    method: 'PUT',
    path: `${companyPath(companyId)}/petty-cash/${encodeURIComponent(fundId)}/vouchers/${encodeURIComponent(entryId)}`,
    body: input,
  });

export const updateAccountTransfer = (
  companyId: string,
  transferId: string,
  input: AccountTransferInput,
) =>
  call<AccountTransfer>({
    method: 'PUT',
    path: `${companyPath(companyId)}/bank-transfers/${encodeURIComponent(transferId)}`,
    body: input,
  });

export const deleteEmployeeAdvance = (companyId: string, advanceId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/employee-advances/${encodeURIComponent(advanceId)}`,
  });

export const deleteReimbursement = (companyId: string, reimbursementId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/reimbursements/${encodeURIComponent(reimbursementId)}`,
  });

export const deletePettyCashVoucher = (companyId: string, fundId: string, entryId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/petty-cash/${encodeURIComponent(fundId)}/vouchers/${encodeURIComponent(entryId)}`,
  });

export const deleteAccountTransfer = (companyId: string, transferId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/bank-transfers/${encodeURIComponent(transferId)}`,
  });

export const deleteIntercompany = (id: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `/inter-company/${encodeURIComponent(id)}`,
  });

export const deleteRecurringBill = (companyId: string, recurringBillId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/recurring-bills/${encodeURIComponent(recurringBillId)}`,
  });

export const deletePartyDocument = (companyId: string, partyId: string, documentId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/parties/${encodeURIComponent(partyId)}/documents/${encodeURIComponent(documentId)}`,
  });

export const deletePaymentAttachment = (
  companyId: string,
  paymentId: string,
  attachmentId: string,
) =>
  call<{ deleted: boolean; id: string }>({
    method: 'DELETE',
    path: `${paymentPath(companyId, paymentId)}/attachments/${encodeURIComponent(attachmentId)}`,
  });

export const raiseDebitNote = (companyId: string, billId: string, input: DebitNoteInput) =>
  call<Bill>({ method: 'POST', path: `${billPath(companyId, billId)}/debit-notes`, body: input });

export const setPartyActive = (companyId: string, partyId: string, active: boolean) =>
  call<Party>({
    method: 'POST',
    path: `${partyPath(companyId, partyId)}/${active ? 'reactivate' : 'deactivate'}`,
  });

export const getCompany = (id: string) =>
  call<Company>({ method: 'GET', path: `/companies/${encodeURIComponent(id)}` });

export const createCompany = (input: CompanyInput) =>
  call<Company>({ method: 'POST', path: '/companies', body: input });

export const updateCompany = (id: string, input: CompanyInput) =>
  call<Company>({ method: 'PUT', path: `/companies/${encodeURIComponent(id)}`, body: input });

export const setCompanyActive = (id: string, active: boolean) =>
  call<Company>({
    method: 'POST',
    path: `/companies/${encodeURIComponent(id)}/${active ? 'reactivate' : 'deactivate'}`,
  });

export const requestPasswordReset = (email: string) =>
  call<{ validForMinutes: number }>({
    method: 'POST',
    path: '/auth/password-reset/request',
    body: { email },
  });

export const confirmPasswordReset = (token: string, password: string) =>
  call<null>({ method: 'POST', path: '/auth/password-reset/confirm', body: { token, password } });

/** Only meaningful in the desktop app, whose main process sends the device identity. */
export const registerDevice = () => call<DeviceInfo>({ method: 'POST', path: '/devices/register' });

/** Desktop only: inspects local encrypted store readiness and current connectivity. */
export const getSyncStatus = () => call<SyncStatus>({ method: 'GET', path: '/sync/status' });

/** Desktop only: downloads permitted companies and offline sign-in credentials now. */
export const syncNow = () => call<SyncStatus>({ method: 'POST', path: '/sync/now' });

/** Lists rejected offline sync items awaiting user resolution. */
export const listSyncIssues = () => call<SyncIssue[]>({ method: 'GET', path: '/sync/issues' });

export const redateSyncIssue = (issueId: string, newDate: string) =>
  call<{ resolved: boolean; action: 'redate'; issueId: string; voucherDate: string }>({
    method: 'POST',
    path: `/sync/issues/${encodeURIComponent(issueId)}/redate`,
    body: { newDate },
  });

export const overwriteSyncIssue = (issueId: string) =>
  call<{ resolved: boolean; action: 'overwrite'; issueId: string }>({
    method: 'POST',
    path: `/sync/issues/${encodeURIComponent(issueId)}/overwrite`,
  });

export const discardSyncIssue = (issueId: string) =>
  call<{ resolved: boolean; action: 'discard'; issueId: string }>({
    method: 'POST',
    path: `/sync/issues/${encodeURIComponent(issueId)}/discard`,
  });

export const listDevices = () => call<DeviceInfo[]>({ method: 'GET', path: '/devices' });

export const getOfflineSettings = () =>
  call<OfflineTimeLimits>({ method: 'GET', path: '/devices/settings' });

export const updateOfflineSettings = (limits: OfflineTimeLimits) =>
  call<OfflineTimeLimits>({ method: 'PUT', path: '/devices/settings', body: limits });

export const enableDevice = (id: string, numberPrefix?: string) =>
  call<DeviceInfo>({
    method: 'POST',
    path: `/devices/${encodeURIComponent(id)}/enable`,
    body: numberPrefix !== undefined ? { numberPrefix } : {},
  });

export const revokeDevice = (id: string) =>
  call<DeviceInfo>({ method: 'POST', path: `/devices/${encodeURIComponent(id)}/revoke` });

export const deregisterDevice = (id: string) =>
  call<DeviceInfo>({ method: 'POST', path: `/devices/${encodeURIComponent(id)}/deregister` });

const userPath = (id: string) => `/users/${encodeURIComponent(id)}`;

export const listUsers = () => call<ManagedUser[]>({ method: 'GET', path: '/users' });

export const getUser = (id: string) => call<ManagedUser>({ method: 'GET', path: userPath(id) });

export const inviteUser = (input: InviteUserInput) =>
  call<ManagedUser>({ method: 'POST', path: '/users/invitations', body: input });

export const resendInvitation = (id: string) =>
  call<null>({ method: 'POST', path: `${userPath(id)}/resend-invitation` });

export const setMembership = (id: string, companyId: string, role: CompanyRole) =>
  call<ManagedUser>({
    method: 'PUT',
    path: `${userPath(id)}/memberships`,
    body: {
      companyId,
      role,
    },
  });

export const removeMembership = (id: string, companyId: string) =>
  call<null>({
    method: 'DELETE',
    path: `${userPath(id)}/memberships/${encodeURIComponent(companyId)}`,
  });

export const setUserActive = (id: string, active: boolean) =>
  call<ManagedUser>({
    method: 'POST',
    path: `${userPath(id)}/${active ? 'reactivate' : 'deactivate'}`,
  });

export const getInvitation = (token: string) =>
  call<InvitationInfo>({ method: 'GET', path: `/auth/invitations/${encodeURIComponent(token)}` });

export const acceptInvitation = (token: string, password: string) =>
  call<null>({ method: 'POST', path: '/auth/invitations/accept', body: { token, password } });

const recurringPath = (companyId: string) => `${companyPath(companyId)}/recurring-bills`;

export const listRecurringBills = (companyId: string) =>
  call<RecurringBill[]>({ method: 'GET', path: recurringPath(companyId) });

export const getRecurringBill = (companyId: string, recurringBillId: string) =>
  call<RecurringBillDetail>({
    method: 'GET',
    path: `${recurringPath(companyId)}/${encodeURIComponent(recurringBillId)}`,
  });

export const createRecurringBill = (companyId: string, input: RecurringBillInput) =>
  call<RecurringBill>({ method: 'POST', path: recurringPath(companyId), body: input });

export const updateRecurringBill = (
  companyId: string,
  recurringBillId: string,
  input: RecurringBillInput,
) =>
  call<RecurringBill>({
    method: 'PUT',
    path: `${recurringPath(companyId)}/${encodeURIComponent(recurringBillId)}`,
    body: input,
  });

/** Due and upcoming recurring bills as of a date. */
export const listRecurringReminders = (companyId: string, asOf: string) =>
  call<RecurringBillReminder[]>({
    method: 'GET',
    path: `${recurringPath(companyId)}/reminders?asOf=${encodeURIComponent(asOf)}`,
  });

/** Generates the draft bills that have fallen due by `asOf`. */
export const runRecurringBills = (companyId: string, asOf: string) =>
  call<RecurringRunResult>({
    method: 'POST',
    path: `${recurringPath(companyId)}/run`,
    body: { asOf },
  });

/** Creates the draft bill for a template's next bill date. */
export const generateRecurringBill = (companyId: string, recurringBillId: string) =>
  call<GeneratedRecurringBill>({
    method: 'POST',
    path: `${recurringPath(companyId)}/${encodeURIComponent(recurringBillId)}/bills`,
  });

export const skipRecurringBill = (companyId: string, recurringBillId: string) =>
  call<RecurringBill>({
    method: 'POST',
    path: `${recurringPath(companyId)}/${encodeURIComponent(recurringBillId)}/skip`,
  });

const invoicesPath = (companyId: string) => `${companyPath(companyId)}/invoices`;
const invoicePath = (companyId: string, invoiceId: string) =>
  `${invoicesPath(companyId)}/${encodeURIComponent(invoiceId)}`;

export const listInvoices = (companyId: string, options?: { limit?: number }) =>
  call<InvoiceSummary[]>({
    method: 'GET',
    path: `${invoicesPath(companyId)}${queryString({
      limit: options?.limit !== undefined ? String(options.limit) : undefined,
    })}`,
  });

export const getInvoice = (companyId: string, invoiceId: string) =>
  call<Invoice>({ method: 'GET', path: invoicePath(companyId, invoiceId) });

export const createInvoice = (companyId: string, input: InvoiceInput) =>
  call<Invoice>({ method: 'POST', path: invoicesPath(companyId), body: input });

export const updateInvoice = (companyId: string, invoiceId: string, input: InvoiceInput) =>
  call<Invoice>({ method: 'PUT', path: invoicePath(companyId, invoiceId), body: input });

export const deleteInvoice = (companyId: string, invoiceId: string) =>
  call<null>({ method: 'DELETE', path: invoicePath(companyId, invoiceId) });

export const requestPeriodBillUnlock = (companyId: string, invoiceId: string, reason: string) =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/period-lock/request-unlock`,
    body: { reason },
  });

export const approvePeriodBillUnlock = (companyId: string, invoiceId: string, note = '') =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/period-lock/approve-unlock`,
    body: note.trim() ? { note: note.trim() } : {},
  });

export const rejectPeriodBillUnlock = (companyId: string, invoiceId: string, note = '') =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/period-lock/reject-unlock`,
    body: note.trim() ? { note: note.trim() } : {},
  });

export const relockPeriodBill = (companyId: string, invoiceId: string, note = '') =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/period-lock/lock`,
    body: note.trim() ? { note: note.trim() } : {},
  });

export const getInvoiceHistory = (companyId: string, invoiceId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${invoicePath(companyId, invoiceId)}/history` });

export const postInvoice = (
  companyId: string,
  invoiceId: string,
  accounts: InvoicePostingAccounts,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/post`,
    body: accounts,
  });

export interface ShareInvoiceEmailInput {
  to: string;
  subject?: string;
  message?: string;
  layout?: 'standard' | 'client_bill';
  includeDeferred?: boolean;
  includePayments?: boolean;
  includeUnbilledAttendance?: boolean;
  includeLabourBreakdown?: boolean;
}

export const shareInvoiceByEmail = (
  companyId: string,
  invoiceId: string,
  input: ShareInvoiceEmailInput,
) =>
  call<{ ok: boolean; to: string; subject: string }>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/share-email`,
    body: input,
  });

export const raiseCreditNote = (companyId: string, invoiceId: string, input: CreditNoteInput) =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/credit-notes`,
    body: input,
  });

export const releaseInvoiceRetention = (
  companyId: string,
  invoiceId: string,
  input: RetentionReleaseInput,
) =>
  call<Invoice>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/retention-releases`,
    body: input,
  });

const retentionReleasePath = (companyId: string, releaseId: string) =>
  `${companyPath(companyId)}/retention-releases/${encodeURIComponent(releaseId)}`;

export const getRetentionRelease = (companyId: string, releaseId: string) =>
  call<RetentionReleaseDetail>({
    method: 'GET',
    path: retentionReleasePath(companyId, releaseId),
  });

export const getRetentionReleaseHistory = (companyId: string, releaseId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${retentionReleasePath(companyId, releaseId)}/history`,
  });

export const listInvoiceAttachments = (companyId: string, invoiceId: string) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${invoicePath(companyId, invoiceId)}/attachments`,
  });

export const uploadInvoiceAttachment = (
  companyId: string,
  invoiceId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${invoicePath(companyId, invoiceId)}/attachments`,
    body: upload,
  });

export const getInvoiceAttachmentContent = (
  companyId: string,
  invoiceId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${invoicePath(companyId, invoiceId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

/** The company's GST state and GSTIN, so the invoice form can tell CGST and SGST from IGST. */
export const getInvoiceDefaults = (companyId: string) =>
  call<{ companyStateCode: string; companyGstin?: string }>({
    method: 'GET',
    path: `${invoicesPath(companyId)}/defaults`,
  });

const receiptsPath = (companyId: string) => `${companyPath(companyId)}/receipts`;
const receiptPath = (companyId: string, receiptId: string) =>
  `${receiptsPath(companyId)}/${encodeURIComponent(receiptId)}`;

export const listReceipts = (
  companyId: string,
  options?: { partyId?: string; unallocatedOnly?: boolean },
) => {
  const params = new URLSearchParams();
  if (options?.partyId) params.set('partyId', options.partyId);
  if (options?.unallocatedOnly) params.set('unallocatedOnly', 'true');
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  return call<ReceiptSummary[]>({ method: 'GET', path: `${receiptsPath(companyId)}${suffix}` });
};

export const getReceipt = (companyId: string, receiptId: string) =>
  call<Receipt>({ method: 'GET', path: receiptPath(companyId, receiptId) });

export const getReceiptHistory = (companyId: string, receiptId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${receiptPath(companyId, receiptId)}/history` });

/** Posted invoices for the customer with something still receivable, oldest due first. */
export const listOpenInvoices = (companyId: string, partyId: string) =>
  call<OpenInvoice[]>({
    method: 'GET',
    path: `${receiptsPath(companyId)}/open-invoices?partyId=${encodeURIComponent(partyId)}`,
  });

export const createReceipt = (companyId: string, input: ReceiptInput) =>
  call<Receipt>({ method: 'POST', path: receiptsPath(companyId), body: input });

export const listReceiptAttachments = (companyId: string, receiptId: string) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${receiptPath(companyId, receiptId)}/attachments`,
  });

export const uploadReceiptAttachment = (
  companyId: string,
  receiptId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${receiptPath(companyId, receiptId)}/attachments`,
    body: upload,
  });

export const getReceiptAttachmentContent = (
  companyId: string,
  receiptId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${receiptPath(companyId, receiptId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

export const deleteReceipt = (companyId: string, receiptId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: `${companyPath(companyId)}/receipts/${encodeURIComponent(receiptId)}`,
  });

export const deleteReceiptAttachment = (
  companyId: string,
  receiptId: string,
  attachmentId: string,
) =>
  call<{ deleted: boolean; id: string }>({
    method: 'DELETE',
    path: `${receiptPath(companyId, receiptId)}/attachments/${encodeURIComponent(attachmentId)}`,
  });

export const allocateReceipt = (
  companyId: string,
  receiptId: string,
  allocations: ReceiptAllocationInput[],
) =>
  call<Receipt>({
    method: 'POST',
    path: `${receiptPath(companyId, receiptId)}/allocations`,
    body: { allocations },
  });

const nettingsPath = (companyId: string) => `${companyPath(companyId)}/netting`;
const nettingPath = (companyId: string, nettingId: string) =>
  `${nettingsPath(companyId)}/${encodeURIComponent(nettingId)}`;

export const listNettings = (companyId: string, partyId?: string) => {
  const suffix = partyId ? `?partyId=${encodeURIComponent(partyId)}` : '';
  return call<NettingSummary[]>({ method: 'GET', path: `${nettingsPath(companyId)}${suffix}` });
};

export const listNettingOpenItems = (companyId: string, partyId: string) =>
  call<NettingOpenItems>({
    method: 'GET',
    path: `${nettingsPath(companyId)}/open-items?partyId=${encodeURIComponent(partyId)}`,
  });

export const getNetting = (companyId: string, nettingId: string) =>
  call<Netting>({ method: 'GET', path: nettingPath(companyId, nettingId) });

export const createNetting = (companyId: string, input: NettingInput) =>
  call<Netting>({ method: 'POST', path: nettingsPath(companyId), body: input });

export const deleteNetting = (companyId: string, nettingId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: nettingPath(companyId, nettingId),
  });

export const updateNetting = (companyId: string, nettingId: string, input: NettingInput) =>
  call<Netting>({ method: 'PUT', path: nettingPath(companyId, nettingId), body: input });

export const getNettingHistory = (companyId: string, nettingId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${nettingPath(companyId, nettingId)}/history` });

export const postNetting = (companyId: string, nettingId: string) =>
  call<Netting>({ method: 'POST', path: `${nettingPath(companyId, nettingId)}/post` });

const expenseCategoriesPath = (companyId: string) => `${companyPath(companyId)}/expense-categories`;
const expenseCategoryPath = (companyId: string, categoryId: string) =>
  `${expenseCategoriesPath(companyId)}/${encodeURIComponent(categoryId)}`;
const expensesPath = (companyId: string) => `${companyPath(companyId)}/expenses`;
const expensePath = (companyId: string, expenseId: string) =>
  `${expensesPath(companyId)}/${encodeURIComponent(expenseId)}`;

export const listExpenseCategories = (companyId: string) =>
  call<ExpenseCategory[]>({ method: 'GET', path: expenseCategoriesPath(companyId) });

export const createExpenseCategory = (companyId: string, input: ExpenseCategoryInput) =>
  call<ExpenseCategory>({
    method: 'POST',
    path: expenseCategoriesPath(companyId),
    body: input,
  });

export const updateExpenseCategory = (
  companyId: string,
  categoryId: string,
  input: ExpenseCategoryUpdateInput,
) =>
  call<ExpenseCategory>({
    method: 'PUT',
    path: expenseCategoryPath(companyId, categoryId),
    body: input,
  });

export const getExpenseCategoryHistory = (companyId: string, categoryId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${expenseCategoryPath(companyId, categoryId)}/history`,
  });

const expensePoliciesPath = (companyId: string) => `${companyPath(companyId)}/expense-policies`;
const expensePolicyPath = (companyId: string, policyId: string) =>
  `${expensePoliciesPath(companyId)}/${encodeURIComponent(policyId)}`;

export const listExpensePolicies = (companyId: string) =>
  call<ExpensePolicyRule[]>({ method: 'GET', path: expensePoliciesPath(companyId) });

export const createExpensePolicy = (companyId: string, input: ExpensePolicyInput) =>
  call<ExpensePolicyRule>({
    method: 'POST',
    path: expensePoliciesPath(companyId),
    body: input,
  });

export const updateExpensePolicy = (
  companyId: string,
  policyId: string,
  input: ExpensePolicyUpdateInput,
) =>
  call<ExpensePolicyRule>({
    method: 'PUT',
    path: expensePolicyPath(companyId, policyId),
    body: input,
  });

export const getExpensePolicyHistory = (companyId: string, policyId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${expensePolicyPath(companyId, policyId)}/history`,
  });

export const listOfficeExpenses = (
  companyId: string,
  options?: { categoryId?: string | null; status?: OfficeExpenseStatus | null; limit?: number },
) =>
  call<OfficeExpenseSummary[]>({
    method: 'GET',
    path: `${expensesPath(companyId)}${queryString({
      categoryId: options?.categoryId,
      status: options?.status,
      limit: options?.limit !== undefined ? String(options.limit) : undefined,
    })}`,
  });

export const getExpenseDefaults = (companyId: string) =>
  call<{ companyStateCode: string; companyGstin?: string }>({
    method: 'GET',
    path: `${expensesPath(companyId)}/defaults`,
  });

export const getOfficeExpense = (companyId: string, expenseId: string) =>
  call<OfficeExpense>({ method: 'GET', path: expensePath(companyId, expenseId) });

export const createOfficeExpense = (companyId: string, input: OfficeExpenseInput) =>
  call<OfficeExpense>({ method: 'POST', path: expensesPath(companyId), body: input });

export const deleteOfficeExpense = (companyId: string, expenseId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: expensePath(companyId, expenseId),
  });

export const updateOfficeExpense = (
  companyId: string,
  expenseId: string,
  input: OfficeExpenseInput,
) => call<OfficeExpense>({ method: 'PUT', path: expensePath(companyId, expenseId), body: input });

export const getOfficeExpenseHistory = (companyId: string, expenseId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${expensePath(companyId, expenseId)}/history` });

export const postOfficeExpense = (
  companyId: string,
  expenseId: string,
  accounts: OfficeExpensePostingAccounts,
) =>
  call<OfficeExpense>({
    method: 'POST',
    path: `${expensePath(companyId, expenseId)}/post`,
    body: accounts,
  });

export const listOfficeExpenseAttachments = (companyId: string, expenseId: string) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${expensePath(companyId, expenseId)}/attachments`,
  });

export const uploadOfficeExpenseAttachment = (
  companyId: string,
  expenseId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${expensePath(companyId, expenseId)}/attachments`,
    body: upload,
  });

export const getOfficeExpenseAttachmentContent = (
  companyId: string,
  expenseId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${expensePath(companyId, expenseId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

const tadaGradesPath = (companyId: string) => `${companyPath(companyId)}/tada-grades`;
const tadaGradePath = (companyId: string, gradeId: string) =>
  `${tadaGradesPath(companyId)}/${encodeURIComponent(gradeId)}`;

export const listEmployeeGrades = (companyId: string) =>
  call<EmployeeGrade[]>({ method: 'GET', path: tadaGradesPath(companyId) });

export const createEmployeeGrade = (companyId: string, input: EmployeeGradeInput) =>
  call<EmployeeGrade>({ method: 'POST', path: tadaGradesPath(companyId), body: input });

export const updateEmployeeGrade = (
  companyId: string,
  gradeId: string,
  input: EmployeeGradeUpdateInput,
) =>
  call<EmployeeGrade>({
    method: 'PUT',
    path: tadaGradePath(companyId, gradeId),
    body: input,
  });

export const getEmployeeGradeHistory = (companyId: string, gradeId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${tadaGradePath(companyId, gradeId)}/history` });

const claimsPath = (companyId: string) => `${companyPath(companyId)}/claims`;
const claimPath = (companyId: string, claimId: string) =>
  `${claimsPath(companyId)}/${encodeURIComponent(claimId)}`;

export const listExpenseClaims = (
  companyId: string,
  options?: { employeeId?: string | null; status?: ClaimStatus | null; limit?: number },
) =>
  call<ExpenseClaimSummary[]>({
    method: 'GET',
    path: `${claimsPath(companyId)}${queryString({
      employeeId: options?.employeeId,
      status: options?.status,
      limit: options?.limit !== undefined ? String(options.limit) : undefined,
    })}`,
  });

export const getExpenseClaim = (companyId: string, claimId: string) =>
  call<ExpenseClaim>({ method: 'GET', path: claimPath(companyId, claimId) });

export const createExpenseClaim = (companyId: string, input: ExpenseClaimInput) =>
  call<ExpenseClaim>({ method: 'POST', path: claimsPath(companyId), body: input });

export const deleteExpenseClaim = (companyId: string, claimId: string) =>
  call<{ deleted: true; id: string }>({
    method: 'DELETE',
    path: claimPath(companyId, claimId),
  });

export const updateExpenseClaim = (companyId: string, claimId: string, input: ExpenseClaimInput) =>
  call<ExpenseClaim>({ method: 'PUT', path: claimPath(companyId, claimId), body: input });

export const getExpenseClaimHistory = (companyId: string, claimId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${claimPath(companyId, claimId)}/history` });

export const postExpenseClaim = (
  companyId: string,
  claimId: string,
  accounts: { paidFromLedgerId: string; defaultExpenseLedgerId?: string | null },
) =>
  call<ExpenseClaim>({
    method: 'POST',
    path: `${claimPath(companyId, claimId)}/post`,
    body: accounts,
  });

export const settleClaimWithAdvance = (
  companyId: string,
  claimId: string,
  body: {
    advanceId: string;
    defaultExpenseLedgerId?: string | null;
    payableLedgerId?: string | null;
  },
) =>
  call<ExpenseClaim>({
    method: 'POST',
    path: `${claimPath(companyId, claimId)}/settle-advance`,
    body,
  });

export const settleExpenseClaim = (
  companyId: string,
  claimId: string,
  settlement: ExpenseClaimSettlementInput,
) =>
  call<ExpenseClaim>({
    method: 'POST',
    path: `${claimPath(companyId, claimId)}/settle`,
    body: settlement,
  });

export const listExpenseClaimAttachments = (companyId: string, claimId: string) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${claimPath(companyId, claimId)}/attachments`,
  });

export const uploadExpenseClaimAttachment = (
  companyId: string,
  claimId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${claimPath(companyId, claimId)}/attachments`,
    body: upload,
  });

export const uploadClaimLineReceipt = (
  companyId: string,
  claimId: string,
  lineNo: number,
  upload: DocumentUpload,
) =>
  call<{ claim: ExpenseClaim; attachment: StoredDocument }>({
    method: 'POST',
    path: `${claimPath(companyId, claimId)}/lines/${lineNo}/receipt`,
    body: upload,
  });

export const getExpenseClaimAttachmentContent = (
  companyId: string,
  claimId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${claimPath(companyId, claimId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

const employeeAdvancesPath = (companyId: string) => `${companyPath(companyId)}/employee-advances`;
const employeeAdvancePath = (companyId: string, advanceId: string) =>
  `${employeeAdvancesPath(companyId)}/${encodeURIComponent(advanceId)}`;

export const listEmployeeAdvances = (
  companyId: string,
  options?: { employeeId?: string | null; status?: AdvanceStatus | null },
) =>
  call<EmployeeAdvanceSummary[]>({
    method: 'GET',
    path: `${employeeAdvancesPath(companyId)}${queryString({
      employeeId: options?.employeeId,
      status: options?.status,
    })}`,
  });

export const getEmployeeAdvance = (companyId: string, advanceId: string) =>
  call<EmployeeAdvance>({ method: 'GET', path: employeeAdvancePath(companyId, advanceId) });

export const createEmployeeAdvance = (companyId: string, input: EmployeeAdvanceInput) =>
  call<EmployeeAdvance>({ method: 'POST', path: employeeAdvancesPath(companyId), body: input });

export const recordEmployeeAdvanceReturn = (
  companyId: string,
  advanceId: string,
  input: AdvanceReturnInput,
) =>
  call<EmployeeAdvance>({
    method: 'POST',
    path: `${employeeAdvancePath(companyId, advanceId)}/return`,
    body: input,
  });

export const getEmployeeAdvanceHistory = (companyId: string, advanceId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${employeeAdvancePath(companyId, advanceId)}/history`,
  });

const reimbursementsPath = (companyId: string) => `${companyPath(companyId)}/reimbursements`;
const reimbursementPath = (companyId: string, reimbursementId: string) =>
  `${reimbursementsPath(companyId)}/${encodeURIComponent(reimbursementId)}`;

export const listEmployeeReimbursements = (
  companyId: string,
  options?: { employeeId?: string | null },
) =>
  call<EmployeeReimbursementSummary[]>({
    method: 'GET',
    path: `${reimbursementsPath(companyId)}${queryString({
      employeeId: options?.employeeId,
    })}`,
  });

export const listPayableClaims = (companyId: string, options?: { employeeId?: string | null }) =>
  call<PayableClaim[]>({
    method: 'GET',
    path: `${reimbursementsPath(companyId)}/payable-claims${queryString({
      employeeId: options?.employeeId,
    })}`,
  });

export const getEmployeeReimbursement = (companyId: string, reimbursementId: string) =>
  call<EmployeeReimbursement>({
    method: 'GET',
    path: reimbursementPath(companyId, reimbursementId),
  });

export const createEmployeeReimbursement = (companyId: string, input: EmployeeReimbursementInput) =>
  call<EmployeeReimbursement>({
    method: 'POST',
    path: reimbursementsPath(companyId),
    body: input,
  });

export const getEmployeeReimbursementHistory = (companyId: string, reimbursementId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${reimbursementPath(companyId, reimbursementId)}/history`,
  });

const pettyCashFundsPath = (companyId: string) => `${companyPath(companyId)}/petty-cash`;
const pettyCashFundPath = (companyId: string, fundId: string) =>
  `${pettyCashFundsPath(companyId)}/${encodeURIComponent(fundId)}`;

export const listPettyCashFunds = (
  companyId: string,
  options?: { custodianId?: string | null; activeOnly?: boolean },
) =>
  call<PettyCashFundSummary[]>({
    method: 'GET',
    path: `${pettyCashFundsPath(companyId)}${queryString({
      custodianId: options?.custodianId,
      activeOnly: options?.activeOnly ? 'true' : undefined,
    })}`,
  });

export const getPettyCashFund = (companyId: string, fundId: string) =>
  call<PettyCashFund>({ method: 'GET', path: pettyCashFundPath(companyId, fundId) });

export const createPettyCashFund = (companyId: string, input: PettyCashFundInput) =>
  call<PettyCashFund>({ method: 'POST', path: pettyCashFundsPath(companyId), body: input });

export const updatePettyCashFund = (
  companyId: string,
  fundId: string,
  input: PettyCashFundUpdateInput,
) =>
  call<PettyCashFund>({
    method: 'PUT',
    path: pettyCashFundPath(companyId, fundId),
    body: input,
  });

export const deletePettyCashFund = (
  companyId: string,
  fundId: string,
  options?: { deleteAccount?: boolean },
) =>
  call<{ deleted: true; id: string; accountDeleted?: boolean; ledgerDeleted?: boolean }>({
    method: 'DELETE',
    path: `${pettyCashFundPath(companyId, fundId)}${
      options?.deleteAccount ? '?deleteAccount=true' : ''
    }`,
  });

export const getPettyCashFundHistory = (companyId: string, fundId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${pettyCashFundPath(companyId, fundId)}/history`,
  });

export const recordPettyCashReplenishment = (
  companyId: string,
  fundId: string,
  input: PettyCashReplenishmentInput,
) =>
  call<PettyCashFund>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/replenishments`,
    body: input,
  });

export const recordPettyCashVoucher = (
  companyId: string,
  fundId: string,
  input: PettyCashVoucherInput,
) =>
  call<{ fund: PettyCashFund; entry: PettyCashEntry }>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/vouchers`,
    body: input,
  });

export const recordPettyCashReconciliation = (
  companyId: string,
  fundId: string,
  input: PettyCashReconciliationInput,
) =>
  call<PettyCashFund>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/reconciliations`,
    body: input,
  });

export const recordPettyCashReturn = (
  companyId: string,
  fundId: string,
  input: PettyCashReturnInput,
) =>
  call<PettyCashFund>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/returns`,
    body: input,
  });

export const recordPettyCashHandover = (
  companyId: string,
  fundId: string,
  input: PettyCashHandoverInput,
) =>
  call<{ sourceFund: PettyCashFund; targetFund: PettyCashFund }>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/handovers`,
    body: input,
  });

export const listPettyCashFundAttachments = (companyId: string, fundId: string) =>
  call<Record<string, StoredDocument[]>>({
    method: 'GET',
    path: `${pettyCashFundPath(companyId, fundId)}/attachments`,
  });

export const listPettyCashVoucherAttachments = (
  companyId: string,
  fundId: string,
  entryId: string,
) =>
  call<StoredDocument[]>({
    method: 'GET',
    path: `${pettyCashFundPath(companyId, fundId)}/vouchers/${encodeURIComponent(entryId)}/attachments`,
  });

export const uploadPettyCashVoucherAttachment = (
  companyId: string,
  fundId: string,
  entryId: string,
  upload: DocumentUpload,
) =>
  call<StoredDocument>({
    method: 'POST',
    path: `${pettyCashFundPath(companyId, fundId)}/vouchers/${encodeURIComponent(entryId)}/attachments`,
    body: upload,
  });

export const getPettyCashVoucherAttachmentContent = (
  companyId: string,
  fundId: string,
  entryId: string,
  attachmentId: string,
) =>
  call<DocumentContent>({
    method: 'GET',
    path: `${pettyCashFundPath(companyId, fundId)}/vouchers/${encodeURIComponent(entryId)}/attachments/${encodeURIComponent(attachmentId)}/content`,
  });

const billableCostsPath = (companyId: string) => `${companyPath(companyId)}/billable-costs`;

export const listBillableCosts = (companyId: string, filter?: BillableCostFilter) =>
  call<BillableCostsResponse>({
    method: 'GET',
    path: `${billableCostsPath(companyId)}${queryString({
      view: filter?.view,
      clientId: filter?.clientId,
      projectId: filter?.projectId,
      sourceType: filter?.sourceType,
      readyOnly: filter?.readyOnly ? 'true' : undefined,
    })}`,
  });

export const classifyBillableCost = (
  companyId: string,
  sourceType: BillableCostSourceType,
  sourceId: string,
  input: ClassifyBillableCostInput,
) =>
  call<{ item: BillableCostItem }>({
    method: 'PATCH',
    path: `${billableCostsPath(companyId)}/${encodeURIComponent(sourceType)}/${encodeURIComponent(sourceId)}`,
    body: input,
  });

export const createExactCostInvoice = (companyId: string, input: ExactCostBillingInput) =>
  call<Invoice>({
    method: 'POST',
    path: `${billableCostsPath(companyId)}/exact-cost-invoice`,
    body: input,
  });

export const createCostPlusInvoice = (companyId: string, input: CostPlusBillingInput) =>
  call<Invoice>({
    method: 'POST',
    path: `${billableCostsPath(companyId)}/cost-plus-invoice`,
    body: input,
  });

const bankAccountsPath = (companyId: string) => `${companyPath(companyId)}/bank-accounts`;

export const listBankAccounts = (
  companyId: string,
  filter?: { activeOnly?: boolean; accountType?: BankAccountType },
) =>
  call<BankAccountListResponse>({
    method: 'GET',
    path: `${bankAccountsPath(companyId)}${queryString({
      activeOnly: filter?.activeOnly ? 'true' : undefined,
      accountType: filter?.accountType,
    })}`,
  });

export const createBankAccount = (companyId: string, input: BankAccountInput) =>
  call<BankAccount>({
    method: 'POST',
    path: bankAccountsPath(companyId),
    body: input,
  });

export const getBankAccountHistory = (
  companyId: string,
  accountId: string,
  range?: { from?: string | null; to?: string | null },
) =>
  call<BankAccountHistory>({
    method: 'GET',
    path: `${bankAccountsPath(companyId)}/${encodeURIComponent(accountId)}${queryString({
      from: range?.from,
      to: range?.to,
    })}`,
  });

export const deleteBankAccount = (
  companyId: string,
  accountId: string,
  options?: { deleteLedger?: boolean },
) =>
  call<{ deleted: true; id: string; ledgerDeleted?: boolean }>({
    method: 'DELETE',
    path: `${bankAccountsPath(companyId)}/${encodeURIComponent(accountId)}${
      options?.deleteLedger ? '?deleteLedger=true' : ''
    }`,
  });

export const updateBankAccount = (
  companyId: string,
  accountId: string,
  input: BankAccountUpdateInput,
) =>
  call<BankAccount>({
    method: 'PUT',
    path: `${bankAccountsPath(companyId)}/${encodeURIComponent(accountId)}`,
    body: input,
  });

export const getBankAccountAudit = (companyId: string, accountId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${bankAccountsPath(companyId)}/${encodeURIComponent(accountId)}/audit`,
  });

const bankTransfersPath = (companyId: string) => `${companyPath(companyId)}/bank-transfers`;

export const listAccountTransfers = (companyId: string) =>
  call<AccountTransfer[]>({
    method: 'GET',
    path: bankTransfersPath(companyId),
  });

export const createAccountTransfer = (companyId: string, input: AccountTransferInput) =>
  call<AccountTransfer>({
    method: 'POST',
    path: bankTransfersPath(companyId),
    body: input,
  });

const bankingChequesPath = (companyId: string) => `${companyPath(companyId)}/banking/cheques`;

export const checkDuplicateCheque = (
  companyId: string,
  params: {
    ledgerId: string;
    chequeNumber: string;
    direction: ChequeDirection;
    excludeId?: string;
  },
) =>
  call<ChequeCheckResponse>({
    method: 'GET',
    path: `${bankingChequesPath(companyId)}/check${queryString({
      ledgerId: params.ledgerId,
      chequeNumber: params.chequeNumber,
      direction: params.direction,
      excludeId: params.excludeId,
    })}`,
  });

export const listChequeRegister = (companyId: string, filter?: ChequeRegisterFilter) =>
  call<ChequeRegisterResponse>({
    method: 'GET',
    path: `${bankingChequesPath(companyId)}${queryString({
      direction: filter?.direction && filter.direction !== 'all' ? filter.direction : undefined,
      accountId: filter?.accountId ?? undefined,
      ledgerId: filter?.ledgerId ?? undefined,
      fromDate: filter?.fromDate ?? undefined,
      toDate: filter?.toDate ?? undefined,
      search: filter?.search ?? undefined,
      duplicatesOnly: filter?.duplicatesOnly ? 'true' : undefined,
    })}`,
  });

const reconciliationPath = (companyId: string, accountId: string) =>
  `${bankAccountsPath(companyId)}/${encodeURIComponent(accountId)}/reconciliation`;

export const getBankReconciliation = (
  companyId: string,
  accountId: string,
  options?: { importId?: string; status?: BankStatementLineStatus },
) =>
  call<BankReconciliationView>({
    method: 'GET',
    path: `${reconciliationPath(companyId, accountId)}${queryString({
      importId: options?.importId,
      status: options?.status,
    })}`,
  });

export const importBankStatement = (
  companyId: string,
  accountId: string,
  input: ImportBankStatementRequest,
) =>
  call<BankReconciliationView>({
    method: 'POST',
    path: `${reconciliationPath(companyId, accountId)}/import`,
    body: input,
  });

export const matchBankStatementLine = (
  companyId: string,
  accountId: string,
  lineId: string,
  input: MatchStatementLineRequest,
) =>
  call<BankReconciliationView>({
    method: 'POST',
    path: `${reconciliationPath(companyId, accountId)}/lines/${encodeURIComponent(lineId)}/match`,
    body: input,
  });

export const unmatchBankStatementLine = (companyId: string, accountId: string, lineId: string) =>
  call<BankReconciliationView>({
    method: 'POST',
    path: `${reconciliationPath(companyId, accountId)}/lines/${encodeURIComponent(lineId)}/unmatch`,
  });

export const adjustBankStatementLine = (
  companyId: string,
  accountId: string,
  lineId: string,
  input: AdjustStatementLineRequest,
) =>
  call<BankReconciliationView>({
    method: 'POST',
    path: `${reconciliationPath(companyId, accountId)}/lines/${encodeURIComponent(lineId)}/adjust`,
    body: input,
  });

export const getCompanyCashPosition = (companyId: string, query?: { asAt?: string | null }) =>
  call<CompanyCashPosition>({
    method: 'GET',
    path: `${companyPath(companyId)}/cash-position${queryString({ asAt: query?.asAt })}`,
  });

export const getConsolidatedCashPosition = (query?: {
  asAt?: string | null;
  companyIds?: readonly string[] | null;
  includeInactive?: boolean;
}) => {
  const params = new URLSearchParams();
  if (query?.asAt) params.set('asAt', query.asAt);
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  if (query?.includeInactive) params.set('includeInactive', 'true');
  const qs = params.toString();
  return call<ConsolidatedCashPosition>({
    method: 'GET',
    path: `/cash-position${qs ? `?${qs}` : ''}`,
  });
};

const taxCodesPath = (companyId: string) => `${companyPath(companyId)}/tax-codes`;

export const listTaxCodes = (
  companyId: string,
  options?: { asOf?: string; activeOnly?: boolean },
) =>
  call<TaxCode[]>({
    method: 'GET',
    path: `${taxCodesPath(companyId)}${queryString({
      asOf: options?.asOf,
      activeOnly: options?.activeOnly !== undefined ? String(options.activeOnly) : undefined,
    })}`,
  });

export const getTaxCode = (companyId: string, taxCodeId: string, asOf?: string) =>
  call<TaxCode>({
    method: 'GET',
    path: `${taxCodesPath(companyId)}/${encodeURIComponent(taxCodeId)}${queryString({ asOf })}`,
  });

export const getTaxCodeHistory = (companyId: string, taxCodeId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${taxCodesPath(companyId)}/${encodeURIComponent(taxCodeId)}/history`,
  });

export const createTaxCode = (companyId: string, input: CreateTaxCodeInput) =>
  call<TaxCode>({
    method: 'POST',
    path: taxCodesPath(companyId),
    body: input,
  });

export const updateTaxCode = (companyId: string, taxCodeId: string, input: UpdateTaxCodeInput) =>
  call<TaxCode>({
    method: 'PUT',
    path: `${taxCodesPath(companyId)}/${encodeURIComponent(taxCodeId)}`,
    body: input,
  });

export const addTaxCodeRate = (companyId: string, taxCodeId: string, input: AddTaxCodeRateInput) =>
  call<TaxCode>({
    method: 'POST',
    path: `${taxCodesPath(companyId)}/${encodeURIComponent(taxCodeId)}/rates`,
    body: input,
  });

const tdsSectionsPath = (companyId: string) => `${companyPath(companyId)}/tds-sections`;

export interface TdsThresholdCheckResult extends TdsThresholdEvaluation {
  fyLabel: string;
  fyStartDate: IsoDate;
  fyEndDate: IsoDate;
}

export const listTdsSections = (companyId: string, activeOnly?: boolean) =>
  call<TdsSectionConfig[]>({
    method: 'GET',
    path: `${tdsSectionsPath(companyId)}${queryString({
      activeOnly: activeOnly !== undefined ? String(activeOnly) : undefined,
    })}`,
  });

export const createTdsSection = (companyId: string, input: TdsSectionConfigInput) =>
  call<TdsSectionConfig>({
    method: 'POST',
    path: tdsSectionsPath(companyId),
    body: input,
  });

export const updateTdsSection = (
  companyId: string,
  sectionId: string,
  input: Partial<TdsSectionConfigInput>,
) =>
  call<TdsSectionConfig>({
    method: 'PUT',
    path: `${tdsSectionsPath(companyId)}/${encodeURIComponent(sectionId)}`,
    body: input,
  });

export const seedDefaultTdsSections = (companyId: string) =>
  call<{ seededCount: number; sections: TdsSectionConfig[] }>({
    method: 'POST',
    path: `${tdsSectionsPath(companyId)}/seed-defaults`,
  });

export const getTdsSectionHistory = (companyId: string, sectionId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${tdsSectionsPath(companyId)}/${encodeURIComponent(sectionId)}/history`,
  });

export const checkTdsThreshold = (
  companyId: string,
  params: {
    partyId?: string;
    section: string;
    billDate?: string;
    subtotalPaise: number;
    excludeBillId?: string;
  },
) =>
  call<TdsThresholdCheckResult>({
    method: 'GET',
    path: `${companyPath(companyId)}/tds/threshold-check${queryString({
      partyId: params.partyId,
      section: params.section,
      billDate: params.billDate,
      subtotalPaise: String(params.subtotalPaise),
      excludeBillId: params.excludeBillId,
    })}`,
  });

export const getPartyTdsSummary = (
  companyId: string,
  filters?: { from?: string; to?: string; partyId?: string; section?: string },
) =>
  call<PartyTdsSummaryReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/tds/summary${queryString({
      from: filters?.from,
      to: filters?.to,
      partyId: filters?.partyId,
      section: filters?.section,
    })}`,
  });

export const getTaxReport = (
  companyId: string,
  filters?: { from?: string | null; to?: string | null; periodId?: string | null },
) =>
  call<TaxReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/tax-reports${queryString({
      from: filters?.from,
      to: filters?.to,
      periodId: filters?.periodId,
    })}`,
  });

export const getTaxReportHistory = (companyId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/tax-reports/history`,
  });

const taxSignoffPath = (companyId: string) => `${companyPath(companyId)}/tax-signoff`;

export const getTaxSignoff = (companyId: string) =>
  call<TaxSignoffState>({
    method: 'GET',
    path: taxSignoffPath(companyId),
  });

export const getTaxSignoffHistory = (companyId: string) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${taxSignoffPath(companyId)}/history`,
  });

export const recordTaxSignoff = (companyId: string, input: TaxSignoffInput) =>
  call<TaxSignoffState>({
    method: 'POST',
    path: taxSignoffPath(companyId),
    body: input,
  });

export async function exportTaxReport(
  companyId: string,
  format: 'csv' | 'xlsx',
  filters?: { from?: string | null; to?: string | null; periodId?: string | null },
): Promise<{ blob: Blob; filename: string }> {
  const path = `${companyPath(companyId)}/tax-reports/export${queryString({
    format,
    from: filters?.from,
    to: filters?.to,
    periodId: filters?.periodId,
  })}`;
  if (window.ledgerworks) {
    const report = await getTaxReport(companyId, filters);
    const filename = taxReportExportFilename(report, format);
    if (format === 'csv') {
      return {
        blob: new Blob([taxReportToCsv(report)], { type: 'text/csv;charset=utf-8' }),
        filename,
      };
    }
    const bytes = taxReportToXlsx(report);
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    return {
      blob: new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      filename,
    };
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Could not export tax report.',
      error?.fieldErrors,
    );
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `tax-report.${format}`;
  return { blob: await response.blob(), filename };
}

export const listIntercompanyTransactions = (filters?: {
  companyId?: string | null;
  status?: IntercompanyStatus | null;
}) =>
  call<IntercompanyTransactionSummary[]>({
    method: 'GET',
    path: `/inter-company${queryString({
      companyId: filters?.companyId,
      status: filters?.status,
    })}`,
  });

export const getIntercompanyTransaction = (id: string) =>
  call<IntercompanyTransaction>({
    method: 'GET',
    path: `/inter-company/${encodeURIComponent(id)}`,
  });

export const createIntercompanyTransaction = (input: IntercompanyInput) =>
  call<IntercompanyTransaction>({
    method: 'POST',
    path: '/inter-company',
    body: input,
  });

export const updateIntercompanyTransaction = (id: string, input: IntercompanyInput) =>
  call<IntercompanyTransaction>({
    method: 'PUT',
    path: `/inter-company/${encodeURIComponent(id)}`,
    body: input,
  });

export const postIntercompanyTransaction = (id: string) =>
  call<IntercompanyTransaction>({
    method: 'POST',
    path: `/inter-company/${encodeURIComponent(id)}/post`,
  });

export const getGroupAccountMappings = (query?: { companyIds?: readonly string[] | null }) => {
  const params = new URLSearchParams();
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  const qs = params.toString();
  return call<GroupAccountMappingsResponse>({
    method: 'GET',
    path: `/group/account-mappings${qs ? `?${qs}` : ''}`,
  });
};

export const createGroupReportLine = (input: CreateGroupReportLineInput) =>
  call<GroupReportLine>({
    method: 'POST',
    path: '/group/report-lines',
    body: input,
  });

export const saveGroupAccountMappings = (input: {
  updates: readonly LedgerMappingUpdateInput[];
  selectedCompanyIds?: readonly string[];
}) =>
  call<GroupAccountMappingsResponse>({
    method: 'PUT',
    path: '/group/account-mappings',
    body: input,
  });

export const checkGroupConsolidation = (query?: { companyIds?: readonly string[] | null }) => {
  const params = new URLSearchParams();
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  const qs = params.toString();
  return call<ConsolidationCheckResponse>({
    method: 'GET',
    path: `/group/consolidation-check${qs ? `?${qs}` : ''}`,
  });
};

export const getConsolidatedReport = (query?: {
  companyIds?: readonly string[] | null;
  includeInactive?: boolean;
  from?: string | null;
  to?: string | null;
  asAt?: string | null;
}) => {
  const params = new URLSearchParams();
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  if (query?.includeInactive) {
    params.set('includeInactive', 'true');
  }
  if (query?.from) {
    params.set('from', query.from);
  }
  if (query?.to) {
    params.set('to', query.to);
  }
  if (query?.asAt) {
    params.set('asAt', query.asAt);
  }
  const qs = params.toString();
  return call<ConsolidatedReportResponse>({
    method: 'GET',
    path: `/group/consolidation${qs ? `?${qs}` : ''}`,
  });
};

export const getOwnerDashboard = (query?: {
  companyIds?: readonly string[] | null;
  from?: string | null;
  to?: string | null;
  asAt?: string | null;
}) => {
  const params = new URLSearchParams();
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  if (query?.from) params.set('from', query.from);
  if (query?.to) params.set('to', query.to);
  if (query?.asAt) params.set('asAt', query.asAt);
  const qs = params.toString();
  return call<OwnerDashboardResponse>({
    method: 'GET',
    path: `/owner/dashboard${qs ? `?${qs}` : ''}`,
  });
};

export const getConsolidatedCashFlow = (query?: {
  companyIds?: readonly string[] | null;
  from?: string | null;
  to?: string | null;
  includeInactive?: boolean;
}) => {
  const params = new URLSearchParams();
  if (query?.companyIds !== undefined && query?.companyIds !== null) {
    params.set('companyIds', query.companyIds.join(','));
  }
  if (query?.from) params.set('from', query.from);
  if (query?.to) params.set('to', query.to);
  if (query?.includeInactive) params.set('includeInactive', 'true');
  const qs = params.toString();
  return call<ConsolidatedCashFlowReport>({
    method: 'GET',
    path: `/group/cash-flow${qs ? `?${qs}` : ''}`,
  });
};

export interface ExportDownloadPayload {
  blob: Blob;
  filename: string;
  contentType: string;
}

interface Base64ExportResponse {
  filename: string;
  contentType: string;
  contentBase64: string;
}

async function fetchExportFile(
  endpointPath: string,
  params: Record<string, string | null | undefined>,
  fallbackFilename: string,
): Promise<ExportDownloadPayload> {
  if (window.ledgerworks) {
    const encoded = await call<Base64ExportResponse>({
      method: 'GET',
      path: `${endpointPath}${queryString({ ...params, delivery: 'base64' })}`,
    });
    const raw = atob(encoded.contentBase64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      bytes[i] = raw.charCodeAt(i);
    }
    return {
      blob: new Blob([bytes], { type: encoded.contentType }),
      filename: encoded.filename || fallbackFilename,
      contentType: encoded.contentType,
    };
  }

  const response = await fetch(
    `${API_BASE}${endpointPath}${queryString({ ...params, delivery: 'binary' })}`,
    {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    },
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Could not export file.',
      error?.fieldErrors,
    );
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? fallbackFilename;
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
  return { blob: await response.blob(), filename, contentType };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

export interface ExportReportParams {
  report: ExportableReportKind;
  format: ReportExportFormat;
  year?: string | null;
  period?: string | null;
  periodId?: string | null;
  compare?: 'previous' | null;
  asAt?: string | null;
  from?: string | null;
  to?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  ledgerId?: string | null;
  dimension?: string | null;
  value?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  partyId?: string | null;
  projectName?: string | null;
  sort?: string | null;
  employeeId?: string | null;
  categoryId?: string | null;
  status?: string | null;
}

export function exportReportFile(
  companyId: string,
  params: ExportReportParams,
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/exports/report`,
    { ...params },
    `${params.report}.${params.format}`,
  );
}

export function exportDocumentPdf(
  companyId: string,
  type: PrintableDocumentType,
  id: string,
  options?: { layout?: 'standard' | 'client_bill' },
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/exports/document`,
    { type, id, ...(options?.layout ? { layout: options.layout } : {}) },
    `${type}-${id}.pdf`,
  );
}

export const listDocumentTemplates = (companyId: string) =>
  call<DocumentTemplate[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/document-templates`,
  });

export const getDocumentTemplate = (companyId: string, documentType: DocumentTemplateType) =>
  call<DocumentTemplate>({
    method: 'GET',
    path: `${companyPath(companyId)}/document-templates/${documentType}`,
  });

export const getDocumentTemplateHistory = (companyId: string, documentType: DocumentTemplateType) =>
  call<AuditEntry[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/document-templates/${documentType}/history`,
  });

export const saveDocumentTemplate = (
  companyId: string,
  documentType: DocumentTemplateType,
  input: DocumentTemplateInput,
) =>
  call<DocumentTemplate>({
    method: 'PUT',
    path: `${companyPath(companyId)}/document-templates/${documentType}`,
    body: input,
  });

export function exportTemplatePreviewPdf(
  companyId: string,
  documentType: DocumentTemplateType,
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/document-templates/${documentType}/preview-pdf`,
    {},
    `template-${documentType}-preview.pdf`,
  );
}

export function downloadBulkImportTemplate(
  companyId: string,
  kind: BulkImportKind,
  format: 'csv' | 'xlsx',
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/import/${kind}/template`,
    { format },
    `${kind.replaceAll('_', '-')}-template.${format}`,
  );
}

export interface BulkImportUploadPayload {
  fileName: string;
  format?: 'csv' | 'xlsx';
  contentBase64?: string;
  csvText?: string;
}

export const previewBulkImport = (
  companyId: string,
  kind: BulkImportKind,
  payload: BulkImportUploadPayload,
) =>
  call<BulkImportPreviewResult>({
    method: 'POST',
    path: `${companyPath(companyId)}/import/${kind}/preview`,
    body: payload,
  });

export const commitBulkImport = (
  companyId: string,
  kind: BulkImportKind,
  payload: BulkImportUploadPayload,
) =>
  call<BulkImportCommitResult>({
    method: 'POST',
    path: `${companyPath(companyId)}/import/${kind}/commit`,
    body: payload,
  });

export interface DataMigrationUploadPayload {
  format: MigrationSourceFormat;
  fileName: string;
  financialYearId?: string;
  contentBase64?: string;
  textContent?: string;
}

export function downloadMigrationTemplate(
  companyId: string,
  format: MigrationSourceFormat,
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/migration/template`,
    { format },
    format === 'tally_xml' ? 'tally-migration-sample.xml' : 'migration-workbook-sample.xlsx',
  );
}

export const previewDataMigration = (companyId: string, payload: DataMigrationUploadPayload) =>
  call<MigrationPreviewResult>({
    method: 'POST',
    path: `${companyPath(companyId)}/migration/preview`,
    body: payload,
  });

export const commitDataMigration = (companyId: string, payload: DataMigrationUploadPayload) =>
  call<{ ok: true; batch: MigrationBatchSummary; reconciliation: MigrationReconciliationReport }>({
    method: 'POST',
    path: `${companyPath(companyId)}/migration/commit`,
    body: payload,
  });

export const listMigrationBatches = (companyId: string) =>
  call<{ batches: MigrationBatchSummary[] }>({
    method: 'GET',
    path: `${companyPath(companyId)}/migration/batches`,
  });

export const getMigrationReconciliation = (companyId: string, batchId: string) =>
  call<MigrationReconciliationReport>({
    method: 'GET',
    path: `${companyPath(companyId)}/migration/batches/${batchId}/reconciliation`,
  });

export function exportMigrationReconciliationReport(
  companyId: string,
  batchId: string,
  format: 'csv' | 'xlsx',
): Promise<ExportDownloadPayload> {
  return fetchExportFile(
    `${companyPath(companyId)}/migration/batches/${batchId}/reconciliation/export`,
    { format },
    `migration-reconciliation.${format}`,
  );
}

export const listCompanyAudit = (
  companyId: string,
  query?: {
    action?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    limit?: number | null;
  },
) =>
  call<CompanyAuditEntry[]>({
    method: 'GET',
    path: `${companyPath(companyId)}/audit${queryString({
      action: query?.action,
      entityType: query?.entityType,
      entityId: query?.entityId,
      limit: query?.limit ? String(query.limit) : null,
    })}`,
  });

export const getNotifications = (query?: {
  companyId?: string | null;
  companyIds?: readonly string[] | null;
  preview?: number;
}) => {
  const params = new URLSearchParams();
  if (query?.companyId) params.set('companyId', query.companyId);
  if (query?.companyIds && query.companyIds.length > 0) {
    params.set('companyIds', query.companyIds.join(','));
  }
  if (query?.preview !== undefined) params.set('preview', String(query.preview));
  const qs = params.toString();
  return call<NotificationsResponse>({
    method: 'GET',
    path: `/notifications${qs ? `?${qs}` : ''}`,
  });
};

export const updateNotificationPreferences = (
  preferences: readonly UpdateAlertPreferenceInput[],
  query?: { companyId?: string | null; companyIds?: readonly string[] | null },
) => {
  const params = new URLSearchParams();
  if (query?.companyId) params.set('companyId', query.companyId);
  if (query?.companyIds && query.companyIds.length > 0) {
    params.set('companyIds', query.companyIds.join(','));
  }
  const qs = params.toString();
  return call<NotificationsResponse>({
    method: 'PUT',
    path: `/notifications/preferences${qs ? `?${qs}` : ''}`,
    body: { preferences },
  });
};

export const sendNotificationEmailDigest = (query?: {
  companyId?: string | null;
  companyIds?: readonly string[] | null;
}) => {
  const params = new URLSearchParams();
  if (query?.companyId) params.set('companyId', query.companyId);
  if (query?.companyIds && query.companyIds.length > 0) {
    params.set('companyIds', query.companyIds.join(','));
  }
  const qs = params.toString();
  return call<EmailDigestResult>({
    method: 'POST',
    path: `/notifications/send-email-digest${qs ? `?${qs}` : ''}`,
  });
};

export const globalSearch = (
  query: {
    q: string;
    companyId?: string | null;
    type?: SearchEntityType | null;
    limit?: number;
  },
  options?: { signal?: AbortSignal },
) => {
  const params = new URLSearchParams();
  params.set('q', query.q);
  if (query.companyId) params.set('companyId', query.companyId);
  if (query.type) params.set('type', query.type);
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  return call<GlobalSearchResponse>(
    {
      method: 'GET',
      path: `/search?${params.toString()}`,
    },
    options,
  );
};

export const getBackupStatus = () =>
  call<BackupStatusResponse>({ method: 'GET', path: '/admin/backups' });

export const verifyBackupStatus = () =>
  call<BackupStatusResponse>({ method: 'POST', path: '/admin/backups/verify' });

export const getGitBackupBranches = () =>
  call<GitBackupBranchesResponse>({ method: 'GET', path: '/admin/backups/git-branches' });

export const restoreFromGitBackup = (input: { branch: string; mode: GitRestoreMode }) =>
  call<GitRestoreTriggerResponse>({
    method: 'POST',
    path: '/admin/backups/restore-git',
    body: input,
  });

export const getMcpCatalog = () =>
  call<McpCatalogResponse>({ method: 'GET', path: '/mcp/catalog' });

export const listMcpTokens = () => call<McpTokenSummary[]>({ method: 'GET', path: '/mcp/tokens' });

export const createMcpToken = (input: CreateMcpTokenInput) =>
  call<CreatedMcpTokenResponse>({ method: 'POST', path: '/mcp/tokens', body: input });

export const revokeMcpToken = (tokenId: string) =>
  call<null>({ method: 'DELETE', path: `/mcp/tokens/${encodeURIComponent(tokenId)}` });
