import {
  ACTUAL_EXPENSE_LINE_TYPE_LABELS,
  isActualExpenseLineType,
  isLineMissingReceipt,
  type ActualExpenseLineType,
  type ClaimLineType,
  type ClaimMethod,
} from './claim';
import { formatPaise } from './money';

const MAX_POLICY_PAISE = 10_000_000_000_00; // ₹10,00,00,00,000.00

export const EXPENSE_POLICY_SCOPE_TYPES = [
  { value: 'claim_line', label: 'TA/DA claim line' },
  { value: 'expense_category', label: 'Office expense category' },
] as const;

export type ExpensePolicyScopeType = (typeof EXPENSE_POLICY_SCOPE_TYPES)[number]['value'];

export const EXPENSE_POLICY_SCOPE_LABELS: Record<ExpensePolicyScopeType, string> = {
  claim_line: 'TA/DA claim line',
  expense_category: 'Office expense category',
};

const VALID_SCOPE_TYPES = new Set<string>(EXPENSE_POLICY_SCOPE_TYPES.map((item) => item.value));

export function isExpensePolicyScopeType(value: string): value is ExpensePolicyScopeType {
  return VALID_SCOPE_TYPES.has(value);
}

export interface ExpensePolicyRule {
  id: string;
  scopeType: ExpensePolicyScopeType;
  claimLineType: ActualExpenseLineType | null;
  gradeId: string | null;
  gradeCode: string | null;
  gradeName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  limitPaise: number | null;
  receiptRequired: boolean;
  receiptThresholdPaise: number;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ExpensePolicyInput {
  scopeType: ExpensePolicyScopeType;
  claimLineType?: ActualExpenseLineType | null;
  gradeId?: string | null;
  categoryId?: string | null;
  limitPaise?: number | null;
  receiptRequired?: boolean;
  receiptThresholdPaise?: number;
}

export interface ExpensePolicyUpdateInput {
  scopeType?: ExpensePolicyScopeType;
  claimLineType?: ActualExpenseLineType | null;
  gradeId?: string | null;
  categoryId?: string | null;
  limitPaise?: number | null;
  receiptRequired?: boolean;
  receiptThresholdPaise?: number;
  active?: boolean;
}

export type PolicyFlagCode = 'over_limit' | 'missing_required_receipt';
export type PolicyFlagSeverity = 'warning' | 'blocking';

export interface PolicyFlag {
  code: PolicyFlagCode;
  severity: PolicyFlagSeverity;
  lineNo: number | null;
  message: string;
}

export interface PolicyEvaluation {
  flags: PolicyFlag[];
  canSubmit: boolean;
  blockingReasons: string[];
}

export const EXPENSE_POLICY_AUDIT_FIELDS = {
  scope: 'Scope',
  target: 'Category / line type',
  grade: 'Employee grade',
  spendingLimit: 'Spending limit',
  mandatoryEvidence: 'Mandatory receipt',
  status: 'Status',
} as const;

export function expensePolicyTargetLabel(
  rule: Pick<ExpensePolicyRule, 'scopeType' | 'claimLineType' | 'categoryName'>,
): string {
  if (rule.scopeType === 'claim_line') {
    return rule.claimLineType
      ? ACTUAL_EXPENSE_LINE_TYPE_LABELS[rule.claimLineType]
      : 'All claim line types';
  }
  return rule.categoryName?.trim() || 'All office expense categories';
}

export function expensePolicyGradeLabel(
  rule: Pick<ExpensePolicyRule, 'scopeType' | 'gradeId' | 'gradeCode' | 'gradeName'>,
): string {
  if (rule.scopeType !== 'claim_line') return '—';
  if (!rule.gradeId) return 'All grades';
  const code = rule.gradeCode?.trim();
  const name = rule.gradeName?.trim();
  if (code && name) return `${code} · ${name}`;
  return code || name || 'Assigned grade';
}

export function expensePolicyLimitLabel(limitPaise: number | null): string {
  return limitPaise != null && limitPaise > 0 ? formatPaise(limitPaise) : 'No limit';
}

export function expensePolicyReceiptLabel(
  rule: Pick<ExpensePolicyRule, 'receiptRequired' | 'receiptThresholdPaise'>,
): string {
  if (!rule.receiptRequired) return 'Optional';
  if (rule.receiptThresholdPaise > 0) {
    return `Required from ${formatPaise(rule.receiptThresholdPaise)}`;
  }
  return 'Always required';
}

export function expensePolicyAuditView(rule: ExpensePolicyRule) {
  return {
    scope: EXPENSE_POLICY_SCOPE_LABELS[rule.scopeType],
    target: expensePolicyTargetLabel(rule),
    grade: expensePolicyGradeLabel(rule),
    spendingLimit: expensePolicyLimitLabel(rule.limitPaise),
    mandatoryEvidence: expensePolicyReceiptLabel(rule),
    status: rule.active ? 'Active' : 'Inactive',
  };
}

export function expensePolicyTargetKey(input: {
  scopeType: ExpensePolicyScopeType;
  claimLineType: ActualExpenseLineType | null;
  gradeId: string | null;
  categoryId: string | null;
}): string {
  if (input.scopeType === 'claim_line') {
    return `claim_line:${input.claimLineType ?? '*'}:${input.gradeId ?? '*'}`;
  }
  return `expense_category:${input.categoryId ?? '*'}`;
}

export function normalizeExpensePolicyInput(raw: ExpensePolicyInput): {
  scopeType: ExpensePolicyScopeType;
  claimLineType: ActualExpenseLineType | null;
  gradeId: string | null;
  categoryId: string | null;
  limitPaise: number | null;
  receiptRequired: boolean;
  receiptThresholdPaise: number;
} {
  const scopeType = raw.scopeType;
  const claimLineType = scopeType === 'claim_line' && raw.claimLineType ? raw.claimLineType : null;
  const gradeId =
    scopeType === 'claim_line' && raw.gradeId && raw.gradeId.trim() ? raw.gradeId.trim() : null;
  const categoryId =
    scopeType === 'expense_category' && raw.categoryId && raw.categoryId.trim()
      ? raw.categoryId.trim()
      : null;
  const limitPaise =
    raw.limitPaise === null || raw.limitPaise === undefined
      ? null
      : Number.isFinite(raw.limitPaise)
        ? Math.trunc(raw.limitPaise)
        : -1;
  const receiptRequired = Boolean(raw.receiptRequired);
  const receiptThresholdPaise = receiptRequired
    ? raw.receiptThresholdPaise === undefined
      ? 0
      : Number.isFinite(raw.receiptThresholdPaise)
        ? Math.trunc(raw.receiptThresholdPaise)
        : -1
    : 0;

  return {
    scopeType,
    claimLineType,
    gradeId,
    categoryId,
    limitPaise,
    receiptRequired,
    receiptThresholdPaise,
  };
}

export function validateExpensePolicyInput(
  rawInput: ExpensePolicyInput,
  existingRules: readonly Pick<
    ExpensePolicyRule,
    'id' | 'scopeType' | 'claimLineType' | 'gradeId' | 'categoryId'
  >[] = [],
  excludeId?: string,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!rawInput || !isExpensePolicyScopeType(String(rawInput.scopeType ?? ''))) {
    errors.scopeType =
      'Choose whether this policy applies to TA/DA claim lines or office expenses.';
    return errors;
  }

