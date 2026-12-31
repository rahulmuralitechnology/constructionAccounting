import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import { MAX_LINE_PAISE, type VoucherLineInput } from './voucher';

export const PAYMENT_MODES = [
  { value: 'bank_transfer', label: 'Bank transfer', reference: 'UTR / reference number' },
  { value: 'cheque', label: 'Cheque', reference: 'Cheque number' },
  { value: 'cash', label: 'Cash', reference: 'Receipt number' },
  { value: 'card', label: 'Card', reference: 'Card reference' },
  { value: 'other', label: 'Other', reference: 'Reference' },
] as const;

export type PaymentMode = (typeof PAYMENT_MODES)[number]['value'];

export const isPaymentMode = (value: unknown): value is PaymentMode =>
  PAYMENT_MODES.some((mode) => mode.value === value);

export const paymentModeLabel = (mode: PaymentMode) =>
  PAYMENT_MODES.find((option) => option.value === mode)?.label ?? mode;

/** What the reference field holds for a mode, e.g. "Cheque number". */
export const paymentReferenceLabel = (mode: PaymentMode) =>
  PAYMENT_MODES.find((option) => option.value === mode)?.reference ?? 'Reference';

export interface PaymentAllocationInput {
  billId: string;
  amountPaise: number;
}

export interface PaymentInput {
  partyId: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  /** Cash or bank ledger the money leaves from. */
  paidFromLedgerId: string;
  narration: string;
  allocations: PaymentAllocationInput[];
  /** Manual additional advance payment in paise (kept unallocated for future bills). */
  advancePaise?: number;
  /** Asset ledger debited for the additional advance (auto-resolved if omitted). */
  advanceLedgerId?: string | null;
  /** Optional project link for tagging site advances / direct payments. */
  projectId?: string | null;
  /** Optional flag to include this payment (or its advance portion) in the project's client bill. */
  isBillable?: boolean;
}

export interface PaymentAllocation extends PaymentAllocationInput {
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  billTotalPaise: number;
}

export interface PaymentAdvanceAdjustment {
  id: string;
  billId: string;
  amountPaise: number;
  adjustmentDate: IsoDate;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  billTotalPaise: number;
  voucher: { id: string; number: string | null };
}

export interface PaymentAdvanceAdjustmentInput {
  adjustmentDate: IsoDate;
  narration?: string;
  allocations: PaymentAllocationInput[];
}

export interface PaymentSummary {
  id: string;
  partyId: string;
  partyName: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  attachmentCount?: number;
  amountPaise: number;
  billPaymentPaise?: number;
  advancePaise?: number;
  advanceAdjustedPaise?: number;
  advanceRemainingPaise?: number;
  projectId?: string | null;
  projectName?: string | null;
  isBillable?: boolean;
  billedInvoiceId?: string | null;
  billedInvoiceNumber?: string | null;
  voucher: { id: string; number: string | null };
}

export interface Payment extends PaymentSummary {
  paidFromLedgerId: string;
  paidFromLedgerName: string;
  advanceLedgerId?: string | null;
  advanceLedgerName?: string | null;
  narration: string;
  allocations: PaymentAllocation[];
  advanceAdjustments?: PaymentAdvanceAdjustment[];
  warnings?: string[];
  createdAt: string;
}

/** A payment as it appears on one of the bills it settles. */
export interface BillPayment {
  paymentId: string;
  paymentDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  voucherNumber: string | null;
  amountPaise: number;
  isAdvanceAdjustment?: boolean;
}

/** A posted bill that can still be paid, with the payable ledger it was credited to. */
export interface OpenBill {
  billId: string;
  partyId: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  totalPaise: number;
  paidPaise?: number;
  outstandingPaise: number;
  payableLedgerId: string;
  projectName?: string | null;
  totalLabours?: number | null;
  totalHoursCenti?: number | null;
}

export type BillPaymentState = 'unpaid' | 'part_paid' | 'paid';

export const BILL_PAYMENT_STATE_LABELS: Record<BillPaymentState, string> = {
  unpaid: 'Unpaid',
  part_paid: 'Part paid',
  paid: 'Paid',
};

export function billPaymentState(totalPaise: number, paidPaise: number): BillPaymentState {
  if (paidPaise <= 0) return 'unpaid';
  return paidPaise >= totalPaise ? 'paid' : 'part_paid';
}

export const paymentTotal = (allocations: Pick<PaymentAllocationInput, 'amountPaise'>[]) =>
  allocations.reduce(
    (sum, allocation) =>
      sum + (Number.isSafeInteger(allocation.amountPaise) ? allocation.amountPaise : 0),
    0,
  );

