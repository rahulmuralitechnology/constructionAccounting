import type {
  ApiErrorBody,
  BridgeRequest,
  DesktopBridge,
  HealthResponse,
  LoginResponse,
  MfaEnabled,
  MfaSetup,
  SessionInfo,
} from '@ledgerworks/core';
import type {
  ApprovalDecision,
  ApprovalDocumentType,
  ApprovalRequest,
  ApprovalStep,
  ApprovalWorkflow,
  AuditEntry,
  BalanceSheet,
  Bill,
  BillInput,
  BillPostingAccounts,
  OpenBill,
  PayableBill,
  Payment,
  PaymentInput,
  PaymentSummary,
  BillSummary,
  Company,
  CompanyInput,
  CompanyRole,
  CompanySummary,
  DeviceInfo,
  FinancialYear,
  FinancialYearInput,
  InvitationInfo,
  InviteUserInput,
  Ledger,
  LedgerGroup,
  LedgerGroupInput,
  LedgerInput,
  LedgerStatement,
  ManagedUser,
  NumberingRule,
  NumberingRuleInput,
  Project,
  ProjectDetail,
  ProjectInput,
  ProjectMember,
  DimensionValue,
  DimensionValueInput,
  OpeningBalanceLineInput,
  OpeningBalances,
  DocumentContent,
  DocumentUpload,
  Party,
  PartyDuplicate,
  PartyInput,
  PartyLedger,
  StoredDocument,
  PeriodClose,
  ProfitLoss,
  ReversalInput,
  TrialBalance,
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
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function send(request: BridgeRequest): Promise<{ status: number; body: unknown }> {
  if (window.ledgerworks) return window.ledgerworks.request(request);

  const response = await fetch(`${API_BASE}${request.path}`, {
    method: request.method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: request.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, body };
}

async function call<T>(request: BridgeRequest): Promise<T> {
  const { status, body } = await send(request);
  if (status >= 400) {
    const error = body as Partial<ApiErrorBody> | null;
    throw new ApiError(
      status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Request failed.',
      error?.fieldErrors,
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

export const logout = () => call<null>({ method: 'POST', path: '/auth/logout' });

export const logoutAll = () => call<null>({ method: 'POST', path: '/auth/logout-all' });

export const listCompanies = () => call<Company[]>({ method: 'GET', path: '/companies' });

export const listMyCompanies = () =>
  call<CompanySummary[]>({ method: 'GET', path: '/me/companies' });

const companyPath = (companyId: string) => `/c/${encodeURIComponent(companyId)}`;

export const getCompanySummary = (companyId: string) =>
  call<CompanySummary>({ method: 'GET', path: companyPath(companyId) });

export const listLedgers = (companyId: string) =>
  call<Ledger[]>({ method: 'GET', path: `${companyPath(companyId)}/ledgers` });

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

export const listVouchers = (companyId: string) =>
  call<VoucherSummary[]>({ method: 'GET', path: `${companyPath(companyId)}/vouchers` });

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

export const deleteVoucher = (companyId: string, voucherId: string) =>
  call<null>({ method: 'DELETE', path: voucherPath(companyId, voucherId) });

export const reverseVoucher = (companyId: string, voucherId: string, input: ReversalInput) =>
  call<Voucher>({
    method: 'POST',
    path: `${voucherPath(companyId, voucherId)}/reverse`,
    body: input,
  });

export const getVoucherHistory = (companyId: string, voucherId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${voucherPath(companyId, voucherId)}/history` });

export const requestLateEntry = (companyId: string, voucherId: string, reason: string) =>
  call<Voucher>({
    method: 'POST',
    path: `${voucherPath(companyId, voucherId)}/late-entry`,
    body: { reason },
  });

export const approveLateEntry = (companyId: string, voucherId: string) =>
  call<Voucher>({
    method: 'POST',
    path: `${voucherPath(companyId, voucherId)}/late-entry/approve`,
  });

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
  call<Project>({ method: 'POST', path: `${companyPath(companyId)}/projects`, body: input });

const projectPath = (companyId: string, projectId: string) =>
  `${companyPath(companyId)}/projects/${encodeURIComponent(projectId)}`;

export const getProject = (companyId: string, projectId: string) =>
  call<ProjectDetail>({ method: 'GET', path: projectPath(companyId, projectId) });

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

export const listParties = (companyId: string) =>
  call<Party[]>({ method: 'GET', path: `${companyPath(companyId)}/parties` });

export const getParty = (companyId: string, partyId: string) =>
  call<Party>({ method: 'GET', path: partyPath(companyId, partyId) });

export const getPartyHistory = (companyId: string, partyId: string) =>
  call<AuditEntry[]>({ method: 'GET', path: `${partyPath(companyId, partyId)}/history` });

export const createParty = (companyId: string, input: PartyInput, allowDuplicate = false) =>
  call<Party>({
    method: 'POST',
    path: `${companyPath(companyId)}/parties`,
    body: { ...input, allowDuplicate },
  });

export const updateParty = (
  companyId: string,
  partyId: string,
  input: PartyInput,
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

export const listBills = (companyId: string) =>
  call<BillSummary[]>({ method: 'GET', path: `${companyPath(companyId)}/bills` });

export const getBill = (companyId: string, billId: string) =>
  call<Bill>({ method: 'GET', path: billPath(companyId, billId) });

export const createBill = (companyId: string, input: BillInput, allowDuplicate = false) =>
  call<Bill>({
    method: 'POST',
    path: `${companyPath(companyId)}/bills`,
    body: { ...input, allowDuplicate },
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

const paymentsPath = (companyId: string) => `${companyPath(companyId)}/payments`;

export const listPayments = (companyId: string) =>
  call<PaymentSummary[]>({ method: 'GET', path: paymentsPath(companyId) });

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

export const submitBill = (companyId: string, billId: string) =>
  call<Bill>({ method: 'POST', path: `${billPath(companyId, billId)}/submit` });

export const listApprovalWorkflows = (companyId: string) =>
  call<ApprovalWorkflow[]>({ method: 'GET', path: `${companyPath(companyId)}/approval-workflows` });

export const saveApprovalWorkflow = (
  companyId: string,
  documentType: ApprovalDocumentType,
  steps: ApprovalStep[],
) =>
  call<ApprovalWorkflow>({
    method: 'PUT',
    path: `${companyPath(companyId)}/approval-workflows/${documentType}`,
    body: { steps },
  });

export const listApprovalInbox = (companyId: string) =>
  call<ApprovalRequest[]>({ method: 'GET', path: `${companyPath(companyId)}/approvals` });

export const decideApproval = (
  companyId: string,
  requestId: string,
  decision: ApprovalDecision,
  comment: string,
) =>
  call<ApprovalRequest>({
    method: 'POST',
    path: `${companyPath(companyId)}/approvals/${encodeURIComponent(requestId)}/decisions`,
    body: { decision, comment },
  });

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

export const listDevices = () => call<DeviceInfo[]>({ method: 'GET', path: '/devices' });

export const approveDevice = (id: string, numberPrefix: string) =>
  call<DeviceInfo>({
    method: 'POST',
    path: `/devices/${encodeURIComponent(id)}/approve`,
    body: { numberPrefix },
  });

export const revokeDevice = (id: string) =>
  call<DeviceInfo>({ method: 'POST', path: `/devices/${encodeURIComponent(id)}/revoke` });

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
    body: { companyId, role },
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
