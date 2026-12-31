import { describe, expect, it } from 'vitest';
import {
  billPaymentState,
  paymentAdvanceAdjustmentPostingLines,
  paymentAdvanceRemaining,
  paymentBillableAmountPaise,
  paymentGrandTotal,
  paymentPostingLines,
  paymentTotal,
  validatePayment,
  validatePaymentAdvanceAdjustment,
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
  it('[FR-004] [evidence:unit_test] accepts a part-payment within the outstanding amount', () => {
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
      allocations:
        'Enter the amount paid against at least one bill or an additional advance amount.',
    });
  });

  it('accepts bills plus an additional advance payment, or a pure advance payment', () => {
    expect(
      validatePayment(
        input({
          allocations: [
            { billId: 'b1', amountPaise: 200_000 },
            { billId: 'b2', amountPaise: 200_000 },
          ],
          advancePaise: 400_000,
          advanceLedgerId: 'advances',
        }),
        open,
      ),
    ).toEqual({});

    expect(
      validatePayment(
        input({
          allocations: [],
          advancePaise: 400_000,
          advanceLedgerId: 'advances',
        }),
        open,
      ),
    ).toEqual({});
  });

  it('rejects negative, invalid, or same-ledger additional advance amounts', () => {
    expect(validatePayment(input({ advancePaise: -100 }), open).advancePaise).toBeDefined();
    expect(validatePayment(input({ advancePaise: Number.NaN }), open).advancePaise).toBeDefined();
    expect(
      validatePayment(input({ advancePaise: 100_000, advanceLedgerId: 'bank' }), open)
        .advanceLedgerId,
    ).toBe('Choose an advance ledger separate from the cash or bank ledger.');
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

  it('posts bills + additional advance with a separate advance asset debit line', () => {
    const allocations = [
      { billId: 'b1', amountPaise: 200_000 },
      { billId: 'b2', amountPaise: 200_000 },
      { billId: 'b3', amountPaise: 200_000 },
    ];
    expect(paymentGrandTotal(allocations, 400_000)).toBe(1_000_000);
    expect(
      paymentPostingLines(
        input({ allocations, advancePaise: 400_000, advanceLedgerId: 'advances' }),
        open,
      ),
    ).toEqual([
      {
        ledgerId: 'creditors',
        debitPaise: 400_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      {
        ledgerId: 'retention',
        debitPaise: 200_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      {
        ledgerId: 'advances',
        debitPaise: 400_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      { ledgerId: 'bank', debitPaise: 0, creditPaise: 1_000_000, dimensions: {}, partyId: null },
    ]);
  });

  it('posts pure advance payments without bill allocations', () => {
    expect(
      paymentPostingLines(
        input({ allocations: [], advancePaise: 400_000, advanceLedgerId: 'advances' }),
        open,
      ),
    ).toEqual([
      {
        ledgerId: 'advances',
        debitPaise: 400_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      { ledgerId: 'bank', debitPaise: 0, creditPaise: 400_000, dimensions: {}, partyId: null },
    ]);
  });
});

describe('advance adjustment', () => {
  it('computes remaining advance and validates adjustments against open bills', () => {
    expect(paymentAdvanceRemaining(400_000, 150_000)).toBe(250_000);
    expect(paymentAdvanceRemaining(400_000, 500_000)).toBe(0);

    expect(
      validatePaymentAdvanceAdjustment(
        {
          adjustmentDate: '2026-10-25',
          allocations: [{ billId: 'b2', amountPaise: 250_000 }],
        },
        400_000,
        open,
      ),
    ).toEqual({});

    expect(
      validatePaymentAdvanceAdjustment(
        {
          adjustmentDate: 'bad' as never,
          allocations: [],
        },
        400_000,
        open,
      ),
    ).toEqual({
      adjustmentDate: 'Enter the adjustment date.',
      allocations: 'Enter the amount to adjust against at least one bill.',
    });

    expect(
      validatePaymentAdvanceAdjustment(
        {
          adjustmentDate: '2026-10-25',
          allocations: [{ billId: 'b2', amountPaise: 450_000 }],
        },
        400_000,
        open,
      ),
    ).toEqual({
      allocations: 'More than the ₹4,000.00 advance remaining on this payment.',
    });

    expect(
      validatePaymentAdvanceAdjustment(
        {
          adjustmentDate: '2026-10-25',
          allocations: [{ billId: 'b3', amountPaise: 1_500_000 }],
        },
        2_000_000,
        open,
      ),
    ).toEqual({
      'allocations.0.amountPaise': 'More than the ₹10,000.00 outstanding on this bill.',
    });
  });

  it('builds balanced journal lines debiting payables and crediting advance asset with partyId', () => {
    expect(
      paymentAdvanceAdjustmentPostingLines(
        {
          partyId: 'p1',
          advanceLedgerId: 'advances',
          allocations: [
            { billId: 'b2', amountPaise: 250_000 },
            { billId: 'b3', amountPaise: 150_000 },
          ],
        },
        open,
      ),
    ).toEqual([
      {
        ledgerId: 'creditors',
        debitPaise: 250_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      {
        ledgerId: 'retention',
        debitPaise: 150_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'p1',
      },
      {
        ledgerId: 'advances',
        debitPaise: 0,
        creditPaise: 400_000,
        dimensions: {},
        partyId: 'p1',
      },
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

describe('project & billable tagging', () => {
  it('requires a project when isBillable is true', () => {
    expect(
      validatePayment(
        input({ allocations: [], advancePaise: 500_000, projectId: null, isBillable: true }),
        open,
      ),
    ).toEqual({
      projectId: 'Select a project to mark this payment as billable.',
    });

    expect(
      validatePayment(
        input({ allocations: [], advancePaise: 500_000, projectId: 'proj-1', isBillable: true }),
        open,
      ),
    ).toEqual({});
  });

  it('computes billable amount preferring advance portion to avoid double billing', () => {
    expect(paymentBillableAmountPaise({ amountPaise: 1_000_000, advancePaise: 400_000 })).toBe(
      400_000,
    );
    expect(paymentBillableAmountPaise({ amountPaise: 600_000, advancePaise: 0 })).toBe(600_000);
    expect(paymentBillableAmountPaise({ amountPaise: 0, advancePaise: 0 })).toBe(0);
  });
});
