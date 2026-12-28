import { describe, expect, it } from 'vitest';
import {
  buildConsolidatedReport,
  type ConsolidatedCompanyLedgerInput,
  type ConsolidatedIntercompanyPairInput,
} from './consolidation';
import {
  DEFAULT_GROUP_REPORT_LINES,
  type GroupCompanySummary,
  type GroupReportLine,
  type PersistedLedgerMapping,
} from './group-mapping';

const defaultLines: GroupReportLine[] = DEFAULT_GROUP_REPORT_LINES.map((spec, index) => ({
  ...spec,
  id: `line-${index + 1}`,
  active: true,
}));

const lineIdByCode = (code: string) => defaultLines.find((line) => line.code === code)!.id;

const compA: GroupCompanySummary = {
  id: 'comp-a',
  code: 'COMP-A',
  legalName: 'Alpha Constructions Pvt Ltd',
  status: 'active',
};

const compB: GroupCompanySummary = {
  id: 'comp-b',
  code: 'COMP-B',
  legalName: 'Beta Infra Pvt Ltd',
  status: 'active',
};

const compC: GroupCompanySummary = {
  id: 'comp-c',
  code: 'COMP-C',
  legalName: 'Gamma Estates Pvt Ltd',
  status: 'active',
};

function map(companyId: string, ledgerId: string, code: string): PersistedLedgerMapping {
  return { companyId, ledgerId, groupLineId: lineIdByCode(code) };
}

