import { describe, expect, it } from 'vitest';
import {
  computeBankAccountHistory,
  inferCashBankAccountTypeForLedger,
  isValidIfsc,
  normalizeBankAccountInput,
  signedBankOpeningBalancePaise,
  summarizeBankAccounts,
  uniqueBankAccountName,
  validateBankAccount,
  type BankAccount,
  type BankAccountTransactionInputRow,
} from './bank-account';
import { MAX_LINE_PAISE } from './voucher';

function sampleAccount(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    id: 'acc-1',
    companyId: 'comp-1',
    ledgerId: 'led-1',
    ledgerName: 'HDFC Current Account',
    accountType: 'bank',
    name: 'HDFC Current Account',
    bankName: 'HDFC Bank',
    accountNumber: '50200012345678',
    ifsc: 'HDFC0001234',
    branch: 'Nariman Point',
    notes: '',
    active: true,
    openingBalancePaise: 10_000_000,
    currentBalancePaise: 12_700_000,
    lastTransactionDate: '2026-11-20',
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('bank-account domain', () => {
  describe('IFSC & normalization', () => {
    it('accepts valid 11-character Indian IFSC codes', () => {
      expect(isValidIfsc('HDFC0001234')).toBe(true);
      expect(isValidIfsc('SBIN0000300')).toBe(true);
      expect(isValidIfsc('ICIC0SF0001')).toBe(true);
      expect(isValidIfsc('hdfc0001234')).toBe(false);
      expect(isValidIfsc('HDFC1001234')).toBe(false);
      expect(isValidIfsc('HDFC000123')).toBe(false);
    });

    it('normalizes whitespace and uppercases IFSC for bank accounts, clears bank fields for cash', () => {
      const bank = normalizeBankAccountInput({
        accountType: 'bank',
        name: '  HDFC Current  ',
        bankName: ' HDFC Bank ',
        accountNumber: ' 123456 ',
        ifsc: ' hdfc0001234 ',
        branch: ' Fort ',
        notes: ' Main operating ',
      });
      expect(bank.name).toBe('HDFC Current');
      expect(bank.bankName).toBe('HDFC Bank');
      expect(bank.ifsc).toBe('HDFC0001234');
      expect(bank.branch).toBe('Fort');

      const cash = normalizeBankAccountInput({
        accountType: 'cash',
        name: '  Head Office Cash ',
        bankName: 'Should clear',
        ifsc: 'HDFC0001234',
      });
      expect(cash.name).toBe('Head Office Cash');
      expect(cash.bankName).toBe('');
      expect(cash.accountNumber).toBe('');
      expect(cash.ifsc).toBe('');
      expect(cash.branch).toBe('');
    });
  });

  describe('validateBankAccount', () => {
    it('accepts valid bank, cash, and petty_cash accounts', () => {
      expect(
        validateBankAccount({
          accountType: 'bank',
          name: 'HDFC Current Account',
          bankName: 'HDFC Bank',
          accountNumber: '50200012345678',
          ifsc: 'hdfc0001234',
          openingBalancePaise: 10_000_000,
        }),
      ).toEqual({});

      expect(
        validateBankAccount({
          accountType: 'cash',
          name: 'Main Cash Box',
          openingBalancePaise: 0,
        }),
      ).toEqual({});

      expect(
        validateBankAccount({
          accountType: 'petty_cash',
          name: 'Site Petty Cash',
          openingBalancePaise: 2_500_000,
        }),
      ).toEqual({});
    });

    it('rejects missing name, missing bankName for bank, and invalid IFSC', () => {
      const errors = validateBankAccount({
        accountType: 'bank',
        name: '   ',
        bankName: '',
        ifsc: 'BADIFSC',
      });
      expect(errors.name).toBeDefined();
      expect(errors.bankName).toBeDefined();
      expect(errors.ifsc).toBeDefined();
    });

    it('rejects invalid accountType and negative or oversized opening balances', () => {
      const negative = validateBankAccount({
        accountType: 'cash',
        name: 'Cash',
        openingBalancePaise: -100,
      });
      expect(negative.openingBalancePaise).toBeDefined();

      const nonInt = validateBankAccount({
        accountType: 'cash',
        name: 'Cash',
        openingBalancePaise: 10.5,
      });
      expect(nonInt.openingBalancePaise).toBeDefined();

      const tooBig = validateBankAccount({
        accountType: 'cash',
        name: 'Cash',
        openingBalancePaise: MAX_LINE_PAISE + 1,
      });
      expect(tooBig.openingBalancePaise).toBeDefined();

      const badType = validateBankAccount({
        accountType: 'wallet' as never,
        name: 'Wallet',
      });
      expect(badType.accountType).toBeDefined();

      // Update validates openingBalancePaise & openingBalanceType when provided, allows omission
      expect(
        validateBankAccount(
          {
            accountType: 'cash',
            name: 'Cash',
            openingBalancePaise: -1,
          },
          { isUpdate: true },
        ).openingBalancePaise,
      ).toBeDefined();

      expect(
        validateBankAccount(
          {
            accountType: 'bank',
            name: 'OD Account',
            bankName: 'Kerala Grameena Bank',
            openingBalancePaise: 500_000,
            openingBalanceType: 'credit',
          },
          { isUpdate: true },
        ),
      ).toEqual({});

      expect(
        validateBankAccount(
          {
            accountType: 'bank',
            name: 'OD Account',
            bankName: 'Kerala Grameena Bank',
            openingBalanceType: 'invalid' as never,
          },
          { isUpdate: true },
        ).openingBalanceType,
      ).toBeDefined();

      expect(
        validateBankAccount(
          {
            accountType: 'cash',
            name: 'Cash',
          },
          { isUpdate: true },
        ),
      ).toEqual({});

      expect(signedBankOpeningBalancePaise(0, 'credit')).toBe(0);
      expect(signedBankOpeningBalancePaise(500_000, 'debit')).toBe(500_000);
      expect(signedBankOpeningBalancePaise(500_000, 'credit')).toBe(-500_000);
    });
  });

  describe('summarizeBankAccounts', () => {
    it('totals active accounts by type and combined cash and bank', () => {
      const totals = summarizeBankAccounts([
        sampleAccount({ id: '1', accountType: 'bank', currentBalancePaise: 10_000_000 }),
        sampleAccount({ id: '2', accountType: 'bank', currentBalancePaise: 5_000_000 }),
        sampleAccount({ id: '3', accountType: 'cash', currentBalancePaise: 1_200_000 }),
        sampleAccount({ id: '4', accountType: 'petty_cash', currentBalancePaise: 300_000 }),
        sampleAccount({
          id: '5',
          accountType: 'bank',
          active: false,
          currentBalancePaise: 99_999_999,
        }),
      ]);
      expect(totals).toEqual({
        totalBankPaise: 15_000_000,
        totalCashPaise: 1_200_000,
        totalPettyCashPaise: 300_000,
        combinedCashAndBankPaise: 16_500_000,
        activeCount: 4,
        totalCount: 5,
      });
    });
  });

  describe('computeBankAccountHistory', () => {
    it('computes running balance across opening balance, receipts (debits), and payments (credits)', () => {
      const account = sampleAccount();
      const rows: BankAccountTransactionInputRow[] = [
        {
          voucherId: 'v-1',
          lineNo: 1,
          voucherDate: '2026-11-05',
          voucherNumber: 'RV/26-27/0001',
          voucherType: 'receipt',
          transactionKind: 'Receipt',
          partyName: 'CUST-01 — Skyline Developers',
          mode: 'bank_transfer',
          reference: 'UTR12345',
          narration: 'Advance receipt',
          debitPaise: 4_500_000,
          creditPaise: 0,
        },
        {
          voucherId: 'v-2',
          lineNo: 2,
          voucherDate: '2026-11-10',
          voucherNumber: 'PV/26-27/0001',
          voucherType: 'payment',
          transactionKind: 'Payment',
          partyName: 'SUP-01 — UltraTech Cement',
          mode: 'cheque',
          reference: 'CHQ-9001',
          narration: 'Cement bill payment',
          debitPaise: 0,
          creditPaise: 1_800_000,
        },
        {
          voucherId: 'v-3',
          lineNo: 1,
          voucherDate: '2026-11-12',
          voucherNumber: 'RV/26-27/0002',
          voucherType: 'receipt',
          transactionKind: 'Receipt',
          partyName: 'CUST-02 — Metro Infra',
          mode: 'cheque',
          reference: 'CHQ-4412',
          narration: 'RA bill 2 settlement',
          debitPaise: 2_300_000,
          creditPaise: 0,
        },
      ];

      const history = computeBankAccountHistory({
        account,
        from: '2026-11-01',
        to: '2026-11-30',
        openingBalancePaise: 10_000_000,
        rows,
      });

      expect(history.openingBalancePaise).toBe(10_000_000);
      expect(history.totalDepositsPaise).toBe(6_800_000);
      expect(history.totalWithdrawalsPaise).toBe(1_800_000);
      expect(history.closingBalancePaise).toBe(15_000_000);
      expect(history.transactions.map((row) => row.runningBalancePaise)).toEqual([
        14_500_000, 12_700_000, 15_000_000,
      ]);
      expect(history.transactions.map((row) => row.id)).toEqual(['v-1-1', 'v-2-2', 'v-3-1']);
    });

    it('preserves opening balance as closing balance when there are no transactions in range', () => {
      const history = computeBankAccountHistory({
        account: sampleAccount(),
        from: null,
        to: null,
        openingBalancePaise: 5_000_000,
        rows: [],
      });
      expect(history.totalDepositsPaise).toBe(0);
      expect(history.totalWithdrawalsPaise).toBe(0);
      expect(history.closingBalancePaise).toBe(5_000_000);
      expect(history.transactions).toEqual([]);
    });
  });

  describe('inferCashBankAccountTypeForLedger', () => {
    const groups = [
      { id: 'g-assets', name: 'Assets', parentId: null },
      { id: 'g-current', name: 'Current Assets', parentId: 'g-assets' },
      { id: 'g-bank', name: 'Bank Accounts', parentId: 'g-current' },
      { id: 'g-cash', name: 'Cash-in-Hand', parentId: 'g-current' },
      { id: 'g-petty', name: 'Petty Cash', parentId: 'g-cash' },
      { id: 'g-debtors', name: 'Sundry Debtors', parentId: 'g-current' },
      { id: 'g-expense', name: 'Expenses', parentId: null },
    ];

    it('detects petty cash under Assets, Current Assets, Cash-in-Hand, and Petty Cash groups', () => {
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-assets' },
          groups,
        ),
      ).toBe('petty_cash');
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-current' },
          groups,
        ),
      ).toBe('petty_cash');
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-cash' },
          groups,
        ),
      ).toBe('petty_cash');
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Site Imprest', nature: 'asset', groupId: 'g-petty' },
          groups,
        ),
      ).toBe('petty_cash');
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Site Imprest Float', nature: 'asset', groupId: 'g-current' },
          groups,
        ),
      ).toBe('petty_cash');
    });

    it('classifies bank and cash groups properly', () => {
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'HDFC Current Account', nature: 'asset', groupId: 'g-bank' },
          groups,
        ),
      ).toBe('bank');
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Main Cash', nature: 'asset', groupId: 'g-cash' },
          groups,
        ),
      ).toBe('cash');
    });

    it('returns null for non-cash/bank groups, non-asset ledgers, and excluded names', () => {
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-debtors' },
          groups,
        ),
      ).toBeNull();
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Petty Cash Expense', nature: 'asset', groupId: 'g-current' },
          groups,
        ),
      ).toBeNull();
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'expense', groupId: 'g-expense' },
          groups,
        ),
      ).toBeNull();
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Trade Receivables', nature: 'asset', groupId: 'g-debtors' },
          groups,
        ),
      ).toBeNull();
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'Petty Cash Advance', nature: 'asset', groupId: 'g-current' },
          groups,
        ),
      ).toBeNull();
    });

    it('handles cyclic group hierarchies without looping forever', () => {
      const cyclic = [
        { id: 'c1', name: 'Group A', parentId: 'c2' },
        { id: 'c2', name: 'Group B', parentId: 'c1' },
      ];
      expect(
        inferCashBankAccountTypeForLedger(
          { name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'c1' },
          cyclic,
        ),
      ).toBe('petty_cash');
    });
  });

  describe('uniqueBankAccountName', () => {
    it('returns desired name when unused and appends type/number suffix when colliding', () => {
      const existing = new Set(['sreejith petty cash', 'sreejith petty cash (petty cash)']);
      expect(uniqueBankAccountName('Murali Petty Cash', existing, 'petty_cash')).toBe(
        'Murali Petty Cash',
      );
      expect(
        uniqueBankAccountName('SREEJITH PETTY CASH', new Set(['sreejith petty cash']), 'petty_cash'),
      ).toBe('SREEJITH PETTY CASH (Petty cash)');
      expect(uniqueBankAccountName('SREEJITH PETTY CASH', existing, 'petty_cash')).toBe(
        'SREEJITH PETTY CASH (2)',
      );
    });

    it('keeps suffixed names within 120 characters', () => {
      const longName = 'A'.repeat(120);
      const existing = new Set([longName.toLowerCase()]);
      const unique = uniqueBankAccountName(longName, existing, 'petty_cash');
      expect(unique.length).toBeLessThanOrEqual(120);
      expect(unique.endsWith(' (Petty cash)')).toBe(true);
    });
  });
});
