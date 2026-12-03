import type { AdvanceSettlementCalculation, AdvanceSettlementLink } from './advance';
import type { ApprovalRequest } from './approval';
import { validateBillableFields, type BillableStatus } from './billable';
import type { LineDimensions } from './dimension';
import type { PolicyFlag } from './expense-policy';
import type { IsoDate } from './financial-year';
import type { LedgerNature } from './ledger';
import { formatPaise } from './money';
import { isPaymentMode, paymentModeLabel, type PaymentMode } from './payment';
import type { ClaimReimbursementRef } from './reimbursement';
import type { VoucherLineInput, VoucherType } from './voucher';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export const CLAIM_METHODS = [
  { value: 'actual', label: 'Actual bills' },
  { value: 'rate', label: 'Fixed daily / km rate' },
] as const;

export type ClaimMethod = (typeof CLAIM_METHODS)[number]['value'];

export const CLAIM_METHOD_LABELS: Record<ClaimMethod, string> = {
  actual: 'Actual bills',
  rate: 'Fixed daily / km rate',
};

export const CLAIM_STATUSES = [
  'draft',
  'submitted',
  'returned',
  'approved',
  'rejected',
  'posted',
  'settled',
] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  returned: 'Returned for correction',
  approved: 'Approved',
  rejected: 'Rejected',
  posted: 'Posted',
  settled: 'Settled',
};

export const ACTUAL_EXPENSE_LINE_TYPES = [
  { value: 'taxi', label: 'Taxi' },
  { value: 'fuel', label: 'Fuel' },
  { value: 'accommodation', label: 'Accommodation' },
  { value: 'meals', label: 'Meals' },
  { value: 'other', label: 'Other' },
] as const;

export type ActualExpenseLineType = (typeof ACTUAL_EXPENSE_LINE_TYPES)[number]['value'];

export const ACTUAL_EXPENSE_LINE_TYPE_LABELS: Record<ActualExpenseLineType, string> = {
  taxi: 'Taxi',
  fuel: 'Fuel',
  accommodation: 'Accommodation',
  meals: 'Meals',
  other: 'Other',
};

export const CLAIM_LINE_TYPES = [
  ...ACTUAL_EXPENSE_LINE_TYPES,
  { value: 'km_allowance', label: 'Kilometre allowance' },
  { value: 'daily_allowance', label: 'Daily allowance' },
] as const;

export type ClaimLineType = (typeof CLAIM_LINE_TYPES)[number]['value'];

export const CLAIM_LINE_TYPE_LABELS: Record<ClaimLineType, string> = {
  ...ACTUAL_EXPENSE_LINE_TYPE_LABELS,
  km_allowance: 'Kilometre allowance',
  daily_allowance: 'Daily allowance',
};

const VALID_CLAIM_METHODS = new Set<string>(CLAIM_METHODS.map((item) => item.value));
const VALID_ACTUAL_LINE_TYPES = new Set<string>(
  ACTUAL_EXPENSE_LINE_TYPES.map((item) => item.value),
);
const VALID_CLAIM_LINE_TYPES = new Set<string>(CLAIM_LINE_TYPES.map((item) => item.value));

export function isClaimMethod(value: string): value is ClaimMethod {
  return VALID_CLAIM_METHODS.has(value);
}

export function isActualExpenseLineType(value: string): value is ActualExpenseLineType {
  return VALID_ACTUAL_LINE_TYPES.has(value);
}

export function isClaimLineType(value: string): value is ClaimLineType {
  return VALID_CLAIM_LINE_TYPES.has(value);
}

export function isClaimEditable(status: ClaimStatus): boolean {
  return status === 'draft' || status === 'returned' || status === 'rejected';
}

export function canSubmitClaim(status: ClaimStatus): boolean {
  return status === 'draft' || status === 'returned' || status === 'rejected';
}

export function canPostClaim(status: ClaimStatus): boolean {
  return status === 'approved';
}

export function canSettleClaim(status: ClaimStatus): boolean {
  return status === 'posted';
}

export interface ClaimLifecycleStep {
  key: 'draft' | 'submitted' | 'approved' | 'posted' | 'settled';
  label: string;
  completed: boolean;
  active: boolean;
  error: boolean;
}

/**
 * Computes the 5-stage claim status progression for any of the 7 claim statuses
 * (surfacing "Returned for correction" at submission stage and "Rejected" at approval stage).
 */
export function claimLifecycleSteps(status: ClaimStatus): {
  activeStep: number;
  steps: ClaimLifecycleStep[];
} {
  const activeStep =
    status === 'draft'
      ? 0
      : status === 'submitted' || status === 'returned'
        ? 1
        : status === 'approved' || status === 'rejected'
          ? 2
          : status === 'posted'
            ? 3
            : 5;

  const baseSteps: { key: ClaimLifecycleStep['key']; label: string }[] = [
    { key: 'draft', label: CLAIM_STATUS_LABELS.draft },
    {
      key: 'submitted',
      label: status === 'returned' ? CLAIM_STATUS_LABELS.returned : CLAIM_STATUS_LABELS.submitted,
    },
    {
      key: 'approved',
      label: status === 'rejected' ? CLAIM_STATUS_LABELS.rejected : CLAIM_STATUS_LABELS.approved,
    },
    { key: 'posted', label: CLAIM_STATUS_LABELS.posted },
    { key: 'settled', label: CLAIM_STATUS_LABELS.settled },
  ];

  const steps = baseSteps.map((step, index): ClaimLifecycleStep => {
    const error = (status === 'returned' && index === 1) || (status === 'rejected' && index === 2);
    const completed = status === 'settled' || (!error && index < activeStep);
    const active = status !== 'settled' && index === activeStep;
    return {
      key: step.key,
      label: step.label,
      completed,
      active,
      error,
    };
  });

  return { activeStep, steps };
}

