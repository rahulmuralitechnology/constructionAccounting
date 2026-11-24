import { describe, expect, it } from 'vitest';
import {
  buildOwnerDashboard,
  type OwnerDashboardCompanyOption,
  type OwnerDashboardCompanySnapshot,
} from './owner-dashboard';

const COMPANY_A_ID = '019a0000-0000-7000-8000-000000000001';
const COMPANY_B_ID = '019a0000-0000-7000-8000-000000000002';
const COMPANY_C_ID = '019a0000-0000-7000-8000-000000000003';

const companiesList: OwnerDashboardCompanyOption[] = [
  { id: COMPANY_B_ID, code: 'BETA', legalName: 'Beta Infra Pvt Ltd', status: 'active' },
  { id: COMPANY_A_ID, code: 'ALPHA', legalName: 'Alpha Civil Works Pvt Ltd', status: 'active' },
  { id: COMPANY_C_ID, code: 'GAMMA', legalName: 'Gamma Zero Data Ltd', status: 'active' },
];

const snapshotA: OwnerDashboardCompanySnapshot = {
  companyId: COMPANY_A_ID,
  companyCode: 'ALPHA',
  legalName: 'Alpha Civil Works Pvt Ltd',
  status: 'active',
  cashAndBankPaise: 1_550_000,
  cashBreakdown: {
    bankPaise: 1_200_000,
    cashPaise: 300_000,
    pettyCashPaise: 50_000,
    totalPaise: 1_550_000,
    accountCount: 3,
  },
  receivablesPaise: 850_000,
  overdueReceivablesPaise: 250_000,
  unallocatedReceiptsPaise: 50_000,
  payablesPaise: 420_000,
  overduePayablesPaise: 120_000,
  revenuePaise: 2_000_000,
  expensesPaise: 1_100_000,
  activeProjectCount: 2,
  projectCount: 3,
  projectContractValuePaise: 10_000_000,
  projectEffectiveContractValuePaise: 10_500_000,
  projectBilledRevenuePaise: 2_500_000,
  projectDirectCostsPaise: 1_400_000,
  projectAllocatedOverheadsPaise: 150_000,
  pendingApprovalsCount: 2,
  pendingVariationsCount: 1,
  pendingMilestonesCount: 1,
};

const snapshotB: OwnerDashboardCompanySnapshot = {
  companyId: COMPANY_B_ID,
  companyCode: 'BETA',
  legalName: 'Beta Infra Pvt Ltd',
  status: 'active',
  cashAndBankPaise: 900_000,
  cashBreakdown: {
    bankPaise: 700_000,
    cashPaise: 200_000,
    pettyCashPaise: 0,
    totalPaise: 900_000,
    accountCount: 2,
  },
  receivablesPaise: 400_000,
  overdueReceivablesPaise: 0,
  payablesPaise: 680_000,
  overduePayablesPaise: 300_000,
  revenuePaise: 500_000,
  expensesPaise: 750_000,
  activeProjectCount: 1,
  projectCount: 1,
  projectContractValuePaise: 4_000_000,
  projectBilledRevenuePaise: 500_000,
  projectDirectCostsPaise: 600_000,
  projectAllocatedOverheadsPaise: 50_000,
  pendingApprovalsCount: 1,
  pendingVariationsCount: 0,
};

const zeroSnapshotC: OwnerDashboardCompanySnapshot = {
  companyId: COMPANY_C_ID,
  companyCode: 'GAMMA',
  legalName: 'Gamma Zero Data Ltd',
  status: 'active',
  cashAndBankPaise: 0,
  cashBreakdown: {
    bankPaise: 0,
    cashPaise: 0,
    pettyCashPaise: 0,
    totalPaise: 0,
    accountCount: 0,
  },
  receivablesPaise: 0,
  overdueReceivablesPaise: 0,
  payablesPaise: 0,
  overduePayablesPaise: 0,
  revenuePaise: 0,
  expensesPaise: 0,
  activeProjectCount: 0,
  projectCount: 0,
  projectContractValuePaise: 0,
  projectBilledRevenuePaise: 0,
  projectDirectCostsPaise: 0,
  projectAllocatedOverheadsPaise: 0,
  pendingApprovalsCount: 0,
  pendingVariationsCount: 0,
};

