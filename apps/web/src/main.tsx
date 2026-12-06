import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  createBrowserRouter,
  createHashRouter,
  redirect,
  RouterProvider,
  type RouteObject,
} from 'react-router';
import type { SessionInfo } from '@ledgerworks/core';
import { AppThemeProvider } from '@ledgerworks/ui';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import 'dayjs/locale/en-in';
import {
  ApiError,
  getCompany,
  getCompanySummary,
  getCompanyHistory,
  getDocumentTemplate,
  getDocumentTemplateHistory,
  listDocumentTemplates,
  getLedger,
  getLedgerHistory,
  getOpeningBalanceHistory,
  getOpeningBalances,
  getProject,
  getProjectCosts,
  getProjectHistory,
  getProjectProfitability,
  getTrialBalance,
  getProfitLoss,
  getBalanceSheet,
  getCompanyCashFlow,
  getConsolidatedCashFlow,
  getAgeingReport,
  getExpenseReport,
  getProjectReport,
  getLedgerStatement,
  getPeriodClose,
  getPeriodHistory,
  getUser,
  getVoucher,
  getVoucherHistory,
  listCompanies,
  listCompanyPeople,
  listDimensionValues,
  listFinancialYears,
  getFinancialYearHistory,
  listLedgerGroups,
  listNumberingRules,
  listLedgers,
  listMyCompanies,
  listProjects,
  listMaterials,
  listParties,
  getParty,
  getPartyHistory,
  listPartyDocuments,
  getPartyLedger,
  listDevices,
  getOfflineSettings,
  listUsers,
  listVouchers,
  listIntercompanyTransactions,
  getGroupAccountMappings,
  getConsolidatedReport,
  getOwnerDashboard,
  getBackupStatus,
  getSyncStatus,
  listSyncIssues,
  registerDevice,
  setDeviceDeregisteredHandler,
  getBill,
  getBillDefaults,
  getBillHistory,
  getMigrationReconciliation,
  listBillAttachments,
  listMigrationBatches,
  listBills,
  listPayableRetention,
  listOpenBills,
  listRecurringBills,
  listRecurringReminders,
  runRecurringBills,
  listPayments,
  listPayables,
  getPayment,
  getPaymentHistory,
  listApprovalInbox,
  listApprovalWorkflows,
  listCompanyApprovals,
  listEditRequests,
  listOwnerApprovals,
  getInvoice,
  getInvoiceDefaults,
  getInvoiceHistory,
  getRetentionRelease,
  getRetentionReleaseHistory,
  listInvoiceAttachments,
  listInvoices,
  getReceipt,
  getReceiptHistory,
  listOpenInvoices,
  listReceipts,
  getNetting,
  getNettingHistory,
  listNettingOpenItems,
  listNettings,
  getOfficeExpense,
  getOfficeExpenseHistory,
  listExpenseCategories,
  listExpensePolicies,
  listOfficeExpenseAttachments,
  listOfficeExpenses,
  getExpenseClaim,
  getExpenseClaimHistory,
  getExpenseDefaults,
  listEmployeeGrades,
  listExpenseClaimAttachments,
  listExpenseClaims,
  getEmployeeAdvance,
  getEmployeeAdvanceHistory,
  listEmployeeAdvances,
  getEmployeeReimbursement,
  getEmployeeReimbursementHistory,
  listEmployeeReimbursements,
  listPayableClaims,
  getPettyCashFund,
  getPettyCashFundHistory,
  listBillableCosts,
  listPettyCashFundAttachments,
  listPettyCashFunds,
  listBankAccounts,
  getBankAccountHistory,
  getBankAccountAudit,
  getBankReconciliation,
  getCompanyCashPosition,
  getConsolidatedCashPosition,
  listAccountTransfers,
  listChequeRegister,
  listPaymentAttachments,
  listReceiptAttachments,
  listTaxCodes,
  listTdsSections,
  getPartyTdsSummary,
  getTaxReport,
  getTaxSignoff,
  getNotifications,
  globalSearch,
  getMcpCatalog,
  listMcpTokens,
} from './api';
import { AppLayout, type LayoutData } from './layout/AppLayout';
import {
  McpConnectionsPage,
  type McpConnectionsData,
} from './pages/mcp/McpConnectionsPage';
import {
  NotificationsPage,
  type NotificationsPageData,
} from './pages/notifications/NotificationsPage';
import { SearchPage, type SearchPageData } from './pages/search/SearchPage';
import { ChartPage, type ChartData } from './pages/chart/ChartPage';
import { CostDimensionsPage, type CostDimensionsData } from './pages/dimensions/CostDimensionsPage';
import {
  VoucherNumberingPage,
  type VoucherNumberingData,
} from './pages/vouchers/VoucherNumberingPage';
import { VoucherFormPage, type VoucherFormData } from './pages/vouchers/VoucherFormPage';
import { VoucherPage, type VoucherData } from './pages/vouchers/VoucherPage';
import { VouchersPage, type VouchersData } from './pages/vouchers/VouchersPage';
import { consumeSavedVoucherNavigation } from './pages/vouchers/voucherHandoff';
import {
  FinancialYearsPage,
  type FinancialYearsData,
} from './pages/financial-years/FinancialYearsPage';
import { DevicesPage, type DevicesData } from './pages/devices/DevicesPage';
import { DeviceRegistrationRoute } from './pages/devices/DeviceRegistrationRoute';
import {
  can,
  canManagePettyCashFund,
  canRecordPettyCash,
  currentPeriod,
  isBillableCostSourceType,
  isBillableCostView,
  isClaimEditable,
  isExpenseReportStatus,
  isInvoiceableParty,
  isLabourParty,
  isSearchEntityType,
  MIN_SEARCH_QUERY_LENGTH,
  todayInIndia,
  type AgeingKind,
  type AuditEntry,
  type BankAccount,
  type CompanySummary,
  type DocumentTemplateType,
  type IntercompanyStatus,
  type SearchEntityType,
  type UnmappedGroupLedger,
} from '@ledgerworks/domain';
import {
  DocumentTemplatesPage,
  type DocumentTemplatesData,
} from './pages/documents/DocumentTemplatesPage';
import { ApprovalsPage, type ApprovalsData } from './pages/approvals/ApprovalsPage';
import {
  OwnerApprovalsPage,
  type OwnerApprovalsData,
} from './pages/approvals/OwnerApprovalsPage';
import {
  ApprovalWorkflowsPage,
  type ApprovalWorkflowsData,
} from './pages/approvals/ApprovalWorkflowsPage';
import { BillFormPage, type BillFormData } from './pages/bills/BillFormPage';
import { BillPage, type BillData } from './pages/bills/BillPage';
import { BillsPage, type BillsData } from './pages/bills/BillsPage';
import { InvoiceFormPage, type InvoiceFormData } from './pages/invoices/InvoiceFormPage';
import { InvoicePage, type InvoiceData } from './pages/invoices/InvoicePage';
import { InvoicesPage, type InvoicesData } from './pages/invoices/InvoicesPage';
import {
  RetentionReleasePage,
  type RetentionReleaseData,
} from './pages/invoices/RetentionReleasePage';
import { ReceiptFormPage, type ReceiptFormData } from './pages/receipts/ReceiptFormPage';
import { ReceiptPage, type ReceiptData } from './pages/receipts/ReceiptPage';
import { ReceiptsPage, type ReceiptsData } from './pages/receipts/ReceiptsPage';
import { NettingFormPage, type NettingFormData } from './pages/netting/NettingFormPage';
import { NettingPage, type NettingData } from './pages/netting/NettingPage';
import { NettingsPage, type NettingsData } from './pages/netting/NettingsPage';
import {
  ExpenseCategoriesPage,
  type ExpenseCategoriesData,
} from './pages/expenses/ExpenseCategoriesPage';
import {
  ExpensePoliciesPage,
  type ExpensePoliciesData,
} from './pages/expenses/ExpensePoliciesPage';
import {
  OfficeExpenseFormPage,
  type OfficeExpenseFormData,
} from './pages/expenses/OfficeExpenseFormPage';
import { OfficeExpensePage, type OfficeExpenseData } from './pages/expenses/OfficeExpensePage';
import { OfficeExpensesPage, type OfficeExpensesData } from './pages/expenses/OfficeExpensesPage';
import { ClaimFormPage, type ClaimFormData } from './pages/claims/ClaimFormPage';
import { ClaimPage, type ClaimData } from './pages/claims/ClaimPage';
import { ClaimsPage, type ClaimsData } from './pages/claims/ClaimsPage';
import { TadaGradesPage, type TadaGradesData } from './pages/claims/TadaGradesPage';
import {
  EmployeeAdvanceFormPage,
  type EmployeeAdvanceFormData,
} from './pages/advances/EmployeeAdvanceFormPage';
import {
  EmployeeAdvancePage,
  type EmployeeAdvanceData,
} from './pages/advances/EmployeeAdvancePage';
import {
  EmployeeAdvancesPage,
  type EmployeeAdvancesData,
} from './pages/advances/EmployeeAdvancesPage';
import {
  ReimbursementFormPage,
  type ReimbursementFormData,
} from './pages/reimbursements/ReimbursementFormPage';
import {
  ReimbursementPage,
  type ReimbursementData,
} from './pages/reimbursements/ReimbursementPage';
import {
  ReimbursementsPage,
  type ReimbursementsData,
} from './pages/reimbursements/ReimbursementsPage';
import { PettyCashPage, type PettyCashData } from './pages/petty-cash/PettyCashPage';
import { PettyCashFundPage, type PettyCashFundData } from './pages/petty-cash/PettyCashFundPage';
import {
  BillableCostsPage,
  type BillableCostsData,
} from './pages/billable-costs/BillableCostsPage';
import {
  RecurringBillsPage,
  type RecurringBillsData,
} from './pages/recurring-bills/RecurringBillsPage';
import { PaymentFormPage, type PaymentFormData } from './pages/payments/PaymentFormPage';
import { PaymentPage, type PaymentData } from './pages/payments/PaymentPage';
import { PaymentsPage, type PaymentsData } from './pages/payments/PaymentsPage';
import { PayablesPage, type PayablesData } from './pages/payables/PayablesPage';
import {
  RetentionPayablePage,
  type RetentionPayableData,
} from './pages/bills/RetentionPayablePage';
import { PartiesPage, type PartiesData } from './pages/parties/PartiesPage';
import { PartyFormPage, type PartyData } from './pages/parties/PartyFormPage';
import { ProjectPage, type ProjectData } from './pages/projects/ProjectPage';
import { ProjectsPage, type ProjectsData } from './pages/projects/ProjectsPage';
import { AcceptInviteRoute, acceptInviteLoader } from './pages/AcceptInviteRoute';
import { CompaniesPage } from './pages/companies/CompaniesPage';
import { CompanyFormPage } from './pages/companies/CompanyFormPage';
import { ErrorPage } from './pages/ErrorPage';
import { ForgotPasswordRoute } from './pages/ForgotPasswordRoute';
import { HomePage, type HomeCompanyCardSummary, type HomeData } from './pages/HomePage';
import {
  CompanyOverviewPage,
  type CompanyOverviewData,
} from './pages/company/CompanyOverviewPage';
import { LedgerPage, type LedgerData } from './pages/ledgers/LedgerPage';
import { LedgersPage, type LedgersData } from './pages/ledgers/LedgersPage';
import { BankAccountsPage, type BankAccountsData } from './pages/banking/BankAccountsPage';
import { BankAccountPage, type BankAccountData } from './pages/banking/BankAccountPage';
import { ChequeRegisterPage, type ChequeRegisterData } from './pages/banking/ChequeRegisterPage';
import {
  CompanyCashPositionPage,
  type CompanyCashPositionData,
} from './pages/banking/CompanyCashPositionPage';
import {
  OwnerCashPositionPage,
  type OwnerCashPositionData,
} from './pages/banking/OwnerCashPositionPage';
import { InterCompanyPage, type InterCompanyPageData } from './pages/group/InterCompanyPage';
import {
  GroupAccountMappingPage,
  type GroupAccountMappingPageData,
} from './pages/group/GroupAccountMappingPage';
import {
  ConsolidatedReportsPage,
  type ConsolidatedReportsPageData,
} from './pages/group/ConsolidatedReportsPage';
import {
  OwnerDashboardPage,
  type OwnerDashboardPageData,
} from './pages/group/OwnerDashboardPage';
import { ReconciliationPage, type ReconciliationData } from './pages/banking/ReconciliationPage';
import { LoginRoute } from './pages/LoginRoute';
import {
  OpeningBalancesPage,
  type OpeningBalancesData,
} from './pages/opening-balances/OpeningBalancesPage';
import { BulkImportPage, type BulkImportData } from './pages/import/BulkImportPage';
import { DataMigrationPage, type DataMigrationData } from './pages/import/DataMigrationPage';
import { HelpCentrePage, type HelpCentreData } from './pages/help/HelpCentrePage';
import { AboutPage, type AboutPageData } from './pages/help/AboutPage';
import { TrialBalancePage, type TrialBalanceData } from './pages/reports/TrialBalancePage';
import { ProfitLossPage, type ProfitLossData } from './pages/reports/ProfitLossPage';
import { BalanceSheetPage, type BalanceSheetData } from './pages/reports/BalanceSheetPage';
import { CashFlowPage, type CashFlowPageData } from './pages/reports/CashFlowPage';
import {
  ConsolidatedCashFlowPage,
  type ConsolidatedCashFlowPageData,
} from './pages/reports/ConsolidatedCashFlowPage';
import { AgeingPage, type AgeingPageData } from './pages/reports/AgeingPage';
import {
  ExpenseReportsPage,
  type ExpenseReportsPageData,
} from './pages/reports/ExpenseReportsPage';
import {
  ProjectReportsPage,
  type ProjectReportsPageData,
  type ProjectReportTabKey,
} from './pages/reports/ProjectReportsPage';
import { GeneralLedgerPage, type GeneralLedgerData } from './pages/reports/GeneralLedgerPage';
import { PeriodClosePage, type PeriodCloseData } from './pages/period-close/PeriodClosePage';
import { TaxCodesPage, type TaxCodesData } from './pages/tax/TaxCodesPage';
import { TdsPage, type TdsPageData } from './pages/tax/TdsPage';
import { TaxReportsPage, type TaxReportsPageData } from './pages/reports/TaxReportsPage';
import { ResetPasswordRoute } from './pages/ResetPasswordRoute';
import { SecurityPage } from './pages/SecurityPage';
import { StatusPage } from './pages/StatusPage';
import { BackupsPage, type BackupsPageData } from './pages/operations/BackupsPage';
import { UserPage, type UserData } from './pages/users/UserPage';
import { UsersPage, type UsersData } from './pages/users/UsersPage';
import {
  ServerConnectionPage,
  type ServerConnectionData,
} from './pages/server/ServerConnectionPage';
import { SyncIssuesPage, type SyncIssuesData } from './pages/sync/SyncIssuesPage';
import {
  deviceRegistrationLoader,
  loginLoader,
  requireAnySession,
  requireDeviceManager,
  requireOwner,
  requireSession,
  requireUserManager,
} from './session';

