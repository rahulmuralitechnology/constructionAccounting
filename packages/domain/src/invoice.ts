import { effectiveLineTax, GST_RATES, lineAmount } from './bill';
import type { CreditNote, RetentionRelease } from './credit-note';
import type { IsoDate } from './financial-year';
import { gstinError, isInterState, splitGst, type GstSplit } from './gst';
import { isIndianStateCode } from './india';
import type { InvoiceNetting } from './netting';
import type { ProjectBillingMarkupType } from './project';
import type { InvoiceReceipt } from './receipt';
import { MAX_TAX_RATE_BP } from './tax-code';
import type { VoucherLineInput } from './voucher';

export const INVOICE_BILLING_MODES = [
  'standard',
  'exact_cost',
  'cost_plus',
  'agreed_rate',
  'milestone',
  'variation',
  'project_period',
] as const;
export type InvoiceBillingMode = (typeof INVOICE_BILLING_MODES)[number];

/**
 * Client invoices raised by the company for work done. They mirror supplier bills: entered as a
 * draft, then posted as a journal voucher that debits the customer's receivable.
 */
export type InvoiceStatus = 'draft' | 'posted';

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  posted: 'Posted',
};

/** Party types an invoice can be raised for. */
export const INVOICEABLE_PARTY_TYPES = ['customer', 'other'] as const;

export const isInvoiceableParty = (type: string) =>
  (INVOICEABLE_PARTY_TYPES as readonly string[]).includes(type);

/** The highest retention holdback rate accepted on a client invoice, in basis points (50%). */
export const MAX_RETENTION_RATE_BP = 5000;

/** Retention is held back on the work value before GST. */
export const retentionAmount = (subtotalPaise: number, rateBp: number) =>
  Math.round((subtotalPaise * rateBp) / 10_000);

/** "10%", "5%". */
export const formatRetentionRate = (rateBp: number) => `${rateBp / 100}%`;

