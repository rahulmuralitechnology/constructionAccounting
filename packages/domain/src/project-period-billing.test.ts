import { describe, expect, it } from 'vitest';
import { formatQuantityCompact } from './bill';
import type { Invoice, InvoicePeriodBillingSummary } from './invoice';
import { invoiceToDocumentPdf } from './report-export';
import {
  buildProjectPeriodInvoiceInput,
  buildStoredPeriodChronologicalRows,
  calculateProjectPeriodBilling,
  closingBalanceKind,
  closingBalanceLabel,
  computePeriodReceiptAvailabilityPaise,
  computePeriodStatementColumnTotals,
  computePriorPeriodOpeningBalancePaise,
  formatCpProfitLabel,
  formatPeriodStatementShareText,
  validateProjectPeriodBilling,
  type ProjectPeriodCandidateItem,
  type ProjectPeriodClientPaymentCandidate,
} from './project-period-billing';

const item = (
  overrides: Partial<ProjectPeriodCandidateItem> & {
    sourceId: string;
    entryDate: string;
    baseAmountPaise: number;
  },
): ProjectPeriodCandidateItem => ({
  id: `${overrides.sourceType ?? 'work_entry'}:${overrides.sourceId}`,
  sourceType: overrides.sourceType ?? 'work_entry',
  sourceId: overrides.sourceId,
  entryDate: overrides.entryDate as ProjectPeriodCandidateItem['entryDate'],
  carriedForward: overrides.carriedForward ?? false,
  documentNumber: overrides.documentNumber ?? `DOC-${overrides.sourceId}`,
  categoryLabel: overrides.categoryLabel ?? 'Work',
  description: overrides.description ?? `Item ${overrides.sourceId}`,
  payeeOrSite: overrides.payeeOrSite ?? 'Site A',
  quantityLabel: overrides.quantityLabel ?? '1 unit',
  baseAmountPaise: overrides.baseAmountPaise,
  siteId: overrides.siteId ?? null,
  siteName: overrides.siteName ?? null,
  statusLabel: overrides.statusLabel ?? 'Approved',
});

const payment = (
  overrides: Partial<ProjectPeriodClientPaymentCandidate> & {
    receiptId: string;
    receiptDate: string;
    availablePaise: number;
  },
): ProjectPeriodClientPaymentCandidate => ({
  receiptId: overrides.receiptId,
  receiptDate: overrides.receiptDate as ProjectPeriodClientPaymentCandidate['receiptDate'],
  voucherNumber: overrides.voucherNumber ?? `RCP-${overrides.receiptId}`,
  mode: overrides.mode ?? 'bank_transfer',
  reference: overrides.reference ?? 'UTR123',
  amountPaise: overrides.amountPaise ?? overrides.availablePaise,
  allocatedPaise: overrides.allocatedPaise ?? 0,
  reservedPaise: overrides.reservedPaise ?? 0,
  availablePaise: overrides.availablePaise,
  projectId: overrides.projectId ?? 'proj-1',
  inPeriod: overrides.inPeriod ?? true,
});

