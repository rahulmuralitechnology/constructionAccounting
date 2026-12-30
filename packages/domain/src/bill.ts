import { validateBillableFields, type BillableStatus } from './billable';
import type { IsoDate } from './financial-year';
import type { LinkedPeriodBillLock } from './invoice';
import { gstinError, splitGst } from './gst';
import { isIndianStateCode } from './india';
import type { DebitNote } from './debit-note';
import type { BillNetting } from './netting';
import type { BillPayment } from './payment';
import { isProjectCostCategory, type ProjectCostCategory } from './project';
import { lineTaxFromBp, MAX_TAX_RATE_BP } from './tax-code';
import type { VoucherLineInput } from './voucher';

/** GST rates a bill line can carry, in percent. */
export const GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof GST_RATES)[number];

export type BillStatus = 'draft' | 'posted';

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  draft: 'Draft',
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

/** A built-in or company-configured TDS section code (e.g. `194C`, `194O`). */
export type TdsSectionCode = TdsSection | (string & {});

export const isTdsSection = (value: unknown): value is TdsSection =>
  TDS_SECTIONS.some((section) => section.value === value);

export const tdsSectionLabel = (section: string) =>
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

/** What is owed to the supplier once TDS and contractor deductions are withheld. */
export const billNetPayable = (
  bill: Pick<BillTotals, 'totalPaise' | 'tdsPaise'> & { deductionsPaise?: number },
) => bill.totalPaise - bill.tdsPaise - (bill.deductionsPaise ?? 0);

/** Deductions withheld from a subcontractor or labour contractor bill, all in paise. */
export interface BillDeductions {
  /** Mobilisation or other advances paid earlier and recovered from this bill. */
  advanceRecoveryPaise: number;
  /** Retention held back until the defects liability period ends. */
  retentionPaise: number;
  /** Recoveries for material issued, hire charges, power, water and the like. */
  recoveryPaise: number;
  /** Any other deduction, described by `otherDeductionNote`. */
  otherDeductionPaise: number;
  otherDeductionNote: string;
}

export const NO_DEDUCTIONS: BillDeductions = {
  advanceRecoveryPaise: 0,
  retentionPaise: 0,
  recoveryPaise: 0,
  otherDeductionPaise: 0,
  otherDeductionNote: '',
};

export const DEDUCTION_KINDS = [
  { key: 'advanceRecoveryPaise', label: 'Advance recovered', ledger: 'advanceLedgerId' },
  { key: 'retentionPaise', label: 'Retention', ledger: 'retentionLedgerId' },
  { key: 'recoveryPaise', label: 'Recoveries', ledger: 'recoveryLedgerId' },
  { key: 'otherDeductionPaise', label: 'Other deductions', ledger: 'otherDeductionLedgerId' },
] as const;

export type DeductionKey = (typeof DEDUCTION_KINDS)[number]['key'];
export type DeductionLedgerKey = (typeof DEDUCTION_KINDS)[number]['ledger'];

/** Total of all contractor deductions on a bill. */
export const totalDeductions = (deductions: BillDeductions | null | undefined) =>
  deductions
    ? deductions.advanceRecoveryPaise +
      deductions.retentionPaise +
      deductions.recoveryPaise +
      deductions.otherDeductionPaise
    : 0;

/** Checks deductions against the bill's gross; errors are keyed `deductions.<field>`. */
export function validateDeductions(
  deductions: BillDeductions,
  totals: Pick<BillTotals, 'totalPaise' | 'tdsPaise'>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const kind of DEDUCTION_KINDS) {
    const value = deductions[kind.key];
    if (!Number.isSafeInteger(value) || value < 0) {
      errors[`deductions.${kind.key}`] = 'Enter an amount of zero or more.';
    }
  }
  if (deductions.otherDeductionNote.length > 200) {
    errors['deductions.otherDeductionNote'] = 'Use at most 200 characters.';
  }
  if (deductions.otherDeductionPaise > 0 && !deductions.otherDeductionNote.trim()) {
    errors['deductions.otherDeductionNote'] = 'Describe the other deduction.';
  }
  if (
    Object.keys(errors).length === 0 &&
    totalDeductions(deductions) + totals.tdsPaise > totals.totalPaise
  ) {
    errors.deductions = 'Deductions and TDS cannot exceed the gross bill amount.';
  }
  return errors;
}

/** Retention still held on a bill after releases. */
export const retentionBalance = (bill: {
  deductions?: BillDeductions | null;
  retentionReleasedPaise?: number;
}) => (bill.deductions?.retentionPaise ?? 0) - (bill.retentionReleasedPaise ?? 0);

export interface PayableRetentionReleaseInput {
  releaseDate: IsoDate;
  amountPaise: number;
  notes: string;
}

