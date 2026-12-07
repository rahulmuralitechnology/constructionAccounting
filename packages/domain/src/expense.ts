import type { ApprovalRequest } from './approval';
import { GST_RATES, lineTax } from './bill';
import { validateBillableFields, type BillableStatus } from './billable';
import type { LineDimensions } from './dimension';
import type { PolicyFlag } from './expense-policy';
import type { IsoDate } from './financial-year';
import { gstinError, splitGst } from './gst';
import { isIndianStateCode } from './india';
import type { LedgerNature } from './ledger';
import { isProjectCostCategory, type ProjectCostCategory } from './project';
import { lineTaxFromBp, MAX_TAX_RATE_BP } from './tax-code';
import { MAX_LINE_PAISE, type VoucherLineInput, type VoucherType } from './voucher';

/** Built-in office expense categories seeded idempotently for every company (Req 8.1). */
export const BUILT_IN_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Water',
  'Internet',
  'Telephone',
  'Stationery',
  'Repairs',
  'Cleaning',
  'Subscriptions',
  'Supplies',
] as const;

export type BuiltInExpenseCategoryName = (typeof BUILT_IN_EXPENSE_CATEGORIES)[number];

export interface ExpenseCategory {
  id: string;
  name: string;
  isSystem: boolean;
  active: boolean;
  defaultLedgerId: string | null;
  defaultLedgerName: string | null;
  defaultDepartmentId: string | null;
  defaultDepartmentName: string | null;
  defaultProjectId: string | null;
  defaultProjectName: string | null;
  defaultSiteId: string | null;
  defaultSiteName: string | null;
  defaultTaxCodeId?: string | null;
  defaultTaxCodeCode?: string | null;
  defaultTaxCodeName?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface ExpenseCategoryInput {
  name: string;
  defaultLedgerId?: string | null;
  defaultDepartmentId?: string | null;
  defaultProjectId?: string | null;
  defaultSiteId?: string | null;
  defaultTaxCodeId?: string | null;
}

export interface ExpenseCategoryUpdateInput {
  name?: string;
  defaultLedgerId?: string | null;
  defaultDepartmentId?: string | null;
  defaultProjectId?: string | null;
  defaultSiteId?: string | null;
  defaultTaxCodeId?: string | null;
  active?: boolean;
}

export interface ExpenseCategoryTargetFields {
  expenseLedgerId: string;
  departmentId: string | null;
  projectId: string | null;
  siteId: string | null;
}

export type ExpenseCategoryDefaultsSource = Pick<
  ExpenseCategory,
  'defaultLedgerId' | 'defaultDepartmentId' | 'defaultProjectId' | 'defaultSiteId'
>;

export type OfficeExpenseStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'posted';

export const OFFICE_EXPENSE_STATUS_LABELS: Record<OfficeExpenseStatus, string> = {
  draft: 'Draft',
  submitted: 'Draft',
  approved: 'Ready to post',
  rejected: 'Cancelled',
  posted: 'Posted',
};

export interface OfficeExpenseInput {
  expenseDate: IsoDate;
  categoryId: string;
  expenseLedgerId: string;
  partyId: string | null;
  vendorName: string;
  reference: string;
  description: string;
  narration: string;
  amountPaise: number;
  taxRate: number;
  taxCodeId?: string | null;
  taxRateBp?: number | null;
  vendorGstin?: string;
  placeOfSupply?: string;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string;
  departmentId: string | null;
  projectId: string | null;
  siteId: string | null;
  costCategory?: ProjectCostCategory | null;
  billableStatus?: BillableStatus;
  clientId?: string | null;
}

export interface OfficeExpenseSummary {
  id: string;
  expenseNumber: string;
  expenseDate: IsoDate;
  categoryId: string;
  categoryName: string;
  expenseLedgerId: string;
  expenseLedgerName: string;
  partyId: string | null;
  partyName: string | null;
  vendorName: string;
  payeeLabel: string;
  reference: string;
  description: string;
  status: OfficeExpenseStatus;
  amountPaise: number;
  taxRate: number;
  taxCodeId?: string | null;
  taxRateBp?: number | null;
  taxCodeCode?: string | null;
  taxCodeName?: string | null;
  taxPaise: number;
  vendorGstin?: string;
  placeOfSupply?: string;
  interState?: boolean;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string;
  eligibleInputTaxPaise?: number;
  ineligibleInputTaxPaise?: number;
  totalPaise: number;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  costCategory?: ProjectCostCategory | null;
  billableStatus: BillableStatus;
  clientId: string | null;
  clientName: string | null;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  attachmentCount?: number;
  policyFlags?: PolicyFlag[];
  voucher: { id: string; number: string | null } | null;
}

export interface OfficeExpense extends OfficeExpenseSummary {
  companyGstin?: string;
  narration: string;
  paidFromLedgerId: string | null;
  paidFromLedgerName: string | null;
  taxLedgerId: string | null;
  taxLedgerName: string | null;
  createdAt: string;
  updatedAt?: string;
  approval: ApprovalRequest | null;
}

export interface OfficeExpensePostingAccounts {
  paidFromLedgerId: string;
  taxLedgerId: string | null;
}

/** "EXP-00001" for the first office expense of a company. */
export const formatExpenseNumber = (sequence: number): string =>
  `EXP-${String(sequence).padStart(5, '0')}`;

const BUILT_IN_ORDER = new Map<string, number>(
  BUILT_IN_EXPENSE_CATEGORIES.map((name, index) => [name.toLowerCase(), index]),
);

/** Orders built-in categories in canonical Req 8.1 order, followed by custom categories A–Z. */
export function sortExpenseCategories<T extends Pick<ExpenseCategory, 'name' | 'isSystem'>>(
  categories: readonly T[],
): T[] {
  return [...categories].sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    if (a.isSystem && b.isSystem) {
      const orderA = BUILT_IN_ORDER.get(a.name.toLowerCase()) ?? 999;
      const orderB = BUILT_IN_ORDER.get(b.name.toLowerCase()) ?? 999;
      if (orderA !== orderB) return orderA - orderB;
    }
    return a.name.localeCompare(b.name);
  });
}

