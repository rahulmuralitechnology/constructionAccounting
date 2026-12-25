import type { IsoDate } from './financial-year';
import type { LinkedPeriodBillLock } from './invoice';
import { formatPaise } from './money';
import { isPaymentMode, type PaymentMode } from './payment';
import { MAX_LINE_PAISE, type VoucherLineInput } from './voucher';

export interface ReceiptAllocationInput {
  invoiceId: string;
  amountPaise: number;
}

export interface ReceiptInput {
  partyId: string;
  projectId?: string | null;
  receiptDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  /** Cash or bank ledger the money is received into. */
  receivedIntoLedgerId: string;
  /** Customer receivable ledger credited for any unallocated balance. */
  receivableLedgerId: string | null;
  narration: string;
  /** Total money received; may exceed the allocations when a balance is kept on account. */
  amountPaise: number;
  allocations: ReceiptAllocationInput[];
}

export interface ReceiptAllocation extends ReceiptAllocationInput {
  invoiceNumber: string;
  invoiceDate: IsoDate;
  invoiceTotalPaise: number;
}

export interface ReceiptSummary {
  id: string;
  partyId: string;
  partyName: string;
  projectId?: string | null;
  receiptDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  attachmentCount?: number;
  amountPaise: number;
  allocatedPaise: number;
  unallocatedPaise: number;
  /** True when the receipt's posted voucher has been reversed. */
  reversed?: boolean;
  voucher: { id: string; number: string | null };
}

export interface Receipt extends ReceiptSummary {
  receivedIntoLedgerId: string;
  receivedIntoLedgerName: string;
  receivableLedgerId: string | null;
  receivableLedgerName: string | null;
  narration: string;
  allocations: ReceiptAllocation[];
  warnings?: string[];
  createdAt: string;
  periodBillLock?: LinkedPeriodBillLock | null;
}

/** A customer receipt as it appears on one of the invoices it settles. */
export interface InvoiceReceipt {
  receiptId: string;
  receiptDate: IsoDate;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  voucherNumber: string | null;
  amountPaise: number;
}

/** A posted invoice with something still receivable, and the receivable ledger it debited. */
export interface OpenInvoice {
  invoiceId: string;
  partyId: string;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  totalPaise: number;
  outstandingPaise: number;
  receivableLedgerId: string;
}

export type InvoiceReceiptState = 'unpaid' | 'part_paid' | 'paid';

export const INVOICE_RECEIPT_STATE_LABELS: Record<InvoiceReceiptState, string> = {
  unpaid: 'Unpaid',
  part_paid: 'Part received',
  paid: 'Received',
};

export function invoiceReceiptState(
  totalPaise: number,
  receivedPaise: number,
): InvoiceReceiptState {
  if (receivedPaise <= 0) return 'unpaid';
  return receivedPaise >= totalPaise ? 'paid' : 'part_paid';
}

export const receiptAllocatedTotal = (allocations: Pick<ReceiptAllocationInput, 'amountPaise'>[]) =>
  allocations.reduce(
    (sum, allocation) =>
      sum +
      (Number.isSafeInteger(allocation.amountPaise) && allocation.amountPaise > 0
        ? allocation.amountPaise
        : 0),
    0,
  );

export const receiptUnallocated = (amountPaise: number, allocatedPaise: number) =>
  Math.max(0, (Number.isSafeInteger(amountPaise) ? amountPaise : 0) - allocatedPaise);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

/**
 * Checks a customer receipt and any initial invoice allocations. Unlike supplier payments, a
 * receipt may leave part or all of its amount unallocated on account against the customer.
 */
