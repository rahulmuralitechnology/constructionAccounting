import {
  PROJECT_COST_CATEGORIES,
  type ProjectCategoryBudgets,
  type ProjectCostCategory,
} from './project';
import type { ProjectCostEntry } from './project-cost';

export type BudgetVarianceStatus = 'over' | 'under' | 'on_budget' | 'unbudgeted';

export interface BudgetVsActualRow {
  category: ProjectCostCategory | 'total';
  label: string;
  budgetPaise: number;
  actualPaise: number;
  /** Optional committed (unposted, approved/pending) amounts; 0 when not supplied. */
  committedPaise: number;
  /** actual − budget; positive means overspend. */
  variancePaise: number;
  /** variance / budget × 100 rounded to 2 dp; null when budget is 0. */
  variancePercent: number | null;
  status: BudgetVarianceStatus;
  transactionCount: number;
}

export interface BudgetVsActualReport {
  rows: BudgetVsActualRow[];
  total: BudgetVsActualRow;
}

export interface BudgetVsActualInput {
  budgets: Partial<ProjectCategoryBudgets>;
  entries: readonly Pick<ProjectCostEntry, 'category' | 'amountPaise'>[];
  committed?: Partial<Record<ProjectCostCategory, number>>;
}

export function budgetVariancePercent(budgetPaise: number, variancePaise: number): number | null {
  if (budgetPaise <= 0) return null;
  return Math.round((variancePaise / budgetPaise) * 10_000) / 100;
}

function makeRow(
  category: BudgetVsActualRow['category'],
  label: string,
  budgetPaise: number,
  actualPaise: number,
  committedPaise: number,
  transactionCount: number,
): BudgetVsActualRow {
  const variancePaise = actualPaise - budgetPaise;
  const status: BudgetVarianceStatus =
    budgetPaise <= 0
      ? actualPaise > 0
        ? 'unbudgeted'
        : 'on_budget'
      : variancePaise > 0
        ? 'over'
        : variancePaise < 0
          ? 'under'
          : 'on_budget';
  return {
    category,
    label,
    budgetPaise,
    actualPaise,
    committedPaise,
    variancePaise,
    variancePercent: budgetVariancePercent(budgetPaise, variancePaise),
    status,
    transactionCount,
  };
}

/** Budget vs actual (and optional committed) per cost category plus a total row. */
export function buildBudgetVsActual(input: BudgetVsActualInput): BudgetVsActualReport {
  const actual = new Map<ProjectCostCategory, { amount: number; count: number }>();
  for (const entry of input.entries) {
    const acc = actual.get(entry.category) ?? { amount: 0, count: 0 };
    acc.amount += entry.amountPaise;
    acc.count += 1;
    actual.set(entry.category, acc);
  }
  const rows = PROJECT_COST_CATEGORIES.map(({ value, label }) =>
    makeRow(
      value,
      label,
      input.budgets[value] ?? 0,
      actual.get(value)?.amount ?? 0,
      input.committed?.[value] ?? 0,
      actual.get(value)?.count ?? 0,
    ),
  );
  const sum = (key: 'budgetPaise' | 'actualPaise' | 'committedPaise' | 'transactionCount') =>
    rows.reduce((total, row) => total + row[key], 0);
  const total = makeRow(
    'total',
    'Total',
    sum('budgetPaise'),
    sum('actualPaise'),
    sum('committedPaise'),
    sum('transactionCount'),
  );
  return { rows, total };
}
