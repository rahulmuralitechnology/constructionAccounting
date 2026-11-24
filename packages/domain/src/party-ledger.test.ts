import { describe, expect, it } from 'vitest';
import { buildPartyLedger, type PartyLedgerLine } from './party-ledger';

const line = (fields: Partial<PartyLedgerLine>): PartyLedgerLine => ({
  voucherId: 'v',
  voucherNumber: 'JV/26-27/0001',
  voucherType: 'journal',
  voucherDate: '2026-10-01',
  narration: '',
  lineNo: 1,
  ledgerName: 'Ledger',
  ledgerNature: 'liability',
  debitPaise: 0,
  creditPaise: 0,
  ...fields,
});

describe('buildPartyLedger', () => {
  it('keeps payable and receivable separate (Ex 2)', () => {
    const ledger = buildPartyLedger([
      line({ ledgerNature: 'liability', creditPaise: 8_000_000 }),
      line({ voucherDate: '2026-10-05', ledgerNature: 'asset', debitPaise: 2_500_000 }),
    ]);
    expect(ledger.payablePaise).toBe(8_000_000);
    expect(ledger.receivablePaise).toBe(2_500_000);
    expect(ledger.entries.map((entry) => entry.side)).toEqual(['payable', 'receivable']);
  });

  it('reduces the payable when the party is paid and orders by date', () => {
    const ledger = buildPartyLedger([
      line({ voucherDate: '2026-10-20', ledgerNature: 'liability', debitPaise: 3_000_000 }),
      line({ voucherDate: '2026-10-01', ledgerNature: 'liability', creditPaise: 8_000_000 }),
      line({ ledgerNature: 'expense', debitPaise: 100 }),
    ]);
    expect(ledger.payablePaise).toBe(5_000_000);
    expect(ledger.receivablePaise).toBe(0);
    expect(ledger.entries.map((entry) => entry.voucherDate)).toEqual([
      '2026-10-01',
      '2026-10-01',
      '2026-10-20',
    ]);
  });
});
