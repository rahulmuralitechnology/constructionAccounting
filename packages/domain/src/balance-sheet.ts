import type { IsoDate } from './financial-year';
import type { LedgerNature } from './ledger';

export interface BalanceSheetLedger {
  id: string;
  name: string;
  groupName: string;
  nature: LedgerNature;
  /** Signed balance as at the date: debit balances are positive. */
  balancePaise: number;
}

export interface BalanceSheetRow {
  id: string;
  /** Null for the profit lines worked out from income and expenses. */
  ledgerId: string | null;
  name: string;
  groupName: string;
  /** On the section's normal side: assets as debits, the others as credits. */
  amountPaise: number;
}

export interface BalanceSheetSection {
  rows: BalanceSheetRow[];
  totalPaise: number;
}

export interface BalanceSheet {
  asAt: IsoDate;
  /** The financial year containing the date, if any. */
  yearLabel: string | null;
  yearStart: IsoDate | null;
  assets: BalanceSheetSection;
  liabilities: BalanceSheetSection;
  equity: BalanceSheetSection;
  currentProfitPaise: number;
  broughtForwardPaise: number;
  liabilitiesAndEquityPaise: number;
  balanced: boolean;
}

export const CURRENT_PROFIT_ROW = 'current-profit';
export const BROUGHT_FORWARD_ROW = 'brought-forward';

function section(rows: BalanceSheetRow[]): BalanceSheetSection {
  return { rows, totalPaise: rows.reduce((total, row) => total + row.amountPaise, 0) };
}

/**
 * Builds the balance sheet. `currentYearNetPaise` is income less expenses from the start of the
 * financial year to the date; the rest of the income and expense balances were earned earlier
 * and are brought forward.
 */
export function buildBalanceSheet(
  asAt: IsoDate,
  year: { label: string; startDate: IsoDate } | null,
  ledgers: BalanceSheetLedger[],
  currentYearNetPaise: number,
): BalanceSheet {
  const rowsOf = (nature: LedgerNature, sign: 1 | -1) =>
    ledgers
      .filter((ledger) => ledger.nature === nature && ledger.balancePaise !== 0)
      .map((ledger) => ({
        id: ledger.id,
        ledgerId: ledger.id,
        name: ledger.name,
        groupName: ledger.groupName,
        amountPaise: sign * ledger.balancePaise,
      }))
      .sort((a, b) => a.groupName.localeCompare(b.groupName) || a.name.localeCompare(b.name));

  const totalProfit = -ledgers
    .filter((ledger) => ledger.nature === 'income' || ledger.nature === 'expense')
    .reduce((total, ledger) => total + ledger.balancePaise, 0);
  const broughtForwardPaise = totalProfit - currentYearNetPaise;
  const profitRows: BalanceSheetRow[] = [
    ...(broughtForwardPaise !== 0
      ? [
          {
            id: BROUGHT_FORWARD_ROW,
            ledgerId: null,
            name: 'Profit brought forward',
            groupName: 'Reserves and surplus',
            amountPaise: broughtForwardPaise,
          },
        ]
      : []),
    ...(currentYearNetPaise !== 0
      ? [
          {
            id: CURRENT_PROFIT_ROW,
            ledgerId: null,
            name: 'Profit for the current year',
            groupName: 'Reserves and surplus',
            amountPaise: currentYearNetPaise,
          },
        ]
      : []),
  ];

  const assets = section(rowsOf('asset', 1));
  const liabilities = section(rowsOf('liability', -1));
  const equity = section([...rowsOf('equity', -1), ...profitRows]);
  const liabilitiesAndEquityPaise = liabilities.totalPaise + equity.totalPaise;
  return {
    asAt,
    yearLabel: year?.label ?? null,
    yearStart: year?.startDate ?? null,
    assets,
    liabilities,
    equity,
    currentProfitPaise: currentYearNetPaise,
    broughtForwardPaise,
    liabilitiesAndEquityPaise,
    balanced: assets.totalPaise === liabilitiesAndEquityPaise,
  };
}