export const paymentAdvanceRemaining = (advancePaise: number, advanceAdjustedPaise: number) =>
  Math.max(
    0,
    (Number.isSafeInteger(advancePaise) ? advancePaise : 0) -
      (Number.isSafeInteger(advanceAdjustedPaise) ? advanceAdjustedPaise : 0),
  );

export const paymentGrandTotal = (
  allocations: Pick<PaymentAllocationInput, 'amountPaise'>[],
  advancePaise = 0,
) =>
  paymentTotal(allocations) +
  (Number.isSafeInteger(advancePaise) && advancePaise > 0 ? advancePaise : 0);

/**
 * Recoverable amount when a supplier payment is tagged billable to a client project:
 * - If the payment includes an advance portion, only the advance portion is billed so already-billable
 *   bill lines settled by this payment are never double-billed.
 * - Otherwise (direct payment with no advance portion), the full payment amount is billed.
 */
export function paymentBillableAmountPaise(
  payment: Pick<PaymentSummary, 'amountPaise' | 'advancePaise'>,
): number {
  const advancePaise = payment.advancePaise ?? 0;
  if (Number.isSafeInteger(advancePaise) && advancePaise > 0) {
    return advancePaise;
  }
  return Number.isSafeInteger(payment.amountPaise) && payment.amountPaise > 0
    ? payment.amountPaise
    : 0;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

/**
 * Checks a payment against the bills it is allocated to and any optional additional advance.
 * `open` holds the supplier's bills that can still be paid; allocation errors are keyed
 * `allocations.<index>.amountPaise`.
 */
export function validatePayment(
  input: PaymentInput,
  open: Pick<OpenBill, 'billId' | 'outstandingPaise'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const reference = (input.reference ?? '').trim();
  const bankReference = (input.bankReference ?? '').trim();
  const chequeDate = input.chequeDate?.trim() || null;
  const advancePaise = input.advancePaise ?? 0;
  if (!input.partyId) errors.partyId = 'Choose the supplier.';
  if (!isDate(input.paymentDate)) errors.paymentDate = 'Enter the payment date.';
  if (!isPaymentMode(input.mode)) errors.mode = 'Choose how the payment was made.';
  else if (input.mode === 'cheque' && !reference) {
    errors.reference = 'Enter the cheque number.';
  }
  if (reference.length > 100) errors.reference = 'Use at most 100 characters.';
  if (bankReference.length > 100) errors.bankReference = 'Use at most 100 characters.';
  if (chequeDate && !isDate(chequeDate)) errors.chequeDate = 'Enter a valid cheque date.';
  if (!input.paidFromLedgerId) errors.paidFromLedgerId = 'Choose the cash or bank ledger.';
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  if (input.isBillable && !input.projectId?.trim()) {
    errors.projectId = 'Select a project to mark this payment as billable.';
  }

  const validAdvance =
    Number.isSafeInteger(advancePaise) && advancePaise >= 0 && advancePaise <= MAX_LINE_PAISE;
  if (!validAdvance) {
    errors.advancePaise = 'Enter a valid additional advance amount of zero or more.';
  } else if (
    advancePaise > 0 &&
    input.advanceLedgerId &&
    input.paidFromLedgerId &&
    input.advanceLedgerId === input.paidFromLedgerId
  ) {
    errors.advanceLedgerId = 'Choose an advance ledger separate from the cash or bank ledger.';
  }

  const allocated = input.allocations.filter((allocation) => allocation.amountPaise !== 0);
  const hasAdvance = validAdvance && advancePaise > 0;
  if (allocated.length === 0 && !hasAdvance && !errors.advancePaise) {
    errors.allocations =
      'Enter the amount paid against at least one bill or an additional advance amount.';
  }
  const seen = new Set<string>();
  input.allocations.forEach((allocation, index) => {
    const key = `allocations.${index}.amountPaise`;
    if (allocation.amountPaise === 0) return;
    const bill = open.find((candidate) => candidate.billId === allocation.billId);
    if (!bill || seen.has(allocation.billId)) {
      errors[key] = 'Choose an unpaid posted bill from this supplier.';
    } else if (!Number.isSafeInteger(allocation.amountPaise) || allocation.amountPaise < 0) {
      errors[key] = 'Enter an amount above zero.';
    } else if (allocation.amountPaise > bill.outstandingPaise) {
      errors[key] = `More than the ${formatPaise(bill.outstandingPaise)} outstanding on this bill.`;
    }
    seen.add(allocation.billId);
  });

  if (
    validAdvance &&
    !errors.advancePaise &&
    paymentGrandTotal(
      input.allocations.filter((allocation) => allocation.amountPaise > 0),
      advancePaise,
    ) > MAX_LINE_PAISE
  ) {
    errors.advancePaise = 'Total payment exceeds the maximum allowed amount.';
  }
  return errors;
}

/**
 * Payment voucher lines: each bill's payable ledger is debited against the supplier, any
 * additional advance is debited separately to the advance asset ledger against the supplier,
 * and the grand total is credited to the cash or bank ledger.
 */
export function paymentPostingLines(
  input: Pick<
    PaymentInput,
    'partyId' | 'paidFromLedgerId' | 'allocations' | 'advancePaise' | 'advanceLedgerId'
  >,
  open: Pick<OpenBill, 'billId' | 'payableLedgerId'>[],
): VoucherLineInput[] {
  const byLedger = new Map<string, number>();
  const positiveAllocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
  for (const allocation of positiveAllocations) {
    const ledgerId = open.find((bill) => bill.billId === allocation.billId)!.payableLedgerId;
    byLedger.set(ledgerId, (byLedger.get(ledgerId) ?? 0) + allocation.amountPaise);
  }
  const lines: VoucherLineInput[] = [...byLedger].map(([ledgerId, amount]) => ({
    ledgerId,
    debitPaise: amount,
    creditPaise: 0,
    dimensions: {},
    partyId: input.partyId,
  }));
  const advancePaise = input.advancePaise ?? 0;
  if (advancePaise > 0 && input.advanceLedgerId) {
    lines.push({
      ledgerId: input.advanceLedgerId,
      debitPaise: advancePaise,
      creditPaise: 0,
      dimensions: {},
      partyId: input.partyId,
    });
  }
  lines.push({
    ledgerId: input.paidFromLedgerId,
    debitPaise: 0,
    creditPaise: paymentGrandTotal(positiveAllocations, advancePaise),
    dimensions: {},
    partyId: null,
  });
  return lines;
}

/**
 * Validates adjusting an existing payment's remaining advance balance against future open bills.
 */
export function validatePaymentAdvanceAdjustment(
  input: PaymentAdvanceAdjustmentInput,
  availableAdvancePaise: number,
  open: Pick<OpenBill, 'billId' | 'outstandingPaise'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.adjustmentDate)) errors.adjustmentDate = 'Enter the adjustment date.';
  if ((input.narration ?? '').trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  const active = input.allocations.filter((allocation) => allocation.amountPaise !== 0);
  if (active.length === 0) {
    errors.allocations = 'Enter the amount to adjust against at least one bill.';
    return errors;
  }
  const seen = new Set<string>();
  let total = 0;
  let valid = true;
  input.allocations.forEach((allocation, index) => {
    const key = `allocations.${index}.amountPaise`;
    if (allocation.amountPaise === 0) return;
    const bill = open.find((candidate) => candidate.billId === allocation.billId);
    if (!bill || seen.has(allocation.billId)) {
      errors[key] = 'Choose an unpaid posted bill from this supplier.';
      valid = false;
    } else if (!Number.isSafeInteger(allocation.amountPaise) || allocation.amountPaise < 0) {
      errors[key] = 'Enter an amount above zero.';
      valid = false;
    } else if (allocation.amountPaise > bill.outstandingPaise) {
      errors[key] = `More than the ${formatPaise(bill.outstandingPaise)} outstanding on this bill.`;
      valid = false;
    } else {
      total += allocation.amountPaise;
    }
    seen.add(allocation.billId);
  });
  if (valid && total > availableAdvancePaise) {
    errors.allocations = `More than the ${formatPaise(availableAdvancePaise)} advance remaining on this payment.`;
  }
  return errors;
}