export interface EmployeeGrade {
  id: string;
  code: string;
  name: string;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
  allowActual: boolean;
  allowRate: boolean;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface EmployeeGradeInput {
  code: string;
  name: string;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
  allowActual: boolean;
  allowRate: boolean;
}

export interface EmployeeGradeUpdateInput {
  code?: string;
  name?: string;
  perKmRatePaise?: number;
  dailyAllowancePaise?: number;
  allowActual?: boolean;
  allowRate?: boolean;
  active?: boolean;
}

export const EMPLOYEE_GRADE_AUDIT_FIELDS = {
  code: 'Code',
  name: 'Grade name',
  perKmRate: 'Per-km rate',
  dailyAllowance: 'Daily allowance',
  permittedMethods: 'Permitted methods',
  status: 'Status',
} as const;

export function employeeGradeLabel(grade: Pick<EmployeeGrade, 'code' | 'name'>): string {
  const code = grade.code.trim();
  return code ? `${code} · ${grade.name.trim()}` : grade.name.trim();
}

export function permittedMethodsLabel(
  grade: Pick<EmployeeGrade, 'allowActual' | 'allowRate'>,
): string {
  if (grade.allowActual && grade.allowRate) return 'Actual bills & Fixed rate';
  if (grade.allowActual) return 'Actual bills only';
  if (grade.allowRate) return 'Fixed rate only';
  return 'None';
}

export function employeeGradeAuditView(grade: EmployeeGrade) {
  return {
    code: grade.code,
    name: grade.name,
    perKmRate: `${formatPaise(grade.perKmRatePaise)}/km`,
    dailyAllowance: `${formatPaise(grade.dailyAllowancePaise)}/day`,
    permittedMethods: permittedMethodsLabel(grade),
    status: grade.active ? 'Active' : 'Inactive',
  };
}

export function sortEmployeeGrades<T extends Pick<EmployeeGrade, 'code' | 'name'>>(
  grades: readonly T[],
): T[] {
  return [...grades].sort((a, b) => {
    const codeCompare = a.code.localeCompare(b.code);
    if (codeCompare !== 0) return codeCompare;
    return a.name.localeCompare(b.name);
  });
}

export function normalizeEmployeeGradeInput(input: EmployeeGradeInput): EmployeeGradeInput {
  return {
    code: (input.code ?? '').trim().toUpperCase(),
    name: (input.name ?? '').trim(),
    perKmRatePaise: Number.isFinite(input.perKmRatePaise) ? Math.trunc(input.perKmRatePaise) : -1,
    dailyAllowancePaise: Number.isFinite(input.dailyAllowancePaise)
      ? Math.trunc(input.dailyAllowancePaise)
      : -1,
    allowActual: Boolean(input.allowActual),
    allowRate: Boolean(input.allowRate),
  };
}

const CLAIM_PREFIX = 'CLM-';
const MAX_CLAIM_PAISE = 10_000_000_000_00; // ₹10,00,00,00,000.00
const MAX_CLAIM_LINES = 100;
export const MAX_DISTANCE_KM_MILLI = 100_000_000; // 1,00,000 km
export const MAX_DAYS_MILLI = 366_000; // 366 days

export function validateEmployeeGrade(
  rawInput: EmployeeGradeInput,
  existingCodes: readonly string[] = [],
): Record<string, string> {
  const input = normalizeEmployeeGradeInput(rawInput);
  const errors: Record<string, string> = {};

  if (!input.code) {
    errors.code = 'Enter a short grade code, e.g. G1 or S1.';
  } else if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(input.code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  } else if (existingCodes.some((code) => code.trim().toUpperCase() === input.code)) {
    errors.code = 'A grade with this code already exists.';
  }

  if (!input.name) {
    errors.name = 'Enter the grade name.';
  } else if (input.name.length > 100) {
    errors.name = 'Use at most 100 characters.';
  }

  if (
    !Number.isSafeInteger(input.perKmRatePaise) ||
    input.perKmRatePaise < 0 ||
    input.perKmRatePaise > MAX_CLAIM_PAISE
  ) {
    errors.perKmRatePaise = 'Enter a valid non-negative per-km rate.';
  }

  if (
    !Number.isSafeInteger(input.dailyAllowancePaise) ||
    input.dailyAllowancePaise < 0 ||
    input.dailyAllowancePaise > MAX_CLAIM_PAISE
  ) {
    errors.dailyAllowancePaise = 'Enter a valid non-negative daily allowance rate.';
  }

  if (!input.allowActual && !input.allowRate) {
    errors.permittedMethods =
      'Enable at least one claim method (Actual bills or Fixed daily / km rate).';
  } else if (
    input.allowRate &&
    !errors.perKmRatePaise &&
    !errors.dailyAllowancePaise &&
    input.perKmRatePaise === 0 &&
    input.dailyAllowancePaise === 0
  ) {
    errors.permittedMethods =
      'Configure a positive per-km rate or daily allowance when Fixed daily / km rate is permitted.';
  }

  return errors;
}

export function validateEmployeeGradeUpdate(
  current: EmployeeGrade,
  input: EmployeeGradeUpdateInput,
  otherExistingCodes: readonly string[] = [],
): Record<string, string> {
  const merged: EmployeeGradeInput = {
    code: input.code !== undefined ? input.code : current.code,
    name: input.name !== undefined ? input.name : current.name,
    perKmRatePaise:
      input.perKmRatePaise !== undefined ? input.perKmRatePaise : current.perKmRatePaise,
    dailyAllowancePaise:
      input.dailyAllowancePaise !== undefined
        ? input.dailyAllowancePaise
        : current.dailyAllowancePaise,
    allowActual: input.allowActual !== undefined ? input.allowActual : current.allowActual,
    allowRate: input.allowRate !== undefined ? input.allowRate : current.allowRate,
  };
  return validateEmployeeGrade(merged, otherExistingCodes);
}

/**
 * Permitted claim methods for an employee based on their assigned grade.
 * Employees without an assigned grade may submit actual-bill claims only.
 */
export function permittedClaimMethodsForGrade(
  grade: Pick<EmployeeGrade, 'allowActual' | 'allowRate'> | null | undefined,
): { allowActual: boolean; allowRate: boolean } {
  if (!grade) {
    return { allowActual: true, allowRate: false };
  }
  return {
    allowActual: grade.allowActual,
    allowRate: grade.allowRate,
  };
}

/**
 * Inclusive travel duration in milli-days (e.g. same-day trip = 1000 = 1 day).
 */
export function inclusiveTravelDaysMilli(fromDate: IsoDate, toDate: IsoDate): number {
  if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate) || toDate < fromDate) {
    return 0;
  }
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const fromMs = Date.UTC(fy!, fm! - 1, fd!);
  const toMs = Date.UTC(ty!, tm! - 1, td!);
  const days = Math.round((toMs - fromMs) / 86_400_000) + 1;
  return days > 0 ? days * 1_000 : 0;
}

