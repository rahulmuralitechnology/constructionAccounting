import { GST_RATES, lineTax } from './bill';
import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import type { VoucherLineInput } from './voucher';

export interface DebitNoteInput {
  noteDate: IsoDate;
  /** Why the supplier is debited, e.g. returned or short-supplied goods. */
  reason: string;
  /** Purchase returns or expense ledger the amount before GST is credited back to. */
  returnLedgerId: string;
  amountPaise: number;
  taxRate: number;
  /** Input GST ledger to reverse; needed only when the note carries GST. */
  taxLedgerId: string | null;
}

export interface DebitNote {
  id: string;
  billId: string;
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

export function debitNoteTotals(amountPaise: number, taxRate: number) {
  const taxPaise = lineTax(amountPaise, taxRate);
  return { taxPaise, totalPaise: amountPaise + taxPaise };
}

/** What is still owed on a bill after TDS, payments, debit notes and posted nettings. */
export const billOutstanding = (bill: {
  totalPaise: number;
  tdsPaise: number;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise?: number;
  /** Contractor deductions withheld at posting. */
  deductionsPaise?: number;
  /** Retention released back to the payable since. */
  retentionReleasedPaise?: number;
}) =>
  bill.totalPaise -
  bill.tdsPaise -
  (bill.deductionsPaise ?? 0) +
  (bill.retentionReleasedPaise ?? 0) -
  bill.debitNotePaise -
  bill.paidPaise -
  (bill.nettedPaise ?? 0);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** Checks a debit note against the bill it reduces. */
export function validateDebitNote(
  input: DebitNoteInput,
  bill: { invoiceDate: IsoDate; outstandingPaise: number },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.noteDate)) errors.noteDate = 'Enter the debit note date.';
  else if (input.noteDate < bill.invoiceDate) {
    errors.noteDate = 'The debit note cannot be dated before the bill.';
  }
  if (!input.reason) errors.reason = 'Say why the supplier is debited.';
  else if (input.reason.length > 300) errors.reason = 'Use at most 300 characters.';
  if (!input.returnLedgerId) errors.returnLedgerId = 'Choose the ledger to credit.';
  if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
    errors.taxRate = 'Choose the GST rate.';
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (!errors.taxRate) {
    const { taxPaise, totalPaise } = debitNoteTotals(input.amountPaise, input.taxRate);
    if (totalPaise > bill.outstandingPaise) {
      errors.amountPaise = `With GST this is more than the ${formatPaise(bill.outstandingPaise)} outstanding on the bill.`;
    }
    if (taxPaise > 0 && !input.taxLedgerId) errors.taxLedgerId = 'Choose the input GST ledger.';
  }
  return errors;
}

/**
 * Journal lines for a debit note: the supplier payable is debited against the supplier, the
 * amount before GST is credited to the returns ledger and the GST back out of input tax.
 */
export function debitNotePostingLines(
  input: DebitNoteInput,
  bill: { partyId: string; payableLedgerId: string },
): VoucherLineInput[] {
  const { taxPaise, totalPaise } = debitNoteTotals(input.amountPaise, input.taxRate);
  const lines: VoucherLineInput[] = [
    {
      ledgerId: bill.payableLedgerId,
      debitPaise: totalPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: bill.partyId,
    },
    {
      ledgerId: input.returnLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
      dimensions: {},
      partyId: null,
    },
  ];
  if (taxPaise > 0 && input.taxLedgerId) {
    lines.push({
      ledgerId: input.taxLedgerId,
      debitPaise: 0,
      creditPaise: taxPaise,
      dimensions: {},
      partyId: null,
    });
  }
  return lines;
}
