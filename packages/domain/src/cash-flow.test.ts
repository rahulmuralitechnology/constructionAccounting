import { describe, expect, it } from 'vitest';
import {
  buildCompanyCashFlow,
  buildConsolidatedCashFlow,
  classifyCashFlowBucket,
  type CashFlowCompanyInfo,
  type CashFlowLedgerInput,
} from './cash-flow';

const p = (rupees: number) => rupees * 100;

const COMPANY_A: CashFlowCompanyInfo = {
  id: 'comp-a',
  code: 'ALPH',
  legalName: 'Alpha Constructions Pvt Ltd',
  status: 'active',
};

const COMPANY_B: CashFlowCompanyInfo = {
  id: 'comp-b',
  code: 'BETA',
  legalName: 'Beta Infra Pvt Ltd',
  status: 'active',
};

function makeLedger(
  overrides: Partial<CashFlowLedgerInput> & Pick<CashFlowLedgerInput, 'id' | 'name' | 'nature'>,
): CashFlowLedgerInput {
  return {
    groupId: `grp-${overrides.id}`,
    groupName: overrides.nature === 'asset' ? 'Current Assets' : overrides.nature,
    openingPaise: 0,
    closingPaise: 0,
    periodDebitPaise: 0,
    periodCreditPaise: 0,
    ...overrides,
  };
}

describe('classifyCashFlowBucket', () => {
  it('classifies cash, pnl, investing, financing, and working-capital ledgers into 5 disjoint buckets', () => {
    expect(
      classifyCashFlowBucket({
        id: 'l-bank',
        name: 'HDFC Current A/c',
        nature: 'asset',
        groupName: 'Bank Accounts',
        isBankAccount: true,
      }),
    ).toBe('cash');

    expect(
      classifyCashFlowBucket({
        id: 'l-petty',
        name: 'Site Imprest',
        nature: 'asset',
        groupName: 'Current Assets',
        isPettyCashFund: true,
      }),
    ).toBe('cash');

    expect(
      classifyCashFlowBucket({
        id: 'l-cash-mapped',
        name: 'Treasury Balance',
        nature: 'asset',
        groupName: 'Current Assets',
        groupLineCode: 'GRP-AST-CASH',
      }),
    ).toBe('cash');

    expect(
      classifyCashFlowBucket({
        id: 'l-bank-charges',
        name: 'Bank Charges',
        nature: 'expense',
        groupName: 'Indirect Expenses',
      }),
    ).toBe('pnl');

    expect(
      classifyCashFlowBucket({
        id: 'l-equip-hire',
        name: 'Equipment Hire',
        nature: 'expense',
        groupName: 'Direct Expenses',
      }),
    ).toBe('pnl');

    expect(
      classifyCashFlowBucket({
        id: 'l-machinery',
        name: 'Tower Crane',
        nature: 'asset',
        groupName: 'Fixed Assets',
      }),
    ).toBe('investing');

    expect(
      classifyCashFlowBucket({
        id: 'l-machinery-name',
        name: 'Excavator Machinery',
        nature: 'asset',
        groupName: 'Assets',
      }),
    ).toBe('investing');

    expect(
      classifyCashFlowBucket({
        id: 'l-loan-group',
        name: 'HDFC Facility',
        nature: 'liability',
        groupName: 'Secured Loans',
        groupPathNames: ['Liabilities', 'Loans (Liability)', 'Secured Loans'],
      }),
    ).toBe('financing');

    expect(
      classifyCashFlowBucket({
        id: 'l-overdraft',
        name: 'Bank Overdraft',
        nature: 'liability',
        groupName: 'Liabilities',
      }),
    ).toBe('financing');

    expect(
      classifyCashFlowBucket({
        id: 'l-capital',
        name: 'Share Capital',
        nature: 'equity',
        groupName: 'Share Capital',
      }),
    ).toBe('financing');

    expect(
      classifyCashFlowBucket({
        id: 'l-debtors',
        name: 'Sundry Debtors',
        nature: 'asset',
        groupName: 'Sundry Debtors',
      }),
    ).toBe('operating_working_capital');

    expect(
      classifyCashFlowBucket({
        id: 'l-cash-adv',
        name: 'Cash Advance to Staff',
        nature: 'asset',
        groupName: 'Deposits and Advances',
      }),
    ).toBe('operating_working_capital');

    expect(
      classifyCashFlowBucket({
        id: 'l-creditors',
        name: 'Sundry Creditors',
        nature: 'liability',
        groupName: 'Sundry Creditors',
      }),
    ).toBe('operating_working_capital');

    expect(
      classifyCashFlowBucket({
        id: 'l-tds',
        name: 'TDS Payable',
        nature: 'liability',
        groupName: 'Duties and Taxes',
      }),
    ).toBe('operating_working_capital');
  });
});

