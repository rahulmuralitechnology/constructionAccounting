import { describe, expect, it } from 'vitest';
import {
  billNetPayable,
  billPostingLines,
  billTotals,
  NO_DEDUCTIONS,
  retentionBalance,
  retentionReleaseLines,
  totalDeductions,
  validateBill,
  validateBillPosting,
  validateDeductions,
  validatePayableRetentionRelease,
  type BillDeductions,
  type BillInput,
} from './bill';
import { billOutstanding } from './debit-note';

const lines = [
  {
    description: 'Brickwork',
    ledgerId: 'subcontract',
    quantityMilli: 1_000,
    ratePaise: 10_000_000,
    taxRate: 0,
  },
];
const deductions: BillDeductions = {
  advanceRecoveryPaise: 1_000_000,
  retentionPaise: 500_000,
  recoveryPaise: 200_000,
  otherDeductionPaise: 100_000,
  otherDeductionNote: 'Penalty for delay',
};
const base: BillInput = {
  partyId: 'p1',
  supplierInvoiceNumber: 'SC/1',
  invoiceDate: '2026-11-01',
  dueDate: '2026-11-30',
  narration: '',
  lines,
  tdsSection: null,
  tdsRateBp: 0,
  deductions,
};

describe('subcontractor deductions', () => {
  it('computes gross, each deduction and net payable', () => {
    const totals = billTotals(lines, 0, deductions);
    expect(totals.totalPaise).toBe(10_000_000);
    expect(totalDeductions(deductions)).toBe(1_800_000);
    expect(totals.deductionsPaise).toBe(1_800_000);
    expect(billNetPayable(totals)).toBe(8_200_000);
    expect(billNetPayable(billTotals(lines, 200, deductions))).toBe(8_000_000);
    expect(totalDeductions(null)).toBe(0);
  });

  it('validates deductions', () => {
    expect(validateBill(base)).toEqual({});
    expect(validateBill({ ...base, deductions: NO_DEDUCTIONS })).toEqual({});
    expect(
      validateDeductions({ ...deductions, retentionPaise: -1 }, { totalPaise: 100, tdsPaise: 0 }),
    ).toEqual({ 'deductions.retentionPaise': 'Enter an amount of zero or more.' });
    expect(
      validateDeductions({ ...deductions, otherDeductionNote: ' ' }, billTotals(lines)),
    ).toEqual({ 'deductions.otherDeductionNote': 'Describe the other deduction.' });
    expect(
      validateBill({ ...base, deductions: { ...deductions, retentionPaise: 9_000_000 } }),
    ).toEqual({ deductions: 'Deductions and TDS cannot exceed the gross bill amount.' });
  });

  it('credits each deduction ledger and only the net to the contractor', () => {
    const bill = {
      partyId: 'p1',
      lines: [{ ...lines[0]!, lineNo: 1, ledgerName: 'Sub', amountPaise: 10_000_000, taxPaise: 0 }],
      ...billTotals(lines, 0, deductions),
      deductions,
    };
    const accounts = {
      payableLedgerId: 'creditors',
      taxLedgerId: null,
      tdsLedgerId: null,
      advanceLedgerId: 'advances',
      retentionLedgerId: 'retention',
      recoveryLedgerId: 'recoveries',
      otherDeductionLedgerId: 'other',
    };
    expect(validateBillPosting(bill, { ...accounts, retentionLedgerId: null })).toEqual({
      retentionLedgerId: 'Choose the retention payable ledger.',
    });
    expect(validateBillPosting(bill, accounts)).toEqual({});
    const posted = billPostingLines(bill, accounts).map((line) => [
      line.ledgerId,
      line.debitPaise,
      line.creditPaise,
    ]);
    expect(posted).toEqual([
      ['subcontract', 10_000_000, 0],
      ['advances', 0, 1_000_000],
      ['retention', 0, 500_000],
      ['recoveries', 0, 200_000],
      ['other', 0, 100_000],
      ['creditors', 0, 8_200_000],
    ]);
  });

  it('tracks retention release and adds it back to the outstanding', () => {
    expect(retentionBalance({ deductions, retentionReleasedPaise: 200_000 })).toBe(300_000);
    expect(
      validatePayableRetentionRelease(
        { releaseDate: '2026-12-01', amountPaise: 400_000, notes: '' },
        { invoiceDate: '2026-11-01', balancePaise: 300_000 },
      ),
    ).toEqual({ amountPaise: 'The amount cannot exceed the retention still held.' });
    expect(
      validatePayableRetentionRelease(
        { releaseDate: '2026-10-01', amountPaise: 100, notes: '' },
        { invoiceDate: '2026-11-01', balancePaise: 300_000 },
      ),
    ).toEqual({ releaseDate: 'The release date cannot be before the bill date.' });
    expect(
      retentionReleaseLines('p1', 300_000, { retentionLedgerId: 'r', payableLedgerId: 'c' }).map(
        (line) => [line.ledgerId, line.debitPaise, line.creditPaise],
      ),
    ).toEqual([
      ['r', 300_000, 0],
      ['c', 0, 300_000],
    ]);
    expect(
      billOutstanding({
        totalPaise: 10_000_000,
        tdsPaise: 0,
        deductionsPaise: 1_800_000,
        retentionReleasedPaise: 500_000,
        paidPaise: 8_200_000,
        debitNotePaise: 0,
      }),
    ).toBe(500_000);
  });
});
