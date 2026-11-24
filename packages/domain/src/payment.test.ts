import { describe, expect, it } from 'vitest';
import {
  billPaymentState,
  paymentPostingLines,
  paymentTotal,
  validatePayment,
  type PaymentInput,
} from './payment';

const open = [
  { billId: 'b1', outstandingPaise: 9_000_000, payableLedgerId: 'creditors' },
  { billId: 'b2', outstandingPaise: 3_000_000, payableLedgerId: 'creditors' },
  { billId: 'b3', outstandingPaise: 1_000_000, payableLedgerId: 'retention' },
];

const input = (overrides: Partial<PaymentInput> = {}): PaymentInput => ({
  partyId: 'p1',
  paymentDate: '2026-10-20',
  mode: 'bank_transfer',
  reference: 'UTR123',
  paidFromLedgerId: 'bank',
  narration: '',
  allocations: [{ billId: 'b1', amountPaise: 4_000_000 }],
  ...overrides,
});

describe('validatePayment', () => {
  it('accepts a part-payment within the outstanding amount', () => {
    expect(validatePayment(input(), open)).toEqual({});
  });

  it('needs a cheque number for cheques and a ledger to pay from', () => {
    expect(
      validatePayment(input({ mode: 'cheque', reference: '   ', paidFromLedgerId: '' }), open),
    ).toEqual({
      reference: 'Enter the cheque number.',
      paidFromLedgerId: 'Choose the cash or bank ledger.',
    });
  });

  it('validates optional cheque date and bank reference length', () => {
    expect(
      validatePayment(
        input({
          mode: 'cheque',
          reference: 'CHQ-101',
          chequeDate: '2026-10-20',
          bankReference: 'UTR-101',
        }),
        open,
      ),
    ).toEqual({});

    expect(
      validatePayment(
        input({
          mode: 'cheque',
          reference: 'CHQ-101',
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

  it('refuses paying more than is outstanding, or an unknown bill', () => {
    expect(
      validatePayment(
        input({
          allocations: [
            { billId: 'b2', amountPaise: 3_000_001 },
            { billId: 'other', amountPaise: 100 },
            { billId: 'b1', amountPaise: 0 },
          ],
        }),
        open,
      ),
    ).toEqual({
      'allocations.0.amountPaise': 'More than the ₹30,000.00 outstanding on this bill.',
      'allocations.1.amountPaise': 'Choose an unpaid posted bill from this supplier.',
    });
  });

  it('needs at least one amount', () => {
    expect(
      validatePayment(input({ allocations: [{ billId: 'b1', amountPaise: 0 }] }), open),
    ).toEqual({
      allocations: 'Enter the amount paid against at least one bill.',
    });
  });
});

describe('paymentPostingLines', () => {
  it('debits each payable ledger against the supplier and credits the bank with the total', () => {
    const allocations = [
      { billId: 'b1', amountPaise: 5_000_000 },
      { billId: 'b2', amountPaise: 3_000_000 },
      { billId: 'b3', amountPaise: 1_000_000 },
    ];
    expect(paymentTotal(allocations)).toBe(9_000_000);
    expect(paymentPostingLines(input({ allocations }), open)).toEqual([
      {
        ledgerId: 'creditors',
        debitPaise: 8_000_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      {
        ledgerId: 'retention',
        debitPaise: 1_000_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      { ledgerId: 'bank', debitPaise: 0, creditPaise: 9_000_000, dimensions: {}, partyId: null },
    ]);
  });
});

describe('billPaymentState', () => {
  it('reads unpaid, part paid and paid', () => {
    expect(billPaymentState(9_000_000, 0)).toBe('unpaid');
    expect(billPaymentState(9_000_000, 4_000_000)).toBe('part_paid');
    expect(billPaymentState(9_000_000, 9_000_000)).toBe('paid');
  });
});
