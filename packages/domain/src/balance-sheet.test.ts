import { describe, expect, it } from 'vitest';
import { buildBalanceSheet, type BalanceSheetLedger } from './balance-sheet';

const ledger = (
  id: string,
  nature: BalanceSheetLedger['nature'],
  balancePaise: number,
): BalanceSheetLedger => ({ id, name: id, groupName: nature, nature, balancePaise });

describe('buildBalanceSheet', () => {
  it('balances once income and expenses become profit in equity', () => {
    const sheet = buildBalanceSheet(
      '2026-10-31',
      { label: 'FY 2026-27', startDate: '2026-04-01' },
      [
        ledger('bank', 'asset', 150_000),
        ledger('loan', 'liability', -40_000),
        ledger('capital', 'equity', -50_000),
        ledger('revenue', 'income', -90_000),
        ledger('wages', 'expense', 30_000),
      ],
      45_000,
    );
    expect(sheet.assets.totalPaise).toBe(150_000);
    expect(sheet.liabilities.rows).toEqual([
      expect.objectContaining({ id: 'loan', amountPaise: 40_000 }),
    ]);
    expect(sheet.currentProfitPaise).toBe(45_000);
    expect(sheet.broughtForwardPaise).toBe(15_000);
    expect(sheet.equity.rows.map((row) => [row.name, row.amountPaise])).toEqual([
      ['capital', 50_000],
      ['Profit brought forward', 15_000],
      ['Profit for the current year', 45_000],
    ]);
    expect(sheet.liabilitiesAndEquityPaise).toBe(150_000);
    expect(sheet.balanced).toBe(true);
  });

  it('shows a loss as negative profit and leaves out empty ledgers', () => {
    const sheet = buildBalanceSheet(
      '2026-04-30',
      null,
      [
        ledger('bank', 'asset', 0),
        ledger('cash', 'asset', -5_000),
        ledger('capital', 'equity', -10_000),
        ledger('rent', 'expense', 15_000),
      ],
      -15_000,
    );
    expect(sheet.assets.rows.map((row) => row.id)).toEqual(['cash']);
    expect(sheet.assets.totalPaise).toBe(-5_000);
    expect(sheet.broughtForwardPaise).toBe(0);
    expect(sheet.equity.totalPaise).toBe(-5_000);
    expect(sheet.balanced).toBe(true);
  });
});