  if (
    rawInput.scopeType === 'claim_line' &&
    rawInput.claimLineType !== null &&
    rawInput.claimLineType !== undefined &&
    String(rawInput.claimLineType) !== '' &&
    !isActualExpenseLineType(String(rawInput.claimLineType))
  ) {
    errors.claimLineType = 'Choose a valid actual expense line type, or leave it for all types.';
  }

  const input = normalizeExpensePolicyInput(rawInput);

  if (input.limitPaise !== null) {
    if (
      !Number.isSafeInteger(input.limitPaise) ||
      input.limitPaise <= 0 ||
      input.limitPaise > MAX_POLICY_PAISE
    ) {
      errors.limitPaise = 'Enter a spending limit above zero, or leave it blank.';
    }
  }

  if (input.receiptRequired) {
    if (
      !Number.isSafeInteger(input.receiptThresholdPaise) ||
      input.receiptThresholdPaise < 0 ||
      input.receiptThresholdPaise > MAX_POLICY_PAISE
    ) {
      errors.receiptThresholdPaise = 'Enter a non-negative receipt threshold.';
    }
  }

  if (input.limitPaise === null && !input.receiptRequired && !errors.limitPaise) {
    errors.controls = 'Configure a spending limit, mandatory receipt rule, or both.';
  }

  const key = expensePolicyTargetKey(input);
  const duplicate = existingRules.some(
    (rule) => rule.id !== excludeId && expensePolicyTargetKey(rule) === key,
  );
  if (duplicate) {
    errors.target =
      input.scopeType === 'claim_line'
        ? 'A policy rule already exists for this claim line type and employee grade.'
        : 'A policy rule already exists for this office expense category.';
  }

