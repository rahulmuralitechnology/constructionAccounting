import type { CompanyStatus } from './company';
import type { IsoDate } from './financial-year';
import type { IntercompanyType } from './intercompany';

export interface OwnerDashboardCompanyOption {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
}

export interface OwnerDashboardProjectSummary {
  projectId: string;
  projectCode: string;
  projectName: string;
  status: string;
  contractValuePaise: number;
  effectiveContractValuePaise: number;
  billedRevenuePaise: number;
  directCostsPaise: number;
  allocatedOverheadsPaise: number;
  totalCostsPaise: number;
  marginPaise: number;
  marginPercent: number | null;
}

export interface OwnerDashboardPendingAction {
  id: string;
  kind: 'approval' | 'variation' | 'milestone';
  title: string;
  subtitle: string;
  amountPaise: number | null;
  path: string;
}

export interface OwnerDashboardPendingIntercompanyItem {
  id: string;
  documentNumber: string;
  txnDate: IsoDate;
  txnType: IntercompanyType;
  sourceCompanyId: string;
  sourceCompanyCode: string;
  sourceCompanyName: string;
  targetCompanyId: string;
  targetCompanyCode: string;
  targetCompanyName: string;
  totalAmountPaise: number;
}

export interface OwnerDashboardCashBreakdown {
  bankPaise: number;
  cashPaise: number;
  pettyCashPaise: number;
  totalPaise: number;
  accountCount: number;
}

export interface OwnerDashboardCompanySnapshot {
  companyId: string;
  companyCode: string;
  legalName: string;
  status: CompanyStatus;
  cashAndBankPaise: number;
  cashBreakdown: OwnerDashboardCashBreakdown;
  receivablesPaise: number;
  overdueReceivablesPaise: number;
  unallocatedReceiptsPaise?: number;
  payablesPaise: number;
  overduePayablesPaise: number;
  revenuePaise: number;
  expensesPaise: number;
  netProfitPaise?: number;
  activeProjectCount: number;
  projectCount: number;
  projectContractValuePaise: number;
  projectEffectiveContractValuePaise?: number;
  projectBilledRevenuePaise: number;
  projectDirectCostsPaise: number;
  projectAllocatedOverheadsPaise: number;
  projectCostsPaise?: number;
  projectMarginPaise?: number;
  pendingApprovalsCount: number;
  pendingVariationsCount: number;
  pendingMilestonesCount?: number;
  pendingActions?: readonly OwnerDashboardPendingAction[];
  projects?: readonly OwnerDashboardProjectSummary[];
}

export interface OwnerDashboardCompanyMetrics {
  companyId: string;
  companyCode: string;
  legalName: string;
  status: CompanyStatus;
  cashAndBankPaise: number;
  cashBreakdown: OwnerDashboardCashBreakdown;
  receivablesPaise: number;
  overdueReceivablesPaise: number;
  unallocatedReceiptsPaise: number;
  payablesPaise: number;
  overduePayablesPaise: number;
  revenuePaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  activeProjectCount: number;
  projectCount: number;
  projectContractValuePaise: number;
  projectEffectiveContractValuePaise: number;
  projectBilledRevenuePaise: number;
  projectDirectCostsPaise: number;
  projectAllocatedOverheadsPaise: number;
  projectCostsPaise: number;
  projectMarginPaise: number;
  projectMarginPercent: number | null;
  pendingApprovalsCount: number;
  pendingVariationsCount: number;
  pendingMilestonesCount: number;
  pendingActionsCount: number;
  pendingActions: OwnerDashboardPendingAction[];
  projects: OwnerDashboardProjectSummary[];
}

export interface OwnerDashboardTotals {
  cashAndBankPaise: number;
  bankPaise: number;
  cashPaise: number;
  pettyCashPaise: number;
  accountCount: number;
  receivablesPaise: number;
  overdueReceivablesPaise: number;
  unallocatedReceiptsPaise: number;
  payablesPaise: number;
  overduePayablesPaise: number;
  revenuePaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  activeProjectCount: number;
  projectCount: number;
  projectContractValuePaise: number;
  projectEffectiveContractValuePaise: number;
  projectBilledRevenuePaise: number;
  projectDirectCostsPaise: number;
  projectAllocatedOverheadsPaise: number;
  projectCostsPaise: number;
  projectMarginPaise: number;
  projectMarginPercent: number | null;
  pendingApprovalsCount: number;
  pendingVariationsCount: number;
  pendingMilestonesCount: number;
  pendingIntercompanyCount: number;
  pendingActionsCount: number;
}