export function validatePayableRetentionRelease(
  input: PayableRetentionReleaseInput,
  bill: { invoiceDate: IsoDate; balancePaise: number },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate) ||
    Number.isNaN(Date.parse(input.releaseDate))
  ) {
    errors.releaseDate = 'Enter the release date.';
  } else if (input.releaseDate < bill.invoiceDate) {
    errors.releaseDate = 'The release date cannot be before the bill date.';
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (input.amountPaise > bill.balancePaise) {
    errors.amountPaise = 'The amount cannot exceed the retention still held.';
  }
  if (input.notes.length > 500) errors.notes = 'Use at most 500 characters.';
  return errors;
}

/** A release of payable retention back to the contractor. */
export interface PayableRetentionRelease {
  id: string;
  billId: string;
  releaseDate: IsoDate;
  amountPaise: number;
  notes: string;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

/** One bill's retention in the retention payable register. */
export interface PayableRetentionRow {
  billId: string;
  partyId: string;
  partyName: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  projectNames: string[];
  heldPaise: number;
  releasedPaise: number;
  balancePaise: number;
}

/**
 * Journal lines releasing retention: debit the retention payable ledger and credit the
 * contractor's payable so the released amount becomes due for payment.
 */
export function retentionReleaseLines(
  partyId: string,
  amountPaise: number,
  accounts: { retentionLedgerId: string; payableLedgerId: string },
): VoucherLineInput[] {
  return [
    {
      ledgerId: accounts.retentionLedgerId,
      debitPaise: amountPaise,
      creditPaise: 0,
      dimensions: {},
      // Off the party, as when the retention was credited at posting.
      partyId: null,
    },
    {
      ledgerId: accounts.payableLedgerId,
      debitPaise: 0,
      creditPaise: amountPaise,
      dimensions: {},
      partyId,
    },
  ];
}

/** Quantities are kept in thousandths so 2.5 tonnes is exactly 2500. */
export const QUANTITY_SCALE = 1000;

export interface BillLineInput {
  description: string;
  /** Expense or asset ledger the line is charged to; resolved automatically when omitted. */
  ledgerId?: string;
  quantityMilli: number;
  ratePaise: number;
  taxRate: number;
  taxCodeId?: string | null;
  taxRateBp?: number | null;
  projectId?: string | null;
  siteId?: string | null;
  costCategory?: ProjectCostCategory | null;
  billableStatus?: BillableStatus;
  clientId?: string | null;
}

export interface BillInput {
  partyId: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  /** Defaults to invoiceDate when omitted or blank. */
  dueDate?: IsoDate;
  narration: string;
  lines: BillLineInput[];
  /** TDS withheld under this section, or null when none applies. */
  tdsSection: TdsSectionCode | null;
  /** TDS rate in basis points; 0 without a section. */
  tdsRateBp: number;
  /** Contractor deductions; omitted means none. */
  deductions?: BillDeductions;
  /** Supplier GSTIN recorded on this bill; blank when unregistered or omitted. */
  supplierGstin?: string;
  /** GST state code of the place of supply; blank treats the supply as within the company state. */
  placeOfSupply?: string;
  /** Whether input tax credit (ITC) may be claimed on this bill (defaults to true). */
  inputTaxEligible?: boolean;
  /** Reason input tax is ineligible when `inputTaxEligible` is false. */
  inputTaxIneligibleReason?: string;
}

export interface BillLine extends BillLineInput {
  id?: string;
  lineNo: number;
  ledgerId: string;
  ledgerName: string;
  projectName?: string | null;
  taxCodeCode?: string | null;
  taxCodeName?: string | null;
  amountPaise: number;
  taxPaise: number;
  clientName?: string | null;
  billedInvoiceId?: string | null;
  billedInvoiceNumber?: string | null;
}

export interface BillTotals {
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  eligibleInputTaxPaise?: number;
  ineligibleInputTaxPaise?: number;
  /** Gross bill: amount before GST plus GST. */
  totalPaise: number;
  /** TDS withheld from the supplier. */
  tdsPaise: number;
  /** Contractor deductions withheld (advance recovered, retention, recoveries, other). */
  deductionsPaise?: number;
}

export interface BillSummary extends BillTotals {
  id: string;
  partyId: string;
  partyName: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  status: BillStatus;
  supplierGstin?: string;
  placeOfSupply?: string;
  interState?: boolean;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string;
  /** Paid so far through supplier payments. */
  paidPaise: number;
  /** Reduced so far by debit notes, GST included. */
  debitNotePaise: number;
  /** Settled so far through posted payable/receivable nettings. */
  nettedPaise: number;
  /** Retention released back to the contractor's payable so far. */
  retentionReleasedPaise?: number;
  /** Originating project site operation when this bill was auto-created. */
  sourceKind?: 'labour' | 'material' | 'equipment' | null;
  /** Project ID of the originating site operation, when available. */
  sourceProjectId?: string | null;
}

export interface Bill extends BillSummary {
  companyGstin?: string;
  narration: string;
  tdsSection: TdsSectionCode | null;
  tdsRateBp: number;
  deductions?: BillDeductions;
  retentionReleases?: PayableRetentionRelease[];
  lines: BillLine[];
  createdAt: string;
  updatedAt?: string;
  /** The journal voucher created when the bill was posted. */
  voucher: { id: string; number: string | null } | null;
  payments: BillPayment[];
  debitNotes: DebitNote[];
  nettings: BillNetting[];
  /** The recurring bill template this bill was generated from, if any. */
  recurringBillId: string | null;
  periodBillLock?: LinkedPeriodBillLock | null;
}

/** Ledgers a bill is posted to besides the expense or asset ledger on each line. */
export interface BillPostingAccounts {
  /** Liability ledger holding what is owed to suppliers. */
  payableLedgerId: string;
  /** Input GST ledger; needed only when the bill carries tax. */
  taxLedgerId: string | null;
  /** TDS payable ledger; needed only when TDS is withheld. */
  tdsLedgerId: string | null;
  /** Contractor advances (asset) ledger credited with advance recovered. */
  advanceLedgerId?: string | null;
  /** Retention payable (liability) ledger credited with retention held. */
  retentionLedgerId?: string | null;
  /** Ledger credited with recoveries. */
  recoveryLedgerId?: string | null;
  /** Ledger credited with other deductions. */
  otherDeductionLedgerId?: string | null;
}

const DEDUCTION_LEDGER_ERRORS: Record<DeductionLedgerKey, string> = {
  advanceLedgerId: 'Choose the contractor advances ledger.',
  retentionLedgerId: 'Choose the retention payable ledger.',
  recoveryLedgerId: 'Choose the recoveries ledger.',
  otherDeductionLedgerId: 'Choose the ledger for other deductions.',
};

export function validateBillPosting(
  bill: Pick<BillTotals, 'taxPaise' | 'tdsPaise'> & { deductions?: BillDeductions | null },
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
  for (const kind of DEDUCTION_KINDS) {
    if ((bill.deductions?.[kind.key] ?? 0) > 0 && !accounts[kind.ledger]) {
      errors[kind.ledger] = DEDUCTION_LEDGER_ERRORS[kind.ledger];
    }
  }
  return errors;
}

/**
 * Journal lines for a posted bill: each line debits its ledger (tagged with its project and
 * site), GST debits the input tax ledger, TDS is credited to the TDS payable ledger, and the net
 * is credited to the supplier payable against the supplier.
 */
export function billPostingLines(
  bill: Pick<Bill, 'partyId' | 'lines' | 'taxPaise' | 'totalPaise' | 'tdsPaise'> & {
    deductions?: BillDeductions | null;
  },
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
  for (const kind of DEDUCTION_KINDS) {
    const amount = bill.deductions?.[kind.key] ?? 0;
    const ledgerId = accounts[kind.ledger];
    if (amount > 0 && ledgerId) {
      lines.push({
        ledgerId,
        debitPaise: 0,
        creditPaise: amount,
        dimensions: {},
        // Kept off the party so the bill's payable line stays the only party credit.
        partyId: null,
      });
    }
  }
  lines.push({
    ledgerId: accounts.payableLedgerId,
    debitPaise: 0,
    creditPaise: billNetPayable({
      ...bill,
      deductionsPaise: totalDeductions(bill.deductions),
    }),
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

export const effectiveLineTax = (
  amountPaise: number,
  line: Pick<BillLineInput, 'taxRate' | 'taxRateBp'>,
) =>
  line.taxRateBp !== undefined && line.taxRateBp !== null
    ? lineTaxFromBp(amountPaise, line.taxRateBp)
    : lineTax(amountPaise, line.taxRate);

export function billTotals(
  lines: Pick<BillLineInput, 'quantityMilli' | 'ratePaise' | 'taxRate' | 'taxRateBp'>[],
  tdsRateBp = 0,
  deductions?: BillDeductions | null,
  gst?: { interState?: boolean; inputTaxEligible?: boolean },
): BillTotals {
  let subtotalPaise = 0;
  let taxPaise = 0;
  for (const line of lines) {
    const amount = lineAmount(line);
    subtotalPaise += amount;
    taxPaise += effectiveLineTax(amount, line);
  }
  const base: BillTotals = {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
    tdsPaise: tdsAmount(subtotalPaise, Number.isSafeInteger(tdsRateBp) ? tdsRateBp : 0),
    deductionsPaise: totalDeductions(deductions),
  };
  if (!gst) return base;
  const inputTaxEligible = gst.inputTaxEligible ?? true;
  return {
    ...base,
    ...splitGst(taxPaise, Boolean(gst.interState)),
    eligibleInputTaxPaise: inputTaxEligible ? taxPaise : 0,
    ineligibleInputTaxPaise: inputTaxEligible ? 0 : taxPaise,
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

/** Formats a thousandths quantity compactly without trailing zeros (`7000 -> "7"`, `4900 -> "4.9"`, `1880 -> "1.88"`). */
export function formatQuantityCompact(milli: number): string {
  if (!Number.isFinite(milli)) return '0';
  const rounded = Math.round(milli);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const whole = Math.trunc(abs / QUANTITY_SCALE);
  const fraction = String(abs % QUANTITY_SCALE)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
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
export function validateBill(
  input: BillInput,
  options?: { allowedTdsSections?: readonly string[] },
): Record<string, string> {
  const errors: Record<string, string> = {};
  const allowedTdsSections = new Set(options?.allowedTdsSections ?? []);
  const isAllowedTdsSection = (section: string) =>
    isTdsSection(section) || allowedTdsSections.has(section);
  if (!input.partyId) errors.partyId = 'Choose the supplier.';
  if (!input.supplierInvoiceNumber) {
    errors.supplierInvoiceNumber = "Enter the supplier's invoice number.";
  } else if (input.supplierInvoiceNumber.length > 50) {
    errors.supplierInvoiceNumber = 'Use at most 50 characters.';
  }
  if (!isDate(input.invoiceDate)) errors.invoiceDate = 'Enter the invoice date.';
  if (input.dueDate) {
    if (!isDate(input.dueDate)) errors.dueDate = 'Enter a valid due date.';
    else if (isDate(input.invoiceDate) && input.dueDate < input.invoiceDate) {
      errors.dueDate = 'The due date cannot be before the invoice date.';
    }
  }
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  const gstinProblem = gstinError(input.supplierGstin);
  if (gstinProblem) errors.supplierGstin = gstinProblem;
  const placeOfSupply = (input.placeOfSupply ?? '').trim();
  if (placeOfSupply && !isIndianStateCode(placeOfSupply)) {
    errors.placeOfSupply = 'Choose the state of the place of supply.';
  }
  if ((input.inputTaxIneligibleReason ?? '').trim().length > 300) {
    errors.inputTaxIneligibleReason = 'Use at most 300 characters.';
  }
  if (input.tdsSection !== null && !isAllowedTdsSection(input.tdsSection)) {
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
  if (input.deductions && Object.keys(errors).length === 0) {
    Object.assign(
      errors,
      validateDeductions(input.deductions, billTotals(input.lines, input.tdsRateBp)),
    );
  }
  if (input.lines.length === 0) errors.lines = 'Add at least one line.';
  if (input.lines.length > 200) errors.lines = 'Use at most 200 lines.';
  input.lines.forEach((line, index) => {
    const key = (field: string) => `lines.${index}.${field}`;
    if (!line.description.trim()) errors[key('description')] = 'Describe the item.';
    else if (line.description.length > 300)
      errors[key('description')] = 'Use at most 300 characters.';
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
      if (line.taxRateBp !== undefined && line.taxRateBp !== null && line.taxRateBp !== 0) {
        errors[key('taxCodeId')] = 'Choose a tax code for this rate.';
      }
      if (!(GST_RATES as readonly number[]).includes(line.taxRate)) {
        errors[key('taxRate')] = 'Choose the GST rate.';
      }
    }
    if (
      line.costCategory !== undefined &&
      line.costCategory !== null &&
      !isProjectCostCategory(line.costCategory)
    ) {
      errors[key('costCategory')] = 'Choose a valid cost category.';
    }
    if (line.billableStatus !== undefined || line.clientId !== undefined) {
      const billableErrors = validateBillableFields(
        {
          billableStatus: line.billableStatus ?? 'non_billable',
          projectId: line.projectId ?? null,
          clientId: line.clientId ?? null,
        },
        { requireClient: false },
      );
      for (const [field, message] of Object.entries(billableErrors)) {
        errors[key(field)] = message;
      }
    }
  });
  return errors;
}

/** True when a bill belongs to at least one assigned project and no unassigned projects. */
export function isBillInProjectScope(
  bill: { lines: readonly { projectId?: string | null }[] },
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return (
    bill.lines.some((line) => Boolean(line.projectId && assignedProjectIds.has(line.projectId))) &&
    bill.lines.every((line) => !line.projectId || assignedProjectIds.has(line.projectId))
  );
}
