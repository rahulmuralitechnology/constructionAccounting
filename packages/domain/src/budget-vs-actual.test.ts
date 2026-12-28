import { describe, expect, it } from 'vitest';
import { budgetVariancePercent, buildBudgetVsActual } from './budget-vs-actual';

describe('buildBudgetVsActual', () => {
  it('[FR-009] [evidence:unit_test] Ex 13: ₹5,00,000 budget vs ₹5,60,000 actual is ₹60,000 / 12% overspend', () => {
    const report = buildBudgetVsActual({
      budgets: { material: 50_000_000, labour: 20_000_000 },
      entries: [
        { category: 'material', amountPaise: 30_000_000 },
        { category: 'material', amountPaise: 26_000_000 },
        { category: 'labour', amountPaise: 15_000_000 },
      ],
      committed: { material: 1_000_000 },
    });
    const material = report.rows.find((row) => row.category === 'material')!;
    expect(material).toMatchObject({
      budgetPaise: 50_000_000,
      actualPaise: 56_000_000,
      committedPaise: 1_000_000,
      variancePaise: 6_000_000,
      variancePercent: 12,
      status: 'over',
      transactionCount: 2,
    });
    const labour = report.rows.find((row) => row.category === 'labour')!;
    expect(labour).toMatchObject({
      variancePaise: -5_000_000,
      variancePercent: -25,
      status: 'under',
    });
    expect(report.total).toMatchObject({
      budgetPaise: 70_000_000,
      actualPaise: 71_000_000,
      variancePaise: 1_000_000,
      variancePercent: 1.43,
      status: 'over',
      transactionCount: 3,
    });
  });

  it('handles zero budgets', () => {
    const report = buildBudgetVsActual({
      budgets: {},
      entries: [{ category: 'travel', amountPaise: 500 }],
    });
    const travel = report.rows.find((row) => row.category === 'travel')!;
    expect(travel.variancePercent).toBeNull();
    expect(travel.status).toBe('unbudgeted');
    expect(report.rows.find((row) => row.category === 'other')!.status).toBe('on_budget');
    expect(budgetVariancePercent(0, 0)).toBeNull();
    expect(budgetVariancePercent(300, 100)).toBe(33.33);
  });
});