/** The sequence after the highest existing office expense number. */
export function nextExpenseNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = /^EXP-(\d+)$/.exec(number);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatExpenseNumber(highest + 1);
}

export function expenseTotals(
  amountPaise: number,
  taxRate: number,
  taxRateBp?: number | null,
  gst?: { interState?: boolean; inputTaxEligible?: boolean },
): {
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  eligibleInputTaxPaise?: number;
  ineligibleInputTaxPaise?: number;
} {
  const safeAmount = Number.isInteger(amountPaise) && amountPaise > 0 ? amountPaise : 0;
  let taxPaise: number;
  if (taxRateBp !== undefined && taxRateBp !== null) {
    const safeBp =
      Number.isSafeInteger(taxRateBp) && taxRateBp >= 0 && taxRateBp <= MAX_TAX_RATE_BP
        ? taxRateBp
        : 0;
    taxPaise = lineTaxFromBp(safeAmount, safeBp);
  } else {
    const safeTaxRate = (GST_RATES as readonly number[]).includes(taxRate) ? taxRate : 0;
    taxPaise = lineTax(safeAmount, safeTaxRate);
  }
  const base = {
    amountPaise: safeAmount,
    taxPaise,
    totalPaise: safeAmount + taxPaise,
  };
  if (!gst) return base;
  const inputTaxEligible = gst.inputTaxEligible ?? true;
  return {
    ...base,
    ...splitGst(taxPaise, Boolean(gst.interState)),
    eligibleInputTaxPaise: inputTaxEligible ? taxPaise : 0,
    ineligibleInputTaxPaise: inputTaxEligible ? 0 : taxPaise,
  };
}

export function expensePayeeLabel(input: {
  partyName?: string | null;
  vendorName?: string | null;
}): string {
  return input.partyName?.trim() || input.vendorName?.trim() || '';
}

