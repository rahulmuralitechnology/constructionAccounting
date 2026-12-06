import { describe, expect, it } from 'vitest';
import {
  invoiceReceiptState,
  receiptAllocatedTotal,
  receiptPostingLines,
  receiptUnallocated,
  validateReceipt,
  validateReceiptAllocation,
  type ReceiptInput,
} from './receipt';

const open = [
  { invoiceId: 'i1', outstandingPaise: 20_000_000, receivableLedgerId: 'debtors' },
  { invoiceId: 'i2', outstandingPaise: 5_000_000, receivableLedgerId: 'debtors' },
  { invoiceId: 'i3', outstandingPaise: 2_000_000, receivableLedgerId: 'retention-ar' },
];

const input = (overrides: Partial<ReceiptInput> = {}): ReceiptInput => ({
  partyId: 'c1',
  receiptDate: '2026-10-20',
  mode: 'bank_transfer',
  reference: 'UTR98765',
  receivedIntoLedgerId: 'bank',
  receivableLedgerId: 'debtors',
  narration: '',
  amountPaise: 7_500_000,
  allocations: [{ invoiceId: 'i1', amountPaise: 7_500_000 }],
  ...overrides,
});

describe('validateReceipt', () => {
  it('accepts a part-receipt allocated to an open invoice (Ex 14)', () => {
    expect(validateReceipt(input({ receivableLedgerId: null }), open)).toEqual({});
  });

  it('accepts an unallocated or partially allocated receipt when a receivable ledger is chosen', () => {
    expect(validateReceipt(input({ amountPaise: 10_000_000, allocations: [] }), open)).toEqual({});
    expect(
      validateReceipt(
        input({
          amountPaise: 10_000_000,
          allocations: [{ invoiceId: 'i1', amountPaise: 6_000_000 }],
        }),
        open,
      ),
    ).toEqual({});
  });

  it('needs a receivable ledger when part of the receipt is unallocated', () => {
    expect(
      validateReceipt(
        input({ amountPaise: 10_000_000, allocations: [], receivableLedgerId: null }),
        open,
      ),
    ).toEqual({
      receivableLedgerId: 'Choose the customer receivable ledger.',
    });
  });

  it('needs a cheque number for cheques and a ledger to receive into', () => {
    expect(
      validateReceipt(input({ mode: 'cheque', reference: '  ', receivedIntoLedgerId: '' }), open),
    ).toEqual({
      reference: 'Enter the cheque number.',
      receivedIntoLedgerId: 'Choose the cash or bank ledger.',
    });
  });

  it('validates optional cheque date and bank reference on receipts', () => {
    expect(
      validateReceipt(
        input({
          mode: 'cheque',
          reference: 'CHQ-R-1',
          chequeDate: '2026-10-21',
          bankReference: 'DEP-1',
        }),
        open,
      ),
    ).toEqual({});

    expect(
      validateReceipt(
        input({
          mode: 'cheque',
          reference: 'CHQ-R-1',
          chequeDate: '2026-02-30' as never,
          bankReference: 'B'.repeat(101),
        }),
        open,
      ),
    ).toEqual({
      chequeDate: 'Enter a valid cheque date.',
      bankReference: 'Use at most 100 characters.',
    });
  });

  it('refuses allocating more than the invoice balance or more than the receipt amount', () => {
    expect(
      validateReceipt(
        input({
          amountPaise: 30_000_000,
          allocations: [
            { invoiceId: 'i2', amountPaise: 5_000_001 },
            { invoiceId: 'unknown', amountPaise: 100 },
            { invoiceId: 'i1', amountPaise: 0 },
          ],
        }),
        open,
      ),
    ).toEqual({
      'allocations.0.amountPaise': 'More than the ₹50,000.00 outstanding on this invoice.',
      'allocations.1.amountPaise': 'Choose an unpaid posted invoice for this customer.',
    });

    expect(
      validateReceipt(
        input({
          amountPaise: 4_000_000,
          allocations: [{ invoiceId: 'i2', amountPaise: 5_000_000 }],
        }),
        open,
      ),
    ).toEqual({
      allocations: 'More than the ₹40,000.00 received on this receipt.',
    });
  });
});

describe('validateReceiptAllocation', () => {
  it('validates later allocations against the unallocated balance and open invoices', () => {
    expect(
      validateReceiptAllocation([{ invoiceId: 'i1', amountPaise: 5_000_000 }], 5_000_000, open),
    ).toEqual({});

    expect(validateReceiptAllocation([], 5_000_000, open)).toEqual({
      allocations: 'Enter the amount to allocate against at least one invoice.',
    });

    expect(
      validateReceiptAllocation([{ invoiceId: 'i1', amountPaise: 6_000_000 }], 5_000_000, open),
    ).toEqual({
      allocations: 'More than the ₹50,000.00 unallocated on this receipt.',
    });
  });
});

describe('receiptPostingLines', () => {
  it('debits the bank ledger and credits receivable ledgers against the customer without double-counting', () => {
    const allocations = [
      { invoiceId: 'i1', amountPaise: 7_500_000 },
      { invoiceId: 'i3', amountPaise: 2_000_000 },
    ];
    expect(receiptAllocatedTotal(allocations)).toBe(9_500_000);
    expect(receiptUnallocated(12_000_000, 9_500_000)).toBe(2_500_000);
    expect(receiptPostingLines(input({ amountPaise: 12_000_000, allocations }), open)).toEqual([
      { ledgerId: 'bank', debitPaise: 12_000_000, creditPaise: 0, dimensions: {}, partyId: null },
      {
        ledgerId: 'debtors',
        debitPaise: 0,
        creditPaise: 10_000_000,
        dimensions: {},
        partyId: 'c1',
      },
      {
        ledgerId: 'retention-ar',
        debitPaise: 0,
        creditPaise: 2_000_000,
        dimensions: {},
        partyId: 'c1',
      },
    ]);
  });

  it('tags both lines with the project when the money is for a project', () => {
    const lines = receiptPostingLines(
      input({
        amountPaise: 500_000,
        allocations: [],
        projectId: 'p1',
        receivableLedgerId: 'debtors',
      }),
      open,
    );
    expect(lines.map((line) => line.dimensions)).toEqual([{ project: 'p1' }, { project: 'p1' }]);
  });
});

describe('invoiceReceiptState', () => {
  it('reads unpaid, part received and received', () => {
    expect(invoiceReceiptState(20_000_000, 0)).toBe('unpaid');
    expect(invoiceReceiptState(20_000_000, 7_500_000)).toBe('part_paid');
    expect(invoiceReceiptState(20_000_000, 20_000_000)).toBe('paid');
  });
});