describe('buildOwnerDashboard', () => {
  it('combines KPIs across selected companies A and B without group mappings', () => {
    const dashboard = buildOwnerDashboard({
      companiesList,
      selectedCompanyIds: [COMPANY_A_ID, COMPANY_B_ID],
      companySnapshots: [snapshotB, snapshotA],
      pendingIntercompanyCount: 2,
      asAtDate: '2026-11-20',
      fromDate: '2026-04-01',
      toDate: '2026-11-20',
    });

    expect(dashboard.companiesList.map((c) => c.code)).toEqual(['ALPHA', 'BETA', 'GAMMA']);
    expect(dashboard.selectedCompanyIds).toEqual([COMPANY_A_ID, COMPANY_B_ID]);
    expect(dashboard.companies.map((c) => c.companyCode)).toEqual(['ALPHA', 'BETA']);

    expect(dashboard.totals).toEqual({
      cashAndBankPaise: 2_450_000,
      bankPaise: 1_900_000,
      cashPaise: 500_000,
      pettyCashPaise: 50_000,
      accountCount: 5,
      receivablesPaise: 1_250_000,
      overdueReceivablesPaise: 250_000,
      unallocatedReceiptsPaise: 50_000,
      payablesPaise: 1_100_000,
      overduePayablesPaise: 420_000,
      revenuePaise: 2_500_000,
      expensesPaise: 1_850_000,
      netProfitPaise: 650_000,
      activeProjectCount: 3,
      projectCount: 4,
      projectContractValuePaise: 14_000_000,
      projectEffectiveContractValuePaise: 14_500_000,
      projectBilledRevenuePaise: 3_000_000,
      projectDirectCostsPaise: 2_000_000,
      projectAllocatedOverheadsPaise: 200_000,
      projectCostsPaise: 2_200_000,
      projectMarginPaise: 800_000,
      projectMarginPercent: 26.67,
      pendingApprovalsCount: 3,
      pendingVariationsCount: 1,
      pendingMilestonesCount: 1,
      pendingIntercompanyCount: 2,
      pendingActionsCount: 7,
    });

    const alpha = dashboard.companies[0]!;
    expect(alpha.netProfitPaise).toBe(900_000);
    expect(alpha.projectCostsPaise).toBe(1_550_000);
    expect(alpha.projectMarginPaise).toBe(950_000);
    expect(alpha.projectMarginPercent).toBe(38);
    expect(alpha.pendingActionsCount).toBe(4);

    const beta = dashboard.companies[1]!;
    expect(beta.netProfitPaise).toBe(-250_000);
    expect(beta.projectCostsPaise).toBe(650_000);
    expect(beta.projectMarginPaise).toBe(-150_000);
    expect(beta.projectMarginPercent).toBe(-30);
    expect(beta.pendingActionsCount).toBe(1);
  });

  it('filters to a single company subset accurately', () => {
    const dashboard = buildOwnerDashboard({
      companiesList,
      selectedCompanyIds: [COMPANY_A_ID],
      companySnapshots: [snapshotA, snapshotB, zeroSnapshotC],
      pendingIntercompanyCount: 0,
      asAtDate: '2026-11-20',
      fromDate: '2026-04-01',
      toDate: '2026-11-20',
    });

    expect(dashboard.companies).toHaveLength(1);
    expect(dashboard.companies[0]!.companyCode).toBe('ALPHA');
    expect(dashboard.totals.cashAndBankPaise).toBe(1_550_000);
    expect(dashboard.totals.receivablesPaise).toBe(850_000);
    expect(dashboard.totals.payablesPaise).toBe(420_000);
    expect(dashboard.totals.expensesPaise).toBe(1_100_000);
    expect(dashboard.totals.projectCostsPaise).toBe(1_550_000);
    expect(dashboard.totals.projectMarginPaise).toBe(950_000);
    expect(dashboard.totals.pendingActionsCount).toBe(4);
  });

  it('handles zero-data companies and empty company selection cleanly', () => {
    const zeroDashboard = buildOwnerDashboard({
      companiesList,
      selectedCompanyIds: [COMPANY_C_ID],
      companySnapshots: [zeroSnapshotC],
      asAtDate: '2026-11-20',
      fromDate: '2026-04-01',
      toDate: '2026-11-20',
    });

    expect(zeroDashboard.companies).toHaveLength(1);
    expect(zeroDashboard.totals.cashAndBankPaise).toBe(0);
    expect(zeroDashboard.totals.projectMarginPercent).toBeNull();
    expect(zeroDashboard.totals.pendingActionsCount).toBe(0);

    const emptyDashboard = buildOwnerDashboard({
      companiesList,
      selectedCompanyIds: [],
      companySnapshots: [snapshotA, snapshotB],
      pendingIntercompanyCount: 0,
      asAtDate: '2026-11-20',
      fromDate: '2026-04-01',
      toDate: '2026-11-20',
    });

    expect(emptyDashboard.companies).toHaveLength(0);
    expect(emptyDashboard.selectedCompanyIds).toEqual([]);
    expect(emptyDashboard.totals.cashAndBankPaise).toBe(0);
    expect(emptyDashboard.totals.pendingActionsCount).toBe(0);
  });
});