describe('buildCompanyCashFlow', () => {
  it('reconciles indirect operating, investing, financing activities and internal transfers to exact change in cash & bank', () => {
    // Opening balances as of start of period: Bank ₹1,00,000 + Petty Cash ₹10,000 = ₹1,10,000;
    // Opening Equity ₹1,10,000 (no period movement).
    // Period transactions:
    // 1. Invoice ₹80,000 (Dr Debtors 80k, Cr Revenue 80k)
    // 2. Customer receipt ₹50,000 (Dr Bank 50k, Cr Debtors 50k) -> AR net change +30k (-30k cash impact)
    // 3. Unpaid supplier rent bill ₹20,000 (Dr Rent Expense 20k, Cr Creditors 20k) -> AP +20k (+20k cash impact)
    // 4. Direct cash expense ₹10,000 (Dr Site Expense 10k, Cr Bank 10k)
    // 5. Internal cash transfer ₹5,000 Bank -> Petty Cash (Dr Petty Cash 5k, Cr Bank 5k) -> 0 net cash impact
    // 6. Machinery purchased ₹35,000 from Bank (Dr Machinery 35k, Cr Bank 35k) -> Investing -35k
    // 7. Term Loan received ₹60,000 into Bank, and ₹15,000 repaid from Bank -> Financing +45k
    // Check:
    // Net Profit = 80k - (20k + 10k) = +50k
    // Operating Cash Flow = +50k - 30k (AR) + 20k (AP) = +40k
    // Investing Cash Flow = -35k
    // Financing Cash Flow = +45k
    // Net Cash Movement = +40k - 35k + 45k = +50k
    // Opening Cash & Bank = 1,00k + 10k = 1,10k
    // Closing Bank = 1,00k + 50k - 10k - 5k - 35k + 60k - 15k = 1,45k
    // Closing Petty Cash = 10k + 5k = 15k
    // Closing Cash & Bank = 1,60k
    // Change = 1,60k - 1,10k = +50k === Net Cash Movement!
    const ledgers: CashFlowLedgerInput[] = [
      makeLedger({
        id: 'bank',
        name: 'HDFC Bank',
        nature: 'asset',
        groupName: 'Bank Accounts',
        isBankAccount: true,
        openingPaise: p(100_000),
        periodDebitPaise: p(50_000 + 60_000),
        periodCreditPaise: p(10_000 + 5_000 + 35_000 + 15_000),
        closingPaise: p(145_000),
      }),
      makeLedger({
        id: 'petty',
        name: 'Site Petty Cash',
        nature: 'asset',
        groupName: 'Cash-in-Hand',
        isPettyCashFund: true,
        openingPaise: p(10_000),
        periodDebitPaise: p(5_000),
        periodCreditPaise: 0,
        closingPaise: p(15_000),
      }),
      makeLedger({
        id: 'equity',
        name: 'Opening Balance Equity',
        nature: 'equity',
        groupName: 'Equity',
        openingPaise: -p(110_000),
        closingPaise: -p(110_000),
      }),
      makeLedger({
        id: 'revenue',
        name: 'Contract Revenue',
        nature: 'income',
        groupName: 'Contract Revenue',
        periodCreditPaise: p(80_000),
      }),
      makeLedger({
        id: 'rent',
        name: 'Office Rent',
        nature: 'expense',
        groupName: 'Indirect Expenses',
        periodDebitPaise: p(20_000),
      }),
      makeLedger({
        id: 'site-exp',
        name: 'Site Expenses',
        nature: 'expense',
        groupName: 'Direct Expenses',
        periodDebitPaise: p(10_000),
      }),
      makeLedger({
        id: 'debtors',
        name: 'Sundry Debtors',
        nature: 'asset',
        groupName: 'Sundry Debtors',
        periodDebitPaise: p(80_000),
        periodCreditPaise: p(50_000),
        closingPaise: p(30_000),
      }),
      makeLedger({
        id: 'creditors',
        name: 'Sundry Creditors',
        nature: 'liability',
        groupName: 'Sundry Creditors',
        periodCreditPaise: p(20_000),
        closingPaise: -p(20_000),
      }),
      makeLedger({
        id: 'machinery',
        name: 'Machinery',
        nature: 'asset',
        groupName: 'Fixed Assets',
        periodDebitPaise: p(35_000),
        closingPaise: p(35_000),
      }),
      makeLedger({
        id: 'loan',
        name: 'Term Loan',
        nature: 'liability',
        groupName: 'Secured Loans',
        periodDebitPaise: p(15_000),
        periodCreditPaise: p(60_000),
        closingPaise: -p(45_000),
      }),
    ];

    const report = buildCompanyCashFlow({
      company: COMPANY_A,
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
      ledgers,
    });

    expect(report.netProfitPaise).toBe(p(50_000));
    expect(report.operatingCashFlowPaise).toBe(p(40_000));
    expect(report.investingCashFlowPaise).toBe(-p(35_000));
    expect(report.financingCashFlowPaise).toBe(p(45_000));
    expect(report.netCashMovementPaise).toBe(p(50_000));
    expect(report.openingCashAndBankPaise).toBe(p(110_000));
    expect(report.closingCashAndBankPaise).toBe(p(160_000));
    expect(report.cashBalanceChangePaise).toBe(p(50_000));
    expect(report.discrepancyPaise).toBe(0);
    expect(report.reconciled).toBe(true);
    expect(report.netCashMovementPaise).toBe(
      report.closingCashAndBankPaise - report.openingCashAndBankPaise,
    );

    expect(report.operating.lines.map((l) => [l.kind, l.amountPaise])).toEqual([
      ['net_profit', p(50_000)],
      ['working_capital', p(20_000)],
      ['working_capital', -p(30_000)],
    ]);
    expect(report.investing.lines.map((l) => [l.ledgerName, l.amountPaise])).toEqual([
      ['Machinery', -p(35_000)],
    ]);
    expect(report.financing.lines.map((l) => [l.ledgerName, l.amountPaise])).toEqual([
      ['Term Loan', p(45_000)],
    ]);
  });

  it('handles operating losses, asset disposals, equity injections, and drawings with 0 discrepancy', () => {
    const ledgers: CashFlowLedgerInput[] = [
      makeLedger({
        id: 'bank',
        name: 'SBI Bank',
        nature: 'asset',
        groupName: 'Bank Accounts',
        isBankAccount: true,
        openingPaise: p(50_000),
        periodDebitPaise: p(25_000 + 30_000),
        periodCreditPaise: p(40_000 + 10_000),
        closingPaise: p(55_000),
      }),
      makeLedger({
        id: 'wages',
        name: 'Site Wages',
        nature: 'expense',
        groupName: 'Direct Expenses',
        periodDebitPaise: p(40_000),
      }),
      makeLedger({
        id: 'vehicle',
        name: 'Site Vehicle',
        nature: 'asset',
        groupName: 'Fixed Assets',
        openingPaise: p(25_000),
        periodCreditPaise: p(25_000),
        closingPaise: 0,
      }),
      makeLedger({
        id: 'capital',
        name: 'Share Capital',
        nature: 'equity',
        groupName: 'Share Capital',
        periodCreditPaise: p(30_000),
      }),
      makeLedger({
        id: 'drawings',
        name: 'Owner Drawings',
        nature: 'equity',
        groupName: 'Reserves and Surplus',
        periodDebitPaise: p(10_000),
      }),
    ];

    const report = buildCompanyCashFlow({
      company: COMPANY_A,
      fromDate: '2026-04-01',
      toDate: '2026-04-30',
      ledgers,
    });

    expect(report.operatingCashFlowPaise).toBe(-p(40_000));
    expect(report.investingCashFlowPaise).toBe(p(25_000));
    expect(report.financingCashFlowPaise).toBe(p(20_000));
    expect(report.netCashMovementPaise).toBe(p(5_000));
    expect(report.closingCashAndBankPaise - report.openingCashAndBankPaise).toBe(p(5_000));
    expect(report.discrepancyPaise).toBe(0);
    expect(report.reconciled).toBe(true);
  });
});