/** Parses "10" or "2.5" percent into basis points; blank is 0, invalid is NaN. */
export function parseRetentionRate(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

export interface InvoiceLineInput {
  description: string;
  /** Income ledger the line is credited to. */
  ledgerId: string;
  /** Quantities are kept in thousandths, as on bills. */
  quantityMilli: number;
  ratePaise: number;
  /** GST rate in percent. */
  taxRate: number;
  taxCodeId?: string | null;
  taxRateBp?: number | null;
}

export interface InvoiceInput {
  /** The customer billed. */
  partyId: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  /** Project and site the work was done for; every line is tagged with them when posted. */
  projectId: string | null;
  siteId: string | null;
  /** Customer GSTIN recorded on the invoice; blank when unregistered or omitted. */
  customerGstin?: string;
  /** GST state code of the place of supply; blank treats the supply as within the state. */
  placeOfSupply: string;
  narration: string;
  lines: InvoiceLineInput[];
  /** Retention holdback rate in basis points; 0 when no retention is held. */
  retentionRateBp?: number;
  /** Scheduled release date for any retention held back on the invoice. */
  retentionReleaseDate?: IsoDate | null;
}

export interface InvoiceLine extends InvoiceLineInput {
  lineNo: number;
  ledgerName: string;
  taxCodeCode?: string | null;
  taxCodeName?: string | null;
  amountPaise: number;
  taxPaise: number;
}

export { isInterState, splitGst, type GstSplit };

export interface InvoiceTotals extends GstSplit {
  subtotalPaise: number;
  taxPaise: number;
  /** Gross invoice: amount before GST plus GST. */
  totalPaise: number;
  /** Amount held back as retention until its release date; 0 when none applies. */
  retentionPaise: number;
}

export interface InvoiceSummary extends InvoiceTotals {
  id: string;
  /** Number assigned by the company when the invoice is created, e.g. `INV-00001`. */
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  customerGstin?: string;
  placeOfSupply?: string;
  interState?: boolean;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  projectId: string | null;
  projectName: string | null;
  projectLocation?: string | null;
  customerEmail?: string;
  customerPhone?: string;
  status: InvoiceStatus;
  /** True when the invoice's posted voucher has been reversed. */
  reversed?: boolean;
  /** Billing method that produced this invoice (standard, exact_cost, cost_plus, agreed_rate, milestone, variation, project_period). */
  billingMode?: InvoiceBillingMode;
  billingMarkupType?: ProjectBillingMarkupType;
  billingMarkupRateBp?: number;
  markupPaise?: number;
  billingPeriodFrom?: IsoDate | null;
  billingPeriodTo?: IsoDate | null;
  amountNotBilledPaise?: number;
  advanceAdjustedPaise?: number;
  openingBalancePaise?: number;
  closingBalancePaise?: number;
  retentionRateBp: number;
  retentionReleaseDate: IsoDate | null;
  /** Retention released so far through retention release documents. */
  retentionReleasedPaise: number;
  /** Received so far against the invoice; customer receipts are allocated later. */
  receivedPaise: number;
  /** Reduced so far by credit notes, GST included. */
  creditNotePaise: number;
  /** Settled so far through posted payable/receivable nettings. */
  nettedPaise: number;
}

export interface InvoiceBilledCostLink {
  id: string;
  sourceType:
    | 'expense'
    | 'claim'
    | 'petty_cash'
    | 'bill_line'
    | 'material_issue'
    | 'equipment_hire'
    | 'supplier_payment';
  sourceId: string;
  fundId: string | null;
  billId: string | null;
  projectId?: string | null;
  documentNumber: string;
  costDate: IsoDate;
  description: string;
  amountPaise: number;
  projectName: string | null;
}

export interface InvoiceBilledWorkEntryLink {
  id: string;
  projectId: string;
  rateScheduleId: string;
  itemName: string;
  unit: string;
  workDate: IsoDate;
  description: string;
  siteName: string | null;
  quantityMilli: number;
  ratePaise: number;
  amountPaise: number;
}

export interface InvoiceBilledMilestoneLink {
  id: string;
  projectId: string;
  sequenceNo: number;
  title: string;
  description: string;
  percentageBp: number;
  amountPaise: number;
  dueDate: IsoDate | null;
}

export interface InvoiceBilledVariationLink {
  id: string;
  projectId: string;
  variationNumber: string;
  variationDate: IsoDate;
  title: string;
  description: string;
  amountPaise: number;
}

export type InvoicePeriodItemSourceType =
  | 'work_entry'
  | 'material_issue'
  | 'equipment_hire'
  | 'bill_line'
  | 'expense'
  | 'claim'
  | 'petty_cash'
  | 'supplier_payment';

export interface InvoicePeriodItem {
  id: string;
  sequenceNo: number;
  status: 'billed' | 'deferred';
  sourceType: InvoicePeriodItemSourceType;
  sourceId: string;
  entryDate: IsoDate;
  carriedForward: boolean;
  documentNumber: string;
  categoryLabel: string;
  description: string;
  quantityLabel?: string;
  baseAmountPaise: number;
  profitRateBp: number;
  profitPaise: number;
  billedAmountPaise: number;
  deferralNote: string;
}

export interface InvoicePeriodPayment {
  id: string;
  receiptId: string;
  receiptDate: IsoDate;
  voucherNumber: string;
  mode: string;
  reference: string;
  appliedPaise: number;
  allocatedAtPosting: boolean;
}

export interface InvoicePeriodAttendanceLog {
  id: string;
  workDate: IsoDate;
  activity: string;
  contractorName: string;
  workers: number;
  hoursCenti: number;
  quantityLabel: string;
  notes: string;
}

export interface InvoicePeriodLabourBreakdownRow {
  id: string;
  workDate: IsoDate;
  contractorName: string;
  activity: string;
  workers: number;
  hoursCenti: number;
  quantityLabel: string;
  amountPaise: number;
  notes: string;
}

export type PeriodEditLockStatus = 'locked' | 'unlock_requested' | 'unlocked';

export interface PeriodEditLockInfo {
  status: PeriodEditLockStatus;
  requestedById: string | null;
  requestedByName: string | null;
  requestedAt: string | null;
  requestReason: string;
  unlockedById: string | null;
  unlockedByName: string | null;
  unlockedAt: string | null;
  decisionNote: string;
}

export interface LinkedPeriodBillLock {
  invoiceId: string;
  invoiceNumber: string;
  status: PeriodEditLockStatus;
}

export interface InvoicePeriodBillingSummary {
  periodFrom: IsoDate;
  periodTo: IsoDate;
  periodBillNo?: number;
  profitMode: 'none' | 'per_entry' | 'total';
  totalProfitType?: 'percent' | 'fixed';
  totalProfitRateBp: number;
  effectiveProfitRateBp: number;
  baseBilledPaise: number;
  profitPaise: number;
  amountBilledPreTaxPaise: number;
  amountBilledTotalPaise: number;
  amountNotBilledPaise: number;
  advanceAdjustedPaise: number;
  openingBalancePaise: number;
  totalAmountWithOpeningPaise: number;
  thisPeriodNetPaise: number;
  closingBalancePaise: number;
  netBalancePaise: number;
  totalDebitPaise?: number;
  totalCreditPaise?: number;
  creditNotesPaise?: number;
  cumulativeBilledPaise?: number;
  cumulativeReceivedPaise?: number;
  cumulativeNetBalancePaise?: number;
  billedItems: InvoicePeriodItem[];
  deferredItems: InvoicePeriodItem[];
  payments: InvoicePeriodPayment[];
  unbilledAttendance?: InvoicePeriodAttendanceLog[];
  labourBreakdown?: InvoicePeriodLabourBreakdownRow[];
  editLock?: PeriodEditLockInfo;
}

export interface Invoice extends InvoiceSummary {
  siteId: string | null;
  siteName: string | null;
  customerGstin?: string;
  companyGstin?: string;
  placeOfSupply: string;
  /** True when GST is charged as IGST because the place of supply is another state. */
  interState: boolean;
  narration: string;
  retentionLedgerId: string | null;
  retentionLedgerName: string | null;
  lines: InvoiceLine[];
  /** Billable cost items locked and recovered on this invoice (F5.10). */
  billedCosts?: InvoiceBilledCostLink[];
  /** Agreed-rate work entries locked and billed on this invoice (F5.12). */
  billedWorkEntries?: InvoiceBilledWorkEntryLink[];
  /** Contract milestones locked and billed on this invoice (F5.13). */
  billedMilestones?: InvoiceBilledMilestoneLink[];
  /** Variations and change orders locked and billed on this invoice (F5.15). */
  billedVariations?: InvoiceBilledVariationLink[];
  /** Stored statement for project-period billing invoices (billed/deferred items & interim payments). */
  periodBilling?: InvoicePeriodBillingSummary | null;
  createdAt: string;
  updatedAt?: string;
  /** The journal voucher created when the invoice was posted. */
  voucher: { id: string; number: string | null } | null;
  /** Customer receipts allocated to this invoice. */
  receipts: InvoiceReceipt[];
  /** Credit notes raised against this invoice. */
  creditNotes: CreditNote[];
  /** Retention release documents moving held retention into customer receivable. */
  retentionReleases: RetentionRelease[];
  /** Posted payable/receivable nettings that settled part or all of this invoice. */
  nettings: InvoiceNetting[];
}

/** Ledgers an invoice is posted to besides the income ledger on each line. */
export interface InvoicePostingAccounts {
  /** Asset ledger holding what customers currently owe. */
  receivableLedgerId: string;
  /** Output GST ledger; needed only when the invoice carries tax. */
  taxLedgerId: string | null;
  /** Retention receivable asset ledger; needed only when retention is held back. */
  retentionLedgerId?: string | null;
}

/** "INV-00001" for the first invoice of a company. */
export const formatInvoiceNumber = (sequence: number) => `INV-${String(sequence).padStart(5, '0')}`;

/** The sequence after the highest existing invoice number. */
export function nextInvoiceNumber(existing: string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^INV-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatInvoiceNumber(highest + 1);
}

export function invoiceTotals(
  lines: Pick<InvoiceLineInput, 'quantityMilli' | 'ratePaise' | 'taxRate' | 'taxRateBp'>[],
  interState = false,
  retentionRateBp = 0,
): InvoiceTotals {
  let subtotalPaise = 0;
  let taxPaise = 0;
  for (const line of lines) {
    const amount = lineAmount(line);
    subtotalPaise += amount;
    taxPaise += effectiveLineTax(amount, line);
  }
  const safeRateBp =
    Number.isSafeInteger(retentionRateBp) && retentionRateBp > 0 ? retentionRateBp : 0;
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
    retentionPaise: retentionAmount(subtotalPaise, safeRateBp),
    ...splitGst(taxPaise, interState),
  };
}

