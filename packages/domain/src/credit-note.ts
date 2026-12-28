import { GST_RATES, lineTax } from './bill';
import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import type { VoucherLineInput } from './voucher';

export interface CreditNoteInput {
  noteDate: IsoDate;
  /** Why the customer is credited, e.g. rate adjustment, short measurement or allowance. */
  reason: string;
  /** Sales returns, income or expense ledger the amount before GST is debited to. */
  returnLedgerId: string;
  amountPaise: number;
  taxRate: number;
  /** Output GST ledger to reverse; needed only when the note carries GST. */
  taxLedgerId: string | null;
}

export interface CreditNote {
  id: string;
  invoiceId: string;
  /** Number assigned by the company when the credit note is raised, e.g. `CN-00001`. */
  creditNoteNumber: string;
  noteDate: IsoDate;
  reason: string;
  returnLedgerId: string;
  returnLedgerName: string;
  amountPaise: number;
  taxRate: number;
  taxPaise: number;
  totalPaise: number;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface RetentionReleaseInput {
  releaseDate: IsoDate;
  amountPaise: number;
  /** Certificate reference or release note, e.g. completion or defect-liability certificate. */
  notes: string;
}

export interface RetentionRelease {
  id: string;
  invoiceId: string;
  /** Release document number assigned by the company, e.g. `RET-00001`. */
  releaseNumber: string;
  releaseDate: IsoDate;
  amountPaise: number;
  notes: string;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface RetentionReleaseDetail extends RetentionRelease {
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  projectName: string | null;
  receivableLedgerName: string;
  retentionLedgerName: string;
}

/** "CN-00001" for the first credit note of a company. */
export const formatCreditNoteNumber = (sequence: number) =>
  `CN-${String(sequence).padStart(5, '0')}`;

export function nextCreditNoteNumber(existing: string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^CN-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatCreditNoteNumber(highest + 1);
}

/** "RET-00001" for the first retention release document of a company. */
export const formatRetentionReleaseNumber = (sequence: number) =>
  `RET-${String(sequence).padStart(5, '0')}`;

export function nextRetentionReleaseNumber(existing: string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^RET-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatRetentionReleaseNumber(highest + 1);
}

export function creditNoteTotals(amountPaise: number, taxRate: number) {
  const taxPaise = lineTax(amountPaise, taxRate);
  return { taxPaise, totalPaise: amountPaise + taxPaise };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** Checks a credit note against the posted invoice it reduces. */
export function validateCreditNote(
  input: CreditNoteInput,
  invoice: { invoiceDate: IsoDate; outstandingPaise: number },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.noteDate)) errors.noteDate = 'Enter the credit note date.';
  else if (input.noteDate < invoice.invoiceDate) {
    errors.noteDate = 'The credit note cannot be dated before the invoice.';
  }
  if (!input.reason) errors.reason = 'Say why the customer is credited.';
  else if (input.reason.length > 300) errors.reason = 'Use at most 300 characters.';
  if (!input.returnLedgerId) errors.returnLedgerId = 'Choose the ledger to debit.';
  if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
    errors.taxRate = 'Choose the GST rate.';
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (!errors.taxRate) {
    const { taxPaise, totalPaise } = creditNoteTotals(input.amountPaise, input.taxRate);
    if (totalPaise > invoice.outstandingPaise) {
      errors.amountPaise = `With GST this is more than the ${formatPaise(invoice.outstandingPaise)} outstanding on the invoice.`;
    }
    if (taxPaise > 0 && !input.taxLedgerId) errors.taxLedgerId = 'Choose the output GST ledger.';
  }
  return errors;
}

/**
 * Journal lines for a credit note: the amount before GST is debited to the returns or income
 * ledger, any GST is reversed out of output tax, and the customer receivable is credited against
 * the customer.
 */
export function creditNotePostingLines(
  input: CreditNoteInput,
  invoice: {
    partyId: string;
    receivableLedgerId: string;
    projectId?: string | null;
    siteId?: string | null;
  },
): VoucherLineInput[] {
  const { taxPaise, totalPaise } = creditNoteTotals(input.amountPaise, input.taxRate);
  const dimensions = {
    ...(invoice.projectId ? { project: invoice.projectId } : {}),
    ...(invoice.siteId ? { site: invoice.siteId } : {}),
  };
  const lines: VoucherLineInput[] = [
    {
      ledgerId: input.returnLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      dimensions,
      partyId: null,
    },
  ];
  if (taxPaise > 0 && input.taxLedgerId) {
    lines.push({
      ledgerId: input.taxLedgerId,
      debitPaise: taxPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: null,
    });
  }
  lines.push({
    ledgerId: invoice.receivableLedgerId,
    debitPaise: 0,
    creditPaise: totalPaise,
    dimensions,
    partyId: invoice.partyId,
  });
  return lines;
}

/** Checks a retention release against the invoice's scheduled release date and held retention. */
export function validateRetentionRelease(
  input: RetentionReleaseInput,
  invoice: { retentionReleaseDate: IsoDate | null; retentionHeldPaise: number },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!invoice.retentionReleaseDate || invoice.retentionHeldPaise <= 0) {
    errors.amountPaise = 'There is no retention held on this invoice.';
    return errors;
  }
  if (!isDate(input.releaseDate)) errors.releaseDate = 'Enter the release date.';
  else if (input.releaseDate < invoice.retentionReleaseDate) {
    errors.releaseDate = 'Retention cannot be released before its scheduled release date.';
  }
  if (input.notes.length > 300) errors.notes = 'Use at most 300 characters.';
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (input.amountPaise > invoice.retentionHeldPaise) {
    errors.amountPaise = `More than the ${formatPaise(invoice.retentionHeldPaise)} held in retention on this invoice.`;
  }
  return errors;
}

/**
 * Journal lines for a retention release document: moves the released amount from the retention
 * receivable holdback ledger into the customer's regular receivable ledger so it is due now.
 */
export function retentionReleasePostingLines(
  amountPaise: number,
  invoice: {
    partyId: string;
    receivableLedgerId: string;
    retentionLedgerId: string;
    projectId?: string | null;
    siteId?: string | null;
  },
): VoucherLineInput[] {
  const dimensions = {
    ...(invoice.projectId ? { project: invoice.projectId } : {}),
    ...(invoice.siteId ? { site: invoice.siteId } : {}),
  };
  return [
    {
      ledgerId: invoice.receivableLedgerId,
      debitPaise: amountPaise,
      creditPaise: 0,
      dimensions,
      partyId: invoice.partyId,
    },
    {
      ledgerId: invoice.retentionLedgerId,
      debitPaise: 0,
      creditPaise: amountPaise,
      dimensions,
      partyId: null,
    },
  ];
}