export function validateReceipt(
  input: ReceiptInput,
  open: Pick<OpenInvoice, 'invoiceId' | 'outstandingPaise' | 'receivableLedgerId'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const reference = (input.reference ?? '').trim();
  const bankReference = (input.bankReference ?? '').trim();
  const chequeDate = input.chequeDate?.trim() || null;
  if (!input.partyId) errors.partyId = 'Choose the customer.';
  if (!isDate(input.receiptDate)) errors.receiptDate = 'Enter the receipt date.';
  if (!isPaymentMode(input.mode)) errors.mode = 'Choose how the money was received.';
  else if (input.mode === 'cheque' && !reference) {
    errors.reference = 'Enter the cheque number.';
  }
  if (reference.length > 100) errors.reference = 'Use at most 100 characters.';
  if (bankReference.length > 100) errors.bankReference = 'Use at most 100 characters.';
  if (chequeDate && !isDate(chequeDate)) errors.chequeDate = 'Enter a valid cheque date.';
  if (!input.receivedIntoLedgerId) errors.receivedIntoLedgerId = 'Choose the cash or bank ledger.';
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  const validAmount =
    Number.isSafeInteger(input.amountPaise) &&
    input.amountPaise > 0 &&
    input.amountPaise <= MAX_LINE_PAISE;
  if (!validAmount) errors.amountPaise = 'Enter the amount received.';

  const seen = new Set<string>();
  let allocatedPaise = 0;
  let validAllocations = true;
  input.allocations.forEach((allocation, index) => {
    const key = `allocations.${index}.amountPaise`;
    if (allocation.amountPaise === 0) return;
    const invoice = open.find((candidate) => candidate.invoiceId === allocation.invoiceId);
    if (!invoice || seen.has(allocation.invoiceId)) {
      errors[key] = 'Choose an unpaid posted invoice for this customer.';
      validAllocations = false;
    } else if (!Number.isSafeInteger(allocation.amountPaise) || allocation.amountPaise < 0) {
      errors[key] = 'Enter an amount above zero.';
      validAllocations = false;
    } else if (allocation.amountPaise > invoice.outstandingPaise) {
      errors[key] =
        `More than the ${formatPaise(invoice.outstandingPaise)} outstanding on this invoice.`;
      validAllocations = false;
    } else {
      allocatedPaise += allocation.amountPaise;
      if (input.receivedIntoLedgerId && invoice.receivableLedgerId === input.receivedIntoLedgerId) {
        errors.receivedIntoLedgerId =
          'Choose a cash or bank ledger separate from the customer receivable ledger.';
      }
    }
    seen.add(allocation.invoiceId);
  });

  if (validAmount && validAllocations) {
    if (allocatedPaise > input.amountPaise) {
      errors.allocations = `More than the ${formatPaise(input.amountPaise)} received on this receipt.`;
    } else if (allocatedPaise < input.amountPaise) {
      if (!input.receivableLedgerId) {
        errors.receivableLedgerId = 'Choose the customer receivable ledger.';
      } else if (
        input.receivedIntoLedgerId &&
        input.receivableLedgerId === input.receivedIntoLedgerId
      ) {
        errors.receivableLedgerId =
          'Choose a receivable ledger separate from the cash or bank ledger.';
      }
    }
  }
  return errors;
}

/**
 * Checks a later allocation of an unallocated receipt balance against open invoices.
 */
export function validateReceiptAllocation(
  allocations: ReceiptAllocationInput[],
  unallocatedPaise: number,
  open: Pick<OpenInvoice, 'invoiceId' | 'outstandingPaise'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const active = allocations.filter((allocation) => allocation.amountPaise !== 0);
  if (active.length === 0) {
    errors.allocations = 'Enter the amount to allocate against at least one invoice.';
    return errors;
  }
  const seen = new Set<string>();
  let total = 0;
  let valid = true;
  allocations.forEach((allocation, index) => {
    const key = `allocations.${index}.amountPaise`;
    if (allocation.amountPaise === 0) return;
    const invoice = open.find((candidate) => candidate.invoiceId === allocation.invoiceId);
    if (!invoice || seen.has(allocation.invoiceId)) {
      errors[key] = 'Choose an unpaid posted invoice for this customer.';
      valid = false;
    } else if (!Number.isSafeInteger(allocation.amountPaise) || allocation.amountPaise < 0) {
      errors[key] = 'Enter an amount above zero.';
      valid = false;
    } else if (allocation.amountPaise > invoice.outstandingPaise) {
      errors[key] =
        `More than the ${formatPaise(invoice.outstandingPaise)} outstanding on this invoice.`;
      valid = false;
    } else {
      total += allocation.amountPaise;
    }
    seen.add(allocation.invoiceId);
  });
  if (valid && total > unallocatedPaise) {
    errors.allocations = `More than the ${formatPaise(unallocatedPaise)} unallocated on this receipt.`;
  }
  return errors;
}

/**
 * Receipt voucher lines: the cash or bank ledger is debited with the full receipt, and each
 * settled invoice's receivable ledger (plus the unallocated receivable ledger for any balance kept
 * on account) is credited against the customer.
 */
export function receiptPostingLines(
  input: Pick<
    ReceiptInput,
    'partyId' | 'receivedIntoLedgerId' | 'receivableLedgerId' | 'amountPaise' | 'allocations'
  >,
  open: Pick<OpenInvoice, 'invoiceId' | 'receivableLedgerId'>[],
): VoucherLineInput[] {
  const byLedger = new Map<string, number>();
  for (const allocation of input.allocations) {
    if (allocation.amountPaise <= 0) continue;
    const ledgerId = open.find((inv) => inv.invoiceId === allocation.invoiceId)!.receivableLedgerId;
    byLedger.set(ledgerId, (byLedger.get(ledgerId) ?? 0) + allocation.amountPaise);
  }
  const unallocated = receiptUnallocated(
    input.amountPaise,
    receiptAllocatedTotal(input.allocations),
  );
  if (unallocated > 0 && input.receivableLedgerId) {
    byLedger.set(
      input.receivableLedgerId,
      (byLedger.get(input.receivableLedgerId) ?? 0) + unallocated,
    );
  }
  return [
    {
      ledgerId: input.receivedIntoLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: null,
    },
    ...[...byLedger].map(([ledgerId, amount]) => ({
      ledgerId,
      debitPaise: 0,
      creditPaise: amount,
      dimensions: {},
      partyId: input.partyId,
    })),
  ];
}
