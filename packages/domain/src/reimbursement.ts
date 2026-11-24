import { claimSettlementPayablePaise, type ClaimStatus } from './claim';
import type { LineDimensions } from './dimension';
import type { IsoDate } from './financial-year';
import type { Ledger, LedgerNature } from './ledger';
import { formatPaise } from './money';
import { partyLabel } from './party';
import { isPaymentMode, paymentModeLabel, type PaymentMode } from './payment';
import type { VoucherLineInput } from './voucher';

export interface ClaimReimbursementRef {
  id: string;
  reimbursementNumber: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  amountPaise: number;
  voucher: { id: string; number: string | null };
}

export interface PayableClaim {
  claimId: string;
  claimNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  fromDate: IsoDate;
  toDate: IsoDate;
  purpose: string;
  origin: string;
  destination: string;
  status: 'approved' | 'posted';
  totalPaise: number;
  advanceAppliedPaise: number;
  payablePaise: number;
  paidFromLedgerId: string | null;
  paidFromLedgerName: string | null;
  anyLineMissingLedger: boolean;
  projectId: string | null;
  projectName: string | null;
}

export interface ReimbursementClaimLink {
  id: string;
  claimId: string;
  claimNumber: string;
  fromDate: IsoDate;
  toDate: IsoDate;
  purpose: string;
  claimTotalPaise: number;
  advanceAppliedPaise: number;
  amountPaise: number;
}

