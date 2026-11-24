import { describe, expect, it } from 'vitest';
import {
  accountTransferNarration,
  accountTransferPostingLines,
  nextTransferNumber,
  normalizeAccountTransferInput,
  transferReferenceLabel,
  validateAccountTransfer,
  type AccountTransferInput,
} from './account-transfer';
import { MAX_LINE_PAISE, voucherTotals } from './voucher';

function validInput(overrides: Partial<AccountTransferInput> = {}): AccountTransferInput {
  return {
    transferDate: '2026-11-20',
    fromAccountId: 'acc-hdfc',
    toAccountId: 'acc-cash',
    amountPaise: 3_500_000,
    mode: 'bank_transfer',
    reference: 'NEFT-TRF-01',
    narration: 'Cash withdrawal for site petty expenses',
    ...overrides,
  };
}

describe('account-transfer domain', () => {
  describe('nextTransferNumber', () => {
    it('formats sequential TRF-00001 numbers from existing codes', () => {
      expect(nextTransferNumber([])).toBe('TRF-00001');
      expect(nextTransferNumber(['TRF-00001', 'TRF-00009'])).toBe('TRF-00010');
      expect(nextTransferNumber(['OTHER-99', 'TRF-00004'])).toBe('TRF-00005');
    });
  });

  describe('normalizeAccountTransferInput & transferReferenceLabel', () => {
    it('trims whitespace on strings and picks Cheque number label for cheque mode', () => {
      const normalized = normalizeAccountTransferInput(
        validInput({
          transferDate: ' 2026-11-20 ',
          fromAccountId: ' acc-1 ',
          toAccountId: ' acc-2 ',
          reference: ' CHQ-123 ',
          narration: '  Deposit  ',
        }),
      );
      expect(normalized.transferDate).toBe('2026-11-20');
      expect(normalized.fromAccountId).toBe('acc-1');
      expect(normalized.toAccountId).toBe('acc-2');
      expect(normalized.reference).toBe('CHQ-123');
      expect(normalized.narration).toBe('Deposit');

      expect(transferReferenceLabel('cheque')).toBe('Cheque number');
      expect(transferReferenceLabel('bank_transfer')).toBe('Reference');
      expect(transferReferenceLabel('cash')).toBe('Reference');
      expect(transferReferenceLabel('other')).toBe('Reference');
    });
  });

  describe('validateAccountTransfer', () => {
    it('accepts a valid transfer between distinct accounts with reference', () => {
      expect(validateAccountTransfer(validInput())).toEqual({});
    });

    it('rejects transferring to the same account', () => {
      const errors = validateAccountTransfer(
        validInput({ fromAccountId: 'acc-hdfc', toAccountId: 'acc-hdfc' }),
      );
      expect(errors.toAccountId).toBe(
        'Destination account must be different from the source account.',
      );
    });

    it('rejects missing accounts, invalid date, and invalid payment mode', () => {
      const errors = validateAccountTransfer(
        validInput({
          transferDate: '2026-02-30',
          fromAccountId: '',
          toAccountId: '  ',
          mode: 'crypto' as never,
        }),
      );
      expect(errors.transferDate).toBeDefined();
      expect(errors.fromAccountId).toBeDefined();
      expect(errors.toAccountId).toBeDefined();
      expect(errors.mode).toBeDefined();
    });

    it('rejects zero, negative, fractional, and oversized amounts', () => {
      expect(validateAccountTransfer(validInput({ amountPaise: 0 })).amountPaise).toBeDefined();
      expect(validateAccountTransfer(validInput({ amountPaise: -500 })).amountPaise).toBeDefined();
      expect(validateAccountTransfer(validInput({ amountPaise: 12.5 })).amountPaise).toBeDefined();
      expect(
        validateAccountTransfer(validInput({ amountPaise: MAX_LINE_PAISE + 1 })).amountPaise,
      ).toBeDefined();
    });

    it('requires a reference and uses cheque-specific message when mode is cheque', () => {
      const bankErr = validateAccountTransfer(
        validInput({ mode: 'bank_transfer', reference: '   ' }),
      );
      expect(bankErr.reference).toBe('Enter a transfer reference.');

      const chequeErr = validateAccountTransfer(validInput({ mode: 'cheque', reference: '' }));
      expect(chequeErr.reference).toBe('Enter the cheque number.');

      const longErr = validateAccountTransfer(validInput({ reference: 'R'.repeat(101) }));
      expect(longErr.reference).toBeDefined();

      const badChequeMeta = validateAccountTransfer(
        validInput({
          mode: 'cheque',
          reference: 'CHQ-1',
          chequeDate: '2026-02-30' as never,
          bankReference: 'B'.repeat(101),
        }),
      );
      expect(badChequeMeta.chequeDate).toBe('Enter a valid cheque date.');
      expect(badChequeMeta.bankReference).toBe('Use at most 100 characters.');
    });
  });

  describe('accountTransferPostingLines & accountTransferNarration', () => {
    it('produces balanced lines debiting destination ledger and crediting source ledger', () => {
      const lines = accountTransferPostingLines({
        fromLedgerId: 'led-hdfc',
        toLedgerId: 'led-cash',
        amountPaise: 3_500_000,
      });
      expect(lines).toEqual([
        {
          ledgerId: 'led-cash',
          debitPaise: 3_500_000,
          creditPaise: 0,
          dimensions: {},
          partyId: null,
        },
        {
          ledgerId: 'led-hdfc',
          debitPaise: 0,
          creditPaise: 3_500_000,
          dimensions: {},
          partyId: null,
        },
      ]);
      const totals = voucherTotals(lines);
      expect(totals.balanced).toBe(true);
      expect(totals.debit).toBe(3_500_000);
      expect(totals.credit).toBe(3_500_000);
    });

    it('uses custom narration or builds default descriptive narration', () => {
      expect(
        accountTransferNarration({
          transferNumber: 'TRF-00001',
          fromAccountName: 'HDFC Current Account',
          toAccountName: 'Main Cash',
          reference: 'NEFT-TRF-01',
          narration: '  Vault funding  ',
        }),
      ).toBe('Vault funding');

      expect(
        accountTransferNarration({
          transferNumber: 'TRF-00001',
          fromAccountName: 'HDFC Current Account',
          toAccountName: 'Main Cash',
          reference: 'NEFT-TRF-01',
        }),
      ).toBe('Transfer TRF-00001: HDFC Current Account to Main Cash (NEFT-TRF-01)');
    });
  });
});
