import { describe, expect, it } from 'vitest';
import {
  buildChequeRegister,
  findDuplicateCheques,
  formatDuplicateChequeWarning,
  normalizeChequeNumber,
  type ChequeEntryInput,
} from './cheque-register';

function makeEntry(overrides: Partial<ChequeEntryInput> = {}): ChequeEntryInput {
  return {
    id: 'entry-1',
    sourceType: 'supplier_payment',
    direction: 'issued',
    chequeNumber: 'CHQ-5001',
    paymentDate: '2026-11-18',
    chequeDate: '2026-11-18',
    bankReference: 'CLR-01',
    ledgerId: 'ledger-hdfc',
    ledgerName: 'HDFC Current Account',
    accountId: 'acc-hdfc',
    accountName: 'HDFC Current Account',
    partyId: 'party-1',
    partyName: 'SUP-01 · Shree Cement',
    documentNumber: 'PV/26-27/0001',
    documentId: 'entry-1',
    documentPath: '/c/comp-1/payments/entry-1',
    voucherId: 'v-1',
    voucherNumber: 'PV/26-27/0001',
    amountPaise: 500_000,
    attachmentCount: 1,
    narration: 'Cement payment',
    ...overrides,
  };
}

describe('cheque-register domain', () => {
  describe('normalizeChequeNumber', () => {
    it('trims whitespace and normalizes case', () => {
      expect(normalizeChequeNumber('  chq-5001  ')).toBe('CHQ-5001');
      expect(normalizeChequeNumber('   ')).toBe('');
    });
  });

  describe('findDuplicateCheques', () => {
    const entries: ChequeEntryInput[] = [
      makeEntry({
        id: 'pay-1',
        chequeNumber: 'CHQ-5001',
        ledgerId: 'ledger-hdfc',
        direction: 'issued',
        paymentDate: '2026-11-15',
        documentNumber: 'PV/26-27/0001',
      }),
      makeEntry({
        id: 'trf-1',
        sourceType: 'account_transfer',
        chequeNumber: 'chq-5002 ',
        ledgerId: 'ledger-hdfc',
        direction: 'issued',
        paymentDate: '2026-11-16',
        documentNumber: 'TRF-00001',
      }),
      makeEntry({
        id: 'pay-icici',
        chequeNumber: 'CHQ-5001',
        ledgerId: 'ledger-icici',
        ledgerName: 'ICICI Savings',
        accountId: 'acc-icici',
        accountName: 'ICICI Savings',
        direction: 'issued',
        paymentDate: '2026-11-17',
        documentNumber: 'PV/26-27/0002',
      }),
      makeEntry({
        id: 'rcpt-1',
        sourceType: 'customer_receipt',
        direction: 'received',
        chequeNumber: 'CHQ-5001',
        ledgerId: 'ledger-hdfc',
        paymentDate: '2026-11-18',
        documentNumber: 'RV/26-27/0001',
        partyName: 'CUS-01 · Apex Infra',
      }),
    ];

    it('detects duplicate issued cheques on the same ledger regardless of case/spaces', () => {
      const matches = findDuplicateCheques(
        { chequeNumber: ' chq-5001 ', ledgerId: 'ledger-hdfc', direction: 'issued' },
        entries,
      );
      expect(matches).toHaveLength(1);
      expect(matches[0]!.id).toBe('pay-1');

      const warning = formatDuplicateChequeWarning('chq-5001', matches);
      expect(warning).toContain('Duplicate cheque number CHQ-5001');
      expect(warning).toContain('PV/26-27/0001');
      expect(warning).toContain('15 Nov 2026');
    });

    it('detects duplicates across different issued sources (transfers, advances) on same ledger', () => {
      const matches = findDuplicateCheques(
        { chequeNumber: 'CHQ-5002', ledgerId: 'ledger-hdfc', direction: 'issued' },
        entries,
      );
      expect(matches).toHaveLength(1);
      expect(matches[0]!.sourceType).toBe('account_transfer');
    });

    it('does not treat the same cheque number on a different bank account or opposite direction as duplicate', () => {
      expect(
        findDuplicateCheques(
          { chequeNumber: 'CHQ-5001', ledgerId: 'ledger-other', direction: 'issued' },
          entries,
        ),
      ).toEqual([]);

      // Opposite direction on same ledger: issued vs received are distinct directions
      const receivedMatches = findDuplicateCheques(
        { chequeNumber: 'CHQ-5002', ledgerId: 'ledger-hdfc', direction: 'received' },
        entries,
      );
      expect(receivedMatches).toEqual([]);
    });

    it('excludes the current record when excludeId is provided', () => {
      expect(
        findDuplicateCheques(
          {
            chequeNumber: 'CHQ-5001',
            ledgerId: 'ledger-hdfc',
            direction: 'issued',
            excludeId: 'pay-1',
          },
          entries,
        ),
      ).toEqual([]);
    });
  });

  describe('buildChequeRegister', () => {
    const entries: ChequeEntryInput[] = [
      makeEntry({
        id: 'p1',
        chequeNumber: 'CHQ-5001',
        paymentDate: '2026-11-10',
        amountPaise: 400_000,
        documentNumber: 'PV/26-27/0001',
        bankReference: 'UTR-1',
      }),
      makeEntry({
        id: 'p2',
        chequeNumber: ' chq-5001',
        paymentDate: '2026-11-12',
        amountPaise: 250_000,
        documentNumber: 'PV/26-27/0002',
        bankReference: 'UTR-2',
      }),
      makeEntry({
        id: 'p3',
        chequeNumber: 'CHQ-5001',
        ledgerId: 'ledger-icici',
        accountId: 'acc-icici',
        accountName: 'ICICI Savings',
        ledgerName: 'ICICI Savings',
        paymentDate: '2026-11-14',
        amountPaise: 100_000,
        documentNumber: 'PV/26-27/0003',
      }),
      makeEntry({
        id: 'r1',
        sourceType: 'customer_receipt',
        direction: 'received',
        chequeNumber: 'CHQ-R-901',
        paymentDate: '2026-11-15',
        amountPaise: 750_000,
        documentNumber: 'RV/26-27/0001',
        partyName: 'CUS-01 · Horizon Builders',
        bankReference: 'DEP-901',
        attachmentCount: 2,
      }),
    ];

    it('flags duplicate pairs scoped by (direction, ledgerId, normalizedChequeNumber) and summarizes totals', () => {
      const result = buildChequeRegister(entries);
      expect(result.summary).toEqual({
        totalCount: 4,
        issuedCount: 3,
        issuedPaise: 750_000,
        receivedCount: 1,
        receivedPaise: 750_000,
        duplicateCount: 2,
      });

      const byId = new Map(result.rows.map((r) => [r.id, r]));
      expect(byId.get('p1')?.isDuplicate).toBe(true);
      expect(byId.get('p1')?.duplicateCount).toBe(2);
      expect(byId.get('p2')?.isDuplicate).toBe(true);
      expect(byId.get('p3')?.isDuplicate).toBe(false);
      expect(byId.get('r1')?.isDuplicate).toBe(false);
    });

    it('preserves global duplicate flag even when filtered by date range, direction, account, or search', () => {
      const dateFiltered = buildChequeRegister(entries, { fromDate: '2026-11-12' });
      expect(dateFiltered.rows.map((r) => r.id)).toEqual(['r1', 'p3', 'p2']);
      expect(dateFiltered.rows.find((r) => r.id === 'p2')?.isDuplicate).toBe(true);
      expect(dateFiltered.summary.duplicateCount).toBe(1);

      const dupOnly = buildChequeRegister(entries, { duplicatesOnly: true });
      expect(dupOnly.rows.map((r) => r.id)).toEqual(['p2', 'p1']);
      expect(dupOnly.summary).toEqual({
        totalCount: 2,
        issuedCount: 2,
        issuedPaise: 650_000,
        receivedCount: 0,
        receivedPaise: 0,
        duplicateCount: 2,
      });

      const receivedOnly = buildChequeRegister(entries, { direction: 'received' });
      expect(receivedOnly.rows).toHaveLength(1);
      expect(receivedOnly.rows[0]!.id).toBe('r1');

      const searchMatch = buildChequeRegister(entries, { search: 'horizon' });
      expect(searchMatch.rows.map((r) => r.id)).toEqual(['r1']);

      const iciciOnly = buildChequeRegister(entries, { accountId: 'acc-icici' });
      expect(iciciOnly.rows.map((r) => r.id)).toEqual(['p3']);
    });
  });
});
