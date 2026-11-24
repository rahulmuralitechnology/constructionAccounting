import type { ApprovalRequest } from './approval';
import type { IsoDate } from './financial-year';
import type { BillPayment } from './payment';
import type { VoucherLineInput } from './voucher';

/** GST rates a bill line can carry, in percent. */
export const GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof GST_RATES)[number];

export type BillStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'posted';

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  posted: 'Posted',
};

/**
 * Income-tax sections TDS is commonly withheld under on construction bills, with the usual rate
 * in basis points. The rate stays editable because it varies with the payee (e.g. 1% under 194C
 * for individuals) and with lower-deduction certificates.
 */
export const TDS_SECTIONS = [
  { value: '194C', label: '194C · Contractors and subcontractors', rateBp: 200 },
  { value: '194J', label: '194J · Professional or technical fees', rateBp: 1000 },
  { value: '194I', label: '194I · Rent', rateBp: 1000 },
  { value: '194H', label: '194H · Commission or brokerage', rateBp: 200 },
  { value: '194Q', label: '194Q · Purchase of goods', rateBp: 10 },
] as const;

export type TdsSection = (typeof TDS_SECTIONS)[number]['value'];

export const isTdsSection = (value: unknown): value is TdsSection =>
  TDS_SECTIONS.some((section) => section.value === value);

export const tdsSectionLabel = (section: TdsSection) =>
  TDS_SECTIONS.find((option) => option.value === section)?.label ?? section;

/** The highest TDS rate accepted, in basis points. */
export const MAX_TDS_RATE_BP = 3000;

/** TDS is withheld on the amount before GST. */
export const tdsAmount = (subtotalPaise: number, rateBp: number) =>
  Math.round((subtotalPaise * rateBp) / 10_000);

/** "2%", "0.1%". */
export const formatTdsRate = (rateBp: number) => `${rateBp / 100}%`;

/** Parses "2" or "0.1" percent into basis points; blank or invalid is NaN. */
export function parseTdsRate(text: string): number {
  const cleaned = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

/** What is owed to the supplier once TDS is withheld. */
export const billNetPayable = (bill: Pick<BillTotals, 'totalPaise' | 'tdsPaise'>) =>
  bill.totalPaise - bill.tdsPaise;

/** Quantities are kept in thousandths so 2.5 tonnes is exactly 2500. */
export const QUANTITY_SCALE = 1000;

export interface BillLineInput {
  description: string;
  /** Expense or asset ledger the line is charged to. */
  ledgerId: string;
  quantityMilli: number;
  ratePaise: number;
  taxRate: number;
  projectId?: string | null;
  siteId?: string | null;
}

export interface BillInput {
  partyId: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  narration: string;
  lines: BillLineInput[];
  /** TDS withheld under this section, or null when none applies. */
  tdsSection: TdsSection | null;
  /** TDS rate in basis points; 0 without a section. */
  tdsRateBp: number;
}

export interface BillLine extends BillLineInput {
  lineNo: number;
  ledgerName: string;
  amountPaise: number;
  taxPaise: number;
}

export interface BillTotals {
  subtotalPaise: number;
  taxPaise: number;
  /** Gross bill: amount before GST plus GST. */
  totalPaise: number;
  /** TDS withheld from the supplier. */
  tdsPaise: number;
}

export interface BillSummary extends BillTotals {
  id: string;
  partyId: string;
  partyName: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  status: BillStatus;
  /** Paid so far through supplier payments. */
  paidPaise: number;
}

export interface Bill extends BillSummary {
  narration: string;
  tdsSection: TdsSection | null;
  tdsRateBp: number;
  lines: BillLine[];
  createdAt: string;
  /** The latest submission for approval, if the bill was ever submitted. */
  approval: ApprovalRequest | null;
  /** The journal voucher created when the bill was posted. */
  voucher: { id: string; number: string | null } | null;
  payments: BillPayment[];
}

/** Ledgers a bill is posted to besides the expense or asset ledger on each line. */
export interface BillPostingAccounts {
  /** Liability ledger holding what is owed to suppliers. */
  payableLedgerId: string;
  /** Input GST ledger; needed only when the bill carries tax. */
  taxLedgerId: string | null;
  /** TDS payable ledger; needed only when TDS is withheld. */
  tdsLedgerId: string | null;
}

export function validateBillPosting(
  bill: Pick<BillTotals, 'taxPaise' | 'tdsPaise'>,
  accounts: BillPostingAccounts,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!accounts.payableLedgerId) {
    errors.payableLedgerId = 'Choose the supplier payable ledger.';
  }
  if (bill.taxPaise > 0 && !accounts.taxLedgerId) {
    errors.taxLedgerId = 'Choose the input GST ledger.';
  }
  if (bill.tdsPaise > 0 && !accounts.tdsLedgerId) {
    errors.tdsLedgerId = 'Choose the TDS payable ledger.';
  }
  return errors;
}

/**
 * Journal lines for a posted bill: each line debits its ledger (tagged with its project and
 * site), GST debits the input tax ledger, TDS is credited to the TDS payable ledger, and the net
 * is credited to the supplier payable against the supplier.
 */