/** Retention still held back on an invoice after any retention release documents. */
export const invoiceRetentionHeld = (invoice: {
  retentionPaise?: number;
  retentionReleasedPaise?: number;
}) => Math.max(0, (invoice.retentionPaise ?? 0) - (invoice.retentionReleasedPaise ?? 0));

/** What is debited to the customer's regular receivable when the invoice is posted. */
export const invoiceNetReceivable = (invoice: { totalPaise: number; retentionPaise?: number }) =>
  invoice.totalPaise - (invoice.retentionPaise ?? 0);

/** What is currently collectable on a posted invoice after unreleased retention, credit notes, receipts and posted nettings. */
export const invoiceOutstanding = (invoice: {
  totalPaise: number;
  receivedPaise: number;
  creditNotePaise?: number;
  retentionPaise?: number;
  retentionReleasedPaise?: number;
  nettedPaise?: number;
}) =>
  invoice.totalPaise -
  invoiceRetentionHeld(invoice) -
  (invoice.creditNotePaise ?? 0) -
  invoice.receivedPaise -
  (invoice.nettedPaise ?? 0);

export function validateInvoicePosting(
  invoice: { taxPaise: number; retentionPaise?: number },
  accounts: InvoicePostingAccounts,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!accounts.receivableLedgerId) {
    errors.receivableLedgerId = 'Choose the customer receivable ledger.';
  }
  if (invoice.taxPaise > 0 && !accounts.taxLedgerId) {
    errors.taxLedgerId = 'Choose the output GST ledger.';
  }
  if ((invoice.retentionPaise ?? 0) > 0) {
    if (!accounts.retentionLedgerId) {
      errors.retentionLedgerId = 'Choose the retention receivable ledger.';
    } else if (accounts.retentionLedgerId === accounts.receivableLedgerId) {
      errors.retentionLedgerId =
        'Choose a retention receivable ledger separate from the customer receivable ledger.';
    }
  }
  return errors;
}

