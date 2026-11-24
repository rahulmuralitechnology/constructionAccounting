import type { LineDimensions } from './dimension';
import type { IsoDate } from './financial-year';
import type { Ledger } from './ledger';
import { formatPaise } from './money';
import { partyLabel } from './party';
import { isPaymentMode, paymentModeLabel, type PaymentMode } from './payment';
import type { VoucherLineInput } from './voucher';

export const ADVANCE_STATUSES = ['open', 'part_settled', 'settled'] as const;

export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number];

export const ADVANCE_STATUS_LABELS: Record<AdvanceStatus, string> = {
  open: 'Outstanding',
  part_settled: 'Part settled',
  settled: 'Settled',
};

export function isAdvanceStatus(value: unknown): value is AdvanceStatus {
  return typeof value === 'string' && (ADVANCE_STATUSES as readonly string[]).includes(value);
}

export interface EmployeeAdvanceInput {
  employeeId: string;
  advanceDate: IsoDate;
  purpose: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  /** Cash or bank asset ledger from which the advance is disbursed. */
  paidFromLedgerId: string;
  /** Employee advance asset ledger that records the receivable against the employee. */
  advanceLedgerId: string;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  narration?: string;
}

export interface EmployeeAdvanceSummary {
  id: string;
  advanceNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  advanceDate: IsoDate;
  purpose: string;
  amountPaise: number;
  settledPaise: number;
  outstandingPaise: number;
  status: AdvanceStatus;
  mode: PaymentMode;
  reference: string;
  paidFromLedgerId: string;
  paidFromLedgerName: string;
  advanceLedgerId: string;
  advanceLedgerName: string;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface AdvanceSettlementCalculation {
  advanceOutstandingPaise: number;
  claimTotalPaise: number;
  appliedPaise: number;
  returnDuePaise: number;
  reimbursementPayablePaise: number;
}

export interface AdvanceSettlementLink {
  id: string;
  advanceId: string;
  advanceNumber: string;
  claimId: string;
  claimNumber: string;
  claimPurpose: string;
  advanceAvailablePaise: number;
  claimTotalPaise: number;
  appliedPaise: number;
  returnDuePaise: number;
  reimbursementPayablePaise: number;
  voucher: { id: string; number: string | null };
  settledAt: string;
}

export interface AdvanceReturnInput {
  returnDate: IsoDate;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  /** Cash or bank asset ledger into which the employee returns unused advance funds. */
  depositedToLedgerId: string;
  narration?: string;
}

export interface AdvanceReturn {
  id: string;
  returnDate: IsoDate;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  depositedToLedgerId: string;
  depositedToLedgerName: string;
  narration: string;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface EmployeeAdvance extends EmployeeAdvanceSummary {
  companyId: string;
  narration: string;
  settlements: AdvanceSettlementLink[];
  returns: AdvanceReturn[];
}

export interface EmployeeAdvanceTotals {
  totalIssuedPaise: number;
  totalSettledPaise: number;
  totalOutstandingPaise: number;
  openCount: number;
}

const ADVANCE_PREFIX = 'ADV-';
const MAX_ADVANCE_PAISE = 10_000_000_000_00; // ₹10,00,00,00,000.00
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

export function formatAdvanceNumber(seq: number): string {
  return `${ADVANCE_PREFIX}${String(seq).padStart(5, '0')}`;
}

export function nextAdvanceNumber(existing: readonly string[]): string {
  let max = 0;
  for (const num of existing) {
    if (!num.startsWith(ADVANCE_PREFIX)) continue;
    const n = Number(num.slice(ADVANCE_PREFIX.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return formatAdvanceNumber(max + 1);
}

export function advanceOutstanding(amountPaise: number, settledPaise: number): number {
  const issued = Number.isSafeInteger(amountPaise) && amountPaise > 0 ? amountPaise : 0;
  const settled = Number.isSafeInteger(settledPaise) && settledPaise > 0 ? settledPaise : 0;
  return Math.max(0, issued - settled);
}

export function advanceStatus(amountPaise: number, settledPaise: number): AdvanceStatus {
  const settled = Number.isSafeInteger(settledPaise) ? settledPaise : 0;
  if (settled <= 0) return 'open';
  return settled >= amountPaise ? 'settled' : 'part_settled';
}

/**
 * Computes the exact advance settlement breakdown (Req 8.8, Ex 3):
 * - `appliedPaise`: portion of the claim covered by the advance (`min(advance, claim)`)
 * - `returnDuePaise`: unused advance balance to be returned by the employee (`max(0, advance - claim)`)
 * - `reimbursementPayablePaise`: additional out-of-pocket reimbursement owed to the employee (`max(0, claim - advance)`)
 */
export function computeAdvanceSettlement(
  advanceOutstandingPaise: number,
  claimTotalPaise: number,
): AdvanceSettlementCalculation {
  const available =
    Number.isSafeInteger(advanceOutstandingPaise) && advanceOutstandingPaise > 0
      ? advanceOutstandingPaise
      : 0;
  const claimTotal =
    Number.isSafeInteger(claimTotalPaise) && claimTotalPaise > 0 ? claimTotalPaise : 0;
  const appliedPaise = Math.min(available, claimTotal);
  const returnDuePaise = Math.max(0, available - claimTotal);
  const reimbursementPayablePaise = Math.max(0, claimTotal - available);
  return {
    advanceOutstandingPaise: available,
    claimTotalPaise: claimTotal,
    appliedPaise,
    returnDuePaise,
    reimbursementPayablePaise,
  };
}

export function normalizeAdvanceReturnInput(input: AdvanceReturnInput): AdvanceReturnInput {
  return {
    returnDate: (input.returnDate ?? '').trim(),
    amountPaise: Number.isFinite(input.amountPaise) ? Math.trunc(input.amountPaise) : Number.NaN,
    mode: input.mode,
    reference: (input.reference ?? '').trim(),
    depositedToLedgerId: (input.depositedToLedgerId ?? '').trim(),
    narration: (input.narration ?? '').trim(),
  };
}

export interface ValidateAdvanceReturnContext {
  maxReturnPaise: number;
  advanceDate: IsoDate;
  advanceLedgerId: string;
  depositedToNature?: Ledger['nature'] | null;
}

export function validateAdvanceReturn(
  rawInput: AdvanceReturnInput,
  context: ValidateAdvanceReturnContext,
): Record<string, string> {
  const input = normalizeAdvanceReturnInput(rawInput);
  const errors: Record<string, string> = {};

  if (!isDate(input.returnDate)) {
    errors.returnDate = 'Enter the return date.';
  } else if (isDate(context.advanceDate) && input.returnDate < context.advanceDate) {
    errors.returnDate = 'Return date cannot be earlier than the advance date.';
  }

  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    input.amountPaise > MAX_ADVANCE_PAISE
  ) {
    errors.amountPaise = 'Enter a return amount greater than zero.';
  } else if (input.amountPaise > context.maxReturnPaise) {
    errors.amountPaise = 'Return amount cannot exceed the outstanding advance balance.';
  }

  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose how the advance was returned.';
  } else if (input.mode === 'cheque' && !input.reference) {
    errors.reference = 'Enter the cheque number.';
  } else if (input.reference.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }

  if (!input.depositedToLedgerId) {
    errors.depositedToLedgerId = 'Choose the cash or bank ledger where the return was deposited.';
  } else if (context.advanceLedgerId && input.depositedToLedgerId === context.advanceLedgerId) {
    errors.depositedToLedgerId =
      'Cash or bank ledger must be different from the employee advance ledger.';
  } else if (context.depositedToNature !== undefined && context.depositedToNature !== 'asset') {
    errors.depositedToLedgerId = 'Return must be deposited into a cash or bank (asset) ledger.';
  }

  if ((input.narration ?? '').length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }

  return errors;
}

/**
 * Builds the balanced two-line receipt voucher when an employee returns unused advance funds:
 * - Debit Cash/Bank (`asset`, `partyId: null`)
 * - Credit Employee Advance (`asset`, `partyId: employeeId`, advance dimensions)
 */
export function advanceReturnPostingLines(params: {
  employeeId: string;
  advanceLedgerId: string;
  depositedToLedgerId: string;
  amountPaise: number;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
}): VoucherLineInput[] {
  const dimensions: LineDimensions = {};
  if (params.departmentId) dimensions.department = params.departmentId;
  if (params.projectId) dimensions.project = params.projectId;
  if (params.siteId) dimensions.site = params.siteId;

  return [
    {
      ledgerId: params.depositedToLedgerId,
      debitPaise: params.amountPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: null,
    },
    {
      ledgerId: params.advanceLedgerId,
      debitPaise: 0,
      creditPaise: params.amountPaise,
      dimensions,
      partyId: params.employeeId,
    },
  ];
}

export function advanceReturnVoucherNarration(params: {
  advanceNumber: string;
  employeeCode: string;
  employeeName: string;
  mode: PaymentMode;
  reference?: string;
  narration?: string;
}): string {
  const explicit = params.narration?.trim();
  if (explicit) return explicit;
  const who = partyLabel({ code: params.employeeCode, name: params.employeeName });
  const modeText = paymentModeLabel(params.mode);
  const ref = params.reference?.trim();
  return ref
    ? `Return of employee advance ${params.advanceNumber} from ${who} — ${modeText} ${ref}`
    : `Return of employee advance ${params.advanceNumber} from ${who} — ${modeText}`;
}

export function advanceEmployeeLabel(
  advance: Pick<EmployeeAdvanceSummary, 'employeeCode' | 'employeeName'>,
): string {
  return partyLabel({ code: advance.employeeCode, name: advance.employeeName });
}

export function normalizeEmployeeAdvanceInput(input: EmployeeAdvanceInput): EmployeeAdvanceInput {
  return {
    employeeId: (input.employeeId ?? '').trim(),
    advanceDate: (input.advanceDate ?? '').trim(),
    purpose: (input.purpose ?? '').trim(),
    amountPaise: Number.isFinite(input.amountPaise) ? Math.trunc(input.amountPaise) : Number.NaN,
    mode: input.mode,
    reference: (input.reference ?? '').trim(),
    paidFromLedgerId: (input.paidFromLedgerId ?? '').trim(),
    advanceLedgerId: (input.advanceLedgerId ?? '').trim(),
    departmentId: input.departmentId?.trim() || null,
    projectId: input.projectId?.trim() || null,
    siteId: input.siteId?.trim() || null,
    narration: (input.narration ?? '').trim(),
  };
}

export function validateEmployeeAdvance(rawInput: EmployeeAdvanceInput): Record<string, string> {
  const input = normalizeEmployeeAdvanceInput(rawInput);
  const errors: Record<string, string> = {};

  if (!input.employeeId) {
    errors.employeeId = 'Choose the employee.';
  }

  if (!isDate(input.advanceDate)) {
    errors.advanceDate = 'Enter the advance date.';
  }

  if (!input.purpose) {
    errors.purpose = 'Enter the purpose of the advance.';
  } else if (input.purpose.length > 300) {
    errors.purpose = 'Use at most 300 characters.';
  }

  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    input.amountPaise > MAX_ADVANCE_PAISE
  ) {
    errors.amountPaise = 'Enter an advance amount greater than zero.';
  }

  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose how the advance was paid.';
  } else if (input.mode === 'cheque' && !input.reference) {
    errors.reference = 'Enter the cheque number.';
  } else if (input.reference.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }

