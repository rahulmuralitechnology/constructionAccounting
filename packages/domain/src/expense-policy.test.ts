import { describe, expect, it } from 'vitest';

import {
  evaluateClaimPolicy,
  evaluateOfficeExpensePolicy,
  expensePolicyLimitLabel,
  expensePolicyReceiptLabel,
  expensePolicyTargetLabel,
  findApplicableClaimLinePolicy,
  validateExpensePolicyInput,
  type ExpensePolicyRule,
} from './expense-policy';

function makeRule(overrides: Partial<ExpensePolicyRule> & { id: string }): ExpensePolicyRule {
  return {
    id: overrides.id,
    scopeType: overrides.scopeType ?? 'claim_line',
    claimLineType: overrides.claimLineType ?? null,
    gradeId: overrides.gradeId ?? null,
    gradeCode: overrides.gradeCode ?? null,
    gradeName: overrides.gradeName ?? null,
    categoryId: overrides.categoryId ?? null,
    categoryName: overrides.categoryName ?? null,
    limitPaise: overrides.limitPaise ?? null,
    receiptRequired: overrides.receiptRequired ?? false,
    receiptThresholdPaise: overrides.receiptThresholdPaise ?? 0,
    active: overrides.active ?? true,
    createdAt: overrides.createdAt ?? '2026-11-15T00:00:00.000Z',
  };
}

