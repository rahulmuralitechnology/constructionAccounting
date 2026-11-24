import { describe, expect, it } from 'vitest';
import { previousFinancialYear, previousMonth } from './financial-year';
import { buildProfitLoss, netLabel, type Movement, type ProfitLossLedger } from './profit-loss';

const ledgers: ProfitLossLedger[] = [
  { id: 'rev', name: 'Contract revenue', groupName: 'Sales', nature: 'income' },
  { id: 'mat', name: 'Materials', groupName: 'Direct costs', nature: 'expense' },
  { id: 'wag', name: 'Wages', groupName: 'Direct costs', nature: 'expense' },
  { id: 'bank', name: 'Bank', groupName: 'Bank accounts', nature: 'asset' },
];
const moves = (entries: Record<string, [number, number]>) =>
  new Map<string, Movement>(
    Object.entries(entries).map(([id, [debitPaise, creditPaise]]) => [
      id,
      { debitPaise, creditPaise },
    ]),
  );

describe('buildProfitLoss', () => {
  it('nets income and expenses and leaves out balance sheet ledgers', () => {
    const report = buildProfitLoss(
      ledgers,
      moves({ rev: [1_000, 10_000], mat: [3_000, 0], bank: [9_000, 3_000] }),
      null,
    );
    expect(report.income.rows).toEqual([
      expect.objectContaining({ ledgerId: 'rev', amountPaise: 9_000, comparePaise: null }),
    ]);
    expect(report.expenses.totalPaise).toBe(3_000);
    expect(report.netPaise).toBe(6_000);
    expect(report.compareNetPaise).toBeNull();
  });

  it('keeps ledgers that only moved in the comparison range', () => {
    const report = buildProfitLoss(
      ledgers,
      moves({ rev: [0, 5_000] }),
      moves({ rev: [0, 2_000], wag: [4_000, 0] }),
    );
    expect(report.expenses.rows).toEqual([
      expect.objectContaining({ ledgerId: 'wag', amountPaise: 0, comparePaise: 4_000 }),
    ]);
    expect(report.netPaise).toBe(5_000);
    expect(report.compareNetPaise).toBe(-2_000);
    expect(netLabel(report.compareNetPaise!)).toBe('Net loss');
    expect(netLabel(0)).toBe('Net profit');
  });
});

describe('comparison ranges', () => {
  it('steps back one month across a year end', () => {
    expect(previousMonth('2026-01-01')).toEqual({
      label: 'Dec 2025',
      from: '2025-12-01',
      to: '2025-12-31',
    });
    expect(previousMonth('2024-03-01').to).toBe('2024-02-29');
  });

  it('steps back one financial year', () => {
    expect(previousFinancialYear('2026-04-01')).toEqual({
      label: 'FY 2025-26',
      from: '2025-04-01',
      to: '2026-03-31',
    });
  });
});