async function registerThisDevice(): Promise<HomeData['device']> {
  try {
    return { info: await registerDevice() };
  } catch (error) {
    return {
      info: null,
      error:
        error instanceof ApiError ? error.message : 'Could not check this device’s registration.',
    };
  }
}

/** Companies the viewer can grant access to: all active ones for the owner. */
async function manageableCompanies(session: SessionInfo) {
  if (!session.user.isOwner) return [];
  const companies = await listMyCompanies();
  return companies.filter((company) => company.status === 'active');
}

/** Projects for tagging, or none when the viewer cannot see projects. */
const projectsFor = (company: CompanySummary) =>
  can(company.role, 'projects', 'view') ? listProjects(company.id) : Promise.resolve([]);

const BILLABLE_PARTY_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

async function billFormData(
  companyId: string,
  billId: string | null,
  copyOfId: string | null = null,
): Promise<BillFormData> {
  const [
    company,
    parties,
    ledgers,
    dimensionValues,
    defaults,
    taxCodes,
    tdsSections,
    taxSignoff,
    draft,
    copyOfBill,
    lastBill,
  ] = await Promise.all([
    getCompanySummary(companyId),
    listParties(companyId),
    listLedgers(companyId),
    listDimensionValues(companyId),
    getBillDefaults(companyId).catch(() => ({ companyStateCode: '', companyGstin: '' })),
    listTaxCodes(companyId).catch(() => []),
    listTdsSections(companyId).catch(() => []),
    getTaxSignoff(companyId).catch(() => null),
    billId ? getBill(companyId, billId) : null,
    !billId && copyOfId ? getBill(companyId, copyOfId).catch(() => null) : Promise.resolve(null),
    !billId
      ? listBills(companyId, { limit: 1 })
        .then((rows) => (rows[0] ? getBill(companyId, rows[0].id) : null))
        .catch(() => null)
      : Promise.resolve(null),
  ]);
  const [projects, materials, bankAccounts] = await Promise.all([
    projectsFor(company),
    can(company.role, 'projects', 'view') ? listMaterials(companyId).catch(() => []) : [],
    !billId && company.role === null
      ? listBankAccounts(companyId)
          .then((res) => res.accounts)
          .catch(() => [])
      : [],
  ]);
  const sourceBill = draft ?? copyOfBill;
  const draftClientIds = new Set(sourceBill?.lines.map((line) => line.clientId).filter(Boolean) ?? []);
  return {
    company,
    companyStateCode: defaults.companyStateCode,
    companyGstin: defaults.companyGstin ?? '',
    suppliers: parties.filter(
      (party) =>
        (party.active && BILLABLE_PARTY_TYPES.has(party.type)) || party.id === sourceBill?.partyId,
    ),
    clients: parties.filter(
      (party) => (party.active && isInvoiceableParty(party.type)) || draftClientIds.has(party.id),
    ),
    ledgers,
    projects,
    sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
    materials,
    bankAccounts,
    taxCodes,
    tdsSections,
    taxSignoff,
    draft,
    copyOfBill,
    lastBill,
  };
}

async function invoiceFormData(
  companyId: string,
  invoiceId: string | null,
  copyOfId: string | null = null,
): Promise<InvoiceFormData> {
  const [company, parties, ledgers, dimensionValues, defaults, taxCodes, taxSignoff, draft, copyOfInvoice, lastInvoice] =
    await Promise.all([
      getCompanySummary(companyId),
      listParties(companyId),
      listLedgers(companyId),
      listDimensionValues(companyId),
      getInvoiceDefaults(companyId),
      listTaxCodes(companyId).catch(() => []),
      getTaxSignoff(companyId).catch(() => null),
      invoiceId ? getInvoice(companyId, invoiceId) : null,
      !invoiceId && copyOfId
        ? getInvoice(companyId, copyOfId).catch(() => null)
        : Promise.resolve(null),
      !invoiceId
        ? listInvoices(companyId, { limit: 1 })
          .then((rows) => (rows[0] ? getInvoice(companyId, rows[0].id) : null))
          .catch(() => null)
        : Promise.resolve(null),
    ]);
  const [projects, bankAccounts] = await Promise.all([
    projectsFor(company),
    !invoiceId && company.role === null
      ? listBankAccounts(companyId)
          .then((res) => res.accounts)
          .catch(() => [])
      : [],
  ]);
  const sourceInvoice = draft ?? copyOfInvoice;
  return {
    company,
    companyStateCode: defaults.companyStateCode,
    companyGstin: defaults.companyGstin ?? '',
    customers: parties.filter(
      (party) => (party.active && isInvoiceableParty(party.type)) || party.id === sourceInvoice?.partyId,
    ),
    ledgers: ledgers.filter((ledger) => ledger.nature === 'income'),
    allLedgers: ledgers,
    projects,
    sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
    bankAccounts,
    taxCodes,
    taxSignoff,
    draft,
    copyOfInvoice,
    lastInvoice,
  };
}

async function officeExpenseFormData(
  companyId: string,
  expenseId: string | null,
  copyOfId: string | null = null,
): Promise<OfficeExpenseFormData> {
  const [
    company,
    categories,
    policies,
    ledgers,
    parties,
    dimensionValues,
    defaults,
    taxCodes,
    draft,
    copyOfExpense,
  ] = await Promise.all([
    getCompanySummary(companyId),
    listExpenseCategories(companyId),
    listExpensePolicies(companyId),
    listLedgers(companyId),
    listParties(companyId),
    listDimensionValues(companyId),
    getExpenseDefaults(companyId).catch(() => ({ companyStateCode: '', companyGstin: '' })),
    listTaxCodes(companyId).catch(() => []),
    expenseId ? getOfficeExpense(companyId, expenseId) : null,
    !expenseId && copyOfId
      ? getOfficeExpense(companyId, copyOfId).catch(() => null)
      : Promise.resolve(null),
  ]);
  const projects = await projectsFor(company);
  const sourceExpense = draft ?? copyOfExpense;
  return {
    company,
    companyStateCode: defaults.companyStateCode,
    companyGstin: defaults.companyGstin ?? '',
    categories: categories.filter((cat) => cat.active || cat.id === sourceExpense?.categoryId),
    policies,
    expenseLedgers: ledgers.filter(
      (ledger) => ledger.nature === 'expense' || ledger.id === sourceExpense?.expenseLedgerId,
    ),
    parties: parties.filter(
      (party) =>
        party.active || party.id === sourceExpense?.partyId || party.id === sourceExpense?.clientId,
    ),
    departments: dimensionValues.filter(
      (value) =>
        value.kind === 'department' && (value.active || value.id === sourceExpense?.departmentId),
    ),
    projects,
    sites: dimensionValues.filter(
      (value) => value.kind === 'site' && (value.active || value.id === sourceExpense?.siteId),
    ),
    taxCodes,
    draft,
    copyOfExpense,
  };
}

async function claimFormData(companyId: string, claimId: string | null): Promise<ClaimFormData> {
  const [company, ledgers, parties, grades, policies, dimensionValues, draft, lastClaim] =
    await Promise.all([
      getCompanySummary(companyId),
      listLedgers(companyId),
      listParties(companyId),
      listEmployeeGrades(companyId),
      listExpensePolicies(companyId),
      listDimensionValues(companyId),
      claimId ? getExpenseClaim(companyId, claimId) : null,
      !claimId
        ? listExpenseClaims(companyId)
          .then((rows) => (rows[0] ? getExpenseClaim(companyId, rows[0].id) : null))
          .catch(() => null)
        : Promise.resolve(null),
    ]);
  const projects = await projectsFor(company);
  const draftLedgerIds = new Set(
    (draft?.lines ?? []).map((line) => line.ledgerId).filter((id): id is string => Boolean(id)),
  );
  return {
    company,
    employees: parties.filter(
      (party) => (party.type === 'employee' && party.active) || party.id === draft?.employeeId,
    ),
    clients: parties.filter(
      (party) => (party.active && isInvoiceableParty(party.type)) || party.id === draft?.clientId,
    ),
    grades,
    policies,
    expenseLedgers: ledgers.filter(
      (ledger) => ledger.nature === 'expense' || draftLedgerIds.has(ledger.id),
    ),
    departments: dimensionValues.filter(
      (value) => value.kind === 'department' && (value.active || value.id === draft?.departmentId),
    ),
    projects,
    sites: dimensionValues.filter(
      (value) => value.kind === 'site' && (value.active || value.id === draft?.siteId),
    ),
    draft,
    lastClaim,
  };
}

/**
 * Generates recurring bills that have fallen due by the user's today, so drafts appear on
 * schedule whenever bills are opened. Users who cannot create bills only see reminders.
 */
async function generateDueRecurringBills(company: CompanySummary) {
  if (!can(company.role, 'accounting', 'create')) return [];
  try {
    return (await runRecurringBills(company.id, todayInIndia())).created;
  } catch (error) {
    if (error instanceof ApiError) return [];
    throw error;
  }
}

