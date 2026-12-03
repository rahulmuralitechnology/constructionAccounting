import { describe, expect, it } from 'vitest';
import { computeAdvanceSettlement } from './advance';
import {
  buildFixedRateClaimLines,
  canPostClaim,
  canSettleClaim,
  canSubmitClaim,
  CLAIM_STATUS_LABELS,
  claimAdvanceSettlementNarration,
  claimAdvanceSettlementPostingLines,
  claimApprovalTitle,
  claimLifecycleSteps,
  claimRouteLabel,
  claimSettlementPayablePaise,
  claimTotals,
  expenseClaimPostingLines,
  expenseClaimSettlementLines,
  expenseClaimSettlementNarration,
  expenseClaimVoucherType,
  fixedRateAllowanceAmounts,
  formatClaimNumber,
  formatMilliQuantity,
  inclusiveTravelDaysMilli,
  isClaimEditable,
  missingReceiptSummaryLabel,
  nextClaimNumber,
  parseMilliQuantity,
  permittedClaimMethodsForGrade,
  validateClaimAdvanceSettlement,
  validateEmployeeGrade,
  validateExpenseClaim,
  validateExpenseClaimPosting,
  validateExpenseClaimSettlement,
  type ExpenseClaimInput,
} from './claim';

describe('claim domain helpers', () => {
  it('formats and increments sequential claim numbers', () => {
    expect(formatClaimNumber(1)).toBe('CLM-00001');
    expect(nextClaimNumber([])).toBe('CLM-00001');
    expect(nextClaimNumber(['CLM-00001', 'CLM-00009', 'CLM-00003'])).toBe('CLM-00010');
  });

  it('totals actual-bill expense lines and flags missing receipts (Ex 4)', () => {
    const totals = claimTotals([
      { lineNo: 1, amountPaise: 85_000, receiptAttachmentId: 'att-taxi' },
      { lineNo: 2, amountPaise: 320_000, receiptAttachmentId: 'att-hotel' },
      { lineNo: 3, amountPaise: 45_000, receiptAttachmentId: null },
    ]);

    expect(totals).toEqual({
      totalPaise: 450_000,
      lineCount: 3,
      missingReceiptCount: 1,
      missingReceiptLineNos: [3],
    });
    expect(missingReceiptSummaryLabel(totals.missingReceiptCount)).toBe('Missing receipt (1)');

    const afterAttach = claimTotals([
      { lineNo: 1, amountPaise: 85_000, receiptAttachmentId: 'att-taxi' },
      { lineNo: 2, amountPaise: 320_000, receiptAttachmentId: 'att-hotel' },
      { lineNo: 3, amountPaise: 45_000, hasPendingReceipt: true },
    ]);
    expect(afterAttach.missingReceiptCount).toBe(0);
    expect(afterAttach.missingReceiptLineNos).toEqual([]);
    expect(missingReceiptSummaryLabel(afterAttach.missingReceiptCount)).toBe(
      'All receipts attached',
    );
  });

  it('does not flag missing receipts on fixed-rate claims', () => {
    const totals = claimTotals([{ amountPaise: 150_000, receiptAttachmentId: null }], 'rate');
    expect(totals.totalPaise).toBe(150_000);
    expect(totals.missingReceiptCount).toBe(0);
  });

  it('validates travel dates, route, purpose, and expense lines', () => {
    const validInput: ExpenseClaimInput = {
      employeeId: 'emp-1',
      method: 'actual',
      fromDate: '2026-11-10',
      toDate: '2026-11-12',
      purpose: 'Site inspection at Pune',
      origin: 'Mumbai',
      destination: 'Pune',
      lines: [
        {
          expenseDate: '2026-11-10',
          lineType: 'taxi',
          description: 'Airport transfer',
          amountPaise: 85_000,
        },
        {
          expenseDate: '2026-11-11',
          lineType: 'accommodation',
          description: 'Hotel Deccan stay',
          amountPaise: 320_000,
        },
      ],
    };

    expect(validateExpenseClaim(validInput)).toEqual({});

    const badDates = validateExpenseClaim({
      ...validInput,
      fromDate: '2026-11-12',
      toDate: '2026-11-10',
    });
    expect(badDates.toDate).toMatch(/earlier/i);

    const outOfWindowLine = validateExpenseClaim({
      ...validInput,
      lines: [
        {
          expenseDate: '2026-11-15',
          lineType: 'meals',
          description: 'Dinner after trip',
          amountPaise: 50_000,
        },
      ],
    });
    expect(outOfWindowLine['lines.0.expenseDate']).toMatch(/within the travel dates/i);

    const missingFields = validateExpenseClaim({
      employeeId: '',
      method: 'actual',
      fromDate: '2026-11-10',
      toDate: '2026-11-10',
      purpose: '   ',
      origin: '',
      destination: '',
      lines: [],
    });
    expect(missingFields.employeeId).toBeDefined();
    expect(missingFields.purpose).toBeDefined();
    expect(missingFields.origin).toBeDefined();
    expect(missingFields.destination).toBeDefined();
    expect(missingFields.lines).toBeDefined();
  });

  it('formats route and approval titles and builds balanced posting lines', () => {
    expect(claimRouteLabel({ origin: 'Mumbai', destination: 'Pune' })).toBe('Mumbai → Pune');
    expect(
      claimApprovalTitle({
        claimNumber: 'CLM-00001',
        employeeName: 'Rajesh Kumar',
        purpose: 'Site inspection at Pune',
        origin: 'Mumbai',
        destination: 'Pune',
      }),
    ).toBe('CLM-00001 — Rajesh Kumar: Site inspection at Pune (Mumbai → Pune)');

    expect(isClaimEditable('draft')).toBe(true);
    expect(isClaimEditable('returned')).toBe(true);
    expect(isClaimEditable('rejected')).toBe(true);
    expect(isClaimEditable('submitted')).toBe(false);
    expect(isClaimEditable('approved')).toBe(false);

    expect(expenseClaimVoucherType('asset')).toBe('payment');
    expect(expenseClaimVoucherType('liability')).toBe('journal');

    const postErrors = validateExpenseClaimPosting(
      {
        lines: [
          {
            id: 'l1',
            lineNo: 1,
            expenseDate: '2026-11-10',
            lineType: 'taxi',
            description: 'Cab',
            amountPaise: 85_000,
            ledgerId: null,
            ledgerName: null,
            receiptAttachmentId: null,
            receiptFileName: null,
            receiptContentType: null,
            receiptSizeBytes: null,
            missingReceipt: true,
          },
        ],
      },
      { paidFromLedgerId: 'led-payable', paidFromNature: 'liability' },
    );
    expect(postErrors.defaultExpenseLedgerId).toBeDefined();

    const lines = expenseClaimPostingLines(
      {
        employeeId: 'emp-1',
        departmentId: null,
        projectId: 'proj-1',
        siteId: 'site-1',
        totalPaise: 405_000,
        lines: [
          { amountPaise: 85_000, ledgerId: 'led-travel' },
          { amountPaise: 320_000, ledgerId: null },
        ],
      },
      {
        paidFromLedgerId: 'led-emp-payable',
        paidFromNature: 'liability',
        defaultExpenseLedgerId: 'led-lodging',
      },
    );
    expect(lines).toEqual([
      {
        ledgerId: 'led-travel',
        debitPaise: 85_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1', site: 'site-1' },
      },
      {
        ledgerId: 'led-lodging',
        debitPaise: 320_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1', site: 'site-1' },
      },
      {
        ledgerId: 'led-emp-payable',
        debitPaise: 0,
        creditPaise: 405_000,
        partyId: 'emp-1',
      },
    ]);
  });

  it('validates employee grades, permitted claim methods, and Ex 4 fixed-rate calculation (120 km × rate + DA)', () => {
    expect(
      validateEmployeeGrade({
        code: 'S1',
        name: 'Site Engineer',
        perKmRatePaise: 1_200,
        dailyAllowancePaise: 80_000,
        allowActual: false,
        allowRate: true,
      }),
    ).toEqual({});

    const noMethodsErr = validateEmployeeGrade({
      code: 'G0',
      name: 'Invalid Grade',
      perKmRatePaise: 1_000,
      dailyAllowancePaise: 50_000,
      allowActual: false,
      allowRate: false,
    });
    expect(noMethodsErr.permittedMethods).toBeDefined();

    const zeroRatesErr = validateEmployeeGrade({
      code: 'G2',
      name: 'Zero Rate Grade',
      perKmRatePaise: 0,
      dailyAllowancePaise: 0,
      allowActual: false,
      allowRate: true,
    });
    expect(zeroRatesErr.permittedMethods).toMatch(/positive/i);

    expect(permittedClaimMethodsForGrade(null)).toEqual({
      allowActual: true,
      allowRate: false,
    });
    expect(permittedClaimMethodsForGrade({ allowActual: false, allowRate: true })).toEqual({
      allowActual: false,
      allowRate: true,
    });

    expect(inclusiveTravelDaysMilli('2026-11-10', '2026-11-10')).toBe(1_000);
    expect(inclusiveTravelDaysMilli('2026-11-10', '2026-11-11')).toBe(2_000);
    expect(parseMilliQuantity('120')).toBe(120_000);
    expect(parseMilliQuantity('12.5')).toBe(12_500);
    expect(formatMilliQuantity(120_000)).toBe('120');
    expect(formatMilliQuantity(12_500)).toBe('12.5');

    // Ex 4 (rate): 120 km × ₹12/km (₹1,440.00) + 1 day × ₹800/day (₹800.00) = ₹2,240.00
    const amounts = fixedRateAllowanceAmounts({
      distanceKmMilli: 120_000,
      daysMilli: 1_000,
      perKmRatePaise: 1_200,
      dailyAllowancePaise: 80_000,
    });
    expect(amounts).toEqual({
      kmAllowancePaise: 144_000,
      dailyAllowanceTotalPaise: 80_000,
      totalPaise: 224_000,
    });

    const generatedLines = buildFixedRateClaimLines({
      expenseDate: '2026-11-10',
      distanceKmMilli: 120_000,
      daysMilli: 1_000,
      perKmRatePaise: 1_200,
      dailyAllowancePaise: 80_000,
      ledgerId: 'led-travel',
    });
    expect(generatedLines).toEqual([
      {
        expenseDate: '2026-11-10',
        lineType: 'km_allowance',
        description: '120 km × ₹12.00/km',
        amountPaise: 144_000,
        ledgerId: 'led-travel',
      },
      {
        expenseDate: '2026-11-10',
        lineType: 'daily_allowance',
        description: '1 day × ₹800.00/day',
        amountPaise: 80_000,
        ledgerId: 'led-travel',
      },
    ]);
    expect(missingReceiptSummaryLabel(0, 'rate')).toBe('Not required (fixed rate)');

    // Grade enforcement: Actual-only grade rejects 'rate'; Rate-only grade rejects 'actual'
    const actualOnlyGrade = {
      code: 'A1',
      name: 'Office Staff',
      allowActual: true,
      allowRate: false,
      perKmRatePaise: 0,
      dailyAllowancePaise: 0,
    };
    const rateOnlyGrade = {
      code: 'S1',
      name: 'Site Engineer',
      allowActual: false,
      allowRate: true,
      perKmRatePaise: 1_200,
      dailyAllowancePaise: 80_000,
    };

    const rejectedRateOnActualGrade = validateExpenseClaim(
      {
        employeeId: 'emp-a1',
        method: 'rate',
        fromDate: '2026-11-10',
        toDate: '2026-11-10',
        purpose: 'Client visit',
        origin: 'Pune',
        destination: 'Lonavala',
        lines: [],
        distanceKmMilli: 120_000,
        daysMilli: 1_000,
      },
      { grade: actualOnlyGrade, enforceGradeRules: true },
    );
    expect(rejectedRateOnActualGrade.method).toMatch(/not permitted for grade A1/i);

    const rejectedActualOnRateGrade = validateExpenseClaim(
      {
        employeeId: 'emp-s1',
        method: 'actual',
        fromDate: '2026-11-10',
        toDate: '2026-11-10',
        purpose: 'Site inspection',
        origin: 'Pune',
        destination: 'Satara',
        lines: [
          {
            expenseDate: '2026-11-10',
            lineType: 'taxi',
            description: 'Cab',
            amountPaise: 50_000,
          },
        ],
      },
      { grade: rateOnlyGrade, enforceGradeRules: true },
    );
    expect(rejectedActualOnRateGrade.method).toMatch(/not permitted for grade S1/i);

    const validFixedRateClaim = validateExpenseClaim(
      {
        employeeId: 'emp-s1',
        method: 'rate',
        fromDate: '2026-11-10',
        toDate: '2026-11-10',
        purpose: 'Site inspection',
        origin: 'Pune',
        destination: 'Satara',
        lines: [],
        distanceKmMilli: 120_000,
        daysMilli: 1_000,
      },
      { grade: rateOnlyGrade, enforceGradeRules: true },
    );
    expect(validFixedRateClaim).toEqual({});
  });

  it('tracks all 7 claim statuses, lifecycle steps, action guards, and settlement voucher lines (F4.06)', () => {
    expect(CLAIM_STATUS_LABELS).toEqual({
      draft: 'Draft',
      submitted: 'Submitted',
      returned: 'Returned for correction',
      approved: 'Approved',
      rejected: 'Rejected',
      posted: 'Posted',
      settled: 'Settled',
    });

    // Editable & submittable in draft, returned, or rejected (to allow correction & resubmission).
    for (const status of ['draft', 'returned', 'rejected'] as const) {
      expect(isClaimEditable(status)).toBe(true);
      expect(canSubmitClaim(status)).toBe(true);
      expect(canPostClaim(status)).toBe(false);
      expect(canSettleClaim(status)).toBe(false);
    }
    for (const status of ['submitted', 'settled'] as const) {
      expect(isClaimEditable(status)).toBe(false);
      expect(canSubmitClaim(status)).toBe(false);
      expect(canPostClaim(status)).toBe(false);
      expect(canSettleClaim(status)).toBe(false);
    }
    expect(canPostClaim('approved')).toBe(true);
    expect(canSettleClaim('approved')).toBe(false);
    expect(canPostClaim('posted')).toBe(false);
    expect(canSettleClaim('posted')).toBe(true);

    // Lifecycle progression across returned, rejected, posted, and settled states.
    const returnedLifecycle = claimLifecycleSteps('returned');
    expect(returnedLifecycle.activeStep).toBe(1);
    expect(returnedLifecycle.steps[0]).toMatchObject({ label: 'Draft', completed: true });
    expect(returnedLifecycle.steps[1]).toMatchObject({
      label: 'Returned for correction',
      active: true,
      error: true,
    });

    const rejectedLifecycle = claimLifecycleSteps('rejected');
    expect(rejectedLifecycle.activeStep).toBe(2);
    expect(rejectedLifecycle.steps[2]).toMatchObject({
      label: 'Rejected',
      active: true,
      error: true,
      completed: false,
    });

    const settledLifecycle = claimLifecycleSteps('settled');
    expect(settledLifecycle.activeStep).toBe(5);
    expect(settledLifecycle.steps.every((s) => s.completed && !s.error)).toBe(true);

    // Settlement validation for liability-posted claims vs direct asset-posted claims.
    const missingBankErrors = validateExpenseClaimSettlement(
      { settlementDate: '2026-11-12', mode: 'cheque', reference: '' },
      {
        claimFromDate: '2026-11-10',
        paidFromNature: 'liability',
        settledFromLedgerId: null,
        settledFromNature: null,
      },
    );
    expect(missingBankErrors.reference).toMatch(/cheque/i);
    expect(missingBankErrors.settledFromLedgerId).toMatch(/cash or bank/i);

    const earlyDateErrors = validateExpenseClaimSettlement(
      { settlementDate: '2026-11-08', mode: 'bank_transfer', reference: 'UTR123' },
      {
        claimFromDate: '2026-11-10',
        paidFromNature: 'liability',
        settledFromLedgerId: 'led-bank',
        settledFromNature: 'asset',
      },
    );
    expect(earlyDateErrors.settlementDate).toMatch(/earlier/i);

    const validLiabilitySettlement = validateExpenseClaimSettlement(
      {
        settlementDate: '2026-11-14',
        settledFromLedgerId: 'led-bank',
        mode: 'bank_transfer',
        reference: 'UTR998877',
      },
      {
        claimFromDate: '2026-11-10',
        paidFromNature: 'liability',
        settledFromLedgerId: 'led-bank',
        settledFromNature: 'asset',
      },
    );
    expect(validLiabilitySettlement).toEqual({});

    const validDirectAssetSettlement = validateExpenseClaimSettlement(
      { settlementDate: '2026-11-12' },
      {
        claimFromDate: '2026-11-10',
        paidFromNature: 'asset',
        settledFromLedgerId: null,
        settledFromNature: null,
      },
    );
    expect(validDirectAssetSettlement).toEqual({});

    expect(
      expenseClaimSettlementNarration(
        {
          claimNumber: 'CLM-00001',
          employeeName: 'Rajesh Kumar',
          purpose: 'Site inspection at Pune',
        },
        { mode: 'bank_transfer', reference: 'UTR998877', narration: 'NEFT cleared' },
      ),
    ).toBe(
      'Settlement of CLM-00001 — Rajesh Kumar (Site inspection at Pune) — Bank transfer UTR998877 — NEFT cleared',
    );

    expect(
      expenseClaimSettlementLines({
        employeeId: 'emp-1',
        payableLedgerId: 'led-emp-payable',
        settledFromLedgerId: 'led-bank',
        amountPaise: 460_000,
      }),
    ).toEqual([
      {
        ledgerId: 'led-emp-payable',
        debitPaise: 460_000,
        creditPaise: 0,
        partyId: 'emp-1',
      },
      {
        ledgerId: 'led-bank',
        debitPaise: 0,
        creditPaise: 460_000,
        partyId: null,
      },
    ]);
  });

  it('builds balanced journal lines and remaining payable for Ex 3 advance settlements (F4.08)', () => {
    const sampleLine = (amountPaise: number, ledgerId: string | null) => ({
      id: 'l1',
      lineNo: 1,
      expenseDate: '2026-11-12',
      lineType: 'taxi' as const,
      description: 'Travel expenses',
      amountPaise,
      ledgerId,
      ledgerName: null,
      receiptAttachmentId: 'att-1',
      receiptFileName: 'receipt.pdf',
      receiptContentType: 'application/pdf',
      receiptSizeBytes: 100,
      missingReceipt: false,
    });

    // Ex 3a: ₹5,000 advance with ₹4,200 expenses -> ₹4,200 applied, ₹800 to return, ₹0 payable
    const ex3a = computeAdvanceSettlement(500_000, 420_000);
    expect(
      validateClaimAdvanceSettlement({ lines: [sampleLine(420_000, 'led-travel')] }, ex3a, {
        advanceId: 'adv-1',
      }),
    ).toEqual({});

    expect(
      claimAdvanceSettlementPostingLines(
        {
          employeeId: 'emp-1',
          departmentId: null,
          projectId: 'proj-1',
          siteId: null,
          lines: [{ amountPaise: 420_000, ledgerId: 'led-travel' }],
        },
        {
          advanceLedgerId: 'led-emp-adv',
          departmentId: null,
          projectId: 'proj-1',
          siteId: null,
        },
        ex3a,
        {},
      ),
    ).toEqual([
      {
        ledgerId: 'led-travel',
        debitPaise: 420_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1' },
      },
      {
        ledgerId: 'led-emp-adv',
        debitPaise: 0,
        creditPaise: 420_000,
        dimensions: { project: 'proj-1' },
        partyId: 'emp-1',
      },
    ]);

    expect(
      claimAdvanceSettlementNarration(
        {
          claimNumber: 'CLM-00001',
          employeeName: 'Suresh Menon',
          purpose: 'Pune site visit',
          origin: 'Mumbai',
          destination: 'Pune',
          narration: '',
        },
        'ADV-00001',
        ex3a,
      ),
    ).toBe(
      'CLM-00001 — Suresh Menon: Pune site visit (Mumbai → Pune) — settled against ADV-00001 (₹4,200.00 applied, ₹800.00 to return)',
    );

    // Ex 3b: ₹5,000 advance with ₹5,700 expenses -> ₹5,000 applied, ₹0 to return, ₹700 payable
    const ex3b = computeAdvanceSettlement(500_000, 570_000);
    const missingPayableErr = validateClaimAdvanceSettlement(
      { lines: [sampleLine(570_000, 'led-travel')] },
      ex3b,
      { advanceId: 'adv-2' },
    );
    expect(missingPayableErr.payableLedgerId).toMatch(/liability/i);

    expect(
      validateClaimAdvanceSettlement({ lines: [sampleLine(570_000, 'led-travel')] }, ex3b, {
        advanceId: 'adv-2',
        payableLedgerId: 'led-emp-payable',
        payableNature: 'liability',
      }),
    ).toEqual({});

    expect(
      claimAdvanceSettlementPostingLines(
        {
          employeeId: 'emp-2',
          departmentId: null,
          projectId: 'proj-1',
          siteId: null,
          lines: [{ amountPaise: 570_000, ledgerId: 'led-travel' }],
        },
        {
          advanceLedgerId: 'led-emp-adv',
          departmentId: null,
          projectId: 'proj-1',
          siteId: null,
        },
        ex3b,
        { payableLedgerId: 'led-emp-payable' },
      ),
    ).toEqual([
      {
        ledgerId: 'led-travel',
        debitPaise: 570_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1' },
      },
      {
        ledgerId: 'led-emp-adv',
        debitPaise: 0,
        creditPaise: 500_000,
        dimensions: { project: 'proj-1' },
        partyId: 'emp-2',
      },
      {
        ledgerId: 'led-emp-payable',
        debitPaise: 0,
        creditPaise: 70_000,
        partyId: 'emp-2',
      },
    ]);

    expect(
      claimSettlementPayablePaise({
        totalPaise: 570_000,
        advanceSettlement: { appliedPaise: 500_000 },
      }),
    ).toBe(70_000);
    expect(claimSettlementPayablePaise({ totalPaise: 570_000 })).toBe(570_000);
  });
});
