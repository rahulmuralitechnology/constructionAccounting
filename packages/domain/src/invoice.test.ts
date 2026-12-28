import { describe, expect, it } from 'vitest';
import {
  formatRetentionRate,
  invoiceOutstanding,
  invoicePostingLines,
  invoiceRetentionHeld,
  invoiceTotals,
  isInterState,
  isInvoiceableParty,
  nextInvoiceNumber,
  parseRetentionRate,
  splitGst,
  validateInvoice,
  validateInvoicePosting,
  type InvoiceInput,
  type InvoiceLine,
} from './invoice';

const input = (overrides: Partial<InvoiceInput> = {}): InvoiceInput => ({
  partyId: 'customer',
  invoiceDate: '2026-10-01',
  dueDate: '2026-10-31',
  projectId: null,
  siteId: null,
  placeOfSupply: '27',
  narration: '',
  lines: [
    {
      description: 'RCC slab',
      ledgerId: 'income',
      quantityMilli: 120_500,
      ratePaise: 450_000,
      taxRate: 18,
    },
  ],
  ...overrides,
});

describe('invoiceTotals', () => {
  it('[FR-005] [evidence:unit_test] multiplies quantity by rate and adds GST per line', () => {
    expect(
      invoiceTotals([
        { quantityMilli: 120_500, ratePaise: 450_000, taxRate: 18 },
        { quantityMilli: 2_000, ratePaise: 2_500_000, taxRate: 12 },
      ]),
    ).toEqual({
      // 120.5 × ₹4,500 = ₹5,42,250 at 18%; 2 × ₹25,000 = ₹50,000 at 12%.
      subtotalPaise: 59_225_000,
      taxPaise: 9_760_500 + 600_000,
      totalPaise: 69_585_500,
      retentionPaise: 0,
      cgstPaise: 5_180_250,
      sgstPaise: 5_180_250,
      igstPaise: 0,
    });
  });

  it('computes retention holdback on the work value before GST', () => {
    expect(parseRetentionRate('10')).toBe(1000);
    expect(parseRetentionRate('2.5')).toBe(250);
    expect(parseRetentionRate('')).toBe(0);
    expect(formatRetentionRate(1000)).toBe('10%');
    expect(
      invoiceTotals([{ quantityMilli: 1_000, ratePaise: 10_000_000, taxRate: 18 }], false, 1000),
    ).toMatchObject({
      subtotalPaise: 10_000_000,
      taxPaise: 1_800_000,
      totalPaise: 11_800_000,
      retentionPaise: 1_000_000,
    });
  });

  it('charges IGST across states', () => {
    expect(
      invoiceTotals([{ quantityMilli: 1_000, ratePaise: 100_000, taxRate: 18 }], true),
    ).toMatchObject({ taxPaise: 18_000, cgstPaise: 0, sgstPaise: 0, igstPaise: 18_000 });
  });
});

describe('splitGst', () => {
  it('gives the odd paisa to SGST', () => {
    expect(splitGst(101, false)).toEqual({ cgstPaise: 50, sgstPaise: 51, igstPaise: 0 });
  });

  it('treats unknown states as intra-state', () => {
    expect(isInterState('27', '')).toBe(false);
    expect(isInterState('27', '27')).toBe(false);
    expect(isInterState('27', '29')).toBe(true);
  });
});

describe('nextInvoiceNumber', () => {
  it('follows the highest existing number', () => {
    expect(nextInvoiceNumber([])).toBe('INV-00001');
    expect(nextInvoiceNumber(['INV-00002', 'INV-00009', 'OTHER'])).toBe('INV-00010');
  });
});

describe('validateInvoice', () => {
  it('accepts a complete invoice with or without retention', () => {
    expect(validateInvoice(input())).toEqual({});
    expect(
      validateInvoice(input({ retentionRateBp: 1000, retentionReleaseDate: '2026-12-01' })),
    ).toEqual({});
  });

  it('flags missing and invalid fields including retention', () => {
    expect(
      validateInvoice(
        input({
          partyId: '',
          dueDate: '2026-09-01',
          placeOfSupply: '99',
          retentionRateBp: 1000,
          retentionReleaseDate: '2026-09-15',
          lines: [{ description: '', ledgerId: '', quantityMilli: 0, ratePaise: -1, taxRate: 7 }],
        }),
      ),
    ).toEqual({
      partyId: 'Choose the customer.',
      dueDate: 'The due date cannot be before the invoice date.',
      placeOfSupply: 'Choose the state of the place of supply.',
      retentionReleaseDate: 'The retention release date cannot be before the invoice date.',
      'lines.0.description': 'Describe the work or item.',
      'lines.0.ledgerId': 'Choose an income ledger.',
      'lines.0.quantity': 'Enter a quantity above zero.',
      'lines.0.rate': 'Enter a valid rate.',
      'lines.0.taxRate': 'Choose the GST rate.',
    });
    expect(validateInvoice(input({ retentionRateBp: 1000, retentionReleaseDate: null }))).toEqual({
      retentionReleaseDate: 'Enter the retention release date.',
    });
    expect(validateInvoice(input({ lines: [] }))).toEqual({ lines: 'Add at least one line.' });
  });
});