  return errors;
}

export function validateExpensePolicyUpdate(
  current: ExpensePolicyRule,
  update: ExpensePolicyUpdateInput,
  existingRules: readonly Pick<
    ExpensePolicyRule,
    'id' | 'scopeType' | 'claimLineType' | 'gradeId' | 'categoryId'
  >[] = [],
): Record<string, string> {
  const scopeType = update.scopeType !== undefined ? update.scopeType : current.scopeType;
  const merged: ExpensePolicyInput = {
    scopeType,
    claimLineType:
      scopeType === 'claim_line'
        ? update.claimLineType !== undefined
          ? update.claimLineType
          : current.scopeType === 'claim_line'
            ? current.claimLineType
            : null
        : null,
    gradeId:
      scopeType === 'claim_line'
        ? update.gradeId !== undefined
          ? update.gradeId
          : current.scopeType === 'claim_line'
            ? current.gradeId
            : null
        : null,
    categoryId:
      scopeType === 'expense_category'
        ? update.categoryId !== undefined
          ? update.categoryId
          : current.scopeType === 'expense_category'
            ? current.categoryId
            : null
        : null,
    limitPaise: update.limitPaise !== undefined ? update.limitPaise : current.limitPaise,
    receiptRequired:
      update.receiptRequired !== undefined ? update.receiptRequired : current.receiptRequired,
    receiptThresholdPaise:
      update.receiptThresholdPaise !== undefined
        ? update.receiptThresholdPaise
        : current.receiptThresholdPaise,
  };
  return validateExpensePolicyInput(merged, existingRules, current.id);
}

export function sortExpensePolicies<T extends ExpensePolicyRule>(rules: readonly T[]): T[] {
  return [...rules].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.scopeType !== b.scopeType) return a.scopeType === 'claim_line' ? -1 : 1;
    const targetA = expensePolicyTargetLabel(a);
    const targetB = expensePolicyTargetLabel(b);
    const targetCompare = targetA.localeCompare(targetB);
    if (targetCompare !== 0) return targetCompare;
    const gradeA = expensePolicyGradeLabel(a);
    const gradeB = expensePolicyGradeLabel(b);
    return gradeA.localeCompare(gradeB);
  });
}

/**
 * Resolves the single most specific active policy rule for an actual claim line:
 * 1. exact lineType + exact employee grade
 * 2. exact lineType + all grades (gradeId = null)
 * 3. all line types (claimLineType = null) + exact employee grade
 * 4. all line types (claimLineType = null) + all grades (gradeId = null)
 */
export function findApplicableClaimLinePolicy(
  rules: readonly ExpensePolicyRule[],
  lineType: ClaimLineType,
  employeeGradeId: string | null,
): ExpensePolicyRule | null {
  if (!isActualExpenseLineType(lineType)) return null;
  let best: ExpensePolicyRule | null = null;
  let bestRank = 99;

  for (const rule of rules) {
    if (!rule.active || rule.scopeType !== 'claim_line') continue;
    if (rule.claimLineType !== null && rule.claimLineType !== lineType) continue;
    if (rule.gradeId !== null && rule.gradeId !== employeeGradeId) continue;

    let rank = 4;
    if (rule.claimLineType === lineType && rule.gradeId !== null) rank = 1;
    else if (rule.claimLineType === lineType && rule.gradeId === null) rank = 2;
    else if (rule.claimLineType === null && rule.gradeId !== null) rank = 3;

    if (rank < bestRank) {
      best = rule;
      bestRank = rank;
      if (rank === 1) break;
    }
  }

  return best;
}

export interface ClaimPolicyLineInput {
  lineNo?: number;
  lineType: ClaimLineType;
  amountPaise: number;
  receiptAttachmentId?: string | null;
  hasPendingReceipt?: boolean;
  missingReceipt?: boolean;
}