/**
 * Journal lines for a posted invoice: the non-retained amount is debited to the customer
 * receivable against the customer, any retention is debited separately to the retention receivable
 * ledger, each line credits its income ledger (tagged with the invoice's project and site), and
 * GST is credited to the output tax ledger.
 */
export function invoicePostingLines(
  invoice: Pick<
    Invoice,
    'partyId' | 'lines' | 'taxPaise' | 'totalPaise' | 'projectId' | 'siteId'
  > & {
    retentionPaise?: number;
  },
  accounts: InvoicePostingAccounts,
): VoucherLineInput[] {
  const dimensions = {
    ...(invoice.projectId ? { project: invoice.projectId } : {}),
    ...(invoice.siteId ? { site: invoice.siteId } : {}),
  };
  const retentionPaise = invoice.retentionPaise ?? 0;
  const dueNowPaise = invoiceNetReceivable(invoice);
  const lines: VoucherLineInput[] = [];
  if (dueNowPaise > 0) {
    lines.push({
      ledgerId: accounts.receivableLedgerId,
      debitPaise: dueNowPaise,
      creditPaise: 0,
      dimensions,
      partyId: invoice.partyId,
    });
  }
  if (retentionPaise > 0 && accounts.retentionLedgerId) {
    lines.push({
      ledgerId: accounts.retentionLedgerId,
      debitPaise: retentionPaise,
      creditPaise: 0,
      dimensions,
      partyId: null,
    });
  }
  for (const line of invoice.lines) {
    if (line.amountPaise <= 0) continue;
    lines.push({
      ledgerId: line.ledgerId,
      debitPaise: 0,
      creditPaise: line.amountPaise,
      dimensions,
      partyId: null,
    });
  }
  if (invoice.taxPaise > 0 && accounts.taxLedgerId) {
    lines.push({
      ledgerId: accounts.taxLedgerId,
      debitPaise: 0,
      creditPaise: invoice.taxPaise,
      dimensions: {},
      partyId: null,
    });
  }
  return lines;
}