export function billPostingLines(
  bill: Pick<Bill, 'partyId' | 'lines' | 'taxPaise' | 'totalPaise' | 'tdsPaise'>,
  accounts: BillPostingAccounts,
): VoucherLineInput[] {
  const lines: VoucherLineInput[] = bill.lines
    .filter((line) => line.amountPaise > 0)
    .map((line) => ({
      ledgerId: line.ledgerId,
      debitPaise: line.amountPaise,
      creditPaise: 0,
      dimensions: {
        ...(line.projectId ? { project: line.projectId } : {}),
        ...(line.siteId ? { site: line.siteId } : {}),
      },
      partyId: null,
    }));
  if (bill.taxPaise > 0 && accounts.taxLedgerId) {
    lines.push({
      ledgerId: accounts.taxLedgerId,
      debitPaise: bill.taxPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: null,
    });
  }
  if (bill.tdsPaise > 0 && accounts.tdsLedgerId) {
    lines.push({
      ledgerId: accounts.tdsLedgerId,
      debitPaise: 0,
      creditPaise: bill.tdsPaise,
      dimensions: {},
      partyId: null,
    });
  }
  lines.push({
    ledgerId: accounts.payableLedgerId,
    debitPaise: 0,
    creditPaise: billNetPayable(bill),
    dimensions: {},
    partyId: bill.partyId,
  });
  return lines;
}

/** Amount before tax: quantity × rate, rounded to the paisa. */
export const lineAmount = (line: Pick<BillLineInput, 'quantityMilli' | 'ratePaise'>) =>
  Math.round((line.quantityMilli * line.ratePaise) / QUANTITY_SCALE);

export const lineTax = (amountPaise: number, taxRate: number) =>
  Math.round((amountPaise * taxRate) / 100);

export function billTotals(
  lines: Pick<BillLineInput, 'quantityMilli' | 'ratePaise' | 'taxRate'>[],
  tdsRateBp = 0,
): BillTotals {
  let subtotalPaise = 0;
  let taxPaise = 0;
  for (const line of lines) {
    const amount = lineAmount(line);
    subtotalPaise += amount;
    taxPaise += lineTax(amount, line.taxRate);
  }
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
    tdsPaise: tdsAmount(subtotalPaise, Number.isSafeInteger(tdsRateBp) ? tdsRateBp : 0),
  };
}

/** Parses "2.5" or "1,200" into thousandths; blank or invalid is NaN. */
export function parseQuantity(text: string): number {
  const cleaned = text.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) return Number.NaN;
  const [whole = '0', fraction = ''] = cleaned.split('.');
  return Number(whole) * QUANTITY_SCALE + Number(fraction.padEnd(3, '0'));
}

export function formatQuantity(quantityMilli: number): string {
  const whole = Math.trunc(quantityMilli / QUANTITY_SCALE);
  const fraction = String(quantityMilli % QUANTITY_SCALE)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** The invoice date plus the supplier's payment terms; the invoice date itself without terms. */
export function dueDateFor(invoiceDate: IsoDate, paymentTermsDays: number | null): IsoDate {
  const date = new Date(`${invoiceDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + (paymentTermsDays ?? 0));
  return date.toISOString().slice(0, 10);
}

const MAX_LINE_PAISE = 10_000_000_000_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** Checks a bill before it is saved. Line errors are keyed `lines.<index>.<field>`. */
export function validateBill(input: BillInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.partyId) errors.partyId = 'Choose the supplier.';
  if (!input.supplierInvoiceNumber) {
    errors.supplierInvoiceNumber = "Enter the supplier's invoice number.";
  } else if (input.supplierInvoiceNumber.length > 50) {
    errors.supplierInvoiceNumber = 'Use at most 50 characters.';
  }
  if (!isDate(input.invoiceDate)) errors.invoiceDate = 'Enter the invoice date.';
  if (!isDate(input.dueDate)) errors.dueDate = 'Enter the due date.';
  else if (isDate(input.invoiceDate) && input.dueDate < input.invoiceDate) {
    errors.dueDate = 'The due date cannot be before the invoice date.';
  }
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  if (input.tdsSection !== null && !isTdsSection(input.tdsSection)) {
    errors.tdsSection = 'Choose the TDS section.';
  } else if (input.tdsSection !== null) {
    if (
      !Number.isSafeInteger(input.tdsRateBp) ||
      input.tdsRateBp <= 0 ||
      input.tdsRateBp > MAX_TDS_RATE_BP
    ) {
      errors.tdsRateBp = 'Enter a TDS rate above 0% and up to 30%.';
    }
  } else if (input.tdsRateBp !== 0) {
    errors.tdsSection = 'Choose the TDS section for this rate.';
  }
  if (input.lines.length === 0) errors.lines = 'Add at least one line.';
  if (input.lines.length > 200) errors.lines = 'Use at most 200 lines.';
  input.lines.forEach((line, index) => {
    const key = (field: string) => `lines.${index}.${field}`;
    if (!line.description.trim()) errors[key('description')] = 'Describe the item.';
    else if (line.description.length > 300)
      errors[key('description')] = 'Use at most 300 characters.';
    if (!line.ledgerId) errors[key('ledgerId')] = 'Choose a ledger.';
    if (!Number.isSafeInteger(line.quantityMilli) || line.quantityMilli <= 0) {
      errors[key('quantity')] = 'Enter a quantity above zero.';
    }
    if (!Number.isSafeInteger(line.ratePaise) || line.ratePaise < 0) {
      errors[key('rate')] = 'Enter a valid rate.';
    } else if (Number.isSafeInteger(line.quantityMilli) && lineAmount(line) > MAX_LINE_PAISE) {
      errors[key('rate')] = 'The line amount is too large.';
    }
    if (!(GST_RATES as readonly number[]).includes(line.taxRate)) {
      errors[key('taxRate')] = 'Choose the GST rate.';
    }
  });
  return errors;
}