describe('consolidation domain', () => {
  it('[FR-010] [evidence:unit_test] eliminates Ex 16 matched inter-company amounts across P&L and Balance Sheet while keeping Assets = Liabilities + Equity', () => {
    // Company A:
    //   Capital: ₹1,00,000 Cr
    //   External Revenue: ₹50,000 Cr -> Bank +₹50,000
    //   Electricity Expense: ₹12,000 Dr -> Bank -₹12,000
    //   IC Charge to B: Dr Due from B ₹4,000 / Cr IC Recovery Income ₹4,000
    //   Bank ending: 1,00,000 + 50,000 - 12,000 = ₹1,38,000 Dr
    //   A Profit: 50,000 + 4,000 - 12,000 = ₹42,000
    // Company B:
    //   Capital: ₹50,000 Cr -> Bank +₹50,000
    //   External Revenue: ₹30,000 Cr -> Bank +₹30,000
    //   IC Charge from A: Dr IC Shared Cost ₹4,000 / Cr Due to A ₹4,000
    //   Bank ending: 50,000 + 30,000 = ₹80,000 Dr
    //   B Profit: 30,000 - 4,000 = ₹26,000
    const companyLedgers: ConsolidatedCompanyLedgerInput[] = [
      {
        companyId: compA.id,
        ledgerId: 'a-bank',
        ledgerName: 'HDFC Bank A',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 13_800_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-due-b',
        ledgerName: 'Due from Beta',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 400_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-cap',
        ledgerName: 'Share Capital A',
        nature: 'equity',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -10_000_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-rev',
        ledgerName: 'Project Revenue A',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 5_000_000,
        bsBalancePaise: -5_000_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-ic-inc',
        ledgerName: 'Inter-company Recovery Income',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 400_000,
        bsBalancePaise: -400_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-elec',
        ledgerName: 'Electricity Expense A',
        nature: 'expense',
        pnlDebitPaise: 1_200_000,
        pnlCreditPaise: 0,
        bsBalancePaise: 1_200_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-bank',
        ledgerName: 'ICICI Bank B',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 8_000_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-due-a',
        ledgerName: 'Due to Alpha',
        nature: 'liability',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -400_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-cap',
        ledgerName: 'Share Capital B',
        nature: 'equity',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -5_000_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-rev',
        ledgerName: 'Project Revenue B',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 3_000_000,
        bsBalancePaise: -3_000_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-ic-exp',
        ledgerName: 'Inter-company Shared Cost',
        nature: 'expense',
        pnlDebitPaise: 400_000,
        pnlCreditPaise: 0,
        bsBalancePaise: 400_000,
      },
    ];

    const mappings: PersistedLedgerMapping[] = [
      map(compA.id, 'a-bank', 'GRP-AST-CASH'),
      map(compA.id, 'a-due-b', 'GRP-AST-IC'),
      map(compA.id, 'a-cap', 'GRP-EQ-CAP'),
      map(compA.id, 'a-rev', 'GRP-INC-CONT'),
      map(compA.id, 'a-ic-inc', 'GRP-INC-IC'),
      map(compA.id, 'a-elec', 'GRP-EXP-OPS'),
      map(compB.id, 'b-bank', 'GRP-AST-CASH'),
      map(compB.id, 'b-due-a', 'GRP-LIB-IC'),
      map(compB.id, 'b-cap', 'GRP-EQ-CAP'),
      map(compB.id, 'b-rev', 'GRP-INC-CONT'),
      map(compB.id, 'b-ic-exp', 'GRP-EXP-IC'),
    ];

    const icPairs: ConsolidatedIntercompanyPairInput[] = [
      {
        id: 'ic-1',
        documentNumber: 'IC-00001',
        txnDate: '2026-11-15',
        txnType: 'charge',
        sourceCompanyId: compA.id,
        targetCompanyId: compB.id,
        allocatedAmountPaise: 400_000,
        sourceVoucherId: 'v-a-1',
        sourceVoucherNumber: 'JV-0001',
        sourceVoucherStatus: 'posted',
        sourceVoucherReversed: false,
        sourcePostedAmountPaise: 400_000,
        targetVoucherId: 'v-b-1',
        targetVoucherNumber: 'JV-0001',
        targetVoucherStatus: 'posted',
        targetVoucherReversed: false,
        targetPostedAmountPaise: 400_000,
      },
    ];

    const report = buildConsolidatedReport({
      companies: [compA, compB],
      groupLines: defaultLines,
      companyLedgers,
      mappings,
      intercompanyTransactions: icPairs,
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      asAtDate: '2026-11-20',
    });

    expect(report.header.companies).toEqual([compA, compB]);
    expect(report.header.fromDate).toBe('2026-04-01');
    expect(report.header.toDate).toBe('2027-03-31');
    expect(report.header.asAtDate).toBe('2026-11-20');

    // P&L: IC income & expense eliminated by -₹4,000.00 -> Group Total ₹0.00
    const icIncRow = report.pnl.incomeRows.find((r) => r.code === 'GRP-INC-IC')!;
    expect(icIncRow.companyAmounts[compA.id]).toBe(400_000);
    expect(icIncRow.companyAmounts[compB.id]).toBe(0);
    expect(icIncRow.eliminationPaise).toBe(-400_000);
    expect(icIncRow.groupTotalPaise).toBe(0);

    const icExpRow = report.pnl.expenseRows.find((r) => r.code === 'GRP-EXP-IC')!;
    expect(icExpRow.companyAmounts[compA.id]).toBe(0);
    expect(icExpRow.companyAmounts[compB.id]).toBe(400_000);
    expect(icExpRow.eliminationPaise).toBe(-400_000);
    expect(icExpRow.groupTotalPaise).toBe(0);

    expect(report.pnl.totalIncome.combinedPaise).toBe(8_400_000);
    expect(report.pnl.totalIncome.eliminationPaise).toBe(-400_000);
    expect(report.pnl.totalIncome.groupTotalPaise).toBe(8_000_000);

    expect(report.pnl.totalExpenses.combinedPaise).toBe(1_600_000);
    expect(report.pnl.totalExpenses.eliminationPaise).toBe(-400_000);
    expect(report.pnl.totalExpenses.groupTotalPaise).toBe(1_200_000);

    // Consolidated Net Profit: ₹80,000 - ₹12,000 = ₹68,000 (unchanged by elimination!)
    expect(report.pnl.netProfit.companyAmounts[compA.id]).toBe(4_200_000);
    expect(report.pnl.netProfit.companyAmounts[compB.id]).toBe(2_600_000);
    expect(report.pnl.netProfit.eliminationPaise).toBe(0);
    expect(report.pnl.netProfit.groupTotalPaise).toBe(6_800_000);

    // Balance Sheet: Due from / Due to eliminated by -₹4,000.00 -> Group Total ₹0.00
    const icAstRow = report.balanceSheet.assetRows.find((r) => r.code === 'GRP-AST-IC')!;
    expect(icAstRow.eliminationPaise).toBe(-400_000);
    expect(icAstRow.groupTotalPaise).toBe(0);

    const icLibRow = report.balanceSheet.liabilityRows.find((r) => r.code === 'GRP-LIB-IC')!;
    expect(icLibRow.eliminationPaise).toBe(-400_000);
    expect(icLibRow.groupTotalPaise).toBe(0);

    expect(report.balanceSheet.balanced).toBe(true);
    expect(report.balanceSheet.totalAssets.groupTotalPaise).toBe(21_800_000);
    expect(report.balanceSheet.liabilitiesAndEquity.groupTotalPaise).toBe(21_800_000);

    // Mismatch report: zero mismatches
    expect(report.mismatches.hasMismatch).toBe(false);
    expect(report.mismatches.mismatchCount).toBe(0);
    expect(report.mismatches.pnlCheck.status).toBe('matched');
    expect(report.mismatches.balanceSheetCheck.status).toBe('matched');
    expect(report.mismatches.transactionChecks).toHaveLength(1);
    expect(report.mismatches.transactionChecks[0]!.status).toBe('matched');
  });

  it('flags exact P&L and Balance Sheet discrepancies when Company A and Company B disagree while preserving balance sheet equality', () => {
    // Company A books ₹4,000 IC recovery & Due from B ₹4,000
    // Company B only books ₹2,500 IC expense & Due to A ₹2,500
    const companyLedgers: ConsolidatedCompanyLedgerInput[] = [
      {
        companyId: compA.id,
        ledgerId: 'a-bank',
        ledgerName: 'Bank A',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 1_000_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-due-b',
        ledgerName: 'Due from B',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 400_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-cap',
        ledgerName: 'Capital A',
        nature: 'equity',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -1_000_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-ic-inc',
        ledgerName: 'IC Recovery Income',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 400_000,
        bsBalancePaise: -400_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-bank',
        ledgerName: 'Bank B',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 1_000_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-due-a',
        ledgerName: 'Due to A',
        nature: 'liability',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -250_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-cap',
        ledgerName: 'Capital B',
        nature: 'equity',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -1_000_000,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-ic-exp',
        ledgerName: 'IC Shared Cost',
        nature: 'expense',
        pnlDebitPaise: 250_000,
        pnlCreditPaise: 0,
        bsBalancePaise: 250_000,
      },
    ];

    const mappings: PersistedLedgerMapping[] = [
      map(compA.id, 'a-bank', 'GRP-AST-CASH'),
      map(compA.id, 'a-due-b', 'GRP-AST-IC'),
      map(compA.id, 'a-cap', 'GRP-EQ-CAP'),
      map(compA.id, 'a-ic-inc', 'GRP-INC-IC'),
      map(compB.id, 'b-bank', 'GRP-AST-CASH'),
      map(compB.id, 'b-due-a', 'GRP-LIB-IC'),
      map(compB.id, 'b-cap', 'GRP-EQ-CAP'),
      map(compB.id, 'b-ic-exp', 'GRP-EXP-IC'),
    ];

    const report = buildConsolidatedReport({
      companies: [compA, compB],
      groupLines: defaultLines,
      companyLedgers,
      mappings,
      intercompanyTransactions: [],
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      asAtDate: '2026-11-20',
    });

    // Matched ₹2,500 eliminates; ₹1,500 remains visible cleanly
    const icInc = report.pnl.incomeRows.find((r) => r.code === 'GRP-INC-IC')!;
    expect(icInc.eliminationPaise).toBe(-250_000);
    expect(icInc.groupTotalPaise).toBe(150_000);

    const icExp = report.pnl.expenseRows.find((r) => r.code === 'GRP-EXP-IC')!;
    expect(icExp.eliminationPaise).toBe(-250_000);
    expect(icExp.groupTotalPaise).toBe(0);

    expect(report.pnl.netProfit.groupTotalPaise).toBe(150_000);

    // Balance sheet still balances!
    expect(report.balanceSheet.balanced).toBe(true);
    expect(report.balanceSheet.totalAssets.groupTotalPaise).toBe(2_150_000);
    expect(report.balanceSheet.liabilitiesAndEquity.groupTotalPaise).toBe(2_150_000);

    // Mismatches report exact ₹1,500 discrepancy
    expect(report.mismatches.hasMismatch).toBe(true);
    expect(report.mismatches.mismatchCount).toBe(2);
    expect(report.mismatches.pnlCheck.status).toBe('mismatch');
    expect(report.mismatches.pnlCheck.leftTotalPaise).toBe(400_000);
    expect(report.mismatches.pnlCheck.rightTotalPaise).toBe(250_000);
    expect(report.mismatches.pnlCheck.eliminatedPaise).toBe(250_000);
    expect(report.mismatches.pnlCheck.mismatchPaise).toBe(150_000);
    expect(report.mismatches.pnlCheck.discrepancyPaise).toBe(150_000);
    expect(report.mismatches.pnlCheck.leftContributors).toHaveLength(1);
    expect(report.mismatches.pnlCheck.rightContributors).toHaveLength(1);

    expect(report.mismatches.balanceSheetCheck.status).toBe('mismatch');
    expect(report.mismatches.balanceSheetCheck.mismatchPaise).toBe(150_000);
  });

  it('detects one-sided reversals and date cutoffs in posted inter-company transaction pairs', () => {
    const icPairs: ConsolidatedIntercompanyPairInput[] = [
      {
        id: 'ic-reversed-one-side',
        documentNumber: 'IC-00001',
        txnDate: '2026-11-10',
        txnType: 'loan',
        sourceCompanyId: compA.id,
        targetCompanyId: compB.id,
        allocatedAmountPaise: 500_000,
        sourceVoucherId: 'va-1',
        sourceVoucherNumber: 'JV-1',
        sourceVoucherStatus: 'posted',
        sourceVoucherReversed: true,
        sourcePostedAmountPaise: 0,
        targetVoucherId: 'vb-1',
        targetVoucherNumber: 'JV-1',
        targetVoucherStatus: 'posted',
        targetVoucherReversed: false,
        targetPostedAmountPaise: 500_000,
      },
      {
        id: 'ic-future',
        documentNumber: 'IC-00002',
        txnDate: '2026-12-01',
        txnType: 'transfer',
        sourceCompanyId: compA.id,
        targetCompanyId: compB.id,
        allocatedAmountPaise: 100_000,
        sourceVoucherId: 'va-2',
        sourceVoucherNumber: 'JV-2',
        sourceVoucherStatus: 'posted',
        sourceVoucherReversed: false,
        sourcePostedAmountPaise: 100_000,
        targetVoucherId: 'vb-2',
        targetVoucherNumber: 'JV-2',
        targetVoucherStatus: 'posted',
        targetVoucherReversed: false,
        targetPostedAmountPaise: 100_000,
      },
      {
        id: 'ic-unselected-company',
        documentNumber: 'IC-00003',
        txnDate: '2026-11-05',
        txnType: 'charge',
        sourceCompanyId: compA.id,
        targetCompanyId: compC.id,
        allocatedAmountPaise: 200_000,
        sourceVoucherId: 'va-3',
        sourceVoucherNumber: 'JV-3',
        sourceVoucherStatus: 'posted',
        sourceVoucherReversed: false,
        sourcePostedAmountPaise: 200_000,
        targetVoucherId: null,
        targetVoucherNumber: null,
        targetVoucherStatus: null,
        targetVoucherReversed: false,
        targetPostedAmountPaise: 0,
      },
    ];

    const report = buildConsolidatedReport({
      companies: [compA, compB],
      groupLines: defaultLines,
      companyLedgers: [],
      mappings: [],
      intercompanyTransactions: icPairs,
      fromDate: '2026-04-01',
      toDate: '2026-11-20',
      asAtDate: '2026-11-20',
    });

    // Only IC-00001 is within selected companies [A, B] and <= 2026-11-20
    expect(report.mismatches.transactionChecks).toHaveLength(1);
    const check = report.mismatches.transactionChecks[0]!;
    expect(check.documentNumber).toBe('IC-00001');
    expect(check.status).toBe('mismatch');
    expect(check.discrepancyPaise).toBe(500_000);
    expect(check.reason).toContain('reversed without reversing');
    expect(report.mismatches.hasMismatch).toBe(true);
    expect(report.mismatches.mismatchCount).toBe(1);
  });

  it('splits prior-year brought-forward profit and current-year profit cleanly without breaking Balance Sheet identity', () => {
    // Company A earned ₹2,000 in prior year (not closed yet) and ₹3,000 in current year.
    // Bank = ₹5,000 + ₹10,000 (Capital) = ₹15,000
    const companyLedgers: ConsolidatedCompanyLedgerInput[] = [
      {
        companyId: compA.id,
        ledgerId: 'a-bank',
        ledgerName: 'Bank A',
        nature: 'asset',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: 1_500_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-cap',
        ledgerName: 'Capital A',
        nature: 'equity',
        pnlDebitPaise: 0,
        pnlCreditPaise: 0,
        bsBalancePaise: -1_000_000,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-rev',
        ledgerName: 'Revenue A',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 300_000,
        bsBalancePaise: -500_000,
      },
    ];

    const mappings: PersistedLedgerMapping[] = [
      map(compA.id, 'a-bank', 'GRP-AST-CASH'),
      map(compA.id, 'a-cap', 'GRP-EQ-CAP'),
      map(compA.id, 'a-rev', 'GRP-INC-CONT'),
    ];

    const report = buildConsolidatedReport({
      companies: [compA],
      groupLines: defaultLines,
      companyLedgers,
      mappings,
      intercompanyTransactions: [],
      currentYearNetProfitByCompany: { [compA.id]: 300_000 },
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      asAtDate: '2026-11-20',
    });

    const bfRow = report.balanceSheet.equityRows.find((r) => r.code === 'BROUGHT-FWD')!;
    const currRow = report.balanceSheet.equityRows.find((r) => r.code === 'CURRENT-PROFIT')!;
    expect(bfRow.groupTotalPaise).toBe(200_000);
    expect(currRow.groupTotalPaise).toBe(300_000);
    expect(report.balanceSheet.totalEquity.groupTotalPaise).toBe(1_500_000);
    expect(report.balanceSheet.balanced).toBe(true);
  });

  it('apportions eliminations across multiple inter-company lines with exact integer paise precision', () => {
    const extraIcLines: GroupReportLine[] = [
      ...defaultLines,
      {
        id: 'line-ic-inc-2',
        code: 'GRP-INC-IC2',
        name: 'IC Management Fee',
        statement: 'pnl',
        nature: 'income',
        isIntercompany: true,
        sortOrder: 411,
        active: true,
      },
      {
        id: 'line-ic-inc-3',
        code: 'GRP-INC-IC3',
        name: 'IC Equipment Rent',
        statement: 'pnl',
        nature: 'income',
        isIntercompany: true,
        sortOrder: 412,
        active: true,
      },
    ];

    const companyLedgers: ConsolidatedCompanyLedgerInput[] = [
      {
        companyId: compA.id,
        ledgerId: 'a-ic-1',
        ledgerName: 'IC Fee 1',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 100,
        bsBalancePaise: -100,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-ic-2',
        ledgerName: 'IC Fee 2',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 100,
        bsBalancePaise: -100,
      },
      {
        companyId: compA.id,
        ledgerId: 'a-ic-3',
        ledgerName: 'IC Fee 3',
        nature: 'income',
        pnlDebitPaise: 0,
        pnlCreditPaise: 100,
        bsBalancePaise: -100,
      },
      {
        companyId: compB.id,
        ledgerId: 'b-ic-exp',
        ledgerName: 'IC Exp',
        nature: 'expense',
        pnlDebitPaise: 100,
        pnlCreditPaise: 0,
        bsBalancePaise: 100,
      },
    ];

    const mappings: PersistedLedgerMapping[] = [
      map(compA.id, 'a-ic-1', 'GRP-INC-IC'),
      { companyId: compA.id, ledgerId: 'a-ic-2', groupLineId: 'line-ic-inc-2' },
      { companyId: compA.id, ledgerId: 'a-ic-3', groupLineId: 'line-ic-inc-3' },
      map(compB.id, 'b-ic-exp', 'GRP-EXP-IC'),
    ];

    const report = buildConsolidatedReport({
      companies: [compA, compB],
      groupLines: extraIcLines,
      companyLedgers,
      mappings,
      intercompanyTransactions: [],
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      asAtDate: '2026-11-20',
    });

    expect(report.pnl.totalIncome.eliminationPaise).toBe(-100);
    expect(report.pnl.totalExpenses.eliminationPaise).toBe(-100);
    expect(report.pnl.totalIncome.groupTotalPaise).toBe(200);
    expect(report.pnl.totalExpenses.groupTotalPaise).toBe(0);
    expect(report.pnl.netProfit.groupTotalPaise).toBe(200);
  });
});