export function formatMilliQuantity(milli: number): string {
  if (!Number.isFinite(milli) || milli <= 0) return '0';
  const safe = Math.trunc(milli);
  const whole = Math.trunc(safe / 1_000);
  const rem = Math.abs(safe % 1_000);
  if (rem === 0) return String(whole);
  const frac = String(rem).padStart(3, '0').replace(/0+$/, '');
  return `${whole}.${frac}`;
}

export function parseMilliQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = Number(match[1]);
  const frac = match[2] ? Number(match[2].padEnd(3, '0')) : 0;
  const milli = whole * 1_000 + frac;
  if (!Number.isSafeInteger(milli) || milli < 0) return null;
  return milli;
}

export function fixedRateAllowanceAmounts(params: {
  distanceKmMilli: number;
  daysMilli: number;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
}): {
  kmAllowancePaise: number;
  dailyAllowanceTotalPaise: number;
  totalPaise: number;
} {
  const dist =
    Number.isSafeInteger(params.distanceKmMilli) && params.distanceKmMilli > 0
      ? params.distanceKmMilli
      : 0;
  const days =
    Number.isSafeInteger(params.daysMilli) && params.daysMilli > 0 ? params.daysMilli : 0;
  const kmRate =
    Number.isSafeInteger(params.perKmRatePaise) && params.perKmRatePaise > 0
      ? params.perKmRatePaise
      : 0;
  const daRate =
    Number.isSafeInteger(params.dailyAllowancePaise) && params.dailyAllowancePaise > 0
      ? params.dailyAllowancePaise
      : 0;

  const kmAllowancePaise = Math.round((dist * kmRate) / 1_000);
  const dailyAllowanceTotalPaise = Math.round((days * daRate) / 1_000);
  return {
    kmAllowancePaise,
    dailyAllowanceTotalPaise,
    totalPaise: kmAllowancePaise + dailyAllowanceTotalPaise,
  };
}

export function effectiveFixedRatesForClaim(
  grade: Pick<EmployeeGrade, 'perKmRatePaise' | 'dailyAllowancePaise'> | null | undefined,
  existingDraft?: {
    employeeId: string;
    method: ClaimMethod;
    perKmRatePaise: number;
    dailyAllowancePaise: number;
  } | null,
  employeeId?: string,
): { perKmRatePaise: number; dailyAllowancePaise: number } {
  if (
    existingDraft &&
    existingDraft.method === 'rate' &&
    employeeId &&
    existingDraft.employeeId === employeeId
  ) {
    return {
      perKmRatePaise: existingDraft.perKmRatePaise,
      dailyAllowancePaise: existingDraft.dailyAllowancePaise,
    };
  }
  return {
    perKmRatePaise: grade?.perKmRatePaise ?? 0,
    dailyAllowancePaise: grade?.dailyAllowancePaise ?? 0,
  };
}