function formatPrimaryBankDetails(accounts: readonly BankAccount[]): string[] {
  const bank = accounts.find((acc) => acc.accountType === 'bank' && acc.active);
  if (!bank) return [];
  const parts = [
    bank.bankName || bank.name,
    bank.accountNumber ? `A/C: ${bank.accountNumber}` : '',
    bank.ifsc ? `IFSC: ${bank.ifsc}` : '',
    bank.branch ? `Branch: ${bank.branch}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? [parts.join(' | ')] : [];
}

const routes: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <LoginRoute />, loader: loginLoader },
      {
        path: '/register-device',
        element: <DeviceRegistrationRoute />,
        loader: deviceRegistrationLoader,
      },
      {
        path: '/server',
        element: <ServerConnectionPage />,
        loader: async (): Promise<ServerConnectionData> => {
          const server = window.ledgerworks?.server;
          if (!server) throw redirect('/');
          const [connection, addresses, syncStatus] = await Promise.all([
            server.connection(),
            server.addresses(),
            getSyncStatus().catch(() => null),
          ]);
          return {
            connection,
            addresses,
            offlineReady: Boolean(syncStatus?.offlineReady),
            wipedByAdmin: Boolean(syncStatus?.wipedByAdmin),
          };
        },
      },
      { path: '/forgot-password', element: <ForgotPasswordRoute /> },
      { path: '/reset-password', element: <ResetPasswordRoute /> },
      {
        element: <AppLayout />,
        // Revalidate when company scope, auth, or top-level access screens change.
        shouldRevalidate: ({
          currentUrl,
          nextUrl,
          currentParams,
          nextParams,
          defaultShouldRevalidate,
        }) =>
          Boolean(window.ledgerworks) ||
          defaultShouldRevalidate ||
          currentParams.companyId !== nextParams.companyId ||
          currentUrl.pathname === '/' ||
          currentUrl.pathname === '/security' ||
          currentUrl.pathname === '/home' ||
          currentUrl.pathname.startsWith('/companies') ||
          currentUrl.pathname.startsWith('/users') ||
          nextUrl.pathname === '/home' ||
          nextUrl.pathname === '/security' ||
          nextUrl.pathname.startsWith('/companies') ||
          nextUrl.pathname.startsWith('/users'),
        loader: async (): Promise<LayoutData> => {
          const session = await requireAnySession();
          const [companies, syncStatus] = await Promise.all([
            session.user.mfaSetupRequired ? [] : listMyCompanies(),
            window.ledgerworks ? getSyncStatus().catch(() => null) : null,
          ]);
          return { session, companies, syncStatus };
        },
        children: [
          {
            path: '/home',
            element: <HomePage />,
            loader: async (): Promise<HomeData> => {
              const session = await requireSession();
              const [companies, device] = await Promise.all([
                listMyCompanies(),
                window.ledgerworks ? registerThisDevice() : undefined,
              ]);
              const syncStatus = window.ledgerworks
                ? await getSyncStatus().catch(() => null)
                : null;
              const companyCards: Record<string, HomeCompanyCardSummary> = {};
              if (session.user.isOwner && companies.length > 0) {
                const dashboard = await getOwnerDashboard({}).catch(() => null);
                if (dashboard) {
                  for (const item of dashboard.companies) {
                    companyCards[item.companyId] = {
                      companyId: item.companyId,
                      cashAndBankPaise: item.cashAndBankPaise,
                      toCollectPaise: item.receivablesPaise,
                      toPayPaise: item.payablesPaise,
                      activeProjectCount: item.activeProjectCount,
                      pendingApprovalsCount: item.pendingApprovalsCount,
                    };
                  }
                }
              } else if (companies.length > 1) {
                const activeSubset = companies.filter((c) => c.status === 'active').slice(0, 10);
                await Promise.all(
                  activeSubset.map(async (c) => {
                    const canViewAcct = can(c.role, 'accounting', 'view');
                    const canViewProj = can(c.role, 'projects', 'view');
                    const [cashPos, projects] = await Promise.all([
                      canViewAcct
                        ? getCompanyCashPosition(c.id).catch(() => null)
                        : Promise.resolve(null),
                      canViewProj ? listProjects(c.id).catch(() => null) : Promise.resolve(null),
                    ]);
                    if (cashPos || projects) {
                      companyCards[c.id] = {
                        companyId: c.id,
                        cashAndBankPaise: cashPos ? cashPos.totals.totalPaise : null,
                        toCollectPaise: null,
                        toPayPaise: null,
                        activeProjectCount: projects
                          ? projects.filter((p) => p.status === 'active').length
                          : null,
                        pendingApprovalsCount: null,
                      };
                    }
                  }),
                );
              }
              return { session, companies, companyCards, device, syncStatus };
            },
          },
          { path: '/security', element: <SecurityPage />, loader: requireAnySession },
          {
            path: '/search',
            element: <SearchPage />,
            loader: async ({ request }): Promise<SearchPageData> => {
              await requireSession();
              const search = new URL(request.url).searchParams;
              const initialQuery = search.get('q')?.trim() ?? '';
              const initialCompanyId = search.get('companyId')?.trim() ?? '';
              const rawType = search.get('type')?.trim() ?? '';
              const initialType: SearchEntityType | null = isSearchEntityType(rawType)
                ? rawType
                : null;
              const [companies, initialResponse] = await Promise.all([
                listMyCompanies(),
                initialQuery.length >= MIN_SEARCH_QUERY_LENGTH
                  ? globalSearch({
                    q: initialQuery,
                    companyId: initialCompanyId || null,
                    type: initialType,
                    limit: 100,
                  })
                  : Promise.resolve({ query: initialQuery, results: [], totalCount: 0 }),
              ]);
              return {
                companies,
                initialQuery,
                initialCompanyId,
                initialType,
                initialResponse,
              };
            },
          },
          {
            path: '/notifications',
            element: <NotificationsPage />,
            loader: async ({ request }): Promise<NotificationsPageData> => {
              await requireSession();
              const companyIdParam =
                new URL(request.url).searchParams.get('companyId')?.trim() || null;
              const [companies, initialNotifications] = await Promise.all([
                listMyCompanies(),
                getNotifications(companyIdParam ? { companyId: companyIdParam } : undefined),
              ]);
              return {
                companies,
                currentCompanyId: null,
                initialCompanyFilter: companyIdParam ?? 'all',
                initialNotifications,
              };
            },
          },
          {
            path: '/c/:companyId/notifications',
            element: <NotificationsPage />,
            loader: async ({ params }): Promise<NotificationsPageData> => {
              await requireSession();
              const companyId = params.companyId!;
              const [, companies, initialNotifications] = await Promise.all([
                getCompanySummary(companyId),
                listMyCompanies(),
                getNotifications({ companyId }),
              ]);
              return {
                companies,
                currentCompanyId: companyId,
                initialCompanyFilter: companyId,
                initialNotifications,
              };
            },
          },
          {
            path: '/sync-issues',
            element: <SyncIssuesPage />,
            loader: async (): Promise<SyncIssuesData> => {
              await requireSession();
              const [issues, syncStatus] = await Promise.all([
                listSyncIssues(),
                window.ledgerworks ? getSyncStatus().catch(() => null) : null,
              ]);
              return { issues, syncStatus };
            },
          },
          {
            path: '/mcp',
            element: <McpConnectionsPage />,
            loader: async (): Promise<McpConnectionsData> => {
              const session = await requireSession();
              const companies = await listMyCompanies();
              try {
                const [catalog, tokens] = await Promise.all([getMcpCatalog(), listMcpTokens()]);
                return { session, companies, catalog, tokens, offlineError: null };
              } catch (caught) {
                const message =
                  caught instanceof Error && caught.message
                    ? caught.message
                    : 'MCP connections require an online connection to the SAAMS Accountings server.';
                return { session, companies, catalog: null, tokens: [], offlineError: message };
              }
            },
          },
          {
            path: '/help',
            element: <HelpCentrePage />,
            loader: async (): Promise<HelpCentreData> => {
              const session = await requireSession();
              const companies = await listMyCompanies();
              return { session, companies };
            },
          },
          {
            path: '/about',
            element: <AboutPage />,
            loader: async (): Promise<AboutPageData> => {
              await requireSession();
              const desktopApp = window.ledgerworks?.app;
              if (!desktopApp) {
                return { desktopAbout: null, initialUpdateStatus: null };
              }
              const [desktopAbout, initialUpdateStatus] = await Promise.all([
                desktopApp.about(),
                desktopApp.updateStatus(),
              ]);
              return { desktopAbout, initialUpdateStatus };
            },
          },
          {
            path: '/companies',
            element: <CompaniesPage />,
            loader: async () => {
              await requireOwner();
              return listCompanies();
            },
          },
          {
            path: '/backups',
            element: <BackupsPage />,
            loader: async (): Promise<BackupsPageData> => {
              await requireOwner();
              return getBackupStatus();
            },
          },
          {
            path: '/owner-dashboard',
            element: <OwnerDashboardPage />,
            loader: async ({ request }): Promise<OwnerDashboardPageData> => {
              await requireSession();
              const search = new URL(request.url).searchParams;
              const companyIdsParam = search.get('companyIds');
              const companyIds =
                companyIdsParam === null
                  ? null
                  : companyIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
              const from = search.get('from') || null;
              const to = search.get('to') || null;
              const asAt = search.get('asAt') || null;
              const dashboard = await getOwnerDashboard({ companyIds, from, to, asAt });
              return { dashboard };
            },
          },
          {
            path: '/owner-approvals',
            element: <OwnerApprovalsPage />,
            loader: async (): Promise<OwnerApprovalsData> => {
              await requireOwner();
              const [companies, approvals] = await Promise.all([
                listMyCompanies(),
                listOwnerApprovals(),
              ]);
              return {
                companies: companies.filter((c) => c.status === 'active'),
                approvals,
              };
            },
          },
          {
            path: '/companies/new',
            element: <CompanyFormPage />,
            loader: () => requireOwner().then(() => undefined),
          },
          {
            path: '/companies/:id',
            element: <CompanyFormPage />,
            loader: async ({ params }) => {
              await requireOwner();
              const [company, history] = await Promise.all([
                getCompany(params.id!),
                getCompanyHistory(params.id!),
              ]);
              return { company, history };
            },
          },
          {
            path: '/cash-position',
            element: <OwnerCashPositionPage />,
            loader: async ({ request }): Promise<OwnerCashPositionData> => {
              await requireSession();
              const search = new URL(request.url).searchParams;
              const asAt = search.get('asAt');
              const companyIdsParam = search.get('companyIds');
              const companyIds =
                companyIdsParam === null
                  ? null
                  : companyIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
              const report = await getConsolidatedCashPosition({ asAt, companyIds });
              return { report };
            },
          },
          {
            path: '/inter-company',
            element: <InterCompanyPage />,
            loader: async ({ request }): Promise<InterCompanyPageData> => {
              const session = await requireSession();
              const search = new URL(request.url).searchParams;
              const filterCompanyId = search.get('companyId') ?? '';
              const filterStatus = search.get('status') ?? '';
              const [companies, transactions] = await Promise.all([
                listMyCompanies(),
                listIntercompanyTransactions({
                  companyId: filterCompanyId || null,
                  status: (filterStatus || null) as IntercompanyStatus | null,
                }),
              ]);
              return {
                session,
                companies,
                transactions,
                filterCompanyId,
                filterStatus,
              };
            },
          },
          {
            path: '/group/account-mapping',
            element: <GroupAccountMappingPage />,
            loader: async ({ request }): Promise<GroupAccountMappingPageData> => {
              await requireSession();
              const companyIdsParam = new URL(request.url).searchParams.get('companyIds');
              const companyIds =
                companyIdsParam === null
                  ? null
                  : companyIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
              const data = await getGroupAccountMappings({ companyIds });
              return { data };
            },
          },
          {
            path: '/group/consolidation',
            element: <ConsolidatedReportsPage />,
            loader: async ({ request }): Promise<ConsolidatedReportsPageData> => {
              await requireSession();
              const search = new URL(request.url).searchParams;
              const companyIdsParam = search.get('companyIds');
              const companyIds =
                companyIdsParam === null
                  ? null
                  : companyIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
              const includeInactive = search.get('includeInactive') === 'true';
              const from = search.get('from') || null;
              const to = search.get('to') || null;
              const asAt = search.get('asAt') || null;

              if (companyIds !== null && companyIds.length === 0) {
                const mapping = await getGroupAccountMappings({ companyIds: [] });
                return {
                  report: null,
                  companies: mapping.companies,
                  selectedCompanyIds: [],
                  includeInactive,
                  fromDate: from,
                  toDate: to,
                  asAtDate: asAt,
                  blocked: null,
                  errorMessage: null,
                };
              }

              try {
                const report = await getConsolidatedReport({
                  companyIds,
                  includeInactive,
                  from,
                  to,
                  asAt,
                });
                return {
                  report,
                  companies: report.companies,
                  selectedCompanyIds: report.selectedCompanyIds,
                  includeInactive,
                  fromDate: report.header.fromDate,
                  toDate: report.header.toDate,
                  asAtDate: report.header.asAtDate,
                  blocked: null,
                  errorMessage: null,
                };
              } catch (error) {
                if (error instanceof ApiError && error.code === 'UNMAPPED_LEDGERS') {
                  const mapping = await getGroupAccountMappings({ companyIds });
                  const rawUnmapped = error.data?.unmappedLedgers;
                  const unmappedLedgers = Array.isArray(rawUnmapped)
                    ? (rawUnmapped as UnmappedGroupLedger[])
                    : mapping.readiness.unmappedLedgers;
                  return {
                    report: null,
                    companies: mapping.companies,
                    selectedCompanyIds: mapping.selectedCompanyIds,
                    includeInactive,
                    fromDate: from,
                    toDate: to,
                    asAtDate: asAt,
                    blocked: {
                      message: error.message,
                      unmappedLedgers,
                    },
                    errorMessage: null,
                  };
                }
                if (error instanceof ApiError && error.status === 400) {
                  const mapping = await getGroupAccountMappings({ companyIds });
                  return {
                    report: null,
                    companies: mapping.companies,
                    selectedCompanyIds: mapping.selectedCompanyIds,
                    includeInactive,
                    fromDate: from,
                    toDate: to,
                    asAtDate: asAt,
                    blocked: null,
                    errorMessage: error.message,
                  };
                }
                throw error;
              }
            },
          },
          {
            path: '/group/cash-flow',
            element: <ConsolidatedCashFlowPage />,
            loader: async ({ request }): Promise<ConsolidatedCashFlowPageData> => {
              await requireSession();
              const search = new URL(request.url).searchParams;
              const companyIdsParam = search.get('companyIds');
              const companyIds =
                companyIdsParam === null
                  ? null
                  : companyIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
              const from = search.get('from') || null;
              const to = search.get('to') || null;
              const report = await getConsolidatedCashFlow({ companyIds, from, to });
              return { report };
            },
          },
          {
            path: '/c/:companyId/chart',
            element: <ChartPage />,
            loader: async ({ params }): Promise<ChartData> => {
              await requireSession();
              const [company, groups, ledgers, taxCodes] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgerGroups(params.companyId!),
                listLedgers(params.companyId!),
                listTaxCodes(params.companyId!).catch(() => []),
              ]);
              return { company, groups, ledgers, taxCodes };
            },
          },
          {
            path: '/c/:companyId/tax-codes',
            element: <TaxCodesPage />,
            loader: async ({ params }): Promise<TaxCodesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, taxCodes, taxSignoff] = await Promise.all([
                getCompanySummary(id),
                listTaxCodes(id),
                getTaxSignoff(id).catch(() => null),
              ]);
              return { company, taxCodes, taxSignoff };
            },
          },
          {
            path: '/c/:companyId/tds',
            element: <TdsPage />,
            loader: async ({ params }): Promise<TdsPageData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, sections, parties, summary, taxSignoff] = await Promise.all([
                getCompanySummary(id),
                listTdsSections(id),
                listParties(id),
                getPartyTdsSummary(id),
                getTaxSignoff(id).catch(() => null),
              ]);
              return { company, sections, parties, summary, taxSignoff };
            },
          },
          {
            path: '/c/:companyId/tax-reports',
            element: <TaxReportsPage />,
            loader: async ({ params, request }): Promise<TaxReportsPageData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const initialFilters = {
                from: search.get('from'),
                to: search.get('to'),
                periodId: search.get('periodId'),
              };
              const [company, years, report, taxSignoff] = await Promise.all([
                getCompanySummary(id),
                listFinancialYears(id),
                getTaxReport(id, initialFilters),
                getTaxSignoff(id).catch(() => null),
              ]);
              return { company, years, report, taxSignoff, initialFilters };
            },
          },
          {
            path: '/c/:companyId/financial-years',
            element: <FinancialYearsPage />,
            loader: async ({ params }): Promise<FinancialYearsData> => {
              await requireSession();
              const [company, years] = await Promise.all([
                getCompanySummary(params.companyId!),
                listFinancialYears(params.companyId!),
              ]);
              const histories = Object.fromEntries(
                await Promise.all(
                  years.map(
                    async (year) =>
                      [year.id, await getFinancialYearHistory(company.id, year.id)] as const,
                  ),
                ),
              );
              return { company, years, histories };
            },
          },
          {
            path: '/c/:companyId/period-close',
            element: <PeriodClosePage />,
            loader: async ({ params, request }): Promise<PeriodCloseData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, years] = await Promise.all([
                getCompanySummary(id),
                listFinancialYears(id),
              ]);
              const requested = new URL(request.url).searchParams.get('period');
              const periods = years.flatMap((year) => year.periods);
              const period =
                periods.find((candidate) => candidate.id === requested) ??
                currentPeriod(years, todayInIndia())?.period ??
                periods[0] ??
                null;
              if (!period) return { company, years, close: null, history: [] };
              const [close, history] = await Promise.all([
                getPeriodClose(id, period.id),
                getPeriodHistory(id, period.id),
              ]);
              return { company, years, close, history };
            },
          },
          {
            path: '/c/:companyId/voucher-numbering',
            element: <VoucherNumberingPage />,
            loader: async ({ params, request }): Promise<VoucherNumberingData> => {
              await requireSession();
              const [company, years] = await Promise.all([
                getCompanySummary(params.companyId!),
                listFinancialYears(params.companyId!),
              ]);
              const requested = new URL(request.url).searchParams.get('year');
              const year =
                years.find((candidate) => candidate.id === requested) ??
                currentPeriod(years, todayInIndia())?.year ??
                years[0] ??
                null;
              const rules = year ? await listNumberingRules(company.id, year.id) : [];
              return { company, years, year, rules };
            },
          },
          {
            path: '/c/:companyId/vouchers',
            element: <VouchersPage />,
            loader: async ({ params }): Promise<VouchersData> => {
              const id = params.companyId!;
              const [, company, vouchers] = await Promise.all([
                requireSession(),
                getCompanySummary(id),
                listVouchers(id, { limit: 200 }),
              ]);
              return { company, vouchers };
            },
          },
          {
            path: '/c/:companyId/vouchers/new',
            element: <VoucherFormPage />,
            loader: async ({ params, request }): Promise<VoucherFormData> => {
              await requireSession();
              const copyOfId = new URL(request.url).searchParams.get('copyOf');
              const [
                company,
                ledgers,
                ledgerGroups,
                approvalWorkflows,
                dimensionValues,
                parties,
                copyOf,
                syncStatus,
              ] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!, { includeBalances: false }),
                listLedgerGroups(params.companyId!),
                listApprovalWorkflows(params.companyId!),
                listDimensionValues(params.companyId!),
                listParties(params.companyId!),
                copyOfId ? getVoucher(params.companyId!, copyOfId) : null,
                window.ledgerworks ? getSyncStatus().catch(() => null) : null,
              ]);
              if (!can(company.role, 'accounting', 'create')) {
                throw redirect(`/c/${company.id}/vouchers`);
              }
              const projects = await projectsFor(company);
              return {
                company,
                ledgers,
                ledgerGroups,
                approvalWorkflows,
                offline: Boolean(syncStatus?.offline),
                projects,
                dimensionValues,
                parties,
                draft: null,
                copyOf,
              };
            },
          },
          {
            path: '/c/:companyId/vouchers/:voucherId/edit',
            element: <VoucherFormPage />,
            loader: async ({ params }): Promise<VoucherFormData> => {
              await requireSession();
              const [
                company,
                ledgers,
                ledgerGroups,
                approvalWorkflows,
                dimensionValues,
                parties,
                draft,
                syncStatus,
              ] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!, { includeBalances: false }),
                listLedgerGroups(params.companyId!),
                listApprovalWorkflows(params.companyId!),
                listDimensionValues(params.companyId!),
                listParties(params.companyId!),
                getVoucher(params.companyId!, params.voucherId!),
                window.ledgerworks ? getSyncStatus().catch(() => null) : null,
              ]);
              if (
                (draft.status !== 'draft' && draft.status !== 'rejected') ||
                !can(company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${company.id}/vouchers/${draft.id}`);
              }
              const projects = await projectsFor(company);
              return {
                company,
                ledgers,
                ledgerGroups,
                approvalWorkflows,
                offline: Boolean(syncStatus?.offline),
                projects,
                dimensionValues,
                parties,
                draft,
                copyOf: null,
              };
            },
          },
          {
            path: '/c/:companyId/vouchers/:voucherId',
            element: <VoucherPage />,
            loader: async ({ params }): Promise<VoucherData> => {
              const id = params.companyId!;
              const voucherId = params.voucherId!;
              const handedOff = consumeSavedVoucherNavigation(id, voucherId);
              if (handedOff) {
                const [session, history, syncStatus, template] = await Promise.all([
                  requireSession(),
                  getVoucherHistory(id, voucherId),
                  window.ledgerworks ? getSyncStatus().catch(() => null) : null,
                  getDocumentTemplate(id, 'voucher').catch(() => null),
                ]);
                return {
                  company: handedOff.company,
                  voucher: handedOff.voucher,
                  history,
                  userId: session.user.id,
                  ledgers: handedOff.ledgers,
                  ledgerGroups: handedOff.ledgerGroups,
                  offline: Boolean(syncStatus?.offline),
                  template,
                };
              }
              const [session, company, voucher, history, ledgers, ledgerGroups, syncStatus, template] =
                await Promise.all([
                  requireSession(),
                  getCompanySummary(id),
                  getVoucher(id, voucherId),
                  getVoucherHistory(id, voucherId),
                  listLedgers(id, { includeBalances: false }),
                  listLedgerGroups(id),
                  window.ledgerworks ? getSyncStatus().catch(() => null) : null,
                  getDocumentTemplate(id, 'voucher').catch(() => null),
                ]);
              return {
                company,
                voucher,
                history,
                userId: session.user.id,
                ledgers,
                ledgerGroups,
                offline: Boolean(syncStatus?.offline),
                template,
              };
            },
          },
          {
            path: '/c/:companyId/opening-balances',
            element: <OpeningBalancesPage />,
            loader: async ({ params }): Promise<OpeningBalancesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, balances, ledgers, history] = await Promise.all([
                getCompanySummary(id),
                getOpeningBalances(id),
                listLedgers(id),
                getOpeningBalanceHistory(id),
              ]);
              const projects = await projectsFor(company);
              return { company, balances, ledgers, projects, history };
            },
          },
          {
            path: '/c/:companyId/import',
            element: <BulkImportPage />,
            loader: async ({ params }): Promise<BulkImportData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              return { company };
            },
          },
          {
            path: '/c/:companyId/migration',
            element: <DataMigrationPage />,
            loader: async ({ params }): Promise<DataMigrationData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, years, batchRes] = await Promise.all([
                getCompanySummary(id),
                listFinancialYears(id),
                listMigrationBatches(id).catch(() => ({ batches: [] })),
              ]);
              const latest = batchRes.batches[0];
              const initialReconciliation = latest
                ? await getMigrationReconciliation(id, latest.id).catch(() => null)
                : null;
              return { company, years, batches: batchRes.batches, initialReconciliation };
            },
          },
          {
            path: '/c/:companyId/trial-balance',
            element: <TrialBalancePage />,
            loader: async ({ params, request }): Promise<TrialBalanceData> => {
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const [, company, years, report] = await Promise.all([
                requireSession(),
                getCompanySummary(id),
                listFinancialYears(id),
                getTrialBalance(id, search.get('year'), search.get('period')),
              ]);
              return { company, years, report };
            },
          },
          {
            path: '/c/:companyId/profit-and-loss',
            element: <ProfitLossPage />,
            loader: async ({ params, request }): Promise<ProfitLossData> => {
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const [, company, years, report] = await Promise.all([
                requireSession(),
                getCompanySummary(id),
                listFinancialYears(id),
                getProfitLoss(id, {
                  year: search.get('year'),
                  period: search.get('period'),
                  compare: search.get('compare'),
                }),
              ]);
              return { company, years, report };
            },
          },
          {
            path: '/c/:companyId/balance-sheet',
            element: <BalanceSheetPage />,
            loader: async ({ params, request }): Promise<BalanceSheetData> => {
              await requireSession();
              const id = params.companyId!;
              const asAt = new URL(request.url).searchParams.get('asAt');
              const [company, sheet] = await Promise.all([
                getCompanySummary(id),
                getBalanceSheet(id, asAt),
              ]);
              return { company, sheet };
            },
          },
          {
            path: '/c/:companyId/cash-flow',
            element: <CashFlowPage />,
            loader: async ({ params, request }): Promise<CashFlowPageData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const from = search.get('from');
              const to = search.get('to');
              const [company, years, report] = await Promise.all([
                getCompanySummary(id),
                listFinancialYears(id),
                getCompanyCashFlow(id, { from, to }),
              ]);
              return { company, years, report };
            },
          },
          {
            path: '/c/:companyId/ageing',
            element: <AgeingPage />,
            loader: async ({ params, request }): Promise<AgeingPageData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const asAt = search.get('asAt');
              const projectId = search.get('projectId');
              const initialTab: AgeingKind =
                search.get('tab') === 'receivables' ? 'receivables' : 'payables';
              const company = await getCompanySummary(id);
              const [projects, report] = await Promise.all([
                projectsFor(company),
                getAgeingReport(id, { asAt, projectId }),
              ]);
              return { company, projects, report, initialTab };
            },
          },
          {
            path: '/c/:companyId/expense-reports',
            element: <ExpenseReportsPage />,
            loader: async ({ params, request }): Promise<ExpenseReportsPageData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const statusParam = search.get('status');
              const company = await getCompanySummary(id);
              const [years, parties, categories, dimensionValues, projects, report] =
                await Promise.all([
                  listFinancialYears(id),
                  listParties(id),
                  listExpenseCategories(id),
                  listDimensionValues(id),
                  projectsFor(company),
                  getExpenseReport(id, {
                    periodId: search.get('periodId'),
                    fromDate: search.get('fromDate'),
                    toDate: search.get('toDate'),
                    employeeId: search.get('employeeId'),
                    categoryId: search.get('categoryId'),
                    projectId: search.get('projectId'),
                    siteId: search.get('siteId'),
                    status: isExpenseReportStatus(statusParam) ? statusParam : null,
                  }),
                ]);
              return {
                company,
                years,
                employees: parties.filter((party) => party.type === 'employee'),
                categories,
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site'),
                report,
              };
            },
          },
          {
            path: '/c/:companyId/project-reports',
            element: <ProjectReportsPage />,
            loader: async ({ params, request }): Promise<ProjectReportsPageData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const tabParam = search.get('tab');
              const initialTab: ProjectReportTabKey =
                tabParam === 'variance' ||
                  tabParam === 'billing' ||
                  tabParam === 'contractors' ||
                  tabParam === 'profitability'
                  ? tabParam
                  : 'costs';
              const company = await getCompanySummary(id);
              const [years, projects, report] = await Promise.all([
                listFinancialYears(id),
                projectsFor(company),
                getProjectReport(id, {
                  projectId: search.get('projectId'),
                  siteId: search.get('siteId'),
                  periodId: search.get('periodId'),
                  fromDate: search.get('fromDate'),
                  toDate: search.get('toDate'),
                }),
              ]);
              return { company, years, projects, report, initialTab };
            },
          },
          {
            path: '/c/:companyId/general-ledger',
            element: <GeneralLedgerPage />,
            loader: async ({ params, request }): Promise<GeneralLedgerData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const [company, ledgers, dimensionValues] = await Promise.all([
                getCompanySummary(id),
                listLedgers(id),
                listDimensionValues(id),
              ]);
              const projects = await projectsFor(company);
              const ledger = ledgers.find((option) => option.id === search.get('ledger')) ?? null;
              const statement = ledger
                ? await getLedgerStatement(id, ledger.id, {
                  from: search.get('from'),
                  to: search.get('to'),
                  dimension: search.get('dimension'),
                  value: search.get('value'),
                })
                : null;
              return { company, ledgers, projects, dimensionValues, ledger, statement };
            },
          },
          {
            path: '/c/:companyId/dimensions',
            element: <CostDimensionsPage />,
            loader: async ({ params }): Promise<CostDimensionsData> => {
              await requireSession();
              const [company, values] = await Promise.all([
                getCompanySummary(params.companyId!),
                listDimensionValues(params.companyId!),
              ]);
              return { company, values };
            },
          },
          {
            path: '/c/:companyId/overview',
            element: <CompanyOverviewPage />,
            loader: async ({ params }): Promise<CompanyOverviewData> => {
              await requireSession();
              const companyId = params.companyId!;
              const company = await getCompanySummary(companyId);
              const canViewAcct = can(company.role, 'accounting', 'view');
              const canApprove = can(company.role, 'accounting', 'approve');
              const canViewProj = can(company.role, 'projects', 'view');
              const isPm = false;
              const today = todayInIndia();

              const [
                cashPosition,
                bills,
                invoices,
                projects,
                approvals,
                recurringReminders,
                bankAccountsRes,
                parties,
                ledgers,
                taxCodes,
                tdsSections,
                financialYears,
              ] = await Promise.all([
                canViewAcct
                  ? getCompanyCashPosition(companyId).catch(() => null)
                  : Promise.resolve(null),
                canViewAcct && !isPm
                  ? listBills(companyId, { limit: 200 }).catch(() => [])
                  : Promise.resolve([]),
                canViewAcct && !isPm
                  ? listInvoices(companyId, { limit: 200 }).catch(() => [])
                  : Promise.resolve([]),
                canViewProj ? listProjects(companyId).catch(() => []) : Promise.resolve([]),
                canApprove ? listApprovalInbox(companyId).catch(() => []) : Promise.resolve([]),
                canViewAcct && !isPm
                  ? listRecurringReminders(companyId, today).catch(() => [])
                  : Promise.resolve([]),
                canViewAcct
                  ? listBankAccounts(companyId).catch(() => ({ accounts: [] }))
                  : Promise.resolve({ accounts: [] }),
                canViewAcct ? listParties(companyId).catch(() => []) : Promise.resolve([]),
                canViewAcct
                  ? listLedgers(companyId, { includeBalances: false }).catch(() => [])
                  : Promise.resolve([]),
                canViewAcct ? listTaxCodes(companyId).catch(() => []) : Promise.resolve([]),
                canViewAcct
                  ? listTdsSections(companyId, true).catch(() => [])
                  : Promise.resolve([]),
                canViewAcct ? listFinancialYears(companyId).catch(() => []) : Promise.resolve([]),
              ]);

              return {
                company,
                cashPosition,
                bills,
                invoices,
                projects,
                approvals,
                recurringReminders,
                bankAccounts: bankAccountsRes.accounts,
                parties,
                ledgers,
                taxCodes,
                tdsSections,
                financialYears,
              };
            },
          },
          {
            path: '/c/:companyId/ledgers',
            element: <LedgersPage />,
            loader: async ({ params }): Promise<LedgersData> => {
              await requireSession();
              const [company, ledgers, groups, taxCodes] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!),
                listLedgerGroups(params.companyId!),
                listTaxCodes(params.companyId!).catch(() => []),
              ]);
              return { company, ledgers, groups, taxCodes };
            },
          },
          {
            path: '/c/:companyId/banking',
            element: <BankAccountsPage />,
            loader: async ({ params }): Promise<BankAccountsData> => {
              await requireSession();
              const [company, listResponse, ledgers, transfers] = await Promise.all([
                getCompanySummary(params.companyId!),
                listBankAccounts(params.companyId!),
                listLedgers(params.companyId!),
                listAccountTransfers(params.companyId!),
              ]);
              const linkedIds = new Set(listResponse.accounts.map((account) => account.ledgerId));
              const availableAssetLedgers = ledgers.filter(
                (ledger) => ledger.nature === 'asset' && !linkedIds.has(ledger.id),
              );
              return {
                company,
                accounts: listResponse.accounts,
                totals: listResponse.totals,
                availableAssetLedgers,
                transfers,
              };
            },
          },
          {
            path: '/c/:companyId/banking/cheques',
            element: <ChequeRegisterPage />,
            loader: async ({ params }): Promise<ChequeRegisterData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, accountsRes, initialRegister] = await Promise.all([
                getCompanySummary(id),
                listBankAccounts(id),
                listChequeRegister(id),
              ]);
              return { company, accounts: accountsRes.accounts, initialRegister };
            },
          },
          {
            path: '/c/:companyId/banking/:accountId',
            element: <BankAccountPage />,
            loader: async ({ params, request }): Promise<BankAccountData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const search = new URL(request.url).searchParams;
              const [history, audit, accountsRes] = await Promise.all([
                getBankAccountHistory(company.id, params.accountId!, {
                  from: search.get('from'),
                  to: search.get('to'),
                }),
                getBankAccountAudit(company.id, params.accountId!),
                listBankAccounts(company.id, { activeOnly: true }),
              ]);
              return { company, history, audit, activeAccounts: accountsRes.accounts };
            },
          },
          {
            path: '/c/:companyId/banking/:accountId/reconcile',
            element: <ReconciliationPage />,
            loader: async ({ params, request }): Promise<ReconciliationData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const importId = new URL(request.url).searchParams.get('importId') ?? undefined;
              const [reconciliation, ledgers] = await Promise.all([
                getBankReconciliation(company.id, params.accountId!, { importId }),
                listLedgers(company.id),
              ]);
              return { company, reconciliation, ledgers };
            },
          },
          {
            path: '/c/:companyId/cash-position',
            element: <CompanyCashPositionPage />,
            loader: async ({ params, request }): Promise<CompanyCashPositionData> => {
              await requireSession();
              const id = params.companyId!;
              const asAt = new URL(request.url).searchParams.get('asAt');
              const [company, report] = await Promise.all([
                getCompanySummary(id),
                getCompanyCashPosition(id, { asAt }),
              ]);
              return { company, report };
            },
          },
          {
            path: '/c/:companyId/ledgers/:ledgerId',
            element: <LedgerPage />,
            loader: async ({ params, request }): Promise<LedgerData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const search = new URL(request.url).searchParams;
              const [ledger, groups, taxCodes, history, statement] = await Promise.all([
                getLedger(company.id, params.ledgerId!),
                listLedgerGroups(company.id),
                listTaxCodes(company.id).catch(() => []),
                getLedgerHistory(company.id, params.ledgerId!),
                getLedgerStatement(company.id, params.ledgerId!, {
                  from: search.get('from'),
                  to: search.get('to'),
                }),
              ]);
              return { company, ledger, groups, taxCodes, history, statement };
            },
          },
          {
            path: '/c/:companyId/bills',
            element: <BillsPage />,
            loader: async ({ params }): Promise<BillsData> => {
              const id = params.companyId!;
              const [, company] = await Promise.all([requireSession(), getCompanySummary(id)]);
              const generated = await generateDueRecurringBills(company);
              const [bills, reminders] = await Promise.all([
                listBills(company.id, { limit: 200 }),
                listRecurringReminders(company.id, todayInIndia()),
              ]);
              return { company, bills, reminders, generated };
            },
          },
          {
            path: '/c/:companyId/recurring-bills',
            element: <RecurringBillsPage />,
            loader: async ({ params }): Promise<RecurringBillsData> => {
              await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              const generated = await generateDueRecurringBills(company);
              const [templates, reminders, parties, ledgers, projects] = await Promise.all([
                listRecurringBills(id),
                listRecurringReminders(id, todayInIndia()),
                listParties(id),
                listLedgers(id),
                projectsFor(company),
              ]);
              return {
                company,
                templates,
                reminders,
                generated,
                suppliers: parties.filter(
                  (party) => party.active && BILLABLE_PARTY_TYPES.has(party.type),
                ),
                ledgers,
                projects,
              };
            },
          },
          {
            path: '/c/:companyId/payments',
            element: <PaymentsPage />,
            loader: async ({ params }): Promise<PaymentsData> => {
              await requireSession();
              const [company, payments] = await Promise.all([
                getCompanySummary(params.companyId!),
                listPayments(params.companyId!),
              ]);
              return { company, payments };
            },
          },
          {
            path: '/c/:companyId/retention-payable',
            element: <RetentionPayablePage />,
            loader: async ({ params }): Promise<RetentionPayableData> => {
              await requireSession();
              const [company, rows] = await Promise.all([
                getCompanySummary(params.companyId!),
                listPayableRetention(params.companyId!),
              ]);
              return { company, rows };
            },
          },
          {
            path: '/c/:companyId/payables',
            element: <PayablesPage />,
            loader: async ({ params }): Promise<PayablesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, bills, ledgers, bankAccountsRes] = await Promise.all([
                getCompanySummary(id),
                listPayables(id),
                listLedgers(id, { includeBalances: false }).catch(() => []),
                listBankAccounts(id).catch(() => ({ accounts: [] })),
              ]);
              return {
                company,
                bills,
                assetLedgers: ledgers.filter((l) => l.nature === 'asset'),
                bankAccounts: bankAccountsRes.accounts,
              };
            },
          },
          {
            path: '/c/:companyId/payments/new',
            element: <PaymentFormPage />,
            loader: async ({ params, request }): Promise<PaymentFormData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, parties, ledgers] = await Promise.all([
                getCompanySummary(id),
                listParties(id),
                listLedgers(id),
              ]);
              if (!can(company.role, 'accounting', 'post')) {
                throw redirect(`/c/${company.id}/payments`);
              }
              const suppliers = parties.filter(
                (party) =>
                  party.active &&
                  ['supplier', 'subcontractor', 'labour_contractor', 'other'].includes(party.type),
              );
              const search = new URL(request.url).searchParams;
              const presetSupplier = suppliers.find((party) => party.id === search.get('partyId'));
              return {
                company,
                suppliers,
                ledgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
                preset: presetSupplier
                  ? {
                    supplier: presetSupplier,
                    openBills: await listOpenBills(id, presetSupplier.id),
                    billId: search.get('billId'),
                  }
                  : null,
              };
            },
          },
          {
            path: '/c/:companyId/payments/:paymentId',
            element: <PaymentPage />,
            loader: async ({ params }): Promise<PaymentData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, payment, history, attachments] = await Promise.all([
                getCompanySummary(id),
                getPayment(id, params.paymentId!),
                getPaymentHistory(id, params.paymentId!),
                listPaymentAttachments(id, params.paymentId!),
              ]);
              return { company, payment, history, attachments };
            },
          },
          {
            path: '/c/:companyId/bills/new',
            element: <BillFormPage />,
            loader: async ({ params, request }): Promise<BillFormData> => {
              await requireSession();
              const copyOf = new URL(request.url).searchParams.get('copyOf');
              const data = await billFormData(params.companyId!, null, copyOf);
              if (!can(data.company.role, 'accounting', 'create')) {
                throw redirect(`/c/${data.company.id}/bills`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/bills/:billId/edit',
            element: <BillFormPage />,
            loader: async ({ params }): Promise<BillFormData> => {
              await requireSession();
              const data = await billFormData(params.companyId!, params.billId!);
              if (
                (data.draft?.status !== 'draft' && data.draft?.status !== 'rejected') ||
                !can(data.company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${data.company.id}/bills/${params.billId}`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/bills/:billId',
            element: <BillPage />,
            loader: async ({ params }): Promise<BillData> => {
              const session = await requireSession();
              const id = params.companyId!;
              const [company, bill, history, attachments, tdsSections] = await Promise.all([
                getCompanySummary(id),
                getBill(id, params.billId!),
                getBillHistory(id, params.billId!),
                listBillAttachments(id, params.billId!),
                listTdsSections(id).catch(() => []),
              ]);
              const [ledgers, postedVoucher] = await Promise.all([
                (bill.status === 'approved' || bill.status === 'posted') &&
                  can(company.role, 'accounting', 'post')
                  ? listLedgers(id)
                  : [],
                bill.status === 'posted' && bill.voucher?.id
                  ? getVoucher(id, bill.voucher.id).catch(() => null)
                  : null,
              ]);
              return {
                company,
                bill,
                history,
                attachments,
                userId: session.user.id,
                ledgers,
                tdsSections,
                reversedBy: postedVoucher?.reversedBy ?? null,
              };
            },
          },
          {
            path: '/c/:companyId/invoices',
            element: <InvoicesPage />,
            loader: async ({ params }): Promise<InvoicesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, invoices, ledgers, bankAccountsRes] = await Promise.all([
                getCompanySummary(id),
                listInvoices(id, { limit: 200 }),
                listLedgers(id, { includeBalances: false }).catch(() => []),
                listBankAccounts(id).catch(() => ({ accounts: [] })),
              ]);
              return {
                company,
                invoices,
                assetLedgers: ledgers.filter((l) => l.nature === 'asset'),
                bankAccounts: bankAccountsRes.accounts,
              };
            },
          },
          {
            path: '/c/:companyId/invoices/new',
            element: <InvoiceFormPage />,
            loader: async ({ params, request }): Promise<InvoiceFormData> => {
              await requireSession();
              const copyOf = new URL(request.url).searchParams.get('copyOf');
              const data = await invoiceFormData(params.companyId!, null, copyOf);
              if (!can(data.company.role, 'accounting', 'create')) {
                throw redirect(`/c/${data.company.id}/invoices`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/invoices/:invoiceId/edit',
            element: <InvoiceFormPage />,
            loader: async ({ params }): Promise<InvoiceFormData> => {
              await requireSession();
              const data = await invoiceFormData(params.companyId!, params.invoiceId!);
              if (
                (data.draft?.status !== 'draft' && data.draft?.status !== 'rejected') ||
                !can(data.company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${data.company.id}/invoices/${params.invoiceId}`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/invoices/:invoiceId',
            element: <InvoicePage />,
            loader: async ({ params }): Promise<InvoiceData> => {
              const session = await requireSession();
              const id = params.companyId!;
              const [company, invoice, history, attachments, template, bankResp] =
                await Promise.all([
                  getCompanySummary(id),
                  getInvoice(id, params.invoiceId!),
                  getInvoiceHistory(id, params.invoiceId!),
                  listInvoiceAttachments(id, params.invoiceId!),
                  getDocumentTemplate(id, 'invoice').catch(() => null),
                  listBankAccounts(id, { activeOnly: true, accountType: 'bank' }).catch(() => null),
                ]);
              const [ledgers, unallocatedReceipts, postedVoucher] = await Promise.all([
                (invoice.status === 'approved' || invoice.status === 'posted') &&
                  can(company.role, 'accounting', 'post')
                  ? listLedgers(id)
                  : [],
                invoice.status === 'posted' && can(company.role, 'accounting', 'post')
                  ? listReceipts(id, { partyId: invoice.partyId, unallocatedOnly: true })
                  : [],
                invoice.status === 'posted' && invoice.voucher?.id
                  ? getVoucher(id, invoice.voucher.id).catch(() => null)
                  : null,
              ]);
              const bankDetails = formatPrimaryBankDetails(bankResp?.accounts ?? []);
              return {
                company,
                invoice,
                history,
                attachments,
                userId: session.user.id,
                ledgers,
                unallocatedReceipts,
                template,
                bankDetails,
                reversedBy: postedVoucher?.reversedBy ?? null,
              };
            },
          },
          {
            path: '/c/:companyId/retention-releases/:releaseId',
            element: <RetentionReleasePage />,
            loader: async ({ params }): Promise<RetentionReleaseData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, release, history] = await Promise.all([
                getCompanySummary(id),
                getRetentionRelease(id, params.releaseId!),
                getRetentionReleaseHistory(id, params.releaseId!),
              ]);
              return { company, release, history };
            },
          },
          {
            path: '/c/:companyId/receipts',
            element: <ReceiptsPage />,
            loader: async ({ params }): Promise<ReceiptsData> => {
              await requireSession();
              const [company, receipts] = await Promise.all([
                getCompanySummary(params.companyId!),
                listReceipts(params.companyId!),
              ]);
              return { company, receipts };
            },
          },
          {
            path: '/c/:companyId/receipts/new',
            element: <ReceiptFormPage />,
            loader: async ({ params, request }): Promise<ReceiptFormData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, parties, ledgers, projects] = await Promise.all([
                getCompanySummary(id),
                listParties(id),
                listLedgers(id),
                listProjects(id).catch(() => []),
              ]);
              if (!can(company.role, 'accounting', 'post')) {
                throw redirect(`/c/${company.id}/receipts`);
              }
              const customers = parties.filter(
                (party) => party.active && isInvoiceableParty(party.type),
              );
              const search = new URL(request.url).searchParams;
              const presetCustomer = customers.find((party) => party.id === search.get('partyId'));
              return {
                company,
                customers,
                ledgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
                projects: projects.filter((project) => project.status !== 'closed'),
                presetProjectId: search.get('projectId'),
                preset: presetCustomer
                  ? {
                    customer: presetCustomer,
                    openInvoices: await listOpenInvoices(id, presetCustomer.id),
                    invoiceId: search.get('invoiceId'),
                  }
                  : null,
              };
            },
          },
          {
            path: '/c/:companyId/receipts/:receiptId',
            element: <ReceiptPage />,
            loader: async ({ params }): Promise<ReceiptData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, receipt, history, attachments] = await Promise.all([
                getCompanySummary(id),
                getReceipt(id, params.receiptId!),
                getReceiptHistory(id, params.receiptId!),
                listReceiptAttachments(id, params.receiptId!),
              ]);
              return { company, receipt, history, attachments };
            },
          },
          {
            path: '/c/:companyId/netting',
            element: <NettingsPage />,
            loader: async ({ params }): Promise<NettingsData> => {
              await requireSession();
              const [company, nettings] = await Promise.all([
                getCompanySummary(params.companyId!),
                listNettings(params.companyId!),
              ]);
              return { company, nettings };
            },
          },
          {
            path: '/c/:companyId/netting/new',
            element: <NettingFormPage />,
            loader: async ({ params, request }): Promise<NettingFormData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, allParties] = await Promise.all([
                getCompanySummary(id),
                listParties(id),
              ]);
              if (!can(company.role, 'accounting', 'create')) {
                throw redirect(`/c/${company.id}/netting`);
              }
              const activeParties = allParties.filter((party) => party.active);
              const search = new URL(request.url).searchParams;
              const presetParty =
                activeParties.find((party) => party.id === search.get('partyId')) ?? null;
              const initialOpenItems = presetParty
                ? await listNettingOpenItems(id, presetParty.id)
                : { payables: [], receivables: [] };
              return {
                company,
                parties: activeParties,
                presetParty,
                initialOpenItems,
                draft: null,
              };
            },
          },
          {
            path: '/c/:companyId/netting/:nettingId/edit',
            element: <NettingFormPage />,
            loader: async ({ params }): Promise<NettingFormData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, allParties, draft] = await Promise.all([
                getCompanySummary(id),
                listParties(id),
                getNetting(id, params.nettingId!),
              ]);
              if (
                (draft.status !== 'draft' && draft.status !== 'rejected') ||
                !can(company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${company.id}/netting/${params.nettingId}`);
              }
              const initialOpenItems = await listNettingOpenItems(id, draft.partyId);
              return {
                company,
                parties: allParties.filter((party) => party.active || party.id === draft.partyId),
                presetParty: null,
                initialOpenItems,
                draft,
              };
            },
          },
          {
            path: '/c/:companyId/netting/:nettingId',
            element: <NettingPage />,
            loader: async ({ params }): Promise<NettingData> => {
              const session = await requireSession();
              const id = params.companyId!;
              const [company, netting, history] = await Promise.all([
                getCompanySummary(id),
                getNetting(id, params.nettingId!),
                getNettingHistory(id, params.nettingId!),
              ]);
              return { company, netting, history, userId: session.user.id };
            },
          },
          {
            path: '/c/:companyId/expenses',
            element: <OfficeExpensesPage />,
            loader: async ({ params }): Promise<OfficeExpensesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, expenses, categories, ledgers, dimensionValues, taxCodes] =
                await Promise.all([
                  getCompanySummary(id),
                  listOfficeExpenses(id, { limit: 200 }),
                  listExpenseCategories(id),
                  listLedgers(id),
                  listDimensionValues(id),
                  listTaxCodes(id).catch(() => []),
                ]);
              const projects = await projectsFor(company);
              return {
                company,
                expenses,
                categories,
                expenseLedgers: ledgers.filter((ledger) => ledger.nature === 'expense'),
                departments: dimensionValues.filter(
                  (value) => value.kind === 'department' && value.active,
                ),
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
                taxCodes,
              };
            },
          },
          {
            path: '/c/:companyId/expense-categories',
            element: <ExpenseCategoriesPage />,
            loader: async ({ params }): Promise<ExpenseCategoriesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, categories, ledgers, dimensionValues, taxCodes] = await Promise.all([
                getCompanySummary(id),
                listExpenseCategories(id),
                listLedgers(id),
                listDimensionValues(id),
                listTaxCodes(id).catch(() => []),
              ]);
              const projects = await projectsFor(company);
              return {
                company,
                categories,
                expenseLedgers: ledgers.filter((ledger) => ledger.nature === 'expense'),
                departments: dimensionValues.filter(
                  (value) => value.kind === 'department' && value.active,
                ),
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
                taxCodes,
              };
            },
          },
          {
            path: '/c/:companyId/expense-policies',
            element: <ExpensePoliciesPage />,
            loader: async ({ params }): Promise<ExpensePoliciesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, policies, grades, categories] = await Promise.all([
                getCompanySummary(id),
                listExpensePolicies(id),
                listEmployeeGrades(id),
                listExpenseCategories(id),
              ]);
              return { company, policies, grades, categories };
            },
          },
          {
            path: '/c/:companyId/expenses/new',
            element: <OfficeExpenseFormPage />,
            loader: async ({ params, request }): Promise<OfficeExpenseFormData> => {
              await requireSession();
              const copyOf = new URL(request.url).searchParams.get('copyOf');
              const data = await officeExpenseFormData(params.companyId!, null, copyOf);
              if (!can(data.company.role, 'accounting', 'create')) {
                throw redirect(`/c/${data.company.id}/expenses`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/expenses/:expenseId/edit',
            element: <OfficeExpenseFormPage />,
            loader: async ({ params }): Promise<OfficeExpenseFormData> => {
              await requireSession();
              const data = await officeExpenseFormData(params.companyId!, params.expenseId!);
              if (
                (data.draft?.status !== 'draft' && data.draft?.status !== 'rejected') ||
                !can(data.company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${data.company.id}/expenses/${params.expenseId}`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/expenses/:expenseId',
            element: <OfficeExpensePage />,
            loader: async ({ params }): Promise<OfficeExpenseData> => {
              const session = await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              const [expense, history, attachments, ledgers] = await Promise.all([
                getOfficeExpense(id, params.expenseId!),
                getOfficeExpenseHistory(id, params.expenseId!),
                listOfficeExpenseAttachments(id, params.expenseId!),
                can(company.role, 'accounting', 'post') ? listLedgers(id) : [],
              ]);
              const postedVoucher =
                expense.status === 'posted' && expense.voucher?.id
                  ? await getVoucher(id, expense.voucher.id).catch(() => null)
                  : null;
              return {
                company,
                expense,
                history,
                attachments,
                userId: session.user.id,
                ledgers,
                reversedBy: postedVoucher?.reversedBy ?? null,
              };
            },
          },
          {
            path: '/c/:companyId/tada-grades',
            element: <TadaGradesPage />,
            loader: async ({ params }): Promise<TadaGradesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, grades] = await Promise.all([
                getCompanySummary(id),
                listEmployeeGrades(id),
              ]);
              return { company, grades };
            },
          },
          {
            path: '/c/:companyId/claims',
            element: <ClaimsPage />,
            loader: async ({ params }): Promise<ClaimsData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, claims, parties] = await Promise.all([
                getCompanySummary(id),
                listExpenseClaims(id, { limit: 200 }),
                listParties(id),
              ]);
              return {
                company,
                claims,
                employees: parties.filter((party) => party.type === 'employee'),
              };
            },
          },
          {
            path: '/c/:companyId/claims/new',
            element: <ClaimFormPage />,
            loader: async ({ params }): Promise<ClaimFormData> => {
              await requireSession();
              const data = await claimFormData(params.companyId!, null);
              if (!can(data.company.role, 'accounting', 'create')) {
                throw redirect(`/c/${data.company.id}/claims`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/claims/:claimId/edit',
            element: <ClaimFormPage />,
            loader: async ({ params }): Promise<ClaimFormData> => {
              await requireSession();
              const data = await claimFormData(params.companyId!, params.claimId!);
              if (
                !data.draft ||
                !isClaimEditable(data.draft.status) ||
                !can(data.company.role, 'accounting', 'edit')
              ) {
                throw redirect(`/c/${data.company.id}/claims/${params.claimId}`);
              }
              return data;
            },
          },
          {
            path: '/c/:companyId/claims/:claimId',
            element: <ClaimPage />,
            loader: async ({ params }): Promise<ClaimData> => {
              const session = await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              const canPost = can(company.role, 'accounting', 'post');
              const [claim, history, attachments, ledgers, template] = await Promise.all([
                getExpenseClaim(id, params.claimId!),
                getExpenseClaimHistory(id, params.claimId!),
                listExpenseClaimAttachments(id, params.claimId!),
                canPost ? listLedgers(id) : [],
                getDocumentTemplate(id, 'expense_claim').catch(() => null),
              ]);
              const employeeAdvances =
                canPost && claim.status === 'approved'
                  ? await listEmployeeAdvances(id, { employeeId: claim.employeeId })
                  : [];
              return {
                company,
                claim,
                history,
                attachments,
                userId: session.user.id,
                ledgers,
                openAdvances: employeeAdvances.filter((adv) => adv.outstandingPaise > 0),
                template,
              };
            },
          },
          {
            path: '/c/:companyId/employee-advances',
            element: <EmployeeAdvancesPage />,
            loader: async ({ params }): Promise<EmployeeAdvancesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, advances, parties] = await Promise.all([
                getCompanySummary(id),
                listEmployeeAdvances(id),
                listParties(id),
              ]);
              return {
                company,
                advances,
                employees: parties.filter((party) => party.type === 'employee'),
              };
            },
          },
          {
            path: '/c/:companyId/employee-advances/new',
            element: <EmployeeAdvanceFormPage />,
            loader: async ({ params, request }): Promise<EmployeeAdvanceFormData> => {
              await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              if (!can(company.role, 'accounting', 'post')) {
                throw redirect(`/c/${company.id}/employee-advances`);
              }
              const [parties, ledgers, dimensionValues, projects] = await Promise.all([
                listParties(id),
                listLedgers(id),
                listDimensionValues(id),
                projectsFor(company),
              ]);
              const employees = parties.filter(
                (party) => party.type === 'employee' && party.active,
              );
              const presetId = new URL(request.url).searchParams.get('employeeId');
              const presetEmployee = presetId
                ? (employees.find((party) => party.id === presetId) ?? null)
                : null;
              return {
                company,
                employees,
                assetLedgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
                departments: dimensionValues.filter(
                  (value) => value.kind === 'department' && value.active,
                ),
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
                presetEmployee,
              };
            },
          },
          {
            path: '/c/:companyId/employee-advances/:advanceId',
            element: <EmployeeAdvancePage />,
            loader: async ({ params }): Promise<EmployeeAdvanceData> => {
              await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              const [advance, history, ledgers] = await Promise.all([
                getEmployeeAdvance(id, params.advanceId!),
                getEmployeeAdvanceHistory(id, params.advanceId!),
                can(company.role, 'accounting', 'post') ? listLedgers(id) : [],
              ]);
              return {
                company,
                advance,
                history,
                assetLedgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
              };
            },
          },
          {
            path: '/c/:companyId/reimbursements',
            element: <ReimbursementsPage />,
            loader: async ({ params }): Promise<ReimbursementsData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, payableClaims, reimbursements, parties] = await Promise.all([
                getCompanySummary(id),
                listPayableClaims(id),
                listEmployeeReimbursements(id),
                listParties(id),
              ]);
              return {
                company,
                payableClaims,
                reimbursements,
                employees: parties.filter((party) => party.type === 'employee'),
              };
            },
          },
          {
            path: '/c/:companyId/reimbursements/new',
            element: <ReimbursementFormPage />,
            loader: async ({ params, request }): Promise<ReimbursementFormData> => {
              await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              if (!can(company.role, 'accounting', 'post')) {
                throw redirect(`/c/${company.id}/reimbursements`);
              }
              const [parties, payableClaims, ledgers] = await Promise.all([
                listParties(id),
                listPayableClaims(id),
                listLedgers(id),
              ]);
              const employeesWithPayables = new Set(payableClaims.map((claim) => claim.employeeId));
              const employees = parties.filter(
                (party) =>
                  party.type === 'employee' &&
                  (party.active || employeesWithPayables.has(party.id)),
              );
              const search = new URL(request.url).searchParams;
              const presetClaimId = search.get('claimId');
              const presetClaim = presetClaimId
                ? payableClaims.find((claim) => claim.claimId === presetClaimId)
                : undefined;
              const presetEmployeeId = search.get('employeeId') ?? presetClaim?.employeeId ?? null;
              const presetEmployee = presetEmployeeId
                ? (employees.find((party) => party.id === presetEmployeeId) ?? null)
                : null;
              return {
                company,
                employees,
                payableClaims,
                assetLedgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
                liabilityLedgers: ledgers.filter((ledger) => ledger.nature === 'liability'),
                expenseLedgers: ledgers.filter((ledger) => ledger.nature === 'expense'),
                presetEmployee,
                presetClaimId,
              };
            },
          },
          {
            path: '/c/:companyId/reimbursements/:reimbursementId',
            element: <ReimbursementPage />,
            loader: async ({ params }): Promise<ReimbursementData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, reimbursement, history] = await Promise.all([
                getCompanySummary(id),
                getEmployeeReimbursement(id, params.reimbursementId!),
                getEmployeeReimbursementHistory(id, params.reimbursementId!),
              ]);
              return { company, reimbursement, history };
            },
          },
          {
            path: '/c/:companyId/petty-cash',
            element: <PettyCashPage />,
            loader: async ({ params }): Promise<PettyCashData> => {
              await requireSession();
              const id = params.companyId!;
              const company = await getCompanySummary(id);
              const canManage = canManagePettyCashFund(company.role);
              const [funds, parties, ledgers, dimensionValues, projects] = await Promise.all([
                listPettyCashFunds(id),
                listParties(id),
                canManage ? listLedgers(id) : [],
                canManage ? listDimensionValues(id) : [],
                canManage ? projectsFor(company) : [],
              ]);
              return {
                company,
                funds,
                employees: parties.filter((party) => party.type === 'employee'),
                assetLedgers: ledgers.filter((ledger) => ledger.nature === 'asset'),
                departments: dimensionValues.filter(
                  (value) => value.kind === 'department' && value.active,
                ),
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
              };
            },
          },
          {
            path: '/c/:companyId/petty-cash/:fundId',
            element: <PettyCashFundPage />,
            loader: async ({ params }): Promise<PettyCashFundData> => {
              await requireSession();
              const id = params.companyId!;
              const fundId = params.fundId!;
              const company = await getCompanySummary(id);
              const needsFormLookups =
                canManagePettyCashFund(company.role) || canRecordPettyCash(company.role);
              const [
                fund,
                allFunds,
                history,
                attachmentsByEntry,
                parties,
                ledgers,
                categories,
                dimensionValues,
                projects,
              ] = await Promise.all([
                getPettyCashFund(id, fundId),
                canManagePettyCashFund(company.role) ? listPettyCashFunds(id) : [],
                getPettyCashFundHistory(id, fundId),
                listPettyCashFundAttachments(id, fundId).catch(() => ({})),
                needsFormLookups ? listParties(id) : [],
                needsFormLookups ? listLedgers(id) : [],
                canRecordPettyCash(company.role) ? listExpenseCategories(id) : [],
                needsFormLookups ? listDimensionValues(id) : [],
                needsFormLookups ? projectsFor(company) : [],
              ]);
              return {
                company,
                fund,
                allFunds,
                history,
                attachmentsByEntry,
                employees: parties.filter((party) => party.type === 'employee'),
                clients: parties.filter((party) => party.active && isInvoiceableParty(party.type)),
                ledgers,
                categories,
                departments: dimensionValues.filter(
                  (value) => value.kind === 'department' && value.active,
                ),
                projects,
                sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
              };
            },
          },
          {
            path: '/c/:companyId/billable-costs',
            element: <BillableCostsPage />,
            loader: async ({ params, request }): Promise<BillableCostsData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const viewParam = search.get('view');
              const view = isBillableCostView(viewParam) ? viewParam : 'billable';
              const clientId = search.get('clientId') || null;
              const projectId = search.get('projectId') || null;
              const sourceParam = search.get('sourceType');
              const sourceType = isBillableCostSourceType(sourceParam) ? sourceParam : null;
              const company = await getCompanySummary(id);
              const canCreateInvoices = can(company.role, 'accounting', 'create');
              const [data, parties, projects, ledgers, defaults] = await Promise.all([
                listBillableCosts(id, { view, clientId, projectId, sourceType }),
                listParties(id),
                projectsFor(company),
                canCreateInvoices ? listLedgers(id) : Promise.resolve([]),
                canCreateInvoices
                  ? getInvoiceDefaults(id).catch(() => ({ companyStateCode: '' }))
                  : Promise.resolve({ companyStateCode: '' }),
              ]);
              return {
                company,
                data,
                clients: parties.filter(
                  (party) =>
                    (party.active && isInvoiceableParty(party.type)) || party.id === clientId,
                ),
                projects,
                incomeLedgers: ledgers.filter((ledger) => ledger.nature === 'income'),
                companyStateCode: defaults.companyStateCode,
              };
            },
          },
          {
            path: '/c/:companyId/approvals',
            element: <ApprovalsPage />,
            loader: async ({ params }): Promise<ApprovalsData> => {
              await requireSession();
              const companyId = params.companyId!;
              const [company, entries, editRequests] = await Promise.all([
                getCompanySummary(companyId),
                listCompanyApprovals(companyId, 'all'),
                listEditRequests(companyId),
              ]);
              return { company, entries, editRequests };
            },
          },
          {
            path: '/c/:companyId/approval-workflows',
            element: <ApprovalWorkflowsPage />,
            loader: async ({ params }): Promise<ApprovalWorkflowsData> => {
              await requireSession();
              const [company, workflows] = await Promise.all([
                getCompanySummary(params.companyId!),
                listApprovalWorkflows(params.companyId!),
              ]);
              return { company, workflows, projects: await projectsFor(company) };
            },
          },
          {
            path: '/c/:companyId/document-templates',
            element: <DocumentTemplatesPage />,
            loader: async ({ params }): Promise<DocumentTemplatesData> => {
              await requireSession();
              const id = params.companyId!;
              const [company, templates, bankResp] = await Promise.all([
                getCompanySummary(id),
                listDocumentTemplates(id),
                listBankAccounts(id, { activeOnly: true, accountType: 'bank' }).catch(() => null),
              ]);
              const historyPairs = await Promise.all(
                templates.map(
                  async (tpl) =>
                    [
                      tpl.documentType,
                      await getDocumentTemplateHistory(id, tpl.documentType).catch(() => []),
                    ] as const,
                ),
              );
              return {
                company,
                templates,
                bankAccounts: bankResp?.accounts ?? [],
                histories: Object.fromEntries(historyPairs) as Record<
                  DocumentTemplateType,
                  AuditEntry[]
                >,
              };
            },
          },
          {
            path: '/c/:companyId/parties',
            element: <PartiesPage />,
            loader: async ({ params }): Promise<PartiesData> => {
              await requireSession();
              const [company, parties] = await Promise.all([
                getCompanySummary(params.companyId!),
                listParties(params.companyId!),
              ]);
              return { company, parties };
            },
          },
          {
            path: '/c/:companyId/parties/new',
            element: <PartyFormPage />,
            loader: async ({ params }): Promise<PartyData> => {
              await requireSession();
              const [company, grades, taxCodes, tdsSections] = await Promise.all([
                getCompanySummary(params.companyId!),
                listEmployeeGrades(params.companyId!),
                listTaxCodes(params.companyId!).catch(() => []),
                listTdsSections(params.companyId!).catch(() => []),
              ]);
              return {
                company,
                party: null,
                history: [],
                documents: null,
                ledger: null,
                nettings: [],
                advances: [],
                payableClaims: [],
                reimbursements: [],
                grades,
                taxCodes,
                tdsSections,
              };
            },
          },
          {
            path: '/c/:companyId/parties/:partyId',
            element: <PartyFormPage />,
            loader: async ({ params }): Promise<PartyData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const [party, history, ledger, nettings, documents, grades, taxCodes, tdsSections] =
                await Promise.all([
                  getParty(company.id, params.partyId!),
                  getPartyHistory(company.id, params.partyId!),
                  getPartyLedger(company.id, params.partyId!),
                  listNettings(company.id, params.partyId!),
                  can(company.role, 'documents', 'view')
                    ? listPartyDocuments(company.id, params.partyId!)
                    : null,
                  listEmployeeGrades(company.id),
                  listTaxCodes(company.id).catch(() => []),
                  listTdsSections(company.id).catch(() => []),
                ]);
              const [advances, payableClaims, reimbursements] =
                party.type === 'employee'
                  ? await Promise.all([
                    listEmployeeAdvances(company.id, { employeeId: party.id }),
                    listPayableClaims(company.id, { employeeId: party.id }),
                    listEmployeeReimbursements(company.id, { employeeId: party.id }),
                  ])
                  : [[], [], []];
              return {
                company,
                party,
                history,
                ledger,
                nettings,
                advances,
                payableClaims,
                reimbursements,
                documents,
                grades,
                taxCodes,
                tdsSections,
              };
            },
          },
          {
            path: '/c/:companyId/projects',
            element: <ProjectsPage />,
            loader: async ({ params }): Promise<ProjectsData> => {
              const id = params.companyId!;
              const [, company] = await Promise.all([requireSession(), getCompanySummary(id)]);
              const canCreate = can(company.role, 'projects', 'create');
              const [projects, parties, people] = await Promise.all([
                listProjects(company.id),
                canCreate ? listParties(company.id) : [],
                canCreate ? listCompanyPeople(company.id) : [],
              ]);
              return {
                company,
                projects,
                customers: parties.filter(
                  (party) => party.active && isInvoiceableParty(party.type),
                ),
                people,
              };
            },
          },
          {
            path: '/c/:companyId/projects/:projectId',
            element: <ProjectPage />,
            loader: async ({ params }): Promise<ProjectData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const canEdit = can(company.role, 'projects', 'edit');
              const canBill = can(company.role, 'accounting', 'create');
              const canViewAccounting = can(company.role, 'accounting', 'view');
              const [
                project,
                costs,
                profitability,
                people,
                parties,
                history,
                materials,
                bills,
                ledgers,
                defaults,
                taxCodes,
              ] = await Promise.all([
                getProject(company.id, params.projectId!),
                getProjectCosts(company.id, params.projectId!),
                getProjectProfitability(company.id, params.projectId!),
                canEdit ? listCompanyPeople(company.id) : [],
                (canEdit || canBill) && canViewAccounting
                  ? listParties(company.id).catch(() => [])
                  : [],
                getProjectHistory(company.id, params.projectId!),
                canEdit ? listMaterials(company.id).catch(() => []) : [],
                canEdit && canViewAccounting ? listBills(company.id, { limit: 200 }).catch(() => []) : [],
                (canEdit || canBill) && canViewAccounting
                  ? listLedgers(company.id).catch(() => [])
                  : [],
                canBill
                  ? getInvoiceDefaults(company.id).catch(() => ({ companyStateCode: '' }))
                  : Promise.resolve({ companyStateCode: '' }),
                canEdit && canViewAccounting ? listTaxCodes(company.id).catch(() => []) : [],
              ]);
              return {
                company,
                project,
                costs,
                profitability,
                people,
                customers: parties.filter(
                  (party) =>
                    (party.active && isInvoiceableParty(party.type)) ||
                    party.id === project.clientId,
                ),
                contractors: parties.filter((party) => party.active && isLabourParty(party)),
                materials,
                suppliers: parties.filter((party) => party.active && party.type === 'supplier'),
                bills,
                incomeLedgers: ledgers.filter((ledger) => ledger.nature === 'income'),
                companyStateCode: defaults.companyStateCode,
                taxCodes,
                history,
              };
            },
          },
          {
            path: '/users',
            element: <UsersPage />,
            loader: async (): Promise<UsersData> => {
              const session = await requireUserManager();
              const [users, companies] = await Promise.all([
                listUsers(),
                manageableCompanies(session),
              ]);
              return { users, companies };
            },
          },
          {
            path: '/users/:id',
            element: <UserPage />,
            loader: async ({ params }): Promise<UserData> => {
              const session = await requireUserManager();
              const [user, companies] = await Promise.all([
                getUser(params.id!),
                manageableCompanies(session),
              ]);
              return { session, user, companies };
            },
          },
          {
            path: '/devices',
            element: <DevicesPage />,
            loader: async (): Promise<DevicesData> => {
              const session = await requireDeviceManager();
              const [devices, settings] = await Promise.all([listDevices(), getOfflineSettings()]);
              return { devices, settings, canEditLimits: session.user.isOwner };
            },
          },
        ],
      },
      { path: '/accept-invite', element: <AcceptInviteRoute />, loader: acceptInviteLoader },
      { path: '/status', element: <StatusPage /> },
    ],
  },
];

// The desktop app loads this build from file://, where only hash URLs can be routed.
const router =
  window.location.protocol === 'file:' ? createHashRouter(routes) : createBrowserRouter(routes);

setDeviceDeregisteredHandler(() => {
  void router.navigate('/register-device', { replace: true });
});

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');

createRoot(root).render(
  <StrictMode>
    <AppThemeProvider>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="en-in">
        <RouterProvider router={router} />
      </LocalizationProvider>
    </AppThemeProvider>
  </StrictMode>,
);
