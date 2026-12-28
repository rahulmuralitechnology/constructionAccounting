import { describe, expect, it } from 'vitest';
import {
  billNetPayable,
  billPostingLines,
  billTotals,
  formatTdsRate,
  parseTdsRate,
  dueDateFor,
  formatQuantity,
  parseQuantity,
  validateBill,
  validateBillPosting,
  type BillInput,
} from './bill';

const cement = { quantityMilli: 100_000, ratePaise: 38_000, taxRate: 28 };
const steel = { quantityMilli: 2_500, ratePaise: 6_200_000, taxRate: 18 };

describe('billTotals', () => {
  it('[FR-004] [evidence:unit_test] adds line amounts and GST', () => {
    expect(billTotals([cement, steel])).toEqual({
      subtotalPaise: 19_300_000,
      taxPaise: 3_854_000,
      totalPaise: 23_154_000,
      tdsPaise: 0,
      deductionsPaise: 0,
    });
  });
});

describe('quantities', () => {
  it('parses and formats up to three decimals', () => {
    expect(parseQuantity('2.5')).toBe(2_500);
    expect(parseQuantity('1,200')).toBe(1_200_000);
    expect(parseQuantity('1.2345')).toBeNaN();
    expect(formatQuantity(2_500)).toBe('2.5');
    expect(formatQuantity(100_000)).toBe('100');
  });
});

describe('dueDateFor', () => {
  it('adds the payment terms, crossing months', () => {
    expect(dueDateFor('2026-10-15', 30)).toBe('2026-11-14');
    expect(dueDateFor('2026-10-15', null)).toBe('2026-10-15');
  });
});

describe('validateBill', () => {
  const valid: BillInput = {
    partyId: 'p',
    supplierInvoiceNumber: 'INV-778',
    invoiceDate: '2026-10-15',
    dueDate: '2026-11-14',
    narration: '',
    lines: [{ description: 'Cement', ledgerId: 'l', ...cement }],
    tdsSection: null,
    tdsRateBp: 0,
  };

  it('accepts a complete bill', () => {
    expect(validateBill(valid)).toEqual({});
  });

  it('flags missing fields and a due date before the invoice', () => {
    expect(
      validateBill({
        ...valid,
        supplierInvoiceNumber: '',
        dueDate: '2026-10-01',
        lines: [{ ...valid.lines[0]!, description: '', quantityMilli: 0, taxRate: 7 }],
      }),
    ).toMatchObject({
      supplierInvoiceNumber: "Enter the supplier's invoice number.",
      dueDate: 'The due date cannot be before the invoice date.',
      'lines.0.description': 'Describe the item.',
      'lines.0.quantity': 'Enter a quantity above zero.',
      'lines.0.taxRate': 'Choose the GST rate.',
    });
  });

  it('allows omitted dueDate, omitted ledgerId, taxRateBp=0 with null taxCodeId, and billable line with project only', () => {
    expect(
      validateBill({
        partyId: 'p',
        supplierInvoiceNumber: 'INV-779',
        invoiceDate: '2026-10-15',
        dueDate: '',
        narration: '',
        lines: [
          {
            description: 'M-Sand',
            ledgerId: '',
            quantityMilli: 1_000,
            ratePaise: 550_000,
            taxCodeId: null,
            taxRateBp: 0,
            taxRate: 0,
            projectId: 'proj-1',
            costCategory: 'material',
            billableStatus: 'billable',
            clientId: null,
          },
        ],
        tdsSection: null,
        tdsRateBp: 0,
      }),
    ).toEqual({});
  });

  it('requires projectId when billableStatus is billable', () => {
    expect(
      validateBill({
        ...valid,
        dueDate: undefined,
        lines: [
          {
            description: 'M-Sand',
            quantityMilli: 1_000,
            ratePaise: 550_000,
            taxRate: 0,
            billableStatus: 'billable',
            projectId: null,
            clientId: null,
          },
        ],
      }),
    ).toEqual({
      'lines.0.projectId': 'Select a project for a billable expense.',
    });
  });
});

