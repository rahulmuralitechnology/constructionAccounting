import { describe, expect, it } from 'vitest';
import {
  defaultVoucherPrefix,
  formatBalance,
  formatVoucherNumber,
  reversalLines,
  reversalNarration,
  validateReversal,
  validateNumberingRule,
  validateVoucher,
  voucherTotals,
} from './voucher';

describe('voucher numbering', () => {
  it('builds the default prefix from the type and financial year', () => {
    expect(defaultVoucherPrefix('receipt', '2026-04-01', '2027-03-31')).toBe('RV/26-27/');
    expect(defaultVoucherPrefix('journal', '2026-01-01', '2026-12-31')).toBe('JV/2026/');
  });

  it('pads the running number', () => {
    expect(formatVoucherNumber({ prefix: 'PV/26-27/', padding: 4, nextNumber: 7 })).toBe(
      'PV/26-27/0007',
    );
    expect(formatVoucherNumber({ prefix: 'PV-', padding: 2, nextNumber: 7 }, 123)).toBe('PV-123');
  });

  it('rejects unusable rules', () => {
    expect(validateNumberingRule({ prefix: 'RV 26', padding: 0, nextNumber: 0 })).toEqual({
      prefix: 'Use letters, digits and / - _ . only.',
      padding: 'Choose between 1 and 8 digits.',
      nextNumber: 'Enter a whole number from 1.',
    });
  });
});

describe('voucher entry', () => {
  it('tracks the balance of the lines', () => {
    expect(
      voucherTotals([
        { debitPaise: 2_500_000, creditPaise: 0 },
        { debitPaise: 0, creditPaise: 2_000_000 },
      ]),
    ).toEqual({ debit: 2_500_000, credit: 2_000_000, difference: 500_000, balanced: false });
    expect(
      voucherTotals([
        { debitPaise: 100, creditPaise: 0 },
        { debitPaise: 0, creditPaise: 100 },
      ]).balanced,
    ).toBe(true);
  });

  it('requires each line to have a ledger and one side', () => {
    expect(
      validateVoucher({
        type: 'journal',
        voucherDate: '2026-10-26',
        narration: '',
        lines: [
          { ledgerId: '', debitPaise: 100, creditPaise: 100 },
          { ledgerId: 'l2', debitPaise: 0, creditPaise: 0 },
        ],
      }),
    ).toEqual({
      'lines.0.ledgerId': 'Choose a ledger.',
      'lines.0.amount': 'Enter either a debit or a credit.',
      'lines.1.amount': 'Enter either a debit or a credit.',
    });
  });

  it('labels balances as debit or credit', () => {
    const rupees = (paise: number) => `₹${paise / 100}`;
    expect(formatBalance(2_500_050, rupees)).toBe('₹25000.5 Dr');
    expect(formatBalance(-100, rupees)).toBe('₹1 Cr');
    expect(formatBalance(0, rupees)).toBe('₹0');
  });
});

describe('voucher reversal', () => {
  it('swaps debits and credits', () => {
    expect(
      reversalLines([
        { ledgerId: 'cash', debitPaise: 500, creditPaise: 0 },
        { ledgerId: 'sales', debitPaise: 0, creditPaise: 500 },
      ]),
    ).toEqual([
      { ledgerId: 'cash', debitPaise: 0, creditPaise: 500 },
      { ledgerId: 'sales', debitPaise: 500, creditPaise: 0 },
    ]);
  });

  it('describes the reversal and checks its date', () => {
    expect(reversalNarration('JV/26-27/0001', 'Wrong ledger')).toBe(
      'Reversal of JV/26-27/0001: Wrong ledger',
    );
    expect(reversalNarration('JV/26-27/0001', '')).toBe('Reversal of JV/26-27/0001');
    const original = { voucherDate: '2026-10-10' };
    expect(validateReversal({ reversalDate: '2026-10-10', reason: '' }, original)).toEqual({});
    expect(validateReversal({ reversalDate: '2026-10-09', reason: '' }, original)).toEqual({
      reversalDate: 'The reversal date cannot be before the voucher date.',
    });
    expect(validateReversal({ reversalDate: '', reason: '' }, original).reversalDate).toBe(
      'Enter the reversal date.',
    );
  });
});