export function expenseApprovalTitle(expense: {
  expenseNumber: string;
  categoryName: string;
  description: string;
  payeeLabel?: string;
}): string {
  const payee = expense.payeeLabel?.trim();
  const detail = payee ? `${expense.description} (${payee})` : expense.description;
  return `${expense.expenseNumber} — ${expense.categoryName}: ${detail}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

export const EXPENSE_CATEGORY_AUDIT_FIELDS = {
  name: 'Name',
  defaultLedgerName: 'Default expense ledger',
  defaultDepartmentName: 'Default department',
  defaultProjectName: 'Default project',
  defaultSiteName: 'Default site',
  defaultTaxCodeName: 'Default tax code',
  status: 'Status',
} as const;

export function expenseCategoryAuditView(
  category: Pick<
    ExpenseCategory,
    | 'name'
    | 'active'
    | 'defaultLedgerName'
    | 'defaultDepartmentName'
    | 'defaultProjectName'
    | 'defaultSiteName'
    | 'defaultTaxCodeName'
  >,
) {
  return {
    name: category.name,
    defaultLedgerName: category.defaultLedgerName,
    defaultDepartmentName: category.defaultDepartmentName,
    defaultProjectName: category.defaultProjectName,
    defaultSiteName: category.defaultSiteName,
    defaultTaxCodeName: category.defaultTaxCodeName ?? null,
    status: category.active ? 'Active' : 'Inactive',
  };
}

export function validateExpenseCategory(
  input: ExpenseCategoryInput,
  existingNames: readonly string[] = [],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmed = input.name.trim();
  if (!trimmed) {
    errors.name = 'Enter the category name.';
    return errors;
  }
  if (trimmed.length > 80) {
    errors.name = 'Use at most 80 characters.';
    return errors;
  }
  const normalized = trimmed.toLowerCase();
  if (existingNames.some((existing) => existing.trim().toLowerCase() === normalized)) {
    errors.name = 'A category with this name already exists.';
  }
  return errors;
}

export function validateExpenseCategoryUpdate(
  current: Pick<ExpenseCategory, 'name' | 'isSystem'>,
  input: ExpenseCategoryUpdateInput,
  otherExistingNames: readonly string[] = [],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed) {
      errors.name = 'Enter the category name.';
      return errors;
    }
    if (trimmed.length > 80) {
      errors.name = 'Use at most 80 characters.';
      return errors;
    }
    if (current.isSystem && trimmed !== current.name) {
      errors.name = 'Built-in expense category names cannot be changed.';
      return errors;
    }
    const normalized = trimmed.toLowerCase();
    if (otherExistingNames.some((existing) => existing.trim().toLowerCase() === normalized)) {
      errors.name = 'A category with this name already exists.';
    }
  }
  if (current.isSystem && input.active === false) {
    errors.active = 'Built-in expense categories cannot be deactivated.';
  }
  return errors;
}

/**
 * Auto-fills the mapped expense ledger and optional default department, project, and site when
 * choosing or switching an expense category on an expense form (Req 8.2).
 *
 * - Any default configured on `nextCategory` is applied.
 * - When `nextCategory` has no default for a field (`null`), a value previously auto-filled from
 *   `previousCategory` is cleared, while an unrelated manual selection is preserved.
 */
export function applyCategoryDefaults(
  nextCategory: ExpenseCategoryDefaultsSource | null,
  current: ExpenseCategoryTargetFields,
  previousCategory: ExpenseCategoryDefaultsSource | null = null,
): ExpenseCategoryTargetFields {
  const resolveLedger = (): string => {
    if (nextCategory?.defaultLedgerId) return nextCategory.defaultLedgerId;
    if (
      previousCategory?.defaultLedgerId &&
      current.expenseLedgerId === previousCategory.defaultLedgerId
    ) {
      return '';
    }
    return current.expenseLedgerId;
  };

  const resolveOptional = (
    currentVal: string | null,
    nextDefault: string | null | undefined,
    prevDefault: string | null | undefined,
  ): string | null => {
    if (nextDefault) return nextDefault;
    if (prevDefault && currentVal === prevDefault) return null;
    return currentVal;
  };

  return {
    expenseLedgerId: resolveLedger(),
    departmentId: resolveOptional(
      current.departmentId,
      nextCategory?.defaultDepartmentId,
      previousCategory?.defaultDepartmentId,
    ),
    projectId: resolveOptional(
      current.projectId,
      nextCategory?.defaultProjectId,
      previousCategory?.defaultProjectId,
    ),
    siteId: resolveOptional(
      current.siteId,
      nextCategory?.defaultSiteId,
      previousCategory?.defaultSiteId,
    ),
  };
}

export function validateOfficeExpense(input: OfficeExpenseInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.expenseDate)) errors.expenseDate = 'Enter the expense date.';
  if (!input.categoryId.trim()) errors.categoryId = 'Choose an expense category.';
  if (!input.expenseLedgerId.trim()) errors.expenseLedgerId = 'Choose an expense ledger.';

  const description = input.description.trim();
  if (!description) errors.description = 'Describe the expense.';
  else if (description.length > 300) errors.description = 'Use at most 300 characters.';

  if (input.vendorName.trim().length > 200) {
    errors.vendorName = 'Use at most 200 characters.';
  }
  if (input.reference.trim().length > 80) {
    errors.reference = 'Use at most 80 characters.';
  }
  if (input.narration.trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  const gstinProblem = gstinError(input.vendorGstin);
  if (gstinProblem) errors.vendorGstin = gstinProblem;
  const placeOfSupply = (input.placeOfSupply ?? '').trim();
  if (placeOfSupply && !isIndianStateCode(placeOfSupply)) {
    errors.placeOfSupply = 'Choose the state of the place of supply.';
  }
  if ((input.inputTaxIneligibleReason ?? '').trim().length > 300) {
    errors.inputTaxIneligibleReason = 'Use at most 300 characters.';
  }

  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter a positive expense amount.';
  } else if (input.amountPaise > MAX_LINE_PAISE) {
    errors.amountPaise = 'Keep the amount within ₹1,00,00,00,000.';
  }

  if (input.taxCodeId) {
    if (
      input.taxRateBp !== undefined &&
      input.taxRateBp !== null &&
      (!Number.isSafeInteger(input.taxRateBp) ||
        input.taxRateBp < 0 ||
        input.taxRateBp > MAX_TAX_RATE_BP)
    ) {
      errors.taxRate = 'Choose a valid tax rate from 0% to 100%.';
    }
  } else {
    if (input.taxRateBp !== undefined && input.taxRateBp !== null) {
      errors.taxCodeId = 'Choose a tax code for this rate.';
    }
    if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
      errors.taxRate = 'Choose a valid GST rate.';
    }
  }

  if (!errors.amountPaise && !errors.taxRate) {
    const resolvedBp = input.taxCodeId
      ? (input.taxRateBp ??
        (Number.isFinite(input.taxRate) ? Math.round(input.taxRate * 100) : 0))
      : undefined;
    const totals = expenseTotals(input.amountPaise, input.taxRate, resolvedBp);
    if (totals.totalPaise > MAX_LINE_PAISE) {
      errors.amountPaise = 'Keep the total expense within ₹1,00,00,00,000.';
    }
  }

  Object.assign(errors, validateBillableFields(input));
  if (
    input.costCategory !== undefined &&
    input.costCategory !== null &&
    !isProjectCostCategory(input.costCategory)
  ) {
    errors.costCategory = 'Choose a valid cost category.';
  }

  return errors;
}

export function validateOfficeExpensePosting(
  expense: Pick<OfficeExpense, 'status' | 'taxPaise' | 'expenseLedgerId'>,
  accounts: OfficeExpensePostingAccounts,
  ledgersById: ReadonlyMap<string, { id: string; nature: LedgerNature }>,
): { statusError: string | null; fieldErrors: Record<string, string> } {
  if (expense.status === 'posted') {
    return { statusError: 'This office expense is already posted.', fieldErrors: {} };
  }
  if (expense.status !== 'approved') {
    return { statusError: 'Approve the office expense before posting it.', fieldErrors: {} };
  }

  const fieldErrors: Record<string, string> = {};
  const settlementId = accounts.paidFromLedgerId.trim();
  const settlement = settlementId ? ledgersById.get(settlementId) : undefined;
  if (!settlementId || !settlement) {
    fieldErrors.paidFromLedgerId = 'Choose the cash, bank or payable ledger.';
  } else if (settlement.nature !== 'asset' && settlement.nature !== 'liability') {
    fieldErrors.paidFromLedgerId = 'Choose an asset (cash/bank) or liability (payable) ledger.';
  }

  if (expense.taxPaise > 0) {
    const taxId = accounts.taxLedgerId?.trim() ?? '';
    const taxLedger = taxId ? ledgersById.get(taxId) : undefined;
    if (!taxId || !taxLedger) {
      fieldErrors.taxLedgerId = 'Choose the input GST ledger.';
    } else if (taxLedger.nature !== 'asset') {
      fieldErrors.taxLedgerId = 'Choose an asset ledger for input GST.';
    } else if (taxId === settlementId) {
      fieldErrors.taxLedgerId = 'Choose a different ledger from the settlement account.';
    }
  }

  return { statusError: null, fieldErrors };
}

export function officeExpenseVoucherType(settlementNature: LedgerNature): VoucherType {
  return settlementNature === 'asset' ? 'payment' : 'journal';
}

export function officeExpenseVoucherNarration(
  expense: Pick<
    OfficeExpense,
    'expenseNumber' | 'categoryName' | 'description' | 'reference' | 'narration' | 'payeeLabel'
  >,
): string {
  const head = `Office expense ${expense.expenseNumber} (${expense.categoryName}) — ${expense.description}`;
  const withPayee = expense.payeeLabel ? `${head} · ${expense.payeeLabel}` : head;
  const withRef = expense.reference ? `${withPayee} [Ref: ${expense.reference}]` : withPayee;
  return expense.narration ? `${withRef} — ${expense.narration}` : withRef;
}

/**
 * Balanced voucher lines for posting an approved office expense:
 * - Debits `expenseLedgerId` for `amountPaise` with optional department/project/site dimensions.
 * - Debits `taxLedgerId` for `taxPaise` when GST applies.
 * - Credits `paidFromLedgerId` for `totalPaise` (tagging `partyId` when settled against a liability ledger).
 */
export function officeExpensePostingLines(
  expense: Pick<
    OfficeExpense,
    | 'expenseLedgerId'
    | 'amountPaise'
    | 'taxPaise'
    | 'totalPaise'
    | 'partyId'
    | 'departmentId'
    | 'projectId'
    | 'siteId'
  >,
  accounts: OfficeExpensePostingAccounts,
  settlementNature: LedgerNature,
): VoucherLineInput[] {
  const dimensions: LineDimensions = {};
  if (expense.departmentId) dimensions.department = expense.departmentId;
  if (expense.projectId) dimensions.project = expense.projectId;
  if (expense.siteId) dimensions.site = expense.siteId;

  const lines: VoucherLineInput[] = [
    {
      ledgerId: expense.expenseLedgerId,
      debitPaise: expense.amountPaise,
      creditPaise: 0,
      ...(Object.keys(dimensions).length > 0 ? { dimensions } : {}),
    },
  ];

  if (expense.taxPaise > 0 && accounts.taxLedgerId) {
    lines.push({
      ledgerId: accounts.taxLedgerId,
      debitPaise: expense.taxPaise,
      creditPaise: 0,
    });
  }

  lines.push({
    ledgerId: accounts.paidFromLedgerId,
    debitPaise: 0,
    creditPaise: expense.totalPaise,
    ...(settlementNature === 'liability' && expense.partyId ? { partyId: expense.partyId } : {}),
  });

  return lines;
}

export function isExpenseInProjectScope(
  expense: Pick<OfficeExpenseSummary, 'projectId'>,
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return expense.projectId !== null && assignedProjectIds.has(expense.projectId);
}