export interface GeneratedFixedRateLine {
  expenseDate: IsoDate;
  lineType: 'km_allowance' | 'daily_allowance';
  description: string;
  amountPaise: number;
  ledgerId: string | null;
}

export function buildFixedRateClaimLines(params: {
  expenseDate: IsoDate;
  distanceKmMilli: number;
  daysMilli: number;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
  ledgerId?: string | null;
}): GeneratedFixedRateLine[] {
  const amounts = fixedRateAllowanceAmounts(params);
  const ledgerId = params.ledgerId?.trim() || null;
  const lines: GeneratedFixedRateLine[] = [];

  if (amounts.kmAllowancePaise > 0) {
    lines.push({
      expenseDate: params.expenseDate,
      lineType: 'km_allowance',
      description: `${formatMilliQuantity(params.distanceKmMilli)} km × ${formatPaise(params.perKmRatePaise)}/km`,
      amountPaise: amounts.kmAllowancePaise,
      ledgerId,
    });
  }

  if (amounts.dailyAllowanceTotalPaise > 0) {
    const dayUnit = params.daysMilli === 1_000 ? 'day' : 'days';
    lines.push({
      expenseDate: params.expenseDate,
      lineType: 'daily_allowance',
      description: `${formatMilliQuantity(params.daysMilli)} ${dayUnit} × ${formatPaise(params.dailyAllowancePaise)}/day`,
      amountPaise: amounts.dailyAllowanceTotalPaise,
      ledgerId,
    });
  }

  return lines;
}

export interface ClaimLineInput {
  expenseDate: IsoDate;
  lineType: ActualExpenseLineType;
  description: string;
  amountPaise: number;
  ledgerId?: string | null;
  receiptAttachmentId?: string | null;
}

export interface ClaimLine {
  id: string;
  lineNo: number;
  expenseDate: IsoDate;
  lineType: ClaimLineType;
  description: string;
  amountPaise: number;
  ledgerId: string | null;
  ledgerName: string | null;
  receiptAttachmentId: string | null;
  receiptFileName: string | null;
  receiptContentType: string | null;
  receiptSizeBytes: number | null;
  missingReceipt: boolean;
}

export interface ExpenseClaimInput {
  employeeId: string;
  method: ClaimMethod;
  fromDate: IsoDate;
  toDate: IsoDate;
  purpose: string;
  origin: string;
  destination: string;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  billableStatus?: BillableStatus;
  clientId?: string | null;
  narration?: string;
  lines: ClaimLineInput[];
  distanceKmMilli?: number;
  daysMilli?: number;
  rateExpenseLedgerId?: string | null;
}

export interface ExpenseClaimVoucherRef {
  id: string;
  number: string | null;
  type: VoucherType;
  voucherDate: IsoDate;
}

export interface ExpenseClaimSummary {
  id: string;
  claimNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeGradeId: string | null;
  employeeGradeCode: string | null;
  employeeGradeName: string | null;
  method: ClaimMethod;
  fromDate: IsoDate;
  toDate: IsoDate;
  purpose: string;
  origin: string;
  destination: string;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  billableStatus: BillableStatus;
  clientId: string | null;
  clientName: string | null;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  totalPaise: number;
  advanceAppliedPaise: number;
  lineCount: number;
  missingReceiptCount: number;
  policyFlags?: PolicyFlag[];
  status: ClaimStatus;
  voucher: ExpenseClaimVoucherRef | null;
  settlementVoucher: ExpenseClaimVoucherRef | null;
}

