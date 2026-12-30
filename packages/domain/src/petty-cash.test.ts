import { describe, expect, it } from 'vitest';
import {
  applyPettyCashVoucherCategoryDefaults,
  canManagePettyCashFund,
  canRecordPettyCash,
  computePettyCashCountDifference,
  computePettyCashExpectedBalance,
  defaultTravelExpenseLedger,
  isPettyCashFundInProjectScope,
  nextPettyCashHandoverNumbers,
  nextPettyCashReconciliationNumber,
  nextPettyCashReplenishmentNumber,
  nextPettyCashReturnNumber,
  nextPettyCashVoucherNumber,
  pettyCashHandoverPostingLines,
  pettyCashReconciliationPostingLines,
  pettyCashReplenishmentPostingLines,
  pettyCashReturnPostingLines,
  pettyCashVoucherPostingLines,
  summarizePettyCashMovements,
  validatePettyCashFund,
  validatePettyCashHandover,
  validatePettyCashReconciliation,
  validatePettyCashReplenishment,
  validatePettyCashReturn,
  validatePettyCashVoucher,
} from './petty-cash';

describe('petty cash domain (F4.10, Req 8.10, Ex 6)', () => {
  it('[FR-008] [evidence:unit_test] computes Ex 6 expected balance (₹10,000 + ₹5,000 − ₹3,200 = ₹11,800) and cash-count differences', () => {
    const expected = computePettyCashExpectedBalance({
      floatsAndReplenishmentsPaise: 1_000_000 + 500_000,
      vouchersPaise: 320_000,
    });
    expect(expected).toBe(1_180_000); // ₹11,800.00

    const shortage = computePettyCashCountDifference(expected, 1_165_000); // ₹11,650.00 counted
    expect(shortage).toEqual({
      differencePaise: -15_000,
      absDifferencePaise: 15_000,
      status: 'shortage',
    });

    const excess = computePettyCashCountDifference(expected, 1_190_000); // ₹11,900.00 counted
    expect(excess).toEqual({
      differencePaise: 10_000,
      absDifferencePaise: 10_000,
      status: 'excess',
    });

    const balanced = computePettyCashCountDifference(expected, 1_180_000);
    expect(balanced).toEqual({
      differencePaise: 0,
      absDifferencePaise: 0,
      status: 'balanced',
    });

    // Summarizing movements including a posted ₹150 shortage reconciliation brings expected balance to ₹11,650.00
    const summary = summarizePettyCashMovements(
      [
        { entryType: 'float', entryDate: '2026-06-01', amountPaise: 1_000_000 },
        { entryType: 'replenishment', entryDate: '2026-06-05', amountPaise: 500_000 },
        { entryType: 'expense', entryDate: '2026-06-07', amountPaise: 200_000 },
        { entryType: 'expense', entryDate: '2026-06-09', amountPaise: 120_000 },
      ],
      [{ countDate: '2026-06-15', countedPaise: 1_165_000, differencePaise: -15_000 }],
      { authorizedFloatPaise: 1_500_000 },
    );
    expect(summary.totalFloatsAndReplenishmentsPaise).toBe(1_500_000);
    expect(summary.totalVouchersPaise).toBe(320_000);
    expect(summary.totalAdjustmentsPaise).toBe(-15_000);
    expect(summary.expectedBalancePaise).toBe(1_165_000);
    expect(summary.imprestTopUpNeededPaise).toBe(335_000);
    expect(summary.lastReconciledDate).toBe('2026-06-15');
    expect(summary.lastCountedPaise).toBe(1_165_000);
  });

  it('generates sequential petty cash replenishment, voucher, and reconciliation numbers', () => {
    expect(nextPettyCashReplenishmentNumber([])).toBe('PC-TOP-00001');
    expect(nextPettyCashReplenishmentNumber(['PC-TOP-00002', 'PC-TOP-00009'])).toBe('PC-TOP-00010');

    expect(nextPettyCashVoucherNumber([])).toBe('PCV-00001');
    expect(nextPettyCashVoucherNumber(['PCV-00001', 'PCV-00004'])).toBe('PCV-00005');

    expect(nextPettyCashReconciliationNumber([])).toBe('PCR-00001');
    expect(nextPettyCashReconciliationNumber(['PCR-00003'])).toBe('PCR-00004');
  });

  it('permits owner and accountant to manage and record petty cash transactions', () => {
    expect(canManagePettyCashFund(null)).toBe(true); // owner
    expect(canManagePettyCashFund('accountant')).toBe(true);

    expect(canRecordPettyCash(null)).toBe(true); // owner
    expect(canRecordPettyCash('accountant')).toBe(true);
  });

  it('auto-fills expense category ledger and dimension defaults with fund fallback', () => {
    const suppliesCategory = {
      defaultLedgerId: 'led-supplies',
      defaultDepartmentId: 'dept-admin',
      defaultProjectId: 'proj-tower',
      defaultSiteId: 'site-yard',
    };
    const stationeryCategory = {
      defaultLedgerId: 'led-stationery',
      defaultDepartmentId: null,
      defaultProjectId: null,
      defaultSiteId: null,
    };

    const first = applyPettyCashVoucherCategoryDefaults(
      suppliesCategory,
      {
        expenseLedgerId: '',
        departmentId: null,
        projectId: 'proj-default',
        siteId: null,
      },
      null,
      { projectId: 'proj-default', siteId: 'site-default' },
    );
    expect(first).toEqual({
      expenseLedgerId: 'led-supplies',
      departmentId: 'dept-admin',
      projectId: 'proj-tower',
      siteId: 'site-yard',
    });

    const switched = applyPettyCashVoucherCategoryDefaults(
      stationeryCategory,
      first,
      suppliesCategory,
      { projectId: 'proj-default', siteId: 'site-default' },
    );
    expect(switched).toEqual({
      expenseLedgerId: 'led-stationery',
      departmentId: null,
      projectId: 'proj-default',
      siteId: 'site-default',
    });
  });

  it('validates petty cash funds, replenishments, vouchers, and cash-count reconciliations', () => {
    expect(
      validatePettyCashFund(
        {
          name: 'Site Petty Cash',
          custodianId: 'emp-1',
          ledgerId: 'led-pc',
          authorizedFloatPaise: 1_500_000,
        },
        {
          custodian: { id: 'emp-1', type: 'employee', active: true },
          ledger: { id: 'led-pc', nature: 'asset', isSummary: false },
          existingNames: ['Head Office Petty Cash'],
          existingLedgerIds: ['led-other-pc'],
        },
      ),
    ).toEqual({});

    expect(
      validatePettyCashFund(
        {
          name: 'Head Office Petty Cash',
          custodianId: 'sup-1',
          ledgerId: 'led-other-pc',
          authorizedFloatPaise: 0,
        },
        {
          custodian: { id: 'sup-1', type: 'supplier', active: true },
          ledger: { id: 'led-other-pc', nature: 'asset', isSummary: false },
          existingNames: ['head office petty cash'],
          existingLedgerIds: ['led-other-pc'],
          allowSharedLedger: false,
        },
      ),
    ).toEqual({
      name: 'A petty cash fund with this name already exists.',
      custodianId: 'Custodian must be an employee party.',
      ledgerId: 'This ledger is already assigned to another petty cash fund.',
      authorizedFloatPaise: 'Enter an authorized float greater than zero.',
    });

    // Shared control ledger and `other` custodian (site supervisor) are permitted by default
    expect(
      validatePettyCashFund(
        {
          name: 'Supervisor B Imprest',
          custodianId: 'oth-1',
          ledgerId: 'led-other-pc',
          authorizedFloatPaise: 500_000,
          allowOverspend: true,
        },
        {
          custodian: { id: 'oth-1', type: 'other', active: true },
          ledger: { id: 'led-other-pc', nature: 'asset', isSummary: false },
          existingNames: ['Head Office Petty Cash'],
          existingLedgerIds: ['led-other-pc'],
        },
      ),
    ).toEqual({});

    expect(
      validatePettyCashReplenishment(
        {
          entryType: 'float',
          entryDate: '2026-06-01',
          amountPaise: 1_000_000,
          mode: 'cash',
          sourceLedgerId: 'led-pc',
        },
        {
          fundLedgerId: 'led-pc',
          fundActive: true,
          sourceLedger: { id: 'led-pc', nature: 'asset', isSummary: false },
        },
      ),
    ).toEqual({
      sourceLedgerId: 'Source cash or bank ledger must be distinct from the petty cash ledger.',
    });

    expect(
      validatePettyCashVoucher(
        {
          entryDate: '2026-06-07',
          categoryId: 'cat-supplies',
          expenseLedgerId: 'led-supplies',
          amountPaise: 500_000,
          description: 'Site drinking water cans',
        },
        {
          fundLedgerId: 'led-pc',
          fundActive: true,
          categoryActive: true,
          expenseLedger: { id: 'led-supplies', nature: 'expense', isSummary: false },
          availableBalancePaise: 300_000,
        },
      ),
    ).toEqual({
      amountPaise: 'Amount exceeds available petty cash (₹3,000.00). Replenish the fund first.',
    });

    // Shortage requires an expense adjustment ledger
    expect(
      validatePettyCashReconciliation(
        {
          countDate: '2026-06-15',
          countedPaise: 1_165_000,
          adjustmentLedgerId: null,
        },
        {
          fundLedgerId: 'led-pc',
          expectedPaise: 1_180_000,
          adjustmentLedger: undefined,
        },
      ),
    ).toEqual({
      adjustmentLedgerId: 'Choose an expense ledger to post the cash shortage.',
    });

    // Balanced count requires no adjustment ledger
    expect(
      validatePettyCashReconciliation(
        {
          countDate: '2026-06-15',
          countedPaise: 1_180_000,
        },
        {
          fundLedgerId: 'led-pc',
          expectedPaise: 1_180_000,
          adjustmentLedger: undefined,
        },
      ),
    ).toEqual({});
  });

  it('builds balanced posting lines for replenishments, vouchers, and shortage/excess reconciliations', () => {
    expect(
      pettyCashReplenishmentPostingLines({
        fundLedgerId: 'led-pc',
        sourceLedgerId: 'led-bank',
        amountPaise: 1_000_000,
      }),
    ).toEqual([
      { ledgerId: 'led-pc', debitPaise: 1_000_000, creditPaise: 0 },
      { ledgerId: 'led-bank', debitPaise: 0, creditPaise: 1_000_000 },
    ]);

    expect(
      pettyCashVoucherPostingLines({
        fundLedgerId: 'led-pc',
        expenseLedgerId: 'led-supplies',
        amountPaise: 200_000,
        projectId: 'proj-1',
        siteId: 'site-1',
      }),
    ).toEqual([
      {
        ledgerId: 'led-supplies',
        debitPaise: 200_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1', site: 'site-1' },
      },
      {
        ledgerId: 'led-pc',
        debitPaise: 0,
        creditPaise: 200_000,
      },
    ]);

    expect(
      pettyCashReconciliationPostingLines({
        fundLedgerId: 'led-pc',
        adjustmentLedgerId: 'led-shortage',
        differencePaise: -15_000,
        projectId: 'proj-1',
      }),
    ).toEqual([
      {
        ledgerId: 'led-shortage',
        debitPaise: 15_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1' },
      },
      {
        ledgerId: 'led-pc',
        debitPaise: 0,
        creditPaise: 15_000,
      },
    ]);

    expect(
      pettyCashReconciliationPostingLines({
        fundLedgerId: 'led-pc',
        adjustmentLedgerId: 'led-misc-income',
        differencePaise: 10_000,
      }),
    ).toEqual([
      {
        ledgerId: 'led-pc',
        debitPaise: 10_000,
        creditPaise: 0,
      },
      {
        ledgerId: 'led-misc-income',
        debitPaise: 0,
        creditPaise: 10_000,
      },
    ]);

    expect(
      isPettyCashFundInProjectScope(
        {
          projectId: null,
          entries: [
            {
              id: 'e1',
              companyId: 'c1',
              fundId: 'f1',
              entryType: 'expense',
              entryNumber: 'PCV-00001',
              entryDate: '2026-06-07',
              amountPaise: 200_000,
              mode: null,
              reference: '',
              sourceLedgerId: null,
              sourceLedgerName: null,
              payeeName: 'Vendor',
              partyId: null,
              partyName: null,
              categoryId: 'cat-1',
              categoryName: 'Supplies',
              expenseLedgerId: 'led-supplies',
              expenseLedgerName: 'Supplies',
              description: 'Tea & snacks',
              narration: '',
              departmentId: null,
              departmentName: null,
              projectId: 'proj-assigned',
              projectName: 'HighwayPkg',
              siteId: null,
              siteName: null,
              voucher: { id: 'v1', number: 'PV/26-27/0001' },
              createdAt: '2026-06-07T00:00:00Z',
            },
          ],
        },
        new Set(['proj-assigned']),
      ),
    ).toBe(true);
  });

  it('supports Self TA vouchers, overspend tracking, returns, handovers, and custodian party tagging', () => {
    // Sequential return & handover numbers
    expect(nextPettyCashReturnNumber([])).toBe('PC-RET-00001');
    expect(nextPettyCashReturnNumber(['PC-RET-00004'])).toBe('PC-RET-00005');
    expect(nextPettyCashHandoverNumbers([])).toEqual({
      outNumber: 'PC-XFR-00001-OUT',
      inNumber: 'PC-XFR-00001-IN',
    });
    expect(nextPettyCashHandoverNumbers(['PC-XFR-00002-OUT', 'PC-XFR-00002-IN'])).toEqual({
      outNumber: 'PC-XFR-00003-OUT',
      inNumber: 'PC-XFR-00003-IN',
    });

    // Summarize mixed site_expense, self_ta, return, handover, and negative balance (dueToHolder)
    const summary = summarizePettyCashMovements(
      [
        { entryType: 'float', entryDate: '2026-06-01', amountPaise: 1_000_000 },
        {
          entryType: 'expense',
          spendKind: 'site_expense',
          entryDate: '2026-06-02',
          amountPaise: 600_000,
        },
        {
          entryType: 'expense',
          spendKind: 'self_ta',
          entryDate: '2026-06-03',
          amountPaise: 250_000,
        },
        { entryType: 'transfer_out', entryDate: '2026-06-04', amountPaise: 200_000 },
        { entryType: 'transfer_in', entryDate: '2026-06-05', amountPaise: 100_000 },
        { entryType: 'return', entryDate: '2026-06-06', amountPaise: 150_000 },
      ],
      [],
      { authorizedFloatPaise: 1_000_000 },
    );
    expect(summary.totalSiteExpensesPaise).toBe(600_000);
    expect(summary.totalSelfTaPaise).toBe(250_000);
    expect(summary.totalVouchersPaise).toBe(850_000);
    expect(summary.totalTransfersOutPaise).toBe(200_000);
    expect(summary.totalTransfersInPaise).toBe(100_000);
    expect(summary.totalReturnsPaise).toBe(150_000);
    // 10,000 + 1,000 - 8,500 - 2,000 - 1,500 = -1,000
    expect(summary.expectedBalancePaise).toBe(-100_000);
    expect(summary.dueToHolderPaise).toBe(100_000);
    expect(summary.imprestTopUpNeededPaise).toBe(1_100_000);

    // Self TA voucher allows optional categoryId, and allowOverspend allows exceeding available balance
    expect(
      validatePettyCashVoucher(
        {
          entryDate: '2026-06-07',
          spendKind: 'self_ta',
          expenseLedgerId: 'led-travel',
          amountPaise: 500_000,
          description: 'Bus and meals for site inspection',
        },
        {
          fundLedgerId: 'led-pc',
          fundActive: true,
          categoryActive: undefined,
          expenseLedger: { id: 'led-travel', nature: 'expense', isSummary: false },
          availableBalancePaise: 100_000,
          allowOverspend: true,
        },
      ),
    ).toEqual({});

    // Return validation checks positive available balance
    expect(
      validatePettyCashReturn(
        {
          entryDate: '2026-06-08',
          amountPaise: 200_000,
          mode: 'cash',
          destinationLedgerId: 'led-main-cash',
        },
        {
          fundLedgerId: 'led-pc',
          fundActive: true,
          destinationLedger: { id: 'led-main-cash', nature: 'asset', isSummary: false },
          availableBalancePaise: 150_000,
        },
      ),
    ).toEqual({
      amountPaise: 'Amount exceeds available petty cash (₹1,500.00).',
    });

    // Handover validation checks distinct active target fund and overspend rule
    expect(
      validatePettyCashHandover(
        {
          entryDate: '2026-06-08',
          targetFundId: 'fund-2',
          amountPaise: 200_000,
        },
        {
          sourceFundId: 'fund-1',
          sourceFundActive: true,
          targetFundActive: true,
          allowOverspend: true,
          availableBalancePaise: 150_000,
        },
      ),
    ).toEqual({});

    // Posting lines tag custodianId on petty cash ledger lines
    expect(
      pettyCashReturnPostingLines({
        fundLedgerId: 'led-pc',
        destinationLedgerId: 'led-bank',
        amountPaise: 150_000,
        custodianId: 'emp-1',
      }),
    ).toEqual([
      { ledgerId: 'led-bank', debitPaise: 150_000, creditPaise: 0 },
      { ledgerId: 'led-pc', debitPaise: 0, creditPaise: 150_000, partyId: 'emp-1' },
    ]);

    expect(
      pettyCashHandoverPostingLines({
        sourceFundLedgerId: 'led-pc',
        targetFundLedgerId: 'led-pc',
        amountPaise: 200_000,
        sourceCustodianId: 'emp-1',
        targetCustodianId: 'emp-2',
      }),
    ).toEqual([
      { ledgerId: 'led-pc', debitPaise: 200_000, creditPaise: 0, partyId: 'emp-2' },
      { ledgerId: 'led-pc', debitPaise: 0, creditPaise: 200_000, partyId: 'emp-1' },
    ]);

    expect(
      defaultTravelExpenseLedger([
        { id: 'l1', name: 'Site Consumables', nature: 'expense', isSummary: false },
        { id: 'l2', name: 'Travel & Conveyance', nature: 'expense', isSummary: false },
      ])?.id,
    ).toBe('l2');
  });

  it('allows omitting ledgerId only when createLedger is true', () => {
    const custodian = { id: 'emp-1', type: 'employee' as const, active: true };
    expect(
      validatePettyCashFund(
        {
          name: 'SREEJITH PETTY CASH',
          custodianId: 'emp-1',
          ledgerId: '',
          createLedger: true,
          authorizedFloatPaise: 500_000,
        },
        { custodian, ledger: undefined },
      ),
    ).toEqual({});

    expect(
      validatePettyCashFund(
        {
          name: 'SREEJITH PETTY CASH',
          custodianId: 'emp-1',
          ledgerId: '',
          authorizedFloatPaise: 500_000,
        },
        { custodian, ledger: undefined },
      ).ledgerId,
    ).toBe('Choose the petty cash asset ledger.');
  });
});