const MAX_LINE_PAISE = 10_000_000_000_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** Checks an invoice before it is saved. Line errors are keyed `lines.<index>.<field>`. */
export function validateInvoice(input: InvoiceInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.partyId) errors.partyId = 'Choose the customer.';
  if (!isDate(input.invoiceDate)) errors.invoiceDate = 'Enter the invoice date.';
  if (!isDate(input.dueDate)) errors.dueDate = 'Enter the due date.';
  else if (isDate(input.invoiceDate) && input.dueDate < input.invoiceDate) {
    errors.dueDate = 'The due date cannot be before the invoice date.';
  }
  if (input.placeOfSupply && !isIndianStateCode(input.placeOfSupply)) {
    errors.placeOfSupply = 'Choose the state of the place of supply.';
  }
  const gstinProblem = gstinError(input.customerGstin);
  if (gstinProblem) {
    errors.customerGstin = gstinProblem;
  }
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  const retentionRateBp = input.retentionRateBp ?? 0;
  const retentionReleaseDate = input.retentionReleaseDate ?? null;
  if (
    !Number.isSafeInteger(retentionRateBp) ||
    retentionRateBp < 0 ||
    retentionRateBp > MAX_RETENTION_RATE_BP
  ) {
    errors.retentionRateBp = 'Enter a retention rate up to 50%.';
  } else if (retentionRateBp > 0) {
    if (!retentionReleaseDate || !isDate(retentionReleaseDate)) {
      errors.retentionReleaseDate = 'Enter the retention release date.';
    } else if (isDate(input.invoiceDate) && retentionReleaseDate < input.invoiceDate) {
      errors.retentionReleaseDate = 'The retention release date cannot be before the invoice date.';
    }
  } else if (retentionReleaseDate) {
    errors.retentionRateBp = 'Enter a retention rate above 0% for this release date.';
  }
  if (input.lines.length === 0) errors.lines = 'Add at least one line.';
  if (input.lines.length > 200) errors.lines = 'Use at most 200 lines.';
  input.lines.forEach((line, index) => {
    const key = (field: string) => `lines.${index}.${field}`;
    if (!line.description.trim()) errors[key('description')] = 'Describe the work or item.';
    else if (line.description.length > 300)
      errors[key('description')] = 'Use at most 300 characters.';
    if (!line.ledgerId) errors[key('ledgerId')] = 'Choose an income ledger.';
    if (!Number.isSafeInteger(line.quantityMilli) || line.quantityMilli <= 0) {
      errors[key('quantity')] = 'Enter a quantity above zero.';
    }
    if (!Number.isSafeInteger(line.ratePaise) || line.ratePaise < 0) {
      errors[key('rate')] = 'Enter a valid rate.';
    } else if (Number.isSafeInteger(line.quantityMilli) && lineAmount(line) > MAX_LINE_PAISE) {
      errors[key('rate')] = 'The line amount is too large.';
    }
    if (line.taxCodeId) {
      if (
        line.taxRateBp !== undefined &&
        line.taxRateBp !== null &&
        (!Number.isSafeInteger(line.taxRateBp) ||
          line.taxRateBp < 0 ||
          line.taxRateBp > MAX_TAX_RATE_BP)
      ) {
        errors[key('taxRate')] = 'Choose a valid tax rate from 0% to 100%.';
      }
    } else {
      if (line.taxRateBp !== undefined && line.taxRateBp !== null) {
        errors[key('taxCodeId')] = 'Choose a tax code for this rate.';
      }
      if (!(GST_RATES as readonly number[]).includes(line.taxRate)) {
        errors[key('taxRate')] = 'Choose the GST rate.';
      }
    }
  });
  if (
    retentionRateBp > 0 &&
    !errors.retentionRateBp &&
    input.lines.length > 0 &&
    !Object.keys(errors).some((key) => key.startsWith('lines.')) &&
    invoiceTotals(input.lines, false, retentionRateBp).retentionPaise <= 0
  ) {
    errors.retentionRateBp = 'Retention holdback must be above zero.';
  }
  return errors;
}

/** True when an invoice belongs to one of the user's assigned projects. */
export function isInvoiceInProjectScope(
  invoice: Pick<Invoice, 'projectId'>,
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return invoice.projectId !== null && assignedProjectIds.has(invoice.projectId);
}