export interface ExpenseClaim extends ExpenseClaimSummary {
  companyId: string;
  narration: string;
  distanceKmMilli: number;
  daysMilli: number;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
  kmAllowancePaise: number;
  dailyAllowanceTotalPaise: number;
  lines: ClaimLine[];
  missingReceiptLineNos: number[];
  paidFromLedgerId: string | null;
  paidFromLedgerName: string | null;
  paidFromLedgerNature: LedgerNature | null;
  settledFromLedgerId: string | null;
  settledFromLedgerName: string | null;
  settlementDate: IsoDate | null;
  settlementMode: PaymentMode | null;
  settlementReference: string;
  settledAt: string | null;
  advanceSettlement: AdvanceSettlementLink | null;
  reimbursementPayment?: ClaimReimbursementRef | null;
  approval: ApprovalRequest | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimTotalsInputLine {
  lineNo?: number;
  amountPaise: number;
  receiptAttachmentId?: string | null;
  hasPendingReceipt?: boolean;
}

export interface ClaimTotals {
  totalPaise: number;
  lineCount: number;
  missingReceiptCount: number;
  missingReceiptLineNos: number[];
}

export function formatClaimNumber(seq: number): string {
  return `${CLAIM_PREFIX}${String(seq).padStart(5, '0')}`;
}

export function nextClaimNumber(existing: readonly string[]): string {
  let max = 0;
  for (const num of existing) {
    if (!num.startsWith(CLAIM_PREFIX)) continue;
    const n = Number(num.slice(CLAIM_PREFIX.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return formatClaimNumber(max + 1);
}

export function isLineMissingReceipt(
  line: { receiptAttachmentId?: string | null; hasPendingReceipt?: boolean },
  method: ClaimMethod = 'actual',
): boolean {
  if (method !== 'actual') return false;
  if (line.hasPendingReceipt) return false;
  return !line.receiptAttachmentId || line.receiptAttachmentId.trim() === '';
}

/**
 * Sums line amounts in exact integer paise and flags actual-bill lines missing receipts.
 */
export function claimTotals(
  lines: readonly ClaimTotalsInputLine[],
  method: ClaimMethod = 'actual',
): ClaimTotals {
  let totalPaise = 0;
  const missingReceiptLineNos: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (Number.isFinite(line.amountPaise) && line.amountPaise > 0) {
      totalPaise += Math.trunc(line.amountPaise);
    }
    if (isLineMissingReceipt(line, method)) {
      missingReceiptLineNos.push(line.lineNo ?? i + 1);
    }
  }

  return {
    totalPaise,
    lineCount: lines.length,
    missingReceiptCount: missingReceiptLineNos.length,
    missingReceiptLineNos,
  };
}

export function claimRouteLabel(claim: { origin: string; destination: string }): string {
  return `${claim.origin.trim()} → ${claim.destination.trim()}`;
}

export function claimEmployeeLabel(claim: { employeeCode: string; employeeName: string }): string {
  const code = claim.employeeCode.trim();
  return code ? `${code} · ${claim.employeeName}` : claim.employeeName;
}

export function claimApprovalTitle(claim: {
  claimNumber: string;
  employeeName: string;
  purpose: string;
  origin: string;
  destination: string;
}): string {
  return `${claim.claimNumber} — ${claim.employeeName}: ${claim.purpose} (${claimRouteLabel(claim)})`;
}

export function missingReceiptSummaryLabel(
  missingReceiptCount: number,
  method: ClaimMethod = 'actual',
): string {
  if (method === 'rate') return 'Not required (fixed rate)';
  if (missingReceiptCount <= 0) return 'All receipts attached';
  return `Missing receipt (${missingReceiptCount})`;
}

export interface ValidateExpenseClaimContext {
  grade?: Pick<
    EmployeeGrade,
    'code' | 'name' | 'allowActual' | 'allowRate' | 'perKmRatePaise' | 'dailyAllowancePaise'
  > | null;
  enforceGradeRules?: boolean;
  effectiveRates?: {
    perKmRatePaise: number;
    dailyAllowancePaise: number;
  };
}

export function validateExpenseClaim(
  input: ExpenseClaimInput,
  context?: ValidateExpenseClaimContext,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.employeeId || typeof input.employeeId !== 'string') {
    errors.employeeId = 'Select an employee.';
  }

  if (!isClaimMethod(input.method)) {
    errors.method = 'Choose a valid claim method.';
  } else if (context?.enforceGradeRules && !errors.employeeId) {
    const grade = context.grade ?? null;
    if (input.method === 'rate') {
      if (!grade) {
        errors.method =
          'Assign a TA/DA grade to this employee before claiming fixed daily or kilometre rates.';
      } else if (!grade.allowRate) {
        errors.method = `Fixed daily / km rate is not permitted for grade ${employeeGradeLabel(grade)}.`;
      }
    } else if (input.method === 'actual') {
      if (grade && !grade.allowActual) {
        errors.method = `Actual bills method is not permitted for grade ${employeeGradeLabel(grade)}.`;
      }
    }
  }

  const fromValid = isValidIsoDate(input.fromDate);
  const toValid = isValidIsoDate(input.toDate);
  if (!fromValid) {
    errors.fromDate = 'Enter a valid travel start date (YYYY-MM-DD).';
  }
  if (!toValid) {
    errors.toDate = 'Enter a valid travel end date (YYYY-MM-DD).';
  }
  if (fromValid && toValid && input.toDate < input.fromDate) {
    errors.toDate = 'Travel end date cannot be earlier than start date.';
  }

  const purpose = (input.purpose ?? '').trim();
  if (!purpose) {
    errors.purpose = 'Purpose of travel is required.';
  } else if (purpose.length > 300) {
    errors.purpose = 'Purpose must be 300 characters or fewer.';
  }

  const origin = (input.origin ?? '').trim();
  if (!origin) {
    errors.origin = 'Origin is required.';
  } else if (origin.length > 120) {
    errors.origin = 'Origin must be 120 characters or fewer.';
  }

  const destination = (input.destination ?? '').trim();
  if (!destination) {
    errors.destination = 'Destination is required.';
  } else if (destination.length > 120) {
    errors.destination = 'Destination must be 120 characters or fewer.';
  }

  if ((input.narration ?? '').trim().length > 500) {
    errors.narration = 'Notes must be 500 characters or fewer.';
  }

  Object.assign(errors, validateBillableFields(input));

  if (input.method === 'rate') {
    const dist = input.distanceKmMilli ?? 0;
    const days = input.daysMilli ?? 0;

    if (!Number.isSafeInteger(dist) || dist < 0 || dist > MAX_DISTANCE_KM_MILLI) {
      errors.distanceKmMilli = 'Enter a valid distance in km (0 or more).';
    }
    if (!Number.isSafeInteger(days) || days < 0 || days > MAX_DAYS_MILLI) {
      errors.daysMilli = 'Enter valid daily allowance days (0 or more).';
    }

    if (!errors.distanceKmMilli && !errors.daysMilli) {
      if (dist === 0 && days === 0) {
        errors.distanceKmMilli =
          'Enter distance travelled (km) or daily allowance days greater than zero.';
      } else if (!errors.method && (context?.effectiveRates || context?.grade)) {
        const rates = context.effectiveRates ?? {
          perKmRatePaise: context.grade?.perKmRatePaise ?? 0,
          dailyAllowancePaise: context.grade?.dailyAllowancePaise ?? 0,
        };
        const amounts = fixedRateAllowanceAmounts({
          distanceKmMilli: dist,
          daysMilli: days,
          perKmRatePaise: rates.perKmRatePaise,
          dailyAllowancePaise: rates.dailyAllowancePaise,
        });
        if (amounts.totalPaise <= 0) {
          errors.distanceKmMilli =
            'Calculated fixed-rate claim total must be greater than zero for the configured grade rates.';
        } else if (amounts.totalPaise > MAX_CLAIM_PAISE) {
          errors.distanceKmMilli = 'Claim total exceeds the maximum allowed.';
        }
      }
    }

    return errors;
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    errors.lines = 'Add at least one expense line.';
    return errors;
  }

  if (input.lines.length > MAX_CLAIM_LINES) {
    errors.lines = `A claim can have at most ${MAX_CLAIM_LINES} expense lines.`;
    return errors;
  }

  let totalPaise = 0;
  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i]!;
    if (!isValidIsoDate(line.expenseDate)) {
      errors[`lines.${i}.expenseDate`] = 'Enter a valid expense date.';
    } else if (
      fromValid &&
      toValid &&
      input.toDate >= input.fromDate &&
      (line.expenseDate < input.fromDate || line.expenseDate > input.toDate)
    ) {
      errors[`lines.${i}.expenseDate`] = 'Expense date must fall within the travel dates.';
    }

    if (!isActualExpenseLineType(line.lineType)) {
      errors[`lines.${i}.lineType`] = 'Select a valid expense type.';
    }

    const description = (line.description ?? '').trim();
    if (!description) {
      errors[`lines.${i}.description`] = 'Enter a description for this expense.';
    } else if (description.length > 300) {
      errors[`lines.${i}.description`] = 'Description must be 300 characters or fewer.';
    }

    if (!Number.isInteger(line.amountPaise) || line.amountPaise <= 0) {
      errors[`lines.${i}.amountPaise`] = 'Enter an amount greater than zero.';
    } else if (line.amountPaise > MAX_CLAIM_PAISE) {
      errors[`lines.${i}.amountPaise`] = 'Amount exceeds the maximum allowed.';
    } else {
      totalPaise += line.amountPaise;
    }
  }