describe('expense policy domain', () => {
  it('preserves 100% backward compatibility when no policy rules exist', () => {
    const claimResult = evaluateClaimPolicy(
      {
        method: 'actual',
        lines: [
          {
            lineNo: 1,
            lineType: 'accommodation',
            amountPaise: 450_000,
            receiptAttachmentId: null,
          },
        ],
      },
      'grade-g1',
      [],
    );
    expect(claimResult).toEqual({
      flags: [],
      canSubmit: true,
      blockingReasons: [],
    });

    const expenseResult = evaluateOfficeExpensePolicy(
      { categoryId: 'cat-supplies', categoryName: 'Supplies', amountPaise: 800_000 },
      [],
      0,
    );
    expect(expenseResult).toEqual({
      flags: [],
      canSubmit: true,
      blockingReasons: [],
    });
  });

  it('resolves claim line policies from most specific (lineType + grade) to generic fallback', () => {
    const rules: ExpensePolicyRule[] = [
      makeRule({ id: 'r-global', claimLineType: null, gradeId: null, limitPaise: 100_000 }),
      makeRule({
        id: 'r-grade-all',
        claimLineType: null,
        gradeId: 'g1',
        gradeCode: 'G1',
        limitPaise: 200_000,
      }),
      makeRule({
        id: 'r-accom-all',
        claimLineType: 'accommodation',
        gradeId: null,
        limitPaise: 250_000,
      }),
      makeRule({
        id: 'r-accom-g1',
        claimLineType: 'accommodation',
        gradeId: 'g1',
        gradeCode: 'G1',
        limitPaise: 300_000,
      }),
      makeRule({
        id: 'r-inactive',
        claimLineType: 'accommodation',
        gradeId: 'g1',
        limitPaise: 50_000,
        active: false,
      }),
    ];

    expect(findApplicableClaimLinePolicy(rules, 'accommodation', 'g1')?.id).toBe('r-accom-g1');
    expect(findApplicableClaimLinePolicy(rules, 'accommodation', 'g2')?.id).toBe('r-accom-all');
    expect(findApplicableClaimLinePolicy(rules, 'meals', 'g1')?.id).toBe('r-grade-all');
    expect(findApplicableClaimLinePolicy(rules, 'meals', 'g2')?.id).toBe('r-global');
  });

  it('flags over-limit as warning and missing required receipt as blocking, respecting receipt thresholds', () => {
    const rules: ExpensePolicyRule[] = [
      makeRule({
        id: 'r-accom-g1',
        scopeType: 'claim_line',
        claimLineType: 'accommodation',
        gradeId: 'g1',
        gradeCode: 'G1',
        gradeName: 'Senior Engineer',
        limitPaise: 300_000,
        receiptRequired: true,
        receiptThresholdPaise: 50_000,
      }),
      makeRule({
        id: 'r-taxi-all',
        scopeType: 'claim_line',
        claimLineType: 'taxi',
        gradeId: null,
        limitPaise: 100_000,
        receiptRequired: true,
        receiptThresholdPaise: 50_000,
      }),
    ];

    // Unreceipted ₹4,500 accommodation (over limit + missing required receipt) + ₹300 taxi (under ₹500 receipt threshold)
    const unreceiptedEval = evaluateClaimPolicy(
      {
        method: 'actual',
        lines: [
          { lineNo: 1, lineType: 'accommodation', amountPaise: 450_000, receiptAttachmentId: null },
          { lineNo: 2, lineType: 'taxi', amountPaise: 30_000, receiptAttachmentId: null },
        ],
      },
      'g1',
      rules,
    );

    expect(unreceiptedEval.canSubmit).toBe(false);
    expect(unreceiptedEval.flags).toHaveLength(2);
    expect(unreceiptedEval.flags[0]).toMatchObject({
      code: 'over_limit',
      severity: 'warning',
      lineNo: 1,
    });
    expect(unreceiptedEval.flags[0]?.message).toContain(
      'Accommodation ₹4,500.00 exceeds Grade G1 limit of ₹3,000.00',
    );
    expect(unreceiptedEval.flags[1]).toMatchObject({
      code: 'missing_required_receipt',
      severity: 'blocking',
      lineNo: 1,
    });

    // Once receipt is attached to line 1, blocking violation clears while over-limit warning remains
    const receiptedEval = evaluateClaimPolicy(
      {
        method: 'actual',
        lines: [
          {
            lineNo: 1,
            lineType: 'accommodation',
            amountPaise: 450_000,
            receiptAttachmentId: 'att-hotel-1',
          },
          { lineNo: 2, lineType: 'taxi', amountPaise: 30_000, receiptAttachmentId: null },
        ],
      },
      'g1',
      rules,
    );

    expect(receiptedEval.canSubmit).toBe(true);
    expect(receiptedEval.blockingReasons).toHaveLength(0);
    expect(receiptedEval.flags).toHaveLength(1);
    expect(receiptedEval.flags[0]).toMatchObject({
      code: 'over_limit',
      severity: 'warning',
      lineNo: 1,
    });
  });

  it('evaluates office expense category policies with limit warning and mandatory receipt blocking', () => {
    const rules: ExpensePolicyRule[] = [
      makeRule({
        id: 'r-supplies',
        scopeType: 'expense_category',
        categoryId: 'cat-supplies',
        categoryName: 'Supplies',
        limitPaise: 500_000,
        receiptRequired: true,
        receiptThresholdPaise: 0,
      }),
    ];

    const missingReceipt = evaluateOfficeExpensePolicy(
      { categoryId: 'cat-supplies', categoryName: 'Supplies', amountPaise: 620_000 },
      rules,
      0,
    );
    expect(missingReceipt.canSubmit).toBe(false);
    expect(missingReceipt.flags.map((f) => f.code)).toEqual([
      'over_limit',
      'missing_required_receipt',
    ]);

    const withReceipt = evaluateOfficeExpensePolicy(
      { categoryId: 'cat-supplies', categoryName: 'Supplies', amountPaise: 620_000 },
      rules,
      1,
    );
    expect(withReceipt.canSubmit).toBe(true);
    expect(withReceipt.flags.map((f) => f.code)).toEqual(['over_limit']);
    expect(withReceipt.flags[0]?.message).toBe(
      'Supplies ₹6,200.00 exceeds policy limit of ₹5,000.00',
    );
  });

  it('validates policy rule input and rejects empty controls or duplicate targets', () => {
    expect(
      validateExpensePolicyInput({
        scopeType: 'claim_line',
        claimLineType: 'taxi',
        limitPaise: null,
        receiptRequired: false,
      }),
    ).toHaveProperty('controls');

    const existing = [
      makeRule({
        id: 'r1',
        scopeType: 'claim_line',
        claimLineType: 'accommodation',
        gradeId: 'g1',
        limitPaise: 300_000,
      }),
    ];
    expect(
      validateExpensePolicyInput(
        {
          scopeType: 'claim_line',
          claimLineType: 'accommodation',
          gradeId: 'g1',
          limitPaise: 400_000,
        },
        existing,
      ),
    ).toHaveProperty('target');

    expect(
      expensePolicyTargetLabel(
        makeRule({ id: 'r1', scopeType: 'claim_line', claimLineType: 'accommodation' }),
      ),
    ).toBe('Accommodation');
    expect(expensePolicyLimitLabel(300_000)).toBe('₹3,000.00');
    expect(
      expensePolicyReceiptLabel({ receiptRequired: true, receiptThresholdPaise: 50_000 }),
    ).toBe('Required from ₹500.00');
  });
});