export interface OwnerDashboardResponse {
  companiesList: OwnerDashboardCompanyOption[];
  selectedCompanyIds: string[];
  period: {
    fromDate: IsoDate;
    toDate: IsoDate;
    asAtDate: IsoDate;
  };
  totals: OwnerDashboardTotals;
  companies: OwnerDashboardCompanyMetrics[];
  pendingIntercompany: OwnerDashboardPendingIntercompanyItem[];
}

export interface BuildOwnerDashboardInput {
  companiesList?: readonly OwnerDashboardCompanyOption[];
  selectedCompanyIds?: readonly string[];
  companySnapshots: readonly OwnerDashboardCompanySnapshot[];
  pendingIntercompanyCount?: number;
  pendingIntercompany?: readonly OwnerDashboardPendingIntercompanyItem[];
  asAtDate: IsoDate;
  fromDate: IsoDate;
  toDate: IsoDate;
}

function compareCompaniesByName(
  a: { legalName: string; code: string },
  b: { legalName: string; code: string },
): number {
  const nameDiff = a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  return a.code.localeCompare(b.code, 'en-IN', { sensitivity: 'base' });
}

function computeMarginPercent(marginPaise: number, revenuePaise: number): number | null {
  if (revenuePaise <= 0) return null;
  if (marginPaise === 0) return 0;
  return Math.round((marginPaise / revenuePaise) * 100 * 100) / 100;
}

function normalizeCompanyMetrics(
  snapshot: OwnerDashboardCompanySnapshot,
): OwnerDashboardCompanyMetrics {
  const netProfitPaise = snapshot.netProfitPaise ?? snapshot.revenuePaise - snapshot.expensesPaise;
  const projectCostsPaise =
    snapshot.projectCostsPaise ??
    snapshot.projectDirectCostsPaise + snapshot.projectAllocatedOverheadsPaise;
  const projectMarginPaise =
    snapshot.projectMarginPaise ?? snapshot.projectBilledRevenuePaise - projectCostsPaise;
  const projectEffectiveContractValuePaise =
    snapshot.projectEffectiveContractValuePaise ?? snapshot.projectContractValuePaise;
  const pendingMilestonesCount = snapshot.pendingMilestonesCount ?? 0;
  const pendingActionsCount =
    snapshot.pendingApprovalsCount + snapshot.pendingVariationsCount + pendingMilestonesCount;

  return {
    companyId: snapshot.companyId,
    companyCode: snapshot.companyCode,
    legalName: snapshot.legalName,
    status: snapshot.status,
    cashAndBankPaise: snapshot.cashAndBankPaise,
    cashBreakdown: { ...snapshot.cashBreakdown },
    receivablesPaise: snapshot.receivablesPaise,
    overdueReceivablesPaise: snapshot.overdueReceivablesPaise,
    unallocatedReceiptsPaise: snapshot.unallocatedReceiptsPaise ?? 0,
    payablesPaise: snapshot.payablesPaise,
    overduePayablesPaise: snapshot.overduePayablesPaise,
    revenuePaise: snapshot.revenuePaise,
    expensesPaise: snapshot.expensesPaise,
    netProfitPaise,
    activeProjectCount: snapshot.activeProjectCount,
    projectCount: snapshot.projectCount,
    projectContractValuePaise: snapshot.projectContractValuePaise,
    projectEffectiveContractValuePaise,
    projectBilledRevenuePaise: snapshot.projectBilledRevenuePaise,
    projectDirectCostsPaise: snapshot.projectDirectCostsPaise,
    projectAllocatedOverheadsPaise: snapshot.projectAllocatedOverheadsPaise,
    projectCostsPaise,
    projectMarginPaise,
    projectMarginPercent: computeMarginPercent(projectMarginPaise, snapshot.projectBilledRevenuePaise),
    pendingApprovalsCount: snapshot.pendingApprovalsCount,
    pendingVariationsCount: snapshot.pendingVariationsCount,
    pendingMilestonesCount,
    pendingActionsCount,
    pendingActions: [...(snapshot.pendingActions ?? [])],
    projects: [...(snapshot.projects ?? [])],
  };
}

/**
 * Aggregates per-company financial, project, and pending-action snapshots for the selected
 * companies without requiring group ledger mappings (F7.04, Req 2.3, 12.1).
 */
