import type { ApprovalRequest } from './approval';
import type { LineDimensions } from './dimension';
import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import { MAX_LINE_PAISE, type VoucherLineInput } from './voucher';

export type NettingStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'posted';

export const NETTING_STATUS_LABELS: Record<NettingStatus, string> = {
  draft: 'Draft',
  submitted: 'Draft',
  approved: 'Ready to post',
  rejected: 'Cancelled',
  posted: 'Posted',
};

export type NettingPayableSource = 'bill' | 'voucher';
export type NettingReceivableSource = 'invoice' | 'voucher';

/** An open payable (posted supplier bill or standalone payable voucher) that can be netted. */
export interface OpenPayableItem {
  key: string;
  source: NettingPayableSource;
  billId: string | null;
  voucherId: string;
  label: string;
  documentNumber: string;
  documentDate: IsoDate;
  narration: string;
  ledgerId: string;
  ledgerName: string;
  projectIds: string[];
  originalPaise: number;
  outstandingPaise: number;
}

/** An open receivable (posted client invoice or standalone receivable voucher) that can be netted. */
export interface OpenReceivableItem {
  key: string;
  source: NettingReceivableSource;
  invoiceId: string | null;
  voucherId: string;
  label: string;
  documentNumber: string;
  documentDate: IsoDate;
  narration: string;
  ledgerId: string;
  ledgerName: string;
  projectIds: string[];
  originalPaise: number;
  outstandingPaise: number;
}

export interface NettingOpenItems {
  payables: OpenPayableItem[];
  receivables: OpenReceivableItem[];
}

export interface NettingInput {
  partyId: string;
  nettingDate: IsoDate;
  amountPaise: number;
  narration: string;
  /** Set when settling a posted supplier bill; mutually exclusive with `payableVoucherId`. */
  billId: string | null;
  /** Set when settling a standalone payable voucher; mutually exclusive with `billId`. */
  payableVoucherId: string | null;
  /** Liability ledger on `payableVoucherId` (optional when `billId` is set). */
  payableLedgerId: string | null;
  /** Set when settling a posted client invoice; mutually exclusive with `receivableVoucherId`. */
  invoiceId: string | null;
  /** Set when settling a standalone receivable voucher; mutually exclusive with `invoiceId`. */
  receivableVoucherId: string | null;
  /** Asset ledger on `receivableVoucherId` (optional when `invoiceId` is set). */
  receivableLedgerId: string | null;
}

export interface NettingLinkedPayable {
  source: NettingPayableSource;
  billId: string | null;
  voucherId: string;
  label: string;
  documentNumber: string;
  documentDate: IsoDate;
  narration: string;
  ledgerId: string;
  ledgerName: string;
  outstandingPaise: number;
}

export interface NettingLinkedReceivable {
  source: NettingReceivableSource;
  invoiceId: string | null;
  voucherId: string;
  label: string;
  documentNumber: string;
  documentDate: IsoDate;
  narration: string;
  ledgerId: string;
  ledgerName: string;
  outstandingPaise: number;
}

export interface NettingSummary {
  id: string;
  nettingNumber: string;
  partyId: string;
  partyName: string;
  nettingDate: IsoDate;
  amountPaise: number;
  status: NettingStatus;
  payable: {
    source: NettingPayableSource;
    billId: string | null;
    voucherId: string;
    label: string;
    ledgerName: string;
  };
  receivable: {
    source: NettingReceivableSource;
    invoiceId: string | null;
    voucherId: string;
    label: string;
    ledgerName: string;
  };
  voucher: { id: string; number: string | null } | null;
}

export interface Netting extends Omit<NettingSummary, 'payable' | 'receivable'> {
  narration: string;
  payable: NettingLinkedPayable;
  receivable: NettingLinkedReceivable;
  createdAt: string;
  approval: ApprovalRequest | null;
}

/** A posted netting as it appears on the supplier bill it settles. */
export interface BillNetting {
  nettingId: string;
  nettingNumber: string;
  nettingDate: IsoDate;
  receivableLabel: string;
  voucherNumber: string | null;
  amountPaise: number;
}

/** A posted netting as it appears on the client invoice it settles. */
export interface InvoiceNetting {
  nettingId: string;
  nettingNumber: string;
  nettingDate: IsoDate;
  payableLabel: string;
  voucherNumber: string | null;
  amountPaise: number;
}

export const openPayableKey = (item: {
  source: NettingPayableSource;
  billId: string | null;
  voucherId: string;
  ledgerId: string;
}) =>
  item.source === 'bill' ? `bill:${item.billId}` : `voucher:${item.voucherId}:${item.ledgerId}`;

export const openReceivableKey = (item: {
  source: NettingReceivableSource;
  invoiceId: string | null;
  voucherId: string;
  ledgerId: string;
}) =>
  item.source === 'invoice'
    ? `invoice:${item.invoiceId}`
    : `voucher:${item.voucherId}:${item.ledgerId}`;

/** "NET-00001" for the first netting document of a company. */
export const formatNettingNumber = (sequence: number) => `NET-${String(sequence).padStart(5, '0')}`;