  if (totalPaise > MAX_CLAIM_PAISE) {
    errors.lines = 'Claim total exceeds the maximum allowed.';
  }

  return errors;
}

export interface ExpenseClaimPostingAccounts {
  paidFromLedgerId: string;
  paidFromNature: LedgerNature;
  defaultExpenseLedgerId?: string | null;
  defaultExpenseNature?: LedgerNature | null;
}

export function validateExpenseClaimPosting(
  claim: Pick<ExpenseClaim, 'lines'>,
  accounts: ExpenseClaimPostingAccounts,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!accounts.paidFromLedgerId) {
    errors.paidFromLedgerId = 'Select a bank, cash, or employee payable ledger.';
  } else if (accounts.paidFromNature !== 'asset' && accounts.paidFromNature !== 'liability') {
    errors.paidFromLedgerId =
      'Paid-from / payable ledger must be an asset (bank/cash) or liability ledger.';
  }

  const anyLineMissingLedger = claim.lines.some((line) => !line.ledgerId);
  if (anyLineMissingLedger) {
    if (!accounts.defaultExpenseLedgerId) {
      errors.defaultExpenseLedgerId =
        'Select a travel expense ledger for lines without an assigned ledger.';
    } else if (accounts.defaultExpenseNature !== 'expense') {
      errors.defaultExpenseLedgerId = 'Default expense ledger must have an expense nature.';
    }
  }
  return errors;
}

export function expenseClaimVoucherType(paidFromNature: LedgerNature): VoucherType {
  return paidFromNature === 'asset' ? 'payment' : 'journal';
}

export function expenseClaimVoucherNarration(claim: {
  claimNumber: string;
  employeeName: string;
  purpose: string;
  origin: string;
  destination: string;
  narration: string;
}): string {
  const base = claimApprovalTitle(claim);
  const extra = claim.narration.trim();
  return extra ? `${base} — ${extra}` : base;
}