describe('billPostingLines', () => {
  const line = (ledgerId: string, amountPaise: number, taxPaise: number) => ({
    lineNo: 1,
    description: 'x',
    ledgerId,
    ledgerName: ledgerId,
    quantityMilli: 1000,
    ratePaise: amountPaise,
    taxRate: 18,
    amountPaise,
    taxPaise,
    projectId: ledgerId === 'cement' ? 'p1' : null,
    siteId: null,
  });

  it('debits each line and GST, and credits the supplier payable', () => {
    const bill = {
      partyId: 'supplier',
      lines: [line('cement', 10_000, 1_800), line('steel', 20_000, 3_600)],
      taxPaise: 5_400,
      totalPaise: 35_400,
      tdsPaise: 0,
    };
    expect(
      billPostingLines(bill, {
        payableLedgerId: 'payables',
        taxLedgerId: 'gst',
        tdsLedgerId: null,
      }),
    ).toEqual([
      {
        ledgerId: 'cement',
        debitPaise: 10_000,
        creditPaise: 0,
        dimensions: { project: 'p1' },
        partyId: null,
      },
      { ledgerId: 'steel', debitPaise: 20_000, creditPaise: 0, dimensions: {}, partyId: null },
      { ledgerId: 'gst', debitPaise: 5_400, creditPaise: 0, dimensions: {}, partyId: null },
      {
        ledgerId: 'payables',
        debitPaise: 0,
        creditPaise: 35_400,
        dimensions: {},
        partyId: 'supplier',
      },
    ]);
  });

  it('needs a payable ledger, and a GST ledger only when there is tax', () => {
    expect(
      validateBillPosting(
        { taxPaise: 0, tdsPaise: 0 },
        { payableLedgerId: 'p', taxLedgerId: null, tdsLedgerId: null },
      ),
    ).toEqual({});
    expect(
      validateBillPosting(
        { taxPaise: 1, tdsPaise: 0 },
        { payableLedgerId: '', taxLedgerId: null, tdsLedgerId: null },
      ),
    ).toEqual({
      payableLedgerId: 'Choose the supplier payable ledger.',
      taxLedgerId: 'Choose the input GST ledger.',
    });
  });
});

describe('TDS on bills', () => {
  const lines = [
    {
      description: 'RCC work',
      ledgerId: 'l1',
      quantityMilli: 1000,
      ratePaise: 10_000_000,
      taxRate: 18,
    },
  ];
  const base: Omit<BillInput, 'tdsSection' | 'tdsRateBp'> = {
    partyId: 'p1',
    supplierInvoiceNumber: 'PRC/1',
    invoiceDate: '2026-10-01',
    dueDate: '2026-10-31',
    narration: '',
    lines,
  };

  it('withholds TDS on the amount before GST and leaves the net payable', () => {
    const totals = billTotals(lines, 200);
    expect(totals).toEqual({
      subtotalPaise: 10_000_000,
      taxPaise: 1_800_000,
      totalPaise: 11_800_000,
      tdsPaise: 200_000,
      deductionsPaise: 0,
    });
    expect(billNetPayable(totals)).toBe(11_600_000);
    expect(parseTdsRate('0.1')).toBe(10);
    expect(formatTdsRate(200)).toBe('2%');
  });

  it('checks the section and rate', () => {
    expect(validateBill({ ...base, tdsSection: '194C', tdsRateBp: 200 })).toEqual({});
    expect(validateBill({ ...base, tdsSection: '194C', tdsRateBp: 0 })).toEqual({
      tdsRateBp: 'Enter a TDS rate above 0% and up to 30%.',
    });
    expect(validateBill({ ...base, tdsSection: null, tdsRateBp: 200 })).toEqual({
      tdsSection: 'Choose the TDS section for this rate.',
    });
  });

  it('credits TDS payable and the net to the supplier when posted', () => {
    const bill = {
      partyId: 'p1',
      lines: [
        {
          ...lines[0]!,
          lineNo: 1,
          ledgerName: 'RCC',
          amountPaise: 10_000_000,
          taxPaise: 1_800_000,
        },
      ],
      ...billTotals(lines, 200),
    };
    const accounts = { payableLedgerId: 'creditors', taxLedgerId: 'gst', tdsLedgerId: 'tds' };
    expect(validateBillPosting(bill, { ...accounts, tdsLedgerId: null })).toEqual({
      tdsLedgerId: 'Choose the TDS payable ledger.',
    });
    expect(
      billPostingLines(bill, accounts).map(({ ledgerId, debitPaise, creditPaise }) => [
        ledgerId,
        debitPaise,
        creditPaise,
      ]),
    ).toEqual([
      ['l1', 10_000_000, 0],
      ['gst', 1_800_000, 0],
      ['tds', 0, 200_000],
      ['creditors', 0, 11_600_000],
    ]);
  });
});

describe('tax codes on bills', () => {
  it('computes line tax from basis points and allows custom configured rates when taxCodeId is set', () => {
    const customLine = {
      description: 'Special material',
      ledgerId: 'l1',
      quantityMilli: 1_000,
      ratePaise: 100_000,
      taxRate: 13,
      taxCodeId: 'tc-1',
      taxRateBp: 1250,
    };
    expect(
      validateBill({
        partyId: 'p1',
        supplierInvoiceNumber: 'B-1',
        invoiceDate: '2026-10-15',
        dueDate: '2026-11-14',
        narration: '',
        lines: [customLine],
        tdsSection: null,
        tdsRateBp: 0,
      }),
    ).toEqual({});
    expect(billTotals([customLine])).toEqual({
      subtotalPaise: 100_000,
      taxPaise: 12_500,
      totalPaise: 112_500,
      tdsPaise: 0,
      deductionsPaise: 0,
    });
  });
});
