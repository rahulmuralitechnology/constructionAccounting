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
  getLedger,
  getLedgerHistory,
  getOpeningBalanceHistory,
  getOpeningBalances,
  getProject,
  getProjectHistory,
  getTrialBalance,
  getProfitLoss,
  getBalanceSheet,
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
  listParties,
  getParty,
  getPartyHistory,
  listPartyDocuments,
  getPartyLedger,
  listDevices,
  listUsers,
  listVouchers,
  registerDevice,
  getBill,
  getBillHistory,
  listBillAttachments,
  listBills,
  listOpenBills,
  listPayments,
  listPayables,
  getPayment,
  getPaymentHistory,
  listApprovalInbox,
  listApprovalWorkflows,
} from './api';
import { AppLayout, type LayoutData } from './layout/AppLayout';
import { ChartPage, type ChartData } from './pages/chart/ChartPage';
import { CostDimensionsPage, type CostDimensionsData } from './pages/dimensions/CostDimensionsPage';
import {
  VoucherNumberingPage,
  type VoucherNumberingData,
} from './pages/vouchers/VoucherNumberingPage';
import { VoucherFormPage, type VoucherFormData } from './pages/vouchers/VoucherFormPage';
import { VoucherPage, type VoucherData } from './pages/vouchers/VoucherPage';
import { VouchersPage, type VouchersData } from './pages/vouchers/VouchersPage';
import {
  FinancialYearsPage,
  type FinancialYearsData,
} from './pages/financial-years/FinancialYearsPage';
import { DevicesPage } from './pages/devices/DevicesPage';
import { can, currentPeriod, todayInIndia, type CompanySummary } from '@ledgerworks/domain';
import { ApprovalsPage, type ApprovalsData } from './pages/approvals/ApprovalsPage';
import {
  ApprovalWorkflowsPage,
  type ApprovalWorkflowsData,
} from './pages/approvals/ApprovalWorkflowsPage';
import { BillFormPage, type BillFormData } from './pages/bills/BillFormPage';
import { BillPage, type BillData } from './pages/bills/BillPage';
import { BillsPage, type BillsData } from './pages/bills/BillsPage';
import { PaymentFormPage, type PaymentFormData } from './pages/payments/PaymentFormPage';
import { PaymentPage, type PaymentData } from './pages/payments/PaymentPage';
import { PaymentsPage, type PaymentsData } from './pages/payments/PaymentsPage';
import { PayablesPage, type PayablesData } from './pages/payables/PayablesPage';
import { PartiesPage, type PartiesData } from './pages/parties/PartiesPage';
import { PartyFormPage, type PartyData } from './pages/parties/PartyFormPage';
import { ProjectPage, type ProjectData } from './pages/projects/ProjectPage';
import { ProjectsPage, type ProjectsData } from './pages/projects/ProjectsPage';
import { AcceptInviteRoute, acceptInviteLoader } from './pages/AcceptInviteRoute';
import { CompaniesPage } from './pages/companies/CompaniesPage';
import { CompanyFormPage } from './pages/companies/CompanyFormPage';
import { ErrorPage } from './pages/ErrorPage';
import { ForgotPasswordRoute } from './pages/ForgotPasswordRoute';
import { HomePage, type HomeData } from './pages/HomePage';
import { LedgerPage, type LedgerData } from './pages/ledgers/LedgerPage';
import { LedgersPage, type LedgersData } from './pages/ledgers/LedgersPage';
import { LoginRoute } from './pages/LoginRoute';
import {
  OpeningBalancesPage,
  type OpeningBalancesData,
} from './pages/opening-balances/OpeningBalancesPage';
import { TrialBalancePage, type TrialBalanceData } from './pages/reports/TrialBalancePage';
import { ProfitLossPage, type ProfitLossData } from './pages/reports/ProfitLossPage';
import { BalanceSheetPage, type BalanceSheetData } from './pages/reports/BalanceSheetPage';
import { GeneralLedgerPage, type GeneralLedgerData } from './pages/reports/GeneralLedgerPage';
import { PeriodClosePage, type PeriodCloseData } from './pages/period-close/PeriodClosePage';
import { ResetPasswordRoute } from './pages/ResetPasswordRoute';
import { SecurityPage } from './pages/SecurityPage';
import { StatusPage } from './pages/StatusPage';
import { UserPage, type UserData } from './pages/users/UserPage';
import { UsersPage, type UsersData } from './pages/users/UsersPage';
import {
  ServerConnectionPage,
  type ServerConnectionData,
} from './pages/server/ServerConnectionPage';
import {
  loginLoader,
  requireAnySession,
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

/** Companies the viewer can grant access to: all active ones for the owner, else those they administer. */
async function manageableCompanies(session: SessionInfo) {
  const companies = await listMyCompanies();
  return companies.filter(
    (company) =>
      company.status === 'active' && (session.user.isOwner || company.role === 'company_admin'),
  );
}

/** Projects for tagging, or none when the viewer cannot see projects. */
const projectsFor = (company: CompanySummary) =>
  can(company.role, 'projects', 'view') ? listProjects(company.id) : Promise.resolve([]);

const BILLABLE_PARTY_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

async function billFormData(companyId: string, billId: string | null): Promise<BillFormData> {
  const [company, parties, ledgers, dimensionValues, draft] = await Promise.all([
    getCompanySummary(companyId),
    listParties(companyId),
    listLedgers(companyId),
    listDimensionValues(companyId),
    billId ? getBill(companyId, billId) : null,
  ]);
  const projects = await projectsFor(company);
  return {
    company,
    suppliers: parties.filter(
      (party) =>
        (party.active && BILLABLE_PARTY_TYPES.has(party.type)) || party.id === draft?.partyId,
    ),
    ledgers,
    projects,
    sites: dimensionValues.filter((value) => value.kind === 'site' && value.active),
    draft,
  };
}

const routes: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <LoginRoute />, loader: loginLoader },
      {
        path: '/server',
        element: <ServerConnectionPage />,
        loader: async (): Promise<ServerConnectionData> => {
          const server = window.ledgerworks?.server;
          if (!server) throw redirect('/');
          const [connection, addresses] = await Promise.all([
            server.connection(),
            server.addresses(),
          ]);
          return { connection, addresses };
        },
      },
      { path: '/forgot-password', element: <ForgotPasswordRoute /> },
      { path: '/reset-password', element: <ResetPasswordRoute /> },
      {
        element: <AppLayout />,
        // Keeps the company switcher and navigation in step with access changes.
        shouldRevalidate: () => true,
        loader: async (): Promise<LayoutData> => {
          const session = await requireAnySession();
          const companies = session.user.mfaSetupRequired ? [] : await listMyCompanies();
          return { session, companies };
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
              return { session, companies, device };
            },
          },
          { path: '/security', element: <SecurityPage />, loader: requireAnySession },
          {
            path: '/companies',
            element: <CompaniesPage />,
            loader: async () => {
              await requireOwner();
              return listCompanies();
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
            path: '/c/:companyId/chart',
            element: <ChartPage />,
            loader: async ({ params }): Promise<ChartData> => {
              await requireSession();
              const [company, groups, ledgers] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgerGroups(params.companyId!),
                listLedgers(params.companyId!),
              ]);
              return { company, groups, ledgers };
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
              await requireSession();
              const [company, vouchers] = await Promise.all([
                getCompanySummary(params.companyId!),
                listVouchers(params.companyId!),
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
              const [company, ledgers, dimensionValues, parties, copyOf] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!),
                listDimensionValues(params.companyId!),
                listParties(params.companyId!),
                copyOfId ? getVoucher(params.companyId!, copyOfId) : null,
              ]);
              if (!can(company.role, 'accounting', 'create')) {
                throw redirect(`/c/${company.id}/vouchers`);
              }
              const projects = await projectsFor(company);
              return { company, ledgers, projects, dimensionValues, parties, draft: null, copyOf };
            },
          },
          {
            path: '/c/:companyId/vouchers/:voucherId/edit',
            element: <VoucherFormPage />,
            loader: async ({ params }): Promise<VoucherFormData> => {
              await requireSession();
              const [company, ledgers, dimensionValues, parties, draft] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!),
                listDimensionValues(params.companyId!),
                listParties(params.companyId!),
                getVoucher(params.companyId!, params.voucherId!),
              ]);
              if (draft.status !== 'draft' || !can(company.role, 'accounting', 'edit')) {
                throw redirect(`/c/${company.id}/vouchers/${draft.id}`);
              }
              const projects = await projectsFor(company);
              return { company, ledgers, projects, dimensionValues, parties, draft, copyOf: null };
            },
          },
          {
            path: '/c/:companyId/vouchers/:voucherId',
            element: <VoucherPage />,
            loader: async ({ params }): Promise<VoucherData> => {
              await requireSession();
              const [company, voucher, history] = await Promise.all([
                getCompanySummary(params.companyId!),
                getVoucher(params.companyId!, params.voucherId!),
                getVoucherHistory(params.companyId!, params.voucherId!),
              ]);
              return { company, voucher, history };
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
            path: '/c/:companyId/trial-balance',
            element: <TrialBalancePage />,
            loader: async ({ params, request }): Promise<TrialBalanceData> => {
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const [company, years, report] = await Promise.all([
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
              await requireSession();
              const id = params.companyId!;
              const search = new URL(request.url).searchParams;
              const [company, years, report] = await Promise.all([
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
            path: '/c/:companyId/ledgers',
            element: <LedgersPage />,
            loader: async ({ params }): Promise<LedgersData> => {
              await requireSession();
              const [company, ledgers, groups] = await Promise.all([
                getCompanySummary(params.companyId!),
                listLedgers(params.companyId!),
                listLedgerGroups(params.companyId!),
              ]);
              return { company, ledgers, groups };
            },
          },
          {
            path: '/c/:companyId/ledgers/:ledgerId',
            element: <LedgerPage />,
            loader: async ({ params, request }): Promise<LedgerData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const search = new URL(request.url).searchParams;
              const [ledger, groups, history, statement] = await Promise.all([
                getLedger(company.id, params.ledgerId!),
                listLedgerGroups(company.id),
                getLedgerHistory(company.id, params.ledgerId!),
                getLedgerStatement(company.id, params.ledgerId!, {
                  from: search.get('from'),
                  to: search.get('to'),
                }),
              ]);
              return { company, ledger, groups, history, statement };
            },
          },
          {
            path: '/c/:companyId/bills',
            element: <BillsPage />,
            loader: async ({ params }): Promise<BillsData> => {
              await requireSession();
              const [company, bills] = await Promise.all([
                getCompanySummary(params.companyId!),
                listBills(params.companyId!),
              ]);
              return { company, bills };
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
            path: '/c/:companyId/payables',
            element: <PayablesPage />,
            loader: async ({ params }): Promise<PayablesData> => {
              await requireSession();
              const [company, bills] = await Promise.all([
                getCompanySummary(params.companyId!),
                listPayables(params.companyId!),
              ]);
              return { company, bills };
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
              const [company, payment, history] = await Promise.all([
                getCompanySummary(id),
                getPayment(id, params.paymentId!),
                getPaymentHistory(id, params.paymentId!),
              ]);
              return { company, payment, history };
            },
          },
          {
            path: '/c/:companyId/bills/new',
            element: <BillFormPage />,
            loader: async ({ params }): Promise<BillFormData> => {
              await requireSession();
              const data = await billFormData(params.companyId!, null);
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
              if (data.draft?.status !== 'draft' || !can(data.company.role, 'accounting', 'edit')) {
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
              const [company, bill, history, attachments] = await Promise.all([
                getCompanySummary(id),
                getBill(id, params.billId!),
                getBillHistory(id, params.billId!),
                listBillAttachments(id, params.billId!),
              ]);
              const ledgers =
                bill.status === 'approved' && can(company.role, 'accounting', 'post')
                  ? await listLedgers(id)
                  : [];
              return { company, bill, history, attachments, userId: session.user.id, ledgers };
            },
          },
          {
            path: '/c/:companyId/approvals',
            element: <ApprovalsPage />,
            loader: async ({ params }): Promise<ApprovalsData> => {
              await requireSession();
              const [company, inbox] = await Promise.all([
                getCompanySummary(params.companyId!),
                listApprovalInbox(params.companyId!),
              ]);
              return { company, inbox };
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
              const company = await getCompanySummary(params.companyId!);
              return { company, party: null, history: [], documents: null, ledger: null };
            },
          },
          {
            path: '/c/:companyId/parties/:partyId',
            element: <PartyFormPage />,
            loader: async ({ params }): Promise<PartyData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const [party, history, ledger, documents] = await Promise.all([
                getParty(company.id, params.partyId!),
                getPartyHistory(company.id, params.partyId!),
                getPartyLedger(company.id, params.partyId!),
                can(company.role, 'documents', 'view')
                  ? listPartyDocuments(company.id, params.partyId!)
                  : null,
              ]);
              return { company, party, history, ledger, documents };
            },
          },
          {
            path: '/c/:companyId/projects',
            element: <ProjectsPage />,
            loader: async ({ params }): Promise<ProjectsData> => {
              await requireSession();
              const [company, projects] = await Promise.all([
                getCompanySummary(params.companyId!),
                listProjects(params.companyId!),
              ]);
              return { company, projects };
            },
          },
          {
            path: '/c/:companyId/projects/:projectId',
            element: <ProjectPage />,
            loader: async ({ params }): Promise<ProjectData> => {
              await requireSession();
              const company = await getCompanySummary(params.companyId!);
              const [project, people, history] = await Promise.all([
                getProject(company.id, params.projectId!),
                can(company.role, 'projects', 'admin') ? listCompanyPeople(company.id) : [],
                getProjectHistory(company.id, params.projectId!),
              ]);
              return { company, project, people, history };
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
            loader: async () => {
              await requireOwner();
              return listDevices();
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