  if (!input.paidFromLedgerId) {
    errors.paidFromLedgerId = 'Choose the cash or bank ledger to pay from.';
  }

  if (!input.advanceLedgerId) {
    errors.advanceLedgerId = 'Choose the employee advance ledger.';
  } else if (input.paidFromLedgerId && input.advanceLedgerId === input.paidFromLedgerId) {
    errors.advanceLedgerId =
      'Employee advance ledger must be different from the cash or bank ledger paid from.';
  }

  if ((input.narration ?? '').length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }

  return errors;
}

/**
 * Builds the balanced two-line payment voucher for issuing an employee advance:
 * - Debit Employee Advance (`asset`) with `partyId: employeeId` and optional dimensions
 *   (updates both the Employee Advance ledger and the employee's Party Ledger receivable balance)
 * - Credit Cash/Bank (`asset`) with `partyId: null`
 */
export function advancePostingLines(input: EmployeeAdvanceInput): VoucherLineInput[] {
  const normalized = normalizeEmployeeAdvanceInput(input);
  const dimensions: LineDimensions = {};
  if (normalized.departmentId) dimensions.department = normalized.departmentId;
  if (normalized.projectId) dimensions.project = normalized.projectId;
  if (normalized.siteId) dimensions.site = normalized.siteId;

  return [
    {
      ledgerId: normalized.advanceLedgerId,
      debitPaise: normalized.amountPaise,
      creditPaise: 0,
      dimensions,
      partyId: normalized.employeeId,
    },
    {
      ledgerId: normalized.paidFromLedgerId,
      debitPaise: 0,
      creditPaise: normalized.amountPaise,
      dimensions: {},
      partyId: null,
    },
  ];
}

export function advanceVoucherNarration(params: {
  advanceNumber: string;
  employeeCode: string;
  employeeName: string;
  purpose: string;
  narration?: string;
}): string {
  const explicit = params.narration?.trim();
  if (explicit) return explicit;
  const who = partyLabel({ code: params.employeeCode, name: params.employeeName });
  return `Employee advance ${params.advanceNumber} to ${who} — ${params.purpose.trim()}`;
}

/** Picks a default Employee Advance asset ledger when one clearly matches by name. */
export function defaultEmployeeAdvanceLedger<T extends Pick<Ledger, 'id' | 'name' | 'nature'>>(
  ledgers: readonly T[],
): T | null {
  const assetLedgers = ledgers.filter((ledger) => ledger.nature === 'asset');
  return (
    assetLedgers.find((ledger) => /employee\s+advance/i.test(ledger.name)) ??
    assetLedgers.find((ledger) => /staff\s+advance/i.test(ledger.name)) ??
    null
  );
}

export function isAdvanceInProjectScope(
  advance: Pick<EmployeeAdvanceSummary, 'projectId'>,
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return advance.projectId !== null && assignedProjectIds.has(advance.projectId);
}

export function employeeAdvanceTotals(
  advances: readonly Pick<
    EmployeeAdvanceSummary,
    'amountPaise' | 'settledPaise' | 'outstandingPaise' | 'status'
  >[],
): EmployeeAdvanceTotals {
  let totalIssuedPaise = 0;
  let totalSettledPaise = 0;
  let totalOutstandingPaise = 0;
  let openCount = 0;
  for (const advance of advances) {
    totalIssuedPaise += advance.amountPaise;
    totalSettledPaise += advance.settledPaise;
    totalOutstandingPaise += advance.outstandingPaise;
    if (advance.status !== 'settled' && advance.outstandingPaise > 0) {
      openCount += 1;
    }
  }
  return {
    totalIssuedPaise,
    totalSettledPaise,
    totalOutstandingPaise,
    openCount,
  };
}

export const EMPLOYEE_ADVANCE_AUDIT_FIELDS = {
  advanceNumber: 'Advance number',
  employee: 'Employee',
  advanceDate: 'Advance date',
  purpose: 'Purpose',
  amount: 'Amount',
  settledAmount: 'Settled amount',
  outstandingAmount: 'Outstanding advance',
  status: 'Status',
  mode: 'Payment mode',
  reference: 'Reference',
  paidFromLedgerName: 'Paid from ledger',
  advanceLedgerName: 'Advance ledger',
  voucherNumber: 'Voucher',
} as const;

export function employeeAdvanceAuditView(advance: EmployeeAdvance) {
  return {
    advanceNumber: advance.advanceNumber,
    employee: advanceEmployeeLabel(advance),
    advanceDate: advance.advanceDate,
    purpose: advance.purpose,
    amount: formatPaise(advance.amountPaise),
    settledAmount: formatPaise(advance.settledPaise),
    outstandingAmount: formatPaise(advance.outstandingPaise),
    status: ADVANCE_STATUS_LABELS[advance.status],
    mode: paymentModeLabel(advance.mode),
    reference: advance.reference || null,
    paidFromLedgerName: advance.paidFromLedgerName,
    advanceLedgerName: advance.advanceLedgerName,
    voucherNumber: advance.voucher.number,
  };
}
