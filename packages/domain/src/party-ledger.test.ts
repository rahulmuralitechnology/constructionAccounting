import { describe, expect, it } from 'vitest';
import {
  buildPartyLedger,
  filterAndSortPartyLedger,
  PARTY_LEDGER_UNASSIGNED_PROJECT,
  partyLedgerHasUnassignedProject,
  partyLedgerProjectFilterLabel,
  partyLedgerProjectNames,
  partyLedgerTotals,
  splitEntryProjects,
  type PartyLedgerLine,
} from './party-ledger';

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

  it('passes through projectName, workType, and workers and defaults omitted values to null', () => {
    const ledger = buildPartyLedger([
      line({
        ledgerNature: 'liability',
        creditPaise: 500_000,
        projectName: 'Skyline Towers',
        workType: 'Polishing',
        workers: 6,
      }),
      line({
        voucherDate: '2026-10-02',
        ledgerNature: 'liability',
        debitPaise: 200_000,
      }),
    ]);
    expect(ledger.entries[0]).toMatchObject({
      projectName: 'Skyline Towers',
      workType: 'Polishing',
      workers: 6,
    });
    expect(ledger.entries[1]).toMatchObject({
      projectName: null,
      workType: null,
      workers: null,
    });
  });
});

describe('partyLedgerTotals', () => {
  it('returns zero totals for an empty ledger', () => {
    const ledger = buildPartyLedger([]);
    expect(partyLedgerTotals(ledger)).toEqual({
      totalDebitPaise: 0,
      totalCreditPaise: 0,
      payablePaise: 0,
      receivablePaise: 0,
      entryCount: 0,
    });
  });

  it('sums debits and credits across entries while keeping payable and receivable separate', () => {
    const ledger = buildPartyLedger([
      line({ ledgerNature: 'liability', creditPaise: 8_000_000 }),
      line({ voucherDate: '2026-10-05', ledgerNature: 'asset', debitPaise: 2_500_000 }),
    ]);
    expect(partyLedgerTotals(ledger)).toEqual({
      totalDebitPaise: 2_500_000,
      totalCreditPaise: 8_000_000,
      payablePaise: 8_000_000,
      receivablePaise: 2_500_000,
      entryCount: 2,
    });
  });

  it('excludes reversed and reversal pairs from gross debit/credit totals and entry count', () => {
    const ledger = buildPartyLedger([
      line({
        voucherId: 'v-1',
        voucherDate: '2026-12-01',
        ledgerNature: 'liability',
        creditPaise: 200_000,
      }),
      line({
        voucherId: 'v-2',
        voucherDate: '2026-12-25',
        ledgerNature: 'liability',
        creditPaise: 200_000,
        isReversed: true,
      }),
      line({
        voucherId: 'v-3',
        voucherDate: '2026-12-25',
        ledgerNature: 'liability',
        debitPaise: 200_000,
        isReversal: true,
      }),
    ]);
    expect(partyLedgerTotals(ledger)).toEqual({
      totalDebitPaise: 0,
      totalCreditPaise: 200_000,
      payablePaise: 200_000,
      receivablePaise: 0,
      entryCount: 1,
    });
  });

  it('totals partial settlements with multiple debits and credits', () => {
    const ledger = buildPartyLedger([
      line({ voucherDate: '2026-10-01', ledgerNature: 'liability', creditPaise: 8_000_000 }),
      line({ voucherDate: '2026-10-10', ledgerNature: 'liability', debitPaise: 3_000_000 }),
      line({ voucherDate: '2026-10-15', ledgerNature: 'asset', debitPaise: 2_500_000 }),
      line({ voucherDate: '2026-10-20', ledgerNature: 'asset', creditPaise: 1_000_000 }),
    ]);
    expect(partyLedgerTotals(ledger)).toEqual({
      totalDebitPaise: 5_500_000,
      totalCreditPaise: 9_000_000,
      payablePaise: 5_000_000,
      receivablePaise: 1_500_000,
      entryCount: 4,
    });
  });
});