describe('project-period-billing', () => {
  it('handles interim payment scenario: 10k before 15th + 1L payment on 15th + 1L after 15th => 1.1L bill & 10k payable', () => {
    const candidates = [
      item({
        sourceId: 'w1',
        entryDate: '2026-11-10',
        description: 'Foundation work (10th)',
        baseAmountPaise: 1_000_000, // ₹10,000
      }),
      item({
        sourceId: 'w2',
        sourceType: 'material_issue',
        entryDate: '2026-11-25',
        description: 'Cement & Steel (25th)',
        baseAmountPaise: 10_000_000, // ₹1,00,000
      }),
    ];
    const payments = [
      payment({
        receiptId: 'r1',
        receiptDate: '2026-11-15',
        availablePaise: 10_000_000, // ₹1,00,000
      }),
    ];

    const calc = calculateProjectPeriodBilling(candidates, payments, {
      periodFrom: '2026-11-01',
      periodTo: '2026-11-30',
      profitMode: 'total',
      totalProfitRateBp: 0,
      taxRate: 0,
      items: [
        { sourceType: 'work_entry', sourceId: 'w1', action: 'bill' },
        { sourceType: 'material_issue', sourceId: 'w2', action: 'bill' },
      ],
      payments: [{ receiptId: 'r1', appliedPaise: 10_000_000 }],
    });

    expect(calc.amountBilledPreTaxPaise).toBe(11_000_000); // ₹1,10,000
    expect(calc.grossBillTotalPaise).toBe(11_000_000);
    expect(calc.clientPaymentsPaise).toBe(10_000_000); // ₹1,00,000
    expect(calc.netBalancePaise).toBe(1_000_000); // ₹10,000 payable
    expect(calc.chronologicalRows.map((r) => [r.date, r.kind, r.runningBalancePaise])).toEqual([
      ['2026-11-01', 'opening', 0],
      ['2026-11-10', 'work', 1_000_000],
      ['2026-11-15', 'payment', -9_000_000],
      ['2026-11-25', 'work', 1_000_000],
    ]);
    expect(calc.chronologicalRows[2]!.label).toContain('Received amount');
  });

  it('shows negative net balance (-10k client credit) when interim payment exceeds billed work', () => {
    const candidates = [
      item({
        sourceId: 'w1',
        entryDate: '2026-11-10',
        baseAmountPaise: 1_000_000, // ₹10,000
      }),
      item({
        sourceId: 'w2',
        entryDate: '2026-11-20',
        baseAmountPaise: 8_000_000, // ₹80,000
      }),
    ];
    const payments = [
      payment({
        receiptId: 'r1',
        receiptDate: '2026-11-15',
        availablePaise: 10_000_000, // ₹1,00,000
      }),
    ];

    const calc = calculateProjectPeriodBilling(candidates, payments, {
      periodFrom: '2026-11-01',
      periodTo: '2026-11-30',
      profitMode: 'total',
      totalProfitRateBp: 0,
      taxRate: 0,
      items: [
        { sourceType: 'work_entry', sourceId: 'w1', action: 'bill' },
        { sourceType: 'work_entry', sourceId: 'w2', action: 'bill' },
      ],
      payments: [{ receiptId: 'r1', appliedPaise: 10_000_000 }],
    });

    expect(calc.grossBillTotalPaise).toBe(9_000_000); // ₹90,000
    expect(calc.clientPaymentsPaise).toBe(10_000_000); // ₹1,00,000
    expect(calc.netBalancePaise).toBe(-1_000_000); // -₹10,000 credit
  });

  it('applies per-entry profit % and separates billed vs deferred (moved to next period) amounts', () => {
    const candidates = [
      item({
        sourceId: 'w1',
        entryDate: '2026-11-05',
        baseAmountPaise: 1_000_000, // ₹10,000
      }),
      item({
        sourceId: 'm1',
        sourceType: 'material_issue',
        entryDate: '2026-11-12',
        baseAmountPaise: 2_000_000, // ₹20,000
      }),
      item({
        sourceId: 'e1',
        sourceType: 'equipment_hire',
        entryDate: '2026-11-28',
        baseAmountPaise: 1_500_000, // ₹15,000 (deferred)
      }),
    ];

    const { invoiceInput, calculation } = buildProjectPeriodInvoiceInput(
      candidates,
      [],
      {
        periodFrom: '2026-11-01',
        periodTo: '2026-11-30',
        profitMode: 'per_entry',
        totalProfitRateBp: 0,
        incomeLedgerId: 'ledger-inc',
        invoiceDate: '2026-11-30',
        dueDate: '2026-12-15',
        taxRate: 18,
        items: [
          { sourceType: 'work_entry', sourceId: 'w1', action: 'bill', profitRateBp: 1000 }, // 10% => +100,000 = 1,100,000
          { sourceType: 'material_issue', sourceId: 'm1', action: 'bill', profitRateBp: 1250 }, // 12.5% => +250,000 = 2,250,000
          {
            sourceType: 'equipment_hire',
            sourceId: 'e1',
            action: 'defer',
            deferralNote: 'Move to Dec',
          },
        ],
      },
      { clientId: 'client-1', projectId: 'proj-1' },
      false,
    );

    expect(calculation.baseBilledPaise).toBe(3_000_000);
    expect(calculation.totalProfitPaise).toBe(350_000);
    expect(calculation.amountBilledPreTaxPaise).toBe(3_350_000);
    expect(calculation.taxPaise).toBe(603_000);
    expect(calculation.grossBillTotalPaise).toBe(3_953_000);
    expect(calculation.amountNotBilledPaise).toBe(1_500_000);
    expect(calculation.deferredItems).toHaveLength(1);
    expect(calculation.deferredItems[0]!.deferralNote).toBe('Move to Dec');
    expect(invoiceInput.lines).toHaveLength(2);
    expect(invoiceInput.lines[0]!.ratePaise).toBe(1_100_000);
    expect(invoiceInput.lines[1]!.ratePaise).toBe(2_250_000);
    expect(invoiceInput.lines[0]!.description).toContain('10% profit');
  });

  it('applies overall total profit % as a dedicated profit line before GST', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-11-05', baseAmountPaise: 5_000_000 }),
      item({
        sourceId: 'm1',
        sourceType: 'material_issue',
        entryDate: '2026-11-10',
        baseAmountPaise: 5_000_000,
      }),
    ];

    const { invoiceInput, calculation } = buildProjectPeriodInvoiceInput(
      candidates,
      [],
      {
        periodFrom: '2026-11-01',
        periodTo: '2026-11-30',
        profitMode: 'total',
        totalProfitRateBp: 1500, // 15%
        incomeLedgerId: 'ledger-inc',
        invoiceDate: '2026-11-30',
        dueDate: '2026-12-15',
        taxRate: 18,
        items: [
          { sourceType: 'work_entry', sourceId: 'w1', action: 'bill', profitRateBp: 5000 }, // ignored in total mode
          { sourceType: 'material_issue', sourceId: 'm1', action: 'bill' },
        ],
      },
      { clientId: 'client-1', projectId: 'proj-1' },
    );

    expect(calculation.baseBilledPaise).toBe(10_000_000);
    expect(calculation.totalProfitPaise).toBe(1_500_000);
    expect(calculation.amountBilledPreTaxPaise).toBe(11_500_000);
    expect(invoiceInput.lines).toHaveLength(3);
    expect(invoiceInput.lines[2]!.description).toBe("Profit (15% of this month's bill)");
    expect(invoiceInput.lines[2]!.ratePaise).toBe(1_500_000);
  });

  it('validates missing billed items, invalid dates, and payment over-application', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-11-05', baseAmountPaise: 100_000 }),
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-11-10', availablePaise: 50_000 }),
    ];

    const res = validateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-11-20',
        periodTo: '2026-11-01',
        profitMode: 'total',
        totalProfitRateBp: 0,
        incomeLedgerId: 'ledger-inc',
        invoiceDate: '2026-11-30',
        dueDate: '2026-12-15',
        taxRate: 0,
        items: [{ sourceType: 'work_entry', sourceId: 'w1', action: 'defer' }],
        payments: [{ receiptId: 'r1', appliedPaise: 60_000 }],
      },
      { clientId: 'client-1', projectId: 'proj-1' },
    );

    expect(res.invoiceInput).toBeNull();
    expect(res.fieldErrors.periodTo).toBeTruthy();
    expect(res.fieldErrors.items).toBeTruthy();
    expect(res.fieldErrors.payments).toBeTruthy();
  });

  it('reconstructs stored chronological rows from a loaded period invoice', () => {
    const rows = buildStoredPeriodChronologicalRows(
      {
        periodFrom: '2026-11-01',
        periodTo: '2026-11-30',
        profitMode: 'total',
        totalProfitType: 'percent',
        totalProfitRateBp: 1000,
        effectiveProfitRateBp: 1000,
        baseBilledPaise: 11_000_000,
        profitPaise: 1_100_000,
        amountBilledPreTaxPaise: 12_100_000,
        amountBilledTotalPaise: 12_100_000,
        amountNotBilledPaise: 500_000,
        advanceAdjustedPaise: 10_000_000,
        openingBalancePaise: 0,
        totalAmountWithOpeningPaise: 12_100_000,
        thisPeriodNetPaise: 2_100_000,
        closingBalancePaise: 2_100_000,
        netBalancePaise: 2_100_000,
        billedItems: [
          {
            id: 'i1',
            sequenceNo: 1,
            status: 'billed',
            sourceType: 'work_entry',
            sourceId: 'w1',
            entryDate: '2026-11-10',
            carriedForward: false,
            documentNumber: 'WRK-1',
            categoryLabel: 'Work',
            description: 'Work before 15th',
            baseAmountPaise: 1_000_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 1_000_000,
            deferralNote: '',
          },
          {
            id: 'i2',
            sequenceNo: 2,
            status: 'billed',
            sourceType: 'work_entry',
            sourceId: 'w2',
            entryDate: '2026-11-25',
            carriedForward: false,
            documentNumber: 'WRK-2',
            categoryLabel: 'Work',
            description: 'Work after 15th',
            baseAmountPaise: 10_000_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 10_000_000,
            deferralNote: '',
          },
        ],
        deferredItems: [],
        payments: [
          {
            id: 'p1',
            receiptId: 'r1',
            receiptDate: '2026-11-15',
            voucherNumber: 'RV-001',
            mode: 'bank_transfer',
            reference: 'NEFT',
            appliedPaise: 10_000_000,
            allocatedAtPosting: true,
          },
        ],
      },
      { taxPaise: 0 },
    );

    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.runningBalancePaise)).toEqual([
      0, 1_000_000, -9_000_000, 1_000_000, 2_100_000,
    ]);
  });

  it('includes period billing summary lines in invoiceToDocumentPdf', () => {
    const pdf = invoiceToDocumentPdf(
      {
        id: 'inv-1',
        invoiceNumber: 'INV-00099',
        partyId: 'party-1',
        partyName: 'CUST-1 · Demo Client',
        invoiceDate: '2026-11-30',
        dueDate: '2026-12-15',
        projectId: 'proj-1',
        projectName: 'PRJ-1 · Demo Project',
        siteId: null,
        siteName: null,
        placeOfSupply: '27',
        interState: false,
        narration: '',
        status: 'draft',
        billingMode: 'project_period',
        billingMarkupType: 'percent',
        billingMarkupRateBp: 1000,
        markupPaise: 1_000_000,
        subtotalPaise: 11_000_000,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        taxPaise: 0,
        totalPaise: 11_000_000,
        retentionRateBp: 0,
        retentionPaise: 0,
        retentionReleaseDate: null,
        retentionReleasedPaise: 0,
        retentionLedgerId: null,
        retentionLedgerName: null,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Work done',
            ledgerId: 'l1',
            ledgerName: 'Contract Billing',
            quantityMilli: 1000,
            ratePaise: 11_000_000,
            taxRate: 0,
            amountPaise: 11_000_000,
            taxPaise: 0,
          },
        ],
        periodBilling: {
          periodFrom: '2026-11-01',
          periodTo: '2026-11-30',
          profitMode: 'total',
          totalProfitType: 'percent',
          totalProfitRateBp: 1000,
          effectiveProfitRateBp: 1000,
          baseBilledPaise: 10_000_000,
          profitPaise: 1_000_000,
          amountBilledPreTaxPaise: 11_000_000,
          amountBilledTotalPaise: 11_000_000,
          amountNotBilledPaise: 2_500_000,
          advanceAdjustedPaise: 10_000_000,
          openingBalancePaise: -2_000_000,
          totalAmountWithOpeningPaise: 9_000_000,
          thisPeriodNetPaise: 1_000_000,
          closingBalancePaise: -1_000_000,
          netBalancePaise: -1_000_000,
          billedItems: [],
          deferredItems: [],
          payments: [],
        },
        createdAt: '2026-11-30T00:00:00Z',
        voucher: null,
        receipts: [],
        creditNotes: [],
        retentionReleases: [],
        nettings: [],
      },
      { code: 'CO1', legalName: 'Demo Construction Ltd' },
    );

    expect(pdf.contentType).toBe('application/pdf');
    expect(pdf.bytes.length).toBeGreaterThan(500);
    let pdfText = '';
    for (let i = 0; i < pdf.bytes.length; i += 1) {
      pdfText += String.fromCharCode(pdf.bytes[i]!);
    }
    expect(pdfText).toContain('Total this month bill');
    expect(pdfText).toContain("Profit \\(10% of this month's bill\\)");
    expect(pdfText).toContain('Opening balance \\(prev closing\\)');
    expect(pdfText).toContain('Total amount \\(Bill + Profit +/- Opening\\)');
    expect(pdfText).toContain('Less: Received amount');
    expect(pdfText).toContain('Closing balance / Next month opening \\(Advance credit\\)');
    expect(pdfText).toContain('Amount not billed \\(moved to next month\\)');
  });

  it('calculates profit % only on this month bill alone, never on positive opening balance', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-10', baseAmountPaise: 10_000_000 }), // ₹1,00,000
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-20', availablePaise: 10_000_000 }), // ₹1,00,000
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitRateBp: 1000, // 10%
        taxRate: 0,
        items: [{ sourceType: 'work_entry', sourceId: 'w1', action: 'bill' }],
        payments: [{ receiptId: 'r1', appliedPaise: 10_000_000 }],
      },
      false,
      2_100_000, // +₹21,000 opening balance from last month
    );

    expect(calc.openingBalancePaise).toBe(2_100_000);
    // 10% of ₹1,00,000 alone = ₹10,000 (NOT 10% of ₹1,21,000)
    expect(calc.totalProfitPaise).toBe(1_000_000);
    expect(calc.effectiveProfitRateBp).toBe(1000);
    expect(calc.grossBillTotalPaise).toBe(11_000_000);
    // Closing = +21,000 + 1,10,000 - 1,00,000 = +31,000
    expect(calc.closingBalancePaise).toBe(3_100_000);
    expect(closingBalanceKind(calc.closingBalancePaise)).toBe('positive');
    expect(closingBalanceLabel(calc.closingBalancePaise)).toBe('Payable');
    expect(calc.chronologicalRows[0]!.kind).toBe('opening');
    expect(calc.chronologicalRows[0]!.runningBalancePaise).toBe(2_100_000);
    expect(calc.chronologicalRows.at(-1)!.runningBalancePaise).toBe(3_100_000);
  });

  it('supports negative closing balance and per-entry profit % unaffected by negative opening balance', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-08', baseAmountPaise: 10_000_000 }), // ₹1,00,000
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-15', availablePaise: 10_000_000 }), // ₹1,00,000
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'per_entry',
        taxRate: 0,
        items: [{ sourceType: 'work_entry', sourceId: 'w1', action: 'bill', profitRateBp: 1000 }],
        payments: [{ receiptId: 'r1', appliedPaise: 10_000_000 }],
      },
      false,
      -2_900_000, // -₹29,000 credit from last month
    );

    expect(calc.totalProfitPaise).toBe(1_000_000); // 10% of ₹1,00,000 alone
    expect(calc.effectiveProfitRateBp).toBe(1000);
    expect(calc.grossBillTotalPaise).toBe(11_000_000);
    // Closing = -29,000 + 1,10,000 - 1,00,000 = -19,000
    expect(calc.closingBalancePaise).toBe(-1_900_000);
    expect(closingBalanceKind(calc.closingBalancePaise)).toBe('negative');
    expect(closingBalanceLabel(calc.closingBalancePaise)).toBe('Advance credit');
    expect(calc.chronologicalRows[0]!.runningBalancePaise).toBe(-2_900_000);
    expect(calc.chronologicalRows.at(-1)!.runningBalancePaise).toBe(-1_900_000);
  });

  it('produces zero closing balance when opening + period bill equals payments', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-10', baseAmountPaise: 10_000_000 }),
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-20', availablePaise: 12_000_000 }),
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitRateBp: 1000, // +10% => ₹1,10,000
        taxRate: 0,
        items: [{ sourceType: 'work_entry', sourceId: 'w1', action: 'bill' }],
        payments: [{ receiptId: 'r1', appliedPaise: 12_000_000 }], // ₹1,20,000
      },
      false,
      1_000_000, // +₹10,000 opening
    );

    expect(calc.closingBalancePaise).toBe(0);
    expect(closingBalanceKind(calc.closingBalancePaise)).toBe('zero');
    expect(closingBalanceLabel(calc.closingBalancePaise)).toBe('Settled');
  });

  it('matches exact chronological example with +1L opening balance, interleaved 2L receipt, 10% profit on month bill alone', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-02', baseAmountPaise: 1_000_000 }), // 10k
      item({ sourceId: 'w2', entryDate: '2026-12-05', baseAmountPaise: 1_200_000 }), // 12k
      item({ sourceId: 'w3', entryDate: '2026-12-10', baseAmountPaise: 1_100_000 }), // 11k
      item({ sourceId: 'w4', entryDate: '2026-12-12', baseAmountPaise: 2_000_000 }), // 20k
      item({ sourceId: 'w5', entryDate: '2026-12-20', baseAmountPaise: 1_100_000 }), // 11k
      item({ sourceId: 'w6', entryDate: '2026-12-25', baseAmountPaise: 2_000_000 }), // 20k
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-15', availablePaise: 20_000_000 }), // 2L
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitType: 'percent',
        totalProfitRateBp: 1000, // 10%
        taxRate: 0,
        items: candidates.map((c) => ({
          sourceType: 'work_entry',
          sourceId: c.sourceId,
          action: 'bill' as const,
        })),
        payments: [{ receiptId: 'r1', appliedPaise: 20_000_000 }],
      },
      false,
      10_000_000, // +₹1,00,000 opening balance
    );

    expect(calc.baseBilledPaise).toBe(8_400_000); // ₹84,000
    expect(calc.totalProfitPaise).toBe(840_000); // ₹8,400 (10% of ₹84,000 alone)
    expect(calc.grossBillTotalPaise).toBe(9_240_000); // ₹92,400
    expect(calc.totalAmountWithOpeningPaise).toBe(19_240_000); // 84k + 8.4k + 1L = ₹1,92,400
    expect(calc.clientPaymentsPaise).toBe(20_000_000); // ₹2,00,000
    expect(calc.closingBalancePaise).toBe(-760_000); // -₹7,600 (Advance credit)
    expect(closingBalanceLabel(calc.closingBalancePaise)).toBe('Advance credit');

    expect(calc.chronologicalRows.map((r) => [r.kind, r.runningBalancePaise])).toEqual([
      ['opening', 10_000_000],
      ['work', 11_000_000],
      ['work', 12_200_000],
      ['work', 13_300_000],
      ['work', 15_300_000],
      ['payment', -4_700_000],
      ['work', -3_600_000],
      ['work', -1_600_000],
      ['profit', -760_000],
    ]);
  });

  it('handles -1L opening balance without affecting 10% profit on this month bill alone', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-02', baseAmountPaise: 1_000_000 }),
      item({ sourceId: 'w2', entryDate: '2026-12-05', baseAmountPaise: 1_200_000 }),
      item({ sourceId: 'w3', entryDate: '2026-12-10', baseAmountPaise: 1_100_000 }),
      item({ sourceId: 'w4', entryDate: '2026-12-12', baseAmountPaise: 2_000_000 }),
      item({ sourceId: 'w5', entryDate: '2026-12-20', baseAmountPaise: 1_100_000 }),
      item({ sourceId: 'w6', entryDate: '2026-12-25', baseAmountPaise: 2_000_000 }),
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-15', availablePaise: 20_000_000 }),
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitType: 'percent',
        totalProfitRateBp: 1000,
        taxRate: 0,
        items: candidates.map((c) => ({
          sourceType: 'work_entry',
          sourceId: c.sourceId,
          action: 'bill' as const,
        })),
        payments: [{ receiptId: 'r1', appliedPaise: 20_000_000 }],
      },
      false,
      -10_000_000, // -₹1,00,000 opening balance
    );

    expect(calc.totalProfitPaise).toBe(840_000); // still ₹8,400 (10% of ₹84,000 alone)
    expect(calc.totalAmountWithOpeningPaise).toBe(-760_000); // 84k + 8.4k - 1L = -₹7,600
    expect(calc.closingBalancePaise).toBe(-20_760_000); // -7.6k - 2L = -₹2,07,600
  });

  it('supports round-off / fixed profit amount and rejects negative fixed profit', () => {
    const candidates = [
      item({ sourceId: 'w1', entryDate: '2026-12-02', baseAmountPaise: 1_000_000 }),
      item({ sourceId: 'w2', entryDate: '2026-12-05', baseAmountPaise: 1_200_000 }),
      item({ sourceId: 'w3', entryDate: '2026-12-10', baseAmountPaise: 1_100_000 }),
      item({ sourceId: 'w4', entryDate: '2026-12-12', baseAmountPaise: 2_000_000 }),
      item({ sourceId: 'w5', entryDate: '2026-12-20', baseAmountPaise: 1_100_000 }),
      item({ sourceId: 'w6', entryDate: '2026-12-25', baseAmountPaise: 2_000_000 }),
    ];
    const payments = [
      payment({ receiptId: 'r1', receiptDate: '2026-12-15', availablePaise: 20_000_000 }),
    ];

    const calc = calculateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitType: 'fixed',
        totalProfitAmountPaise: 800_000, // ₹8,000 round-off profit
        taxRate: 0,
        items: candidates.map((c) => ({
          sourceType: 'work_entry',
          sourceId: c.sourceId,
          action: 'bill' as const,
        })),
        payments: [{ receiptId: 'r1', appliedPaise: 20_000_000 }],
      },
      false,
      10_000_000, // +₹1,00,000 opening
    );

    expect(calc.totalProfitType).toBe('fixed');
    expect(calc.totalProfitPaise).toBe(800_000);
    expect(calc.effectiveProfitRateBp).toBe(952); // 9.52%
    expect(calc.grossBillTotalPaise).toBe(9_200_000);
    expect(calc.totalAmountWithOpeningPaise).toBe(19_200_000);
    expect(calc.closingBalancePaise).toBe(-800_000); // -₹8,000
    expect(calc.chronologicalRows.at(-1)!.label).toContain('Round-off');

    const invalidRes = validateProjectPeriodBilling(
      candidates,
      payments,
      {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitType: 'fixed',
        totalProfitAmountPaise: -100,
        incomeLedgerId: 'ledger-inc',
        invoiceDate: '2026-12-31',
        dueDate: '2027-01-15',
        taxRate: 0,
        items: [{ sourceType: 'work_entry', sourceId: 'w1', action: 'bill' }],
      },
      { clientId: 'client-1', projectId: 'proj-1' },
    );
    expect(invalidRes.invoiceInput).toBeNull();
    expect(invalidRes.fieldErrors.totalProfitAmountPaise).toBeTruthy();
  });

  it('never double-subtracts carried-forward advance allocations when computing next period opening balance', () => {
    // Month 1 billed ₹3,00,000, receipt r1 ₹5,00,000 => Month 2 opening is -₹2,00,000.
    // Month 2 billed ₹1,50,000 and auto-allocated ₹1,50,000 from r1 in receipt_allocations.
    // Month 3 opening must be (3L + 1.5L) - 5L = -₹50,000, NOT -₹2,00,000.
    const openingM3 = computePriorPeriodOpeningBalancePaise({
      billedTotalPaise: 30_000_000 + 15_000_000,
      periodPaymentsByReceipt: new Map([['r1', 50_000_000]]),
      allocationsByReceipt: new Map([['r1', 30_000_000 + 15_000_000]]),
      creditNotesTotalPaise: 0,
      nettingsTotalPaise: 0,
    });
    expect(openingM3).toBe(-5_000_000);

    // Credit notes and posted party nettings also reduce opening balance.
    const openingAfterCn = computePriorPeriodOpeningBalancePaise({
      billedTotalPaise: 45_000_000,
      periodPaymentsByReceipt: new Map([['r1', 50_000_000]]),
      allocationsByReceipt: new Map([['r1', 45_000_000]]),
      creditNotesTotalPaise: 1_000_000,
      nettingsTotalPaise: 500_000,
    });
    expect(openingAfterCn).toBe(-6_500_000);
  });

  it('keeps partially applied receipt availability accurate despite carried-forward allocations', () => {
    // ₹10,00,000 receipt: ₹5,00,000 reserved/applied in Month 1 (to settle ₹3,00,000 bill, leaving -₹2,00,000 credit),
    // then Month 2 bills ₹2,00,000 and auto-allocates the remaining ₹2,00,000 of the Month 1 reservation.
    // Total periodAllocatedPaise is ₹3,00,000 + ₹2,00,000 = ₹5,00,000, matching periodReservedPaise = ₹5,00,000.
    // Unapplied balance available for future selection must stay ₹5,00,000 (not ₹3,00,000 from double-counting Month 2's allocation).
    const availability = computePeriodReceiptAvailabilityPaise({
      receiptAmountPaise: 100_000_000,
      nonPeriodAllocatedPaise: 0,
      periodAllocatedPaise: 30_000_000 + 20_000_000,
      periodReservedPaise: 50_000_000,
    });
    expect(availability.allocatedPaise).toBe(0);
    expect(availability.reservedPaise).toBe(50_000_000);
    expect(availability.availablePaise).toBe(50_000_000);

    // When non-period allocations also exist (e.g. ₹1,00,000 on a standard invoice), both reduce available.
    const mixed = computePeriodReceiptAvailabilityPaise({
      receiptAmountPaise: 100_000_000,
      nonPeriodAllocatedPaise: 10_000_000,
      periodAllocatedPaise: 50_000_000,
      periodReservedPaise: 50_000_000,
    });
    expect(mixed.allocatedPaise).toBe(10_000_000);
    expect(mixed.reservedPaise).toBe(50_000_000);
    expect(mixed.availablePaise).toBe(40_000_000);
  });

  it('formats compact quantities, assigns Sl. No., appends credit notes, and computes Debit/Credit column totals', () => {
    expect(formatQuantityCompact(7_000)).toBe('7');
    expect(formatQuantityCompact(4_900)).toBe('4.9');
    expect(formatQuantityCompact(330_400)).toBe('330.4');
    expect(formatQuantityCompact(12_345)).toBe('12.345');

    expect(formatCpProfitLabel('total', 'percent', 1000, 1_000_000)).toBe(
      'C/P (10% of ₹10,000.00)',
    );
    expect(formatCpProfitLabel('total', 'fixed', 0, 1_000_000)).toBe(
      'C/P (Round-off of ₹10,000.00)',
    );
    expect(formatCpProfitLabel('none', 'percent', 0, 1_000_000)).toBe('C/P (None)');

    const pbFixture: InvoicePeriodBillingSummary = {
      periodFrom: '2026-12-01',
      periodTo: '2026-12-31',
      periodBillNo: 27,
      profitMode: 'total',
      totalProfitType: 'percent',
      totalProfitRateBp: 1000,
      effectiveProfitRateBp: 1000,
      baseBilledPaise: 1_500_000,
      profitPaise: 150_000,
      amountBilledPreTaxPaise: 1_650_000,
      amountBilledTotalPaise: 1_650_000,
      amountNotBilledPaise: 250_000,
      advanceAdjustedPaise: 500_000,
      openingBalancePaise: 300_000,
      totalAmountWithOpeningPaise: 1_950_000,
      thisPeriodNetPaise: 1_150_000,
      closingBalancePaise: 1_450_000,
      netBalancePaise: 1_450_000,
      cumulativeBilledPaise: 10_000_000,
      cumulativeReceivedPaise: 8_650_000,
      cumulativeNetBalancePaise: 1_350_000,
      billedItems: [
        {
          id: 'pi-1',
          sequenceNo: 1,
          status: 'billed',
          sourceType: 'work_entry',
          sourceId: 'w-1',
          entryDate: '2026-12-05',
          carriedForward: false,
          documentNumber: 'WE-1',
          categoryLabel: 'Work entry',
          description: 'Excavator hire',
          quantityLabel: '4.9 HRS',
          baseAmountPaise: 1_000_000,
          profitRateBp: 0,
          profitPaise: 0,
          billedAmountPaise: 1_000_000,
          deferralNote: '',
        },
        {
          id: 'pi-2',
          sequenceNo: 2,
          status: 'billed',
          sourceType: 'material_issue',
          sourceId: 'mi-1',
          entryDate: '2026-12-10',
          carriedForward: false,
          documentNumber: 'MI-1',
          categoryLabel: 'Material issue',
          description: 'Cement bags',
          quantityLabel: '10 BAG',
          baseAmountPaise: 500_000,
          profitRateBp: 0,
          profitPaise: 0,
          billedAmountPaise: 500_000,
          deferralNote: '',
        },
      ],
      deferredItems: [
        {
          id: 'pi-3',
          sequenceNo: 3,
          status: 'deferred',
          sourceType: 'expense',
          sourceId: 'e-1',
          entryDate: '2026-12-28',
          carriedForward: false,
          documentNumber: 'EXP-1',
          categoryLabel: 'Expense',
          description: 'Site cleaning',
          quantityLabel: '1 NOS',
          baseAmountPaise: 250_000,
          profitRateBp: 0,
          profitPaise: 0,
          billedAmountPaise: 0,
          deferralNote: 'Moved to Jan',
        },
      ],
      payments: [
        {
          id: 'pay-1',
          receiptId: 'rc-1',
          receiptDate: '2026-12-08',
          voucherNumber: 'RV-1',
          mode: 'bank_transfer',
          reference: 'UTR-1',
          appliedPaise: 500_000,
          allocatedAtPosting: true,
        },
      ],
      unbilledAttendance: [
        {
          id: 'att-1',
          workDate: '2026-12-20',
          activity: 'Plastering work',
          contractorName: 'Ramesh',
          workers: 4,
          hoursCenti: 800,
          quantityLabel: '4 NOS',
          notes: 'East wall',
        },
      ],
    };

    const storedRows = buildStoredPeriodChronologicalRows(pbFixture, { taxPaise: 0 }, [
      {
        id: 'cn-1',
        creditNoteNumber: 'CN-1',
        noteDate: '2026-12-25',
        reason: 'Material return',
        totalPaise: 100_000,
      },
    ]);

    const itemized = storedRows.filter((r) => r.slNo !== null);
    expect(itemized.map((r) => r.slNo)).toEqual([1, 2, 3, 4, 5]);
    expect(storedRows[0]!.kind).toBe('opening');
    expect(itemized[0]!.slNo).toBe(1);
    expect(itemized[1]!.quantityLabel).toBe('4.9 HRS');
    expect(itemized[3]!.quantityLabel).toBe('10 BAG');
    expect(itemized[4]!.kind).toBe('credit_note');
    expect(itemized[4]!.creditPaise).toBe(100_000);
    // Closing running balance = 300k + 1000k - 500k + 500k - 100k + 150k = 1,350,000 paise
    expect(storedRows.at(-1)!.runningBalancePaise).toBe(1_350_000);

    const totals = computePeriodStatementColumnTotals(pbFixture, { taxPaise: 0 }, [
      {
        id: 'cn-1',
        creditNoteNumber: 'CN-1',
        noteDate: '2026-12-25',
        reason: 'Material return',
        totalPaise: 100_000,
      },
    ]);
    expect(totals.totalDebitPaise).toBe(1_950_000);
    expect(totals.totalCreditPaise).toBe(600_000);
    expect(totals.creditNotesPaise).toBe(100_000);
    expect(totals.closingBalancePaise).toBe(1_350_000);

    const invoiceFixture: Invoice = {
      id: 'inv-27',
      invoiceNumber: 'INV-27',
      partyId: 'cl-1',
      partyName: 'Dr. Janeesh',
      customerGstin: '',
      placeOfSupply: '32',
      interState: false,
      invoiceDate: '2026-12-31',
      dueDate: '2027-01-15',
      projectId: 'proj-1',
      projectName: 'Pokkiparamba Residential Building',
      projectLocation: 'Pokkiparamba',
      status: 'posted',
      billingMode: 'project_period',
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
      markupPaise: 150_000,
      billingPeriodFrom: '2026-12-01',
      billingPeriodTo: '2026-12-31',
      amountNotBilledPaise: 250_000,
      advanceAdjustedPaise: 500_000,
      openingBalancePaise: 300_000,
      closingBalancePaise: 1_450_000,
      subtotalPaise: 1_650_000,
      taxPaise: 0,
      totalPaise: 1_650_000,
      retentionRateBp: 0,
      retentionPaise: 0,
      retentionReleaseDate: null,
      retentionReleasedPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      receivedPaise: 500_000,
      creditNotePaise: 100_000,
      nettedPaise: 0,
      companyGstin: '',
      siteId: null,
      siteName: null,
      narration: 'Verify site measurements.',
      retentionLedgerId: null,
      retentionLedgerName: null,
      lines: [],
      periodBilling: pbFixture,
      createdAt: '2026-12-31T00:00:00Z',
      updatedAt: '2026-12-31T00:00:00Z',
      voucher: null,
      receipts: [],
      creditNotes: [
        {
          id: 'cn-1',
          invoiceId: 'inv-27',
          creditNoteNumber: 'CN-1',
          noteDate: '2026-12-25',
          reason: 'Material return',
          returnLedgerId: 'l-1',
          returnLedgerName: 'Sales Returns',
          amountPaise: 100_000,
          taxRate: 0,
          taxPaise: 0,
          totalPaise: 100_000,
          voucher: { id: 'v-1', number: 'CN-V1' },
          createdAt: '2026-12-25T00:00:00Z',
        },
      ],
      retentionReleases: [],
      nettings: [],
    };

    const shareText = formatPeriodStatementShareText(invoiceFixture, {
      legalName: 'SK Constructions',
    });

    expect(shareText).toContain('BILL NO. 27');
    expect(shareText).toContain('Pokkiparamba');
    expect(shareText).toContain('SK Constructions');
    expect(shareText).toContain('Not Billed / Moved to Next Month');
    expect(shareText).toContain('Unbilled Site Work Logged');
    expect(shareText).toContain('Payments Received:');
    expect(shareText).toContain('Verify site measurements.');

    const conciseText = formatPeriodStatementShareText(
      { ...invoiceFixture, narration: '', creditNotes: [] },
      { legalName: 'SK Constructions' },
      { includeDeferred: false, includePayments: false, includeUnbilledAttendance: false },
    );
    expect(conciseText).not.toContain('Not Billed / Moved to Next Month');
    expect(conciseText).not.toContain('Payments Received:');
    expect(conciseText).not.toContain('Unbilled Site Work Logged');
  });
});
