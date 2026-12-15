import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import type { VoucherLineInput } from './voucher';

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
}

export interface PaymentAllocation extends PaymentAllocationInput {
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  billTotalPaise: number;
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
  voucher: { id: string; number: string | null };
}

export interface Payment extends PaymentSummary {
  paidFromLedgerId: string;
  paidFromLedgerName: string;
  narration: string;
  allocations: PaymentAllocation[];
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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

/**
 * Checks a payment against the bills it is allocated to. `open` holds the supplier's bills that
 * can still be paid; allocation errors are keyed `allocations.<index>.amountPaise`.
 */
export function validatePayment(
  input: PaymentInput,
  open: Pick<OpenBill, 'billId' | 'outstandingPaise'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const reference = (input.reference ?? '').trim();
  const bankReference = (input.bankReference ?? '').trim();
  const chequeDate = input.chequeDate?.trim() || null;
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

  const allocated = input.allocations.filter((allocation) => allocation.amountPaise !== 0);
  if (allocated.length === 0)
    errors.allocations = 'Enter the amount paid against at least one bill.';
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
  return errors;
}

/**
 * Payment voucher lines: each bill's payable ledger is debited against the supplier, and the
 * total is credited to the cash or bank ledger.
 */
export function paymentPostingLines(
  input: Pick<PaymentInput, 'partyId' | 'paidFromLedgerId' | 'allocations'>,
  open: Pick<OpenBill, 'billId' | 'payableLedgerId'>[],
): VoucherLineInput[] {
  const byLedger = new Map<string, number>();
  for (const allocation of input.allocations) {
    if (allocation.amountPaise <= 0) continue;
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
    ledgerId: input.paidFromLedgerId,
    debitPaise: 0,
    creditPaise: paymentTotal(input.allocations),
    dimensions: {},
    partyId: null,
  });
  return lines;
}