export function expenseClaimPostingLines(
  claim: {
    employeeId: string;
    departmentId: string | null;
    projectId: string | null;
    siteId: string | null;
    totalPaise: number;
    lines: readonly { amountPaise: number; ledgerId: string | null }[];
  },
  accounts: {
    paidFromLedgerId: string;
    paidFromNature: LedgerNature;
    defaultExpenseLedgerId?: string | null;
  },
): VoucherLineInput[] {
  const dimensions = {
    ...(claim.departmentId ? { department: claim.departmentId } : {}),
    ...(claim.projectId ? { project: claim.projectId } : {}),
    ...(claim.siteId ? { site: claim.siteId } : {}),
  };
  const hasDimensions = Object.keys(dimensions).length > 0;

  const lines: VoucherLineInput[] = claim.lines.map((line) => {
    const ledgerId = line.ledgerId ?? accounts.defaultExpenseLedgerId;
    if (!ledgerId) {
      throw new Error('Missing expense ledger for claim line posting');
    }
    return {
      ledgerId,
      debitPaise: line.amountPaise,
      creditPaise: 0,
      ...(hasDimensions ? { dimensions } : {}),
    };
  });

  lines.push({
    ledgerId: accounts.paidFromLedgerId,
    debitPaise: 0,
    creditPaise: claim.totalPaise,
    partyId: accounts.paidFromNature === 'liability' ? claim.employeeId : null,
  });

  return lines;
}

export interface ExpenseClaimSettlementInput {
  settlementDate: IsoDate;
  settledFromLedgerId?: string | null;
  mode?: PaymentMode | null;
  reference?: string;
  narration?: string;
}

export interface ExpenseClaimSettlementContext {
  claimFromDate: IsoDate;
  paidFromNature: LedgerNature;
  settledFromLedgerId: string | null;
  settledFromNature: LedgerNature | null;
}

export function validateExpenseClaimSettlement(
  input: ExpenseClaimSettlementInput,
  context: ExpenseClaimSettlementContext,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!isValidIsoDate(input.settlementDate)) {
    errors.settlementDate = 'Enter a valid settlement date (YYYY-MM-DD).';
  } else if (
    isValidIsoDate(context.claimFromDate) &&
    input.settlementDate < context.claimFromDate
  ) {
    errors.settlementDate = 'Settlement date cannot be earlier than the travel start date.';
  }

  const ref = (input.reference ?? '').trim();
  if (ref.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }

  if ((input.narration ?? '').trim().length > 500) {
    errors.narration = 'Notes must be 500 characters or fewer.';
  }

  if (context.paidFromNature === 'liability') {
    if (!input.mode || !isPaymentMode(input.mode)) {
      errors.mode = 'Choose how the settlement payment was made.';
    } else if (input.mode === 'cheque' && !ref) {
      errors.reference = 'Enter the cheque number.';
    }

    if (!context.settledFromLedgerId) {
      errors.settledFromLedgerId = 'Select a cash or bank ledger to pay the settlement from.';
    } else if (context.settledFromNature !== 'asset') {
      errors.settledFromLedgerId = 'Settlement must be paid from an asset (cash or bank) ledger.';
    }
  } else if (input.mode) {
    if (!isPaymentMode(input.mode)) {
      errors.mode = 'Choose a valid payment mode.';
    } else if (input.mode === 'cheque' && !ref) {
      errors.reference = 'Enter the cheque number.';
    }
  }

  return errors;
}

export function expenseClaimSettlementNarration(
  claim: {
    claimNumber: string;
    employeeName: string;
    purpose: string;
  },
  input?: {
    mode?: PaymentMode | null;
    reference?: string;
    narration?: string;
  },
): string {
  const parts = [`Settlement of ${claim.claimNumber} — ${claim.employeeName} (${claim.purpose})`];
  if (input?.mode && isPaymentMode(input.mode)) {
    const modeText = paymentModeLabel(input.mode);
    const ref = input.reference?.trim();
    parts.push(ref ? `${modeText} ${ref}` : modeText);
  }
  const extra = input?.narration?.trim();
  if (extra) parts.push(extra);
  return parts.join(' — ');
}

export function expenseClaimSettlementLines(params: {
  employeeId: string;
  payableLedgerId: string;
  settledFromLedgerId: string;
  amountPaise: number;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: params.payableLedgerId,
      debitPaise: params.amountPaise,
      creditPaise: 0,
      partyId: params.employeeId,
    },
    {
      ledgerId: params.settledFromLedgerId,
      debitPaise: 0,
      creditPaise: params.amountPaise,
      partyId: null,
    },
  ];
}

export function claimSettlementPayablePaise(claim: {
  totalPaise: number;
  advanceAppliedPaise?: number;
  advanceSettlement?: Pick<AdvanceSettlementLink, 'appliedPaise'> | null;
}): number {
  const applied = claim.advanceSettlement?.appliedPaise ?? claim.advanceAppliedPaise ?? 0;
  return Math.max(0, claim.totalPaise - Math.max(0, applied));
}

export interface ClaimAdvanceSettlementAccounts {
  advanceId: string;
  defaultExpenseLedgerId?: string | null;
  defaultExpenseNature?: LedgerNature | null;
  payableLedgerId?: string | null;
  payableNature?: LedgerNature | null;
}

