import type { AccountingPeriod, FinancialYear, ReportRange } from './financial-year';
import type { LedgerNature } from './ledger';

export interface ProfitLossLedger {
  id: string;
  name: string;
  groupName: string;
  nature: LedgerNature;
}

/** Posted debits and credits on one ledger in a date range. */
export interface Movement {
  debitPaise: number;
  creditPaise: number;
}

export interface ProfitLossRow {
  ledgerId: string;
  ledgerName: string;
  groupName: string;
  /** Income: credits less debits. Expenses: debits less credits. */
  amountPaise: number;
  comparePaise: number | null;
}

export interface ProfitLossSection {
  rows: ProfitLossRow[];
  totalPaise: number;
  compareTotalPaise: number | null;
}

export interface ProfitLoss {
  year: FinancialYear;
  /** The month reported, or null for the whole year. */
  period: AccountingPeriod | null;
  range: ReportRange;
  comparison: ReportRange | null;
  income: ProfitLossSection;
  expenses: ProfitLossSection;
  /** Income less expenses: positive is a profit. */
  netPaise: number;
  compareNetPaise: number | null;
}

function section(
  nature: 'income' | 'expense',
  ledgers: ProfitLossLedger[],
  current: Map<string, Movement>,
  compare: Map<string, Movement> | null,
): ProfitLossSection {
  const amount = (movement: Movement | undefined) =>
    !movement
      ? 0
      : nature === 'income'
        ? movement.creditPaise - movement.debitPaise
        : movement.debitPaise - movement.creditPaise;
  const rows = ledgers
    .filter((ledger) => ledger.nature === nature)
    .map((ledger) => ({
      ledgerId: ledger.id,
      ledgerName: ledger.name,
      groupName: ledger.groupName,
      amountPaise: amount(current.get(ledger.id)),
      comparePaise: compare ? amount(compare.get(ledger.id)) : null,
    }))
    .filter((row) => row.amountPaise !== 0 || (row.comparePaise ?? 0) !== 0)
    .sort(
      (a, b) => a.groupName.localeCompare(b.groupName) || a.ledgerName.localeCompare(b.ledgerName),
    );
  return {
    rows,
    totalPaise: rows.reduce((total, row) => total + row.amountPaise, 0),
    compareTotalPaise: compare
      ? rows.reduce((total, row) => total + (row.comparePaise ?? 0), 0)
      : null,
  };
}

/** Builds the income and expense statement from posted movements. */
export function buildProfitLoss(
  ledgers: ProfitLossLedger[],
  current: Map<string, Movement>,
  compare: Map<string, Movement> | null,
): Pick<ProfitLoss, 'income' | 'expenses' | 'netPaise' | 'compareNetPaise'> {
  const income = section('income', ledgers, current, compare);
  const expenses = section('expense', ledgers, current, compare);
  return {
    income,
    expenses,
    netPaise: income.totalPaise - expenses.totalPaise,
    compareNetPaise:
      income.compareTotalPaise === null || expenses.compareTotalPaise === null
        ? null
        : income.compareTotalPaise - expenses.compareTotalPaise,
  };
}

export const netLabel = (netPaise: number) => (netPaise < 0 ? 'Net loss' : 'Net profit');