export interface EmployeeReimbursementSummary {
  id: string;
  reimbursementNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  paidFromLedgerId: string;
  paidFromLedgerName: string;
  amountPaise: number;
  claimCount: number;
  claimNumbers: string[];
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface EmployeeReimbursement extends EmployeeReimbursementSummary {
  companyId: string;
  narration: string;
  claims: ReimbursementClaimLink[];
}

export interface EmployeeReimbursementInput {
  employeeId: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  /** Cash or bank asset ledger from which the reimbursement is paid. */
  paidFromLedgerId: string;
  /** Optional employee payable liability ledger used to accrue unposted approved claims before paying. */
  payableLedgerId?: string | null;
  /** Default expense ledger for lines on unposted approved claims that lack an assigned ledger. */
  defaultExpenseLedgerId?: string | null;
  narration?: string;
  /** One or more open payable claims of this employee to pay in full. */
  claimIds: string[];
}

export interface EmployeeReimbursementTotals {
  totalPayablePaise: number;
  payableClaimCount: number;
  payableEmployeeCount: number;
  totalPaidPaise: number;
  paidCount: number;
}

export const REIMBURSEMENT_PREFIX = 'RMB-';
const MAX_REIMBURSEMENT_PAISE = 10_000_000_000_00; // ₹10,00,00,00,000.00
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export function formatReimbursementNumber(seq: number): string {
  return `${REIMBURSEMENT_PREFIX}${String(seq).padStart(5, '0')}`;
}

export function nextReimbursementNumber(existing: readonly string[]): string {
  let max = 0;
  for (const num of existing) {
    if (!num.startsWith(REIMBURSEMENT_PREFIX)) continue;
    const n = Number(num.slice(REIMBURSEMENT_PREFIX.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return formatReimbursementNumber(max + 1);
}

/**
 * Returns true when an out-of-pocket TA/DA claim still has a positive net amount owed to the employee:
 * - `'approved'` claims awaiting posting/payment (`totalPaise - advanceAppliedPaise > 0`), or
 * - `'posted'` claims accrued against an employee payable liability ledger (claims posted directly
 *   against a Cash/Bank asset ledger in F4.04 were already paid out of Cash/Bank when posted).
 */
export function isClaimReimbursementPayable(claim: {
  status: ClaimStatus;
  totalPaise: number;
  advanceAppliedPaise?: number;
  advanceSettlement?: { appliedPaise: number } | null;
  paidFromLedgerNature?: LedgerNature | null;
}): boolean {
  const payablePaise = claimSettlementPayablePaise(claim);
  if (payablePaise <= 0) return false;
  if (claim.status === 'approved') return true;
  if (claim.status === 'posted') {
    return (claim.paidFromLedgerNature ?? 'liability') === 'liability';
  }
  return false;
}

export function reimbursementEmployeeLabel(
  item: Pick<EmployeeReimbursementSummary, 'employeeCode' | 'employeeName'>,
): string {
  return partyLabel({ code: item.employeeCode, name: item.employeeName });
}

/** Picks a default Employee Payable liability ledger when one clearly matches by name. */
export function defaultEmployeePayableLedger<T extends Pick<Ledger, 'id' | 'name' | 'nature'>>(
  ledgers: readonly T[],
): T | null {
  const liabilityLedgers = ledgers.filter((ledger) => ledger.nature === 'liability');
  return (
    liabilityLedgers.find((ledger) => /employee.*payable/i.test(ledger.name)) ??
    liabilityLedgers.find((ledger) => /reimbursements?\s+payable/i.test(ledger.name)) ??
    liabilityLedgers.find((ledger) => /staff.*payable/i.test(ledger.name)) ??
    liabilityLedgers.find((ledger) => /expense.*payable/i.test(ledger.name)) ??
    null
  );
}

export function payableClaimsTotal(claims: readonly Pick<PayableClaim, 'payablePaise'>[]): number {
  let sum = 0;
  for (const claim of claims) {
    if (Number.isSafeInteger(claim.payablePaise) && claim.payablePaise > 0) {
      sum += claim.payablePaise;
    }
  }
  return sum;
}

export function employeeReimbursementTotals(
  payableClaims: readonly Pick<PayableClaim, 'employeeId' | 'payablePaise'>[],
  reimbursements: readonly Pick<EmployeeReimbursementSummary, 'amountPaise'>[],
): EmployeeReimbursementTotals {
  let totalPayablePaise = 0;
  let payableClaimCount = 0;
  const employees = new Set<string>();
  for (const claim of payableClaims) {
    if (claim.payablePaise > 0) {
      totalPayablePaise += claim.payablePaise;
      payableClaimCount += 1;
      employees.add(claim.employeeId);
    }
  }

  let totalPaidPaise = 0;
  for (const item of reimbursements) {
    if (item.amountPaise > 0) {
      totalPaidPaise += item.amountPaise;
    }
  }

  return {
    totalPayablePaise,
    payableClaimCount,
    payableEmployeeCount: employees.size,
    totalPaidPaise,
    paidCount: reimbursements.length,
  };
}

export function normalizeEmployeeReimbursementInput(
  input: EmployeeReimbursementInput,
): EmployeeReimbursementInput {
  const uniqueClaimIds: string[] = [];
  const seen = new Set<string>();
  for (const rawId of Array.isArray(input.claimIds) ? input.claimIds : []) {
    const trimmed = typeof rawId === 'string' ? rawId.trim() : '';
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      uniqueClaimIds.push(trimmed);
    }
  }

  return {
    employeeId: (input.employeeId ?? '').trim(),
    paymentDate: (input.paymentDate ?? '').trim(),
    mode: input.mode,
    reference: (input.reference ?? '').trim(),
    paidFromLedgerId: (input.paidFromLedgerId ?? '').trim(),
    payableLedgerId: input.payableLedgerId?.trim() || null,
    defaultExpenseLedgerId: input.defaultExpenseLedgerId?.trim() || null,
    narration: (input.narration ?? '').trim(),
    claimIds: uniqueClaimIds,
  };
}

export interface ValidateEmployeeReimbursementContext {
  openClaims?: readonly Pick<
    PayableClaim,
    'claimId' | 'employeeId' | 'fromDate' | 'status' | 'payablePaise' | 'anyLineMissingLedger'
  >[];
  paidFromNature?: LedgerNature | null;
  payableNature?: LedgerNature | null;
  defaultExpenseNature?: LedgerNature | null;
}

export function validateEmployeeReimbursement(
  rawInput: EmployeeReimbursementInput,
  context?: ValidateEmployeeReimbursementContext,
): Record<string, string> {
  const input = normalizeEmployeeReimbursementInput(rawInput);
  const errors: Record<string, string> = {};

  if (!input.employeeId) {
    errors.employeeId = 'Choose the employee.';
  }

  const paymentDateValid = isValidIsoDate(input.paymentDate);
  if (!paymentDateValid) {
    errors.paymentDate = 'Enter the payment date.';
  }

  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose how the reimbursement was paid.';
  } else if (input.mode === 'cheque' && !input.reference) {
    errors.reference = 'Enter the cheque number.';
  } else if (input.reference.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }

  if (!input.paidFromLedgerId) {
    errors.paidFromLedgerId = 'Choose the cash or bank ledger to pay from.';
  } else if (context?.paidFromNature !== undefined && context.paidFromNature !== 'asset') {
    errors.paidFromLedgerId = 'Reimbursement must be paid from a cash or bank (asset) ledger.';
  }

  if (input.payableLedgerId) {
    if (input.payableLedgerId === input.paidFromLedgerId) {
      errors.payableLedgerId =
        'Employee payable ledger must be different from the cash or bank ledger paid from.';
    } else if (context?.payableNature !== undefined && context.payableNature !== 'liability') {
      errors.payableLedgerId = 'Employee payable ledger must have a liability nature.';
    }
  }

  if ((input.narration ?? '').length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }

  if (input.claimIds.length === 0) {
    errors.claimIds = 'Select at least one payable claim to reimburse.';
    return errors;
  }

  if (context?.openClaims) {
    const byId = new Map(context.openClaims.map((claim) => [claim.claimId, claim]));
    let totalPaise = 0;
    let needsDefaultExpenseLedger = false;

    for (const claimId of input.claimIds) {
      const claim = byId.get(claimId);
      if (!claim || (input.employeeId && claim.employeeId !== input.employeeId)) {
        errors.claimIds = 'Select only open payable claims belonging to this employee.';
        break;
      }
      if (claim.payablePaise <= 0) {
        errors.claimIds = 'Selected claim has no remaining payable amount.';
        break;
      }
      if (
        paymentDateValid &&
        isValidIsoDate(claim.fromDate) &&
        input.paymentDate < claim.fromDate
      ) {
        errors.paymentDate =
          'Payment date cannot be earlier than the travel start date of a selected claim.';
      }
      if (claim.status === 'approved' && claim.anyLineMissingLedger) {
        needsDefaultExpenseLedger = true;
      }
      totalPaise += claim.payablePaise;
    }

    if (!errors.claimIds) {
      if (totalPaise <= 0 || totalPaise > MAX_REIMBURSEMENT_PAISE) {
        errors.claimIds = 'Total reimbursement amount must be greater than zero.';
      }
    }

    if (needsDefaultExpenseLedger && !input.defaultExpenseLedgerId) {
      errors.defaultExpenseLedgerId =
        'Select a travel expense ledger for lines without an assigned ledger.';
    }
  }

  if (
    input.defaultExpenseLedgerId &&
    context?.defaultExpenseNature !== undefined &&
    context.defaultExpenseNature !== 'expense'
  ) {
    errors.defaultExpenseLedgerId = 'Default expense ledger must have an expense nature.';
  }

  return errors;
}

export interface ReimbursementPaymentPostingClaim {
  payablePaise: number;
  /** Liability ledger where this claim's payable is accrued (either previously posted or newly accrued). */
  payableLedgerId: string | null;
  /** Direct expense lines when paying an approved claim in one step without accruing to a liability ledger. */
  directExpenseLines?: {
    departmentId: string | null;
    projectId: string | null;
    siteId: string | null;
    lines: readonly { amountPaise: number; ledgerId: string | null }[];
  };
}

/**
 * Builds the balanced payment voucher (`PV/...`) lines for an employee reimbursement:
 * - Debits each accrued liability payable ledger against `employeeId` (clearing the employee's Party Ledger payable)
 * - Debits expense lines directly if an approved claim is paid without a liability accrual step
 * - Credits the Cash/Bank (`asset`) ledger for the total reimbursement paid
 */
export function reimbursementPaymentPostingLines(params: {
  employeeId: string;
  paidFromLedgerId: string;
  defaultExpenseLedgerId?: string | null;
  claims: readonly ReimbursementPaymentPostingClaim[];
}): VoucherLineInput[] {
  const byPayableLedger = new Map<string, number>();
  const directLines: VoucherLineInput[] = [];
  let totalPaise = 0;

  for (const claim of params.claims) {
    if (claim.payablePaise <= 0) continue;
    totalPaise += claim.payablePaise;

    if (claim.payableLedgerId) {
      byPayableLedger.set(
        claim.payableLedgerId,
        (byPayableLedger.get(claim.payableLedgerId) ?? 0) + claim.payablePaise,
      );
    } else if (claim.directExpenseLines) {
      const dims: LineDimensions = {
        ...(claim.directExpenseLines.departmentId
          ? { department: claim.directExpenseLines.departmentId }
          : {}),
        ...(claim.directExpenseLines.projectId
          ? { project: claim.directExpenseLines.projectId }
          : {}),
        ...(claim.directExpenseLines.siteId ? { site: claim.directExpenseLines.siteId } : {}),
      };
      const hasDims = Object.keys(dims).length > 0;
      for (const line of claim.directExpenseLines.lines) {
        const ledgerId = line.ledgerId ?? params.defaultExpenseLedgerId;
        if (!ledgerId) {
          throw new Error('Missing expense ledger for direct claim reimbursement posting');
        }
        directLines.push({
          ledgerId,
          debitPaise: line.amountPaise,
          creditPaise: 0,
          ...(hasDims ? { dimensions: dims } : {}),
          partyId: null,
        });
      }
    } else {
      throw new Error('Claim reimbursement posting requires payableLedgerId or directExpenseLines');
    }
  }

  const lines: VoucherLineInput[] = [
    ...[...byPayableLedger].map(([ledgerId, amount]) => ({
      ledgerId,
      debitPaise: amount,
      creditPaise: 0,
      dimensions: {},
      partyId: params.employeeId,
    })),
    ...directLines,
    {
      ledgerId: params.paidFromLedgerId,
      debitPaise: 0,
      creditPaise: totalPaise,
      dimensions: {},
      partyId: null,
    },
  ];

  return lines;
}

export function reimbursementVoucherNarration(params: {
  reimbursementNumber: string;
  employeeCode: string;
  employeeName: string;
  claimNumbers: readonly string[];
  mode: PaymentMode;
  reference?: string;
  narration?: string;
}): string {
  const explicit = params.narration?.trim();
  if (explicit) return explicit;
  const who = partyLabel({ code: params.employeeCode, name: params.employeeName });
  const claimsText = params.claimNumbers.join(', ');
  const modeText = paymentModeLabel(params.mode);
  const ref = params.reference?.trim();
  const modePart = ref ? `${modeText} ${ref}` : modeText;
  return `Employee reimbursement ${params.reimbursementNumber} to ${who} (${claimsText}) — ${modePart}`;
}

export function isReimbursementInProjectScope(
  reimbursement: Pick<EmployeeReimbursement, 'claims'>,
  inScopeClaimIds: ReadonlySet<string>,
): boolean {
  return (
    reimbursement.claims.length > 0 &&
    reimbursement.claims.every((link) => inScopeClaimIds.has(link.claimId))
  );
}

export const EMPLOYEE_REIMBURSEMENT_AUDIT_FIELDS = {
  reimbursementNumber: 'Reimbursement number',
  employee: 'Employee',
  paymentDate: 'Payment date',
  amount: 'Amount',
  mode: 'Payment mode',
  reference: 'Reference',
  paidFromLedgerName: 'Paid from ledger',
  claims: 'Claims settled',
  voucherNumber: 'Voucher',
} as const;

export function employeeReimbursementAuditView(reimbursement: EmployeeReimbursement) {
  return {
    reimbursementNumber: reimbursement.reimbursementNumber,
    employee: reimbursementEmployeeLabel(reimbursement),
    paymentDate: reimbursement.paymentDate,
    amount: formatPaise(reimbursement.amountPaise),
    mode: paymentModeLabel(reimbursement.mode),
    reference: reimbursement.reference || null,
    paidFromLedgerName: reimbursement.paidFromLedgerName,
    claims: reimbursement.claimNumbers.join(', '),
    voucherNumber: reimbursement.voucher.number,
  };
}