/**
 * Journal voucher lines for adjusting an existing supplier advance against bills:
 * debits each bill's payable ledger (against the supplier) and credits the advance asset ledger
 * (against the supplier).
 */
export function paymentAdvanceAdjustmentPostingLines(
  input: {
    partyId: string;
    advanceLedgerId: string;
    allocations: PaymentAllocationInput[];
  },
  open: Pick<OpenBill, 'billId' | 'payableLedgerId'>[],
): VoucherLineInput[] {
  const byLedger = new Map<string, number>();
  const positiveAllocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
  for (const allocation of positiveAllocations) {
    const ledgerId = open.find((bill) => bill.billId === allocation.billId)!.payableLedgerId;
    byLedger.set(ledgerId, (byLedger.get(ledgerId) ?? 0) + allocation.amountPaise);
  }
  const lines: VoucherLineInput[] = [...byLedger].map(([ledgerId, amount]) => ({
    ledgerId,
    debitPaise: amount,
    creditPaise: 0,
    dimensions: {},
    partyId: input.partyId,
  }));
  lines.push({
    ledgerId: input.advanceLedgerId,
    debitPaise: 0,
    creditPaise: paymentTotal(positiveAllocations),
    dimensions: {},
    partyId: input.partyId,
  });
  return lines;
}