export function validateClaimAdvanceSettlement(
  claim: Pick<ExpenseClaim, 'lines'>,
  calc: Pick<AdvanceSettlementCalculation, 'appliedPaise' | 'reimbursementPayablePaise'>,
  accounts: ClaimAdvanceSettlementAccounts,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!accounts.advanceId || !accounts.advanceId.trim()) {
    errors.advanceId = 'Select an open employee advance to apply.';
  } else if (calc.appliedPaise <= 0) {
    errors.advanceId = 'Selected advance has no outstanding balance to apply.';
  }

  const anyLineMissingLedger = claim.lines.some((line) => !line.ledgerId);
  if (anyLineMissingLedger) {
    if (!accounts.defaultExpenseLedgerId) {
      errors.defaultExpenseLedgerId =
        'Select a travel expense ledger for lines without an assigned ledger.';
    } else if (accounts.defaultExpenseNature !== 'expense') {
      errors.defaultExpenseLedgerId = 'Default expense ledger must have an expense nature.';
    }
  }

  if (calc.reimbursementPayablePaise > 0) {
    if (!accounts.payableLedgerId) {
      errors.payableLedgerId =
        'Select an employee payable (liability) ledger for the additional reimbursement payable.';
    } else if (accounts.payableNature !== 'liability') {
      errors.payableLedgerId =
        'Additional reimbursement payable must be posted to a liability ledger.';
    }
  }

  return errors;
}

export function claimAdvanceSettlementPostingLines(
  claim: {
    employeeId: string;
    departmentId: string | null;
    projectId: string | null;
    siteId: string | null;
    lines: readonly { amountPaise: number; ledgerId: string | null }[];
  },
  advance: {
    advanceLedgerId: string;
    departmentId: string | null;
    projectId: string | null;
    siteId: string | null;
  },
  calc: Pick<AdvanceSettlementCalculation, 'appliedPaise' | 'reimbursementPayablePaise'>,
  accounts: {
    defaultExpenseLedgerId?: string | null;
    payableLedgerId?: string | null;
  },
): VoucherLineInput[] {
  const claimDimensions: LineDimensions = {
    ...(claim.departmentId ? { department: claim.departmentId } : {}),
    ...(claim.projectId ? { project: claim.projectId } : {}),
    ...(claim.siteId ? { site: claim.siteId } : {}),
  };
  const hasClaimDimensions = Object.keys(claimDimensions).length > 0;

  const advanceDimensions: LineDimensions = {
    ...(advance.departmentId ? { department: advance.departmentId } : {}),
    ...(advance.projectId ? { project: advance.projectId } : {}),
    ...(advance.siteId ? { site: advance.siteId } : {}),
  };
  const hasAdvanceDimensions = Object.keys(advanceDimensions).length > 0;

  const lines: VoucherLineInput[] = claim.lines.map((line) => {
    const ledgerId = line.ledgerId ?? accounts.defaultExpenseLedgerId;
    if (!ledgerId) {
      throw new Error('Missing expense ledger for claim line posting');
    }
    return {
      ledgerId,
      debitPaise: line.amountPaise,
      creditPaise: 0,
      ...(hasClaimDimensions ? { dimensions: claimDimensions } : {}),
    };
  });

  if (calc.appliedPaise > 0) {
    lines.push({
      ledgerId: advance.advanceLedgerId,
      debitPaise: 0,
      creditPaise: calc.appliedPaise,
      ...(hasAdvanceDimensions ? { dimensions: advanceDimensions } : {}),
      partyId: claim.employeeId,
    });
  }

  if (calc.reimbursementPayablePaise > 0) {
    if (!accounts.payableLedgerId) {
      throw new Error('Missing employee payable ledger for excess reimbursement');
    }
    lines.push({
      ledgerId: accounts.payableLedgerId,
      debitPaise: 0,
      creditPaise: calc.reimbursementPayablePaise,
      partyId: claim.employeeId,
    });
  }

  return lines;
}

export function claimAdvanceSettlementNarration(
  claim: {
    claimNumber: string;
    employeeName: string;
    purpose: string;
    origin: string;
    destination: string;
    narration: string;
  },
  advanceNumber: string,
  calc: Pick<
    AdvanceSettlementCalculation,
    'appliedPaise' | 'returnDuePaise' | 'reimbursementPayablePaise'
  >,
): string {
  const base = `${claimApprovalTitle(claim)} — settled against ${advanceNumber} (${formatPaise(calc.appliedPaise)} applied`;
  const outcome =
    calc.returnDuePaise > 0
      ? `, ${formatPaise(calc.returnDuePaise)} to return)`
      : calc.reimbursementPayablePaise > 0
        ? `, ${formatPaise(calc.reimbursementPayablePaise)} payable)`
        : ')';
  const extra = claim.narration.trim();
  return extra ? `${base}${outcome} — ${extra}` : `${base}${outcome}`;
}

export function isClaimInProjectScope(
  claim: { projectId: string | null },
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return claim.projectId !== null && assignedProjectIds.has(claim.projectId);
}