describe('buildConsolidatedCashFlow', () => {
  it('aggregates operating, investing, financing, opening, movement, and closing across companies including inter-company transfers summing to 0', () => {
    // Company A transfers ₹50,000 to Company B + has operating/investing/financing activity
    const flowA = buildCompanyCashFlow({
      company: COMPANY_A,
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
      ledgers: [
        makeLedger({
          id: 'a-bank',
          name: 'Alpha Bank',
          nature: 'asset',
          groupName: 'Bank Accounts',
          isBankAccount: true,
          openingPaise: p(100_000),
          periodDebitPaise: p(50_000 + 60_000),
          periodCreditPaise: p(10_000 + 35_000 + 50_000),
          closingPaise: p(115_000),
        }),
        makeLedger({
          id: 'a-rev',
          name: 'Contract Revenue',
          nature: 'income',
          groupName: 'Contract Revenue',
          periodCreditPaise: p(80_000),
        }),
        makeLedger({
          id: 'a-exp',
          name: 'Site Expenses',
          nature: 'expense',
          groupName: 'Direct Expenses',
          periodDebitPaise: p(30_000),
        }),
        makeLedger({
          id: 'a-ar',
          name: 'Sundry Debtors',
          nature: 'asset',
          groupName: 'Sundry Debtors',
          periodDebitPaise: p(80_000),
          periodCreditPaise: p(50_000),
        }),
        makeLedger({
          id: 'a-ap',
          name: 'Sundry Creditors',
          nature: 'liability',
          groupName: 'Sundry Creditors',
          periodCreditPaise: p(20_000),
        }),
        makeLedger({
          id: 'a-ic-rec',
          name: 'Due from Beta',
          nature: 'asset',
          groupName: 'Current Assets',
          groupLineCode: 'GRP-AST-IC',
          periodDebitPaise: p(50_000),
        }),
        makeLedger({
          id: 'a-mach',
          name: 'Machinery',
          nature: 'asset',
          groupName: 'Fixed Assets',
          periodDebitPaise: p(35_000),
        }),
        makeLedger({
          id: 'a-loan',
          name: 'Term Loan',
          nature: 'liability',
          groupName: 'Secured Loans',
          periodCreditPaise: p(60_000),
        }),
      ],
    });

    const flowB = buildCompanyCashFlow({
      company: COMPANY_B,
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
      ledgers: [
        makeLedger({
          id: 'b-bank',
          name: 'Beta Bank',
          nature: 'asset',
          groupName: 'Bank Accounts',
          isBankAccount: true,
          openingPaise: p(40_000),
          periodDebitPaise: p(50_000 + 20_000),
          periodCreditPaise: 0,
          closingPaise: p(110_000),
        }),
        makeLedger({
          id: 'b-ic-pay',
          name: 'Due to Alpha',
          nature: 'liability',
          groupName: 'Current Liabilities',
          groupLineCode: 'GRP-LIB-IC',
          periodCreditPaise: p(50_000),
        }),
        makeLedger({
          id: 'b-loan',
          name: 'Term Loan',
          nature: 'liability',
          groupName: 'Secured Loans',
          periodCreditPaise: p(20_000),
        }),
      ],
    });

    expect(flowA.reconciled).toBe(true);
    expect(flowB.reconciled).toBe(true);

    const consolidated = buildConsolidatedCashFlow({
      companies: [COMPANY_A, COMPANY_B],
      companyCashFlows: [flowA, flowB],
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
    });

    // Inter-company cash transfer (-50k in A + +50k in B) nets to 0 in Consolidated Operating!
    // Company A operating = 50k - 30k + 20k - 50k = -10k; Company B operating = +50k -> Consolidated = +40k
    expect(consolidated.operatingTotals.totalPaise).toBe(p(40_000));
    expect(consolidated.investingTotals.totalPaise).toBe(-p(35_000));
    expect(consolidated.financingTotals.totalPaise).toBe(p(80_000));
    expect(consolidated.netCashMovementTotals.totalPaise).toBe(p(85_000));
    expect(consolidated.openingCashTotals.totalPaise).toBe(p(140_000));
    expect(consolidated.closingCashTotals.totalPaise).toBe(p(225_000));
    expect(consolidated.cashBalanceChangeTotals.totalPaise).toBe(p(85_000));
    expect(consolidated.discrepancyPaise).toBe(0);
    expect(consolidated.reconciled).toBe(true);

    // Term Loan merged across Company A (+60k) and Company B (+20k) -> +80k
    const loanLine = consolidated.financing.lines.find((l) => l.ledgerName === 'Term Loan');
    expect(loanLine).toBeDefined();
    expect(loanLine!.companyAmounts[COMPANY_A.id]).toBe(p(60_000));
    expect(loanLine!.companyAmounts[COMPANY_B.id]).toBe(p(20_000));
    expect(loanLine!.totalPaise).toBe(p(80_000));
  });

  it('handles empty selection cleanly and preserves companiesList', () => {
    const empty = buildConsolidatedCashFlow({
      companies: [COMPANY_A, COMPANY_B],
      selectedCompanyIds: [],
      companyCashFlows: [],
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
    });

    expect(empty.companiesList).toHaveLength(2);
    expect(empty.selectedCompanyIds).toEqual([]);
    expect(empty.companies).toEqual([]);
    expect(empty.netCashMovementTotals.totalPaise).toBe(0);
    expect(empty.openingCashTotals.totalPaise).toBe(0);
    expect(empty.closingCashTotals.totalPaise).toBe(0);
    expect(empty.reconciled).toBe(true);
  });
});