/** The sequence after the highest existing netting number. */
export function nextNettingNumber(existing: string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = /^NET-(\d+)$/.exec(number);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatNettingNumber(highest + 1);
}

export const maxNettablePaise = (
  payable: Pick<OpenPayableItem, 'outstandingPaise'> | null | undefined,
  receivable: Pick<OpenReceivableItem, 'outstandingPaise'> | null | undefined,
) =>
  payable && receivable
    ? Math.max(0, Math.min(payable.outstandingPaise, receivable.outstandingPaise))
    : 0;

export function findOpenPayable(
  input: Pick<NettingInput, 'billId' | 'payableVoucherId' | 'payableLedgerId'>,
  openPayables: readonly OpenPayableItem[],
): OpenPayableItem | undefined {
  if (input.billId && !input.payableVoucherId) {
    return openPayables.find((item) => item.source === 'bill' && item.billId === input.billId);
  }
  if (!input.billId && input.payableVoucherId) {
    return openPayables.find(
      (item) =>
        item.source === 'voucher' &&
        item.voucherId === input.payableVoucherId &&
        (!input.payableLedgerId || item.ledgerId === input.payableLedgerId),
    );
  }
  return undefined;
}

export function findOpenReceivable(
  input: Pick<NettingInput, 'invoiceId' | 'receivableVoucherId' | 'receivableLedgerId'>,
  openReceivables: readonly OpenReceivableItem[],
): OpenReceivableItem | undefined {
  if (input.invoiceId && !input.receivableVoucherId) {
    return openReceivables.find(
      (item) => item.source === 'invoice' && item.invoiceId === input.invoiceId,
    );
  }
  if (!input.invoiceId && input.receivableVoucherId) {
    return openReceivables.find(
      (item) =>
        item.source === 'voucher' &&
        item.voucherId === input.receivableVoucherId &&
        (!input.receivableLedgerId || item.ledgerId === input.receivableLedgerId),
    );
  }
  return undefined;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/**
 * Checks a netting document against the party's open payables and open receivables.
 */
export function validateNetting(
  input: NettingInput,
  openPayables: readonly OpenPayableItem[],
  openReceivables: readonly OpenReceivableItem[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.partyId) errors.partyId = 'Choose the party.';
  if (!isDate(input.nettingDate)) errors.nettingDate = 'Enter the netting date.';
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';

  const hasPayableChoice = Boolean(input.billId) !== Boolean(input.payableVoucherId);
  const payable = hasPayableChoice ? findOpenPayable(input, openPayables) : undefined;
  if (!hasPayableChoice) {
    errors.payable = 'Choose the payable bill or voucher to settle.';
  } else if (!payable || payable.outstandingPaise <= 0) {
    errors.payable = 'Choose an open payable for this party.';
  }

  const hasReceivableChoice = Boolean(input.invoiceId) !== Boolean(input.receivableVoucherId);
  const receivable = hasReceivableChoice ? findOpenReceivable(input, openReceivables) : undefined;
  if (!hasReceivableChoice) {
    errors.receivable = 'Choose the receivable invoice or voucher to settle.';
  } else if (!receivable || receivable.outstandingPaise <= 0) {
    errors.receivable = 'Choose an open receivable for this party.';
  } else if (payable && payable.voucherId === receivable.voucherId) {
    errors.receivable = 'Choose a separate receivable document to net against.';
  }

  if (isDate(input.nettingDate)) {
    if (payable && input.nettingDate < payable.documentDate) {
      errors.nettingDate = 'The netting date cannot be before the payable document date.';
    } else if (receivable && input.nettingDate < receivable.documentDate) {
      errors.nettingDate = 'The netting date cannot be before the receivable document date.';
    }
  }

  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    input.amountPaise > MAX_LINE_PAISE
  ) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (payable && receivable && !errors.payable && !errors.receivable) {
    if (input.amountPaise > payable.outstandingPaise) {
      errors.amountPaise = `More than the ${formatPaise(payable.outstandingPaise)} open on the payable.`;
    } else if (input.amountPaise > receivable.outstandingPaise) {
      errors.amountPaise = `More than the ${formatPaise(receivable.outstandingPaise)} open on the receivable.`;
    }
  }

  return errors;
}

/**
 * Adjustment voucher lines for a posted netting: debits the liability payable ledger and credits
 * the asset receivable ledger for the same party so both sub-ledger balances reduce explicitly.
 */
export function nettingPostingLines(netting: {
  partyId: string;
  payableLedgerId: string;
  receivableLedgerId: string;
  amountPaise: number;
  payableDimensions?: LineDimensions;
  receivableDimensions?: LineDimensions;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: netting.payableLedgerId,
      debitPaise: netting.amountPaise,
      creditPaise: 0,
      dimensions: netting.payableDimensions ?? {},
      partyId: netting.partyId,
    },
    {
      ledgerId: netting.receivableLedgerId,
      debitPaise: 0,
      creditPaise: netting.amountPaise,
      dimensions: netting.receivableDimensions ?? {},
      partyId: netting.partyId,
    },
  ];
}