describe('posting', () => {
  const lines: InvoiceLine[] = [
    {
      lineNo: 1,
      description: 'RCC slab',
      ledgerId: 'contract-income',
      ledgerName: 'Contract income',
      quantityMilli: 1_000,
      ratePaise: 1_000_000,
      taxRate: 18,
      amountPaise: 1_000_000,
      taxPaise: 180_000,
    },
  ];

  it('needs a receivable ledger, output GST ledger when taxed, and retention ledger when held', () => {
    expect(
      validateInvoicePosting(
        { taxPaise: 1, retentionPaise: 100_000 },
        { receivableLedgerId: '', taxLedgerId: null, retentionLedgerId: null },
      ),
    ).toEqual({
      receivableLedgerId: 'Choose the customer receivable ledger.',
      taxLedgerId: 'Choose the output GST ledger.',
      retentionLedgerId: 'Choose the retention receivable ledger.',
    });
    expect(
      validateInvoicePosting(
        { taxPaise: 0, retentionPaise: 100_000 },
        { receivableLedgerId: 'r', taxLedgerId: null, retentionLedgerId: 'r' },
      ),
    ).toEqual({
      retentionLedgerId:
        'Choose a retention receivable ledger separate from the customer receivable ledger.',
    });
    expect(
      validateInvoicePosting({ taxPaise: 0 }, { receivableLedgerId: 'r', taxLedgerId: null }),
    ).toEqual({});
  });

  it('debits the receivable against the customer, holds retention separately, and credits income and GST', () => {
    expect(
      invoicePostingLines(
        {
          partyId: 'customer',
          lines,
          taxPaise: 180_000,
          totalPaise: 1_180_000,
          retentionPaise: 100_000,
          projectId: 'tower-a',
          siteId: 'pune',
        },
        {
          receivableLedgerId: 'debtors',
          taxLedgerId: 'output-gst',
          retentionLedgerId: 'retention-asset',
        },
      ),
    ).toEqual([
      {
        ledgerId: 'debtors',
        debitPaise: 1_080_000,
        creditPaise: 0,
        dimensions: { project: 'tower-a', site: 'pune' },
        partyId: 'customer',
      },
      {
        ledgerId: 'retention-asset',
        debitPaise: 100_000,
        creditPaise: 0,
        dimensions: { project: 'tower-a', site: 'pune' },
        partyId: null,
      },
      {
        ledgerId: 'contract-income',
        debitPaise: 0,
        creditPaise: 1_000_000,
        dimensions: { project: 'tower-a', site: 'pune' },
        partyId: null,
      },
      {
        ledgerId: 'output-gst',
        debitPaise: 0,
        creditPaise: 180_000,
        dimensions: {},
        partyId: null,
      },
    ]);
  });

  it('tracks what is collectable after credit notes and held or released retention', () => {
    expect(invoiceOutstanding({ totalPaise: 1_180_000, receivedPaise: 180_000 })).toBe(1_000_000);
    expect(invoiceRetentionHeld({ retentionPaise: 100_000, retentionReleasedPaise: 40_000 })).toBe(
      60_000,
    );
    expect(
      invoiceOutstanding({
        totalPaise: 1_180_000,
        retentionPaise: 100_000,
        retentionReleasedPaise: 0,
        creditNotePaise: 80_000,
        receivedPaise: 500_000,
      }),
    ).toBe(500_000);
    expect(
      invoiceOutstanding({
        totalPaise: 1_180_000,
        retentionPaise: 100_000,
        retentionReleasedPaise: 100_000,
        creditNotePaise: 80_000,
        receivedPaise: 500_000,
      }),
    ).toBe(600_000);
    expect(isInvoiceableParty('customer')).toBe(true);
    expect(isInvoiceableParty('supplier')).toBe(false);
  });

  it('computes invoice totals from taxRateBp when a taxCodeId is assigned', () => {
    const line = {
      description: 'Custom rate work',
      ledgerId: 'income',
      quantityMilli: 1_000,
      ratePaise: 100_000,
      taxRate: 20,
      taxCodeId: 'tc-20',
      taxRateBp: 2000,
    };
    expect(validateInvoice(input({ lines: [line] }))).toEqual({});
    expect(invoiceTotals([line])).toMatchObject({
      subtotalPaise: 100_000,
      taxPaise: 20_000,
      totalPaise: 120_000,
      cgstPaise: 10_000,
      sgstPaise: 10_000,
    });
  });
});