export function evaluateClaimPolicy(
  claim: {
    method: ClaimMethod;
    lines: readonly ClaimPolicyLineInput[];
  },
  employeeGradeId: string | null,
  rules: readonly ExpensePolicyRule[],
): PolicyEvaluation {
  if (claim.method !== 'actual' || rules.length === 0) {
    return { flags: [], canSubmit: true, blockingReasons: [] };
  }

  const flags: PolicyFlag[] = [];
  const blockingReasons: string[] = [];

  claim.lines.forEach((line, index) => {
    const lineNo = line.lineNo ?? index + 1;
    if (!isActualExpenseLineType(line.lineType)) return;
    if (!Number.isFinite(line.amountPaise) || line.amountPaise <= 0) return;

    const rule = findApplicableClaimLinePolicy(rules, line.lineType, employeeGradeId);
    if (!rule) return;

    const lineLabel = ACTUAL_EXPENSE_LINE_TYPE_LABELS[line.lineType];
    const gradePrefix = rule.gradeCode?.trim() ? `Grade ${rule.gradeCode.trim()} ` : '';

    if (rule.limitPaise !== null && line.amountPaise > rule.limitPaise) {
      const limitOwner = rule.gradeCode?.trim()
        ? `Grade ${rule.gradeCode.trim()} limit`
        : 'policy limit';
      flags.push({
        code: 'over_limit',
        severity: 'warning',
        lineNo,
        message: `Line ${lineNo}: ${lineLabel} ${formatPaise(line.amountPaise)} exceeds ${limitOwner} of ${formatPaise(rule.limitPaise)}`,
      });
    }

    if (rule.receiptRequired && line.amountPaise >= rule.receiptThresholdPaise) {
      const missingReceipt =
        typeof line.missingReceipt === 'boolean'
          ? line.missingReceipt
          : isLineMissingReceipt(line, claim.method);
      if (missingReceipt) {
        const message =
          rule.receiptThresholdPaise > 0
            ? `Line ${lineNo}: Receipt required for ${gradePrefix}${lineLabel} expenses of ${formatPaise(rule.receiptThresholdPaise)} or more (${formatPaise(line.amountPaise)} claimed)`
            : `Line ${lineNo}: Receipt required for ${gradePrefix}${lineLabel} expenses (${formatPaise(line.amountPaise)} claimed)`;
        flags.push({
          code: 'missing_required_receipt',
          severity: 'blocking',
          lineNo,
          message,
        });
        blockingReasons.push(message);
      }
    }
  });

  return {
    flags,
    canSubmit: blockingReasons.length === 0,
    blockingReasons,
  };
}

/**
 * Resolves the single most specific active policy rule for an office expense category:
 * 1. exact categoryId
 * 2. all categories (categoryId = null)
 */
export function findApplicableExpenseCategoryPolicy(
  rules: readonly ExpensePolicyRule[],
  categoryId: string,
): ExpensePolicyRule | null {
  let fallback: ExpensePolicyRule | null = null;
  for (const rule of rules) {
    if (!rule.active || rule.scopeType !== 'expense_category') continue;
    if (rule.categoryId === categoryId) return rule;
    if (rule.categoryId === null && !fallback) fallback = rule;
  }
  return fallback;
}

export function evaluateOfficeExpensePolicy(
  expense: {
    categoryId: string;
    categoryName?: string | null;
    amountPaise: number;
  },
  rules: readonly ExpensePolicyRule[],
  attachmentCount: number,
): PolicyEvaluation {
  if (rules.length === 0 || !expense.categoryId || expense.amountPaise <= 0) {
    return { flags: [], canSubmit: true, blockingReasons: [] };
  }

  const rule = findApplicableExpenseCategoryPolicy(rules, expense.categoryId);
  if (!rule) {
    return { flags: [], canSubmit: true, blockingReasons: [] };
  }

  const categoryLabel =
    expense.categoryName?.trim() || rule.categoryName?.trim() || 'Office expense';
  const flags: PolicyFlag[] = [];
  const blockingReasons: string[] = [];

  if (rule.limitPaise !== null && expense.amountPaise > rule.limitPaise) {
    flags.push({
      code: 'over_limit',
      severity: 'warning',
      lineNo: null,
      message: `${categoryLabel} ${formatPaise(expense.amountPaise)} exceeds policy limit of ${formatPaise(rule.limitPaise)}`,
    });
  }

  if (
    rule.receiptRequired &&
    expense.amountPaise >= rule.receiptThresholdPaise &&
    attachmentCount <= 0
  ) {
    const message =
      rule.receiptThresholdPaise > 0
        ? `Receipt required for ${categoryLabel} expenses of ${formatPaise(rule.receiptThresholdPaise)} or more (${formatPaise(expense.amountPaise)})`
        : `Receipt required for ${categoryLabel} expenses (${formatPaise(expense.amountPaise)})`;
    flags.push({
      code: 'missing_required_receipt',
      severity: 'blocking',
      lineNo: null,
      message,
    });
    blockingReasons.push(message);
  }

  return {
    flags,
    canSubmit: blockingReasons.length === 0,
    blockingReasons,
  };
}