describe('party ledger project filtering and sorting', () => {
  const sampleLedger = buildPartyLedger([
    line({
      voucherId: 'v-1',
      voucherNumber: 'JV/26-27/0001',
      voucherDate: '2026-10-01',
      ledgerNature: 'liability',
      creditPaise: 5_000_000,
      projectName: 'Zenith Plaza',
    }),
    line({
      voucherId: 'v-2',
      voucherNumber: 'JV/26-27/0002',
      voucherDate: '2026-10-03',
      ledgerNature: 'asset',
      debitPaise: 1_200_000,
      projectName: 'Alpha Tower',
    }),
    line({
      voucherId: 'v-3',
      voucherNumber: 'JV/26-27/0003',
      voucherDate: '2026-10-05',
      ledgerNature: 'liability',
      creditPaise: 3_000_000,
      projectName: 'Alpha Tower, Zenith Plaza',
    }),
    line({
      voucherId: 'v-4',
      voucherNumber: 'JV/26-27/0004',
      voucherDate: '2026-10-07',
      ledgerNature: 'liability',
      debitPaise: 1_000_000,
      projectName: null,
    }),
  ]);

  it('collects unique sorted project names and detects unassigned entries', () => {
    expect(splitEntryProjects('Alpha Tower, Zenith Plaza')).toEqual([
      'Alpha Tower',
      'Zenith Plaza',
    ]);
    expect(partyLedgerProjectNames(sampleLedger.entries)).toEqual([
      'Alpha Tower',
      'Zenith Plaza',
    ]);
    expect(partyLedgerHasUnassignedProject(sampleLedger.entries)).toBe(true);
    expect(partyLedgerHasUnassignedProject(sampleLedger.entries.slice(0, 2))).toBe(false);
    expect(partyLedgerProjectFilterLabel(null)).toBeNull();
    expect(partyLedgerProjectFilterLabel(PARTY_LEDGER_UNASSIGNED_PROJECT)).toBe('No project');
    expect(partyLedgerProjectFilterLabel('Alpha Tower')).toBe('Alpha Tower');
  });

  it('filters by project (including multi-project and unassigned) and recomputes un-netted totals', () => {
    const alpha = filterAndSortPartyLedger(sampleLedger, { projectName: 'Alpha Tower' });
    expect(alpha.entries.map((e) => e.voucherId)).toEqual(['v-2', 'v-3']);
    expect(alpha.payablePaise).toBe(3_000_000);
    expect(alpha.receivablePaise).toBe(1_200_000);
    expect(partyLedgerTotals(alpha)).toEqual({
      totalDebitPaise: 1_200_000,
      totalCreditPaise: 3_000_000,
      payablePaise: 3_000_000,
      receivablePaise: 1_200_000,
      entryCount: 2,
    });

    const unassigned = filterAndSortPartyLedger(sampleLedger, {
      projectName: PARTY_LEDGER_UNASSIGNED_PROJECT,
    });
    expect(unassigned.entries.map((e) => e.voucherId)).toEqual(['v-4']);
    expect(unassigned.payablePaise).toBe(-1_000_000);
    expect(unassigned.receivablePaise).toBe(0);
  });

  it('sorts by date and by project (keeping unassigned entries last)', () => {
    expect(
      filterAndSortPartyLedger(sampleLedger, { sort: 'date_asc' }).entries.map((e) => e.voucherId),
    ).toEqual(['v-1', 'v-2', 'v-3', 'v-4']);

    expect(
      filterAndSortPartyLedger(sampleLedger, { sort: 'date_desc' }).entries.map((e) => e.voucherId),
    ).toEqual(['v-4', 'v-3', 'v-2', 'v-1']);

    expect(
      filterAndSortPartyLedger(sampleLedger, { sort: 'project_asc' }).entries.map(
        (e) => e.voucherId,
      ),
    ).toEqual(['v-2', 'v-3', 'v-1', 'v-4']);

    expect(
      filterAndSortPartyLedger(sampleLedger, { sort: 'project_desc' }).entries.map(
        (e) => e.voucherId,
      ),
    ).toEqual(['v-1', 'v-3', 'v-2', 'v-4']);
  });
});