export function buildOwnerDashboard(input: BuildOwnerDashboardInput): OwnerDashboardResponse {
  const companiesList: OwnerDashboardCompanyOption[] = (
    input.companiesList ??
    input.companySnapshots.map((snapshot) => ({
      id: snapshot.companyId,
      code: snapshot.companyCode,
      legalName: snapshot.legalName,
      status: snapshot.status,
    }))
  )
    .slice()
    .sort(compareCompaniesByName);

  const selectedSet = input.selectedCompanyIds ? new Set(input.selectedCompanyIds) : null;

  const companies = input.companySnapshots
    .filter((snapshot) => (selectedSet ? selectedSet.has(snapshot.companyId) : true))
    .map(normalizeCompanyMetrics)
    .sort((a, b) =>
      compareCompaniesByName(
        { legalName: a.legalName, code: a.companyCode },
        { legalName: b.legalName, code: b.companyCode },
      ),
    );

  let cashAndBankPaise = 0;
  let bankPaise = 0;
  let cashPaise = 0;
  let pettyCashPaise = 0;
  let accountCount = 0;
  let receivablesPaise = 0;
  let overdueReceivablesPaise = 0;
  let unallocatedReceiptsPaise = 0;
  let payablesPaise = 0;
  let overduePayablesPaise = 0;
  let revenuePaise = 0;
  let expensesPaise = 0;
  let activeProjectCount = 0;
  let projectCount = 0;
  let projectContractValuePaise = 0;
  let projectEffectiveContractValuePaise = 0;
  let projectBilledRevenuePaise = 0;
  let projectDirectCostsPaise = 0;
  let projectAllocatedOverheadsPaise = 0;
  let projectCostsPaise = 0;
  let pendingApprovalsCount = 0;
  let pendingVariationsCount = 0;
  let pendingMilestonesCount = 0;

  for (const company of companies) {
    cashAndBankPaise += company.cashAndBankPaise;
    bankPaise += company.cashBreakdown.bankPaise;
    cashPaise += company.cashBreakdown.cashPaise;
    pettyCashPaise += company.cashBreakdown.pettyCashPaise;
    accountCount += company.cashBreakdown.accountCount;
    receivablesPaise += company.receivablesPaise;
    overdueReceivablesPaise += company.overdueReceivablesPaise;
    unallocatedReceiptsPaise += company.unallocatedReceiptsPaise;
    payablesPaise += company.payablesPaise;
    overduePayablesPaise += company.overduePayablesPaise;
    revenuePaise += company.revenuePaise;
    expensesPaise += company.expensesPaise;
    activeProjectCount += company.activeProjectCount;
    projectCount += company.projectCount;
    projectContractValuePaise += company.projectContractValuePaise;
    projectEffectiveContractValuePaise += company.projectEffectiveContractValuePaise;
    projectBilledRevenuePaise += company.projectBilledRevenuePaise;
    projectDirectCostsPaise += company.projectDirectCostsPaise;
    projectAllocatedOverheadsPaise += company.projectAllocatedOverheadsPaise;
    projectCostsPaise += company.projectCostsPaise;
    pendingApprovalsCount += company.pendingApprovalsCount;
    pendingVariationsCount += company.pendingVariationsCount;
    pendingMilestonesCount += company.pendingMilestonesCount;
  }

  const netProfitPaise = revenuePaise - expensesPaise;
  const projectMarginPaise = projectBilledRevenuePaise - projectCostsPaise;
  const pendingIntercompany = [...(input.pendingIntercompany ?? [])];
  const pendingIntercompanyCount = input.pendingIntercompanyCount ?? pendingIntercompany.length;
  const pendingActionsCount =
    pendingApprovalsCount +
    pendingVariationsCount +
    pendingMilestonesCount +
    pendingIntercompanyCount;

  return {
    companiesList,
    selectedCompanyIds: companies.map((company) => company.companyId),
    period: {
      fromDate: input.fromDate,
      toDate: input.toDate,
      asAtDate: input.asAtDate,
    },
    totals: {
      cashAndBankPaise,
      bankPaise,
      cashPaise,
      pettyCashPaise,
      accountCount,
      receivablesPaise,
      overdueReceivablesPaise,
      unallocatedReceiptsPaise,
      payablesPaise,
      overduePayablesPaise,
      revenuePaise,
      expensesPaise,
      netProfitPaise,
      activeProjectCount,
      projectCount,
      projectContractValuePaise,
      projectEffectiveContractValuePaise,
      projectBilledRevenuePaise,
      projectDirectCostsPaise,
      projectAllocatedOverheadsPaise,
      projectCostsPaise,
      projectMarginPaise,
      projectMarginPercent: computeMarginPercent(projectMarginPaise, projectBilledRevenuePaise),
      pendingApprovalsCount,
      pendingVariationsCount,
      pendingMilestonesCount,
      pendingIntercompanyCount,
      pendingActionsCount,
    },
    companies,
    pendingIntercompany,
  };
}
