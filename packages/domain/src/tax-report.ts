import { TDS_SECTIONS, formatTdsRate } from './bill';
import type { BillStatus } from './bill';
import type { OfficeExpenseStatus } from './expense';
import {
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  todayInIndia,
  type AccountingPeriod,
  type FinancialYear,
  type IsoDate,
} from './financial-year';
import {
  isInterState,
  normalizeGstin,
  resolvePlaceOfSupply,
  resolveStoredGstSplit,
  splitGst,
  type GstSupplyType,
} from './gst';
import { stateName } from './india';
import type { InvoiceStatus } from './invoice';
import { buildXlsx, serializeCsv, type SpreadsheetCell } from './spreadsheet';
import {
  buildPartyTdsSummary,
  normalizeTdsSectionCode,
  type PartyTdsSectionRow,
  type PartyTdsSummaryReport,
  type PartyTdsSummaryRow,
  type TdsBillRegisterRow,
  type TdsSectionConfig,
  type TdsSummaryBillInput,
} from './tds';

export interface TaxReportCompanyInfo {
  id: string;
  code: string;
  legalName: string;
  gstin?: string | null;
  pan?: string | null;
  tan?: string | null;
  stateCode: string;
}

export interface TaxReportInvoiceInput {
  id: string;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  status: InvoiceStatus | string;
  partyId: string;
  partyName: string;
  customerGstin?: string | null;
  placeOfSupply?: string | null;
  interState?: boolean;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  totalPaise?: number;
}

export interface TaxReportCreditNoteInput {
  id: string;
  invoiceId: string;
  creditNoteNumber: string;
  noteDate: IsoDate;
  amountPaise: number;
  taxPaise: number;
  totalPaise?: number;
  invoiceStatus?: InvoiceStatus | string;
  invoiceNumber?: string | null;
  partyId?: string;
  partyName?: string;
  customerGstin?: string | null;
  placeOfSupply?: string | null;
  interState?: boolean;
}

export interface TaxReportBillInput {
  id: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  status: BillStatus | string;
  partyId: string;
  partyName: string;
  supplierGstin?: string | null;
  placeOfSupply?: string | null;
  interState?: boolean;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string | null;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  totalPaise?: number;
  /** Optional TDS fallback fields used when `tdsSummary` is omitted by the caller. */
  partyCode?: string;
  partyRawName?: string;
  partyPan?: string;
  tdsSection?: string | null;
  tdsRateBp?: number;
  tdsPaise?: number;
  deductionsPaise?: number;
}

export interface TaxReportDebitNoteInput {
  id: string;
  billId: string;
  noteDate: IsoDate;
  amountPaise: number;
  taxPaise: number;
  totalPaise?: number;
  documentNumber?: string | null;
  voucherNumber?: string | null;
  billStatus?: BillStatus | string;
  supplierInvoiceNumber?: string | null;
  partyId?: string;
  partyName?: string;
  supplierGstin?: string | null;
  placeOfSupply?: string | null;
  interState?: boolean;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string | null;
}

export interface TaxReportExpenseInput {
  id: string;
  expenseNumber: string;
  expenseDate: IsoDate;
  status: OfficeExpenseStatus | string;
  partyId?: string | null;
  payeeLabel?: string | null;
  partyName?: string | null;
  vendorName?: string | null;
  vendorGstin?: string | null;
  placeOfSupply?: string | null;
  interState?: boolean;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string | null;
  amountPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  totalPaise?: number;
}

export interface TaxReportGstTotals {
  documentCount: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export type TaxReportGstOutputDocumentType = 'invoice' | 'credit_note';

export interface TaxReportGstOutputRow {
  id: string;
  documentType: TaxReportGstOutputDocumentType;
  documentId: string;
  parentDocumentId: string | null;
  parentDocumentNumber: string | null;
  documentNumber: string;
  date: IsoDate;
  partyId: string;
  partyName: string;
  gstin: string;
  placeOfSupply: string;
  placeOfSupplyName: string | null;
  interState: boolean;
  supplyType: GstSupplyType;
  sign: 1 | -1;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export type TaxReportGstInputDocumentType = 'bill' | 'debit_note' | 'office_expense';

export interface TaxReportGstInputRow {
  id: string;
  documentType: TaxReportGstInputDocumentType;
  documentId: string;
  parentDocumentId: string | null;
  parentDocumentNumber: string | null;
  documentNumber: string;
  date: IsoDate;
  partyId: string | null;
  partyName: string;
  gstin: string;
  placeOfSupply: string;
  placeOfSupplyName: string | null;
  interState: boolean;
  supplyType: GstSupplyType;
  inputTaxEligible: boolean;
  inputTaxIneligibleReason: string;
  sign: 1 | -1;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface TaxReportNetGstPosition {
  netCgstPaise: number;
  netSgstPaise: number;
  netIgstPaise: number;
  netTaxPayablePaise: number;
}

export interface TdsSectionSummaryRow {
  section: string;
  sectionDescription: string;
  partyCount: number;
  billCount: number;
  totalGrossSubtotalPaise: number;
  totalTaxPaise: number;
  totalBillAmountPaise: number;
  totalTdsPaise: number;
  totalNetPayablePaise: number;
  effectiveRateBp: number;
}

export interface TaxReport {
  company: TaxReportCompanyInfo;
  fromDate: IsoDate;
  toDate: IsoDate;
  periodId: string | null;
  periodLabel: string | null;
  gstOutput: {
    totals: TaxReportGstTotals;
    rows: TaxReportGstOutputRow[];
  };
  gstInput: {
    eligible: TaxReportGstTotals;
    ineligible: TaxReportGstTotals;
    total: TaxReportGstTotals;
    rows: TaxReportGstInputRow[];
  };
  netGst: TaxReportNetGstPosition;
  tds: PartyTdsSummaryReport & {
    sectionRows: TdsSectionSummaryRow[];
  };
}

export interface BuildTaxReportInput {
  company: TaxReportCompanyInfo;
  fromDate: IsoDate;
  toDate: IsoDate;
  periodId?: string | null;
  periodLabel?: string | null;
  invoices: readonly TaxReportInvoiceInput[];
  creditNotes: readonly TaxReportCreditNoteInput[];
  bills: readonly TaxReportBillInput[];
  debitNotes: readonly TaxReportDebitNoteInput[];
  officeExpenses: readonly TaxReportExpenseInput[];
  tdsSummary?: PartyTdsSummaryReport;
  tdsConfigs?: readonly Pick<TdsSectionConfig, 'section' | 'description'>[];
}

export type ResolvedTaxReportDateRange =
  | {
      kind: 'ok';
      periodId: string | null;
      periodLabel: string | null;
      fromDate: IsoDate;
      toDate: IsoDate;
    }
  | { kind: 'period-not-found' }
  | { kind: 'invalid-range'; message: string };

/**
 * Resolves tax report date bounds (`fromDate`..`toDate` inclusive) from optional `periodId`,
 * `from`, and `to` query parameters, defaulting to the active financial year when omitted.
 */
export function resolveTaxReportDateRange(
  query: {
    periodId?: string | null;
    from?: IsoDate | null;
    to?: IsoDate | null;
  },
  financialYears: readonly Pick<FinancialYear, 'id' | 'label' | 'startDate' | 'endDate' | 'periods'>[],
  fyStartMonth = 4,
  today: IsoDate = todayInIndia(),
): ResolvedTaxReportDateRange {
  const periodId = query.periodId?.trim() || null;
  const fromQuery = query.from?.trim() || null;
  const toQuery = query.to?.trim() || null;

  if (periodId) {
    let matchedPeriod: AccountingPeriod | null = null;
    for (const year of financialYears) {
      const found = year.periods.find((period) => period.id === periodId);
      if (found) {
        matchedPeriod = found;
        break;
      }
    }
    if (!matchedPeriod) {
      return { kind: 'period-not-found' };
    }
    const fromDate = fromQuery ?? matchedPeriod.startDate;
    const toDate = toQuery ?? matchedPeriod.endDate;
    if (fromDate > toDate) {
      return {
        kind: 'invalid-range',
        message: 'From date cannot be after to date.',
      };
    }
    return {
      kind: 'ok',
      periodId,
      periodLabel: matchedPeriod.label,
      fromDate,
      toDate,
    };
  }

  if (fromQuery && toQuery) {
    if (fromQuery > toQuery) {
      return {
        kind: 'invalid-range',
        message: 'From date cannot be after to date.',
      };
    }
    const matchingFy = financialYears.find(
      (year) => year.startDate === fromQuery && year.endDate === toQuery,
    );
    let matchingPeriod: AccountingPeriod | null = null;
    for (const year of financialYears) {
      const found = year.periods.find((p) => p.startDate === fromQuery && p.endDate === toQuery);
      if (found) {
        matchingPeriod = found;
        break;
      }
    }
    return {
      kind: 'ok',
      periodId: matchingPeriod?.id ?? null,
      periodLabel: matchingPeriod?.label ?? matchingFy?.label ?? null,
      fromDate: fromQuery,
      toDate: toQuery,
    };
  }

  const activeFy =
    currentPeriod(financialYears as FinancialYear[], today)?.year ?? financialYears[0] ?? null;
  const fallbackDates = financialYearDates(financialYearStartFor(today, fyStartMonth), fyStartMonth);
  const defaultFrom = activeFy?.startDate ?? fallbackDates.startDate;
  const defaultTo = activeFy?.endDate ?? fallbackDates.endDate;

  if (fromQuery && !toQuery) {
    const fyForFrom = financialYears.find(
      (year) => year.startDate <= fromQuery && fromQuery <= year.endDate,
    );
    const candidateEnd =
      fyForFrom?.endDate ??
      financialYearDates(financialYearStartFor(fromQuery, fyStartMonth), fyStartMonth).endDate;
    return {
      kind: 'ok',
      periodId: null,
      periodLabel: null,
      fromDate: fromQuery,
      toDate: candidateEnd >= fromQuery ? candidateEnd : fromQuery,
    };
  }

  if (!fromQuery && toQuery) {
    const fyForTo = financialYears.find(
      (year) => year.startDate <= toQuery && toQuery <= year.endDate,
    );
    const candidateStart =
      fyForTo?.startDate ??
      financialYearDates(financialYearStartFor(toQuery, fyStartMonth), fyStartMonth).startDate;
    return {
      kind: 'ok',
      periodId: null,
      periodLabel: null,
      fromDate: candidateStart <= toQuery ? candidateStart : toQuery,
      toDate: toQuery,
    };
  }

  return {
    kind: 'ok',
    periodId: null,
    periodLabel: activeFy?.label ?? fallbackDates.label,
    fromDate: defaultFrom,
    toDate: defaultTo,
  };
}

function emptyGstTotals(): TaxReportGstTotals {
  return {
    documentCount: 0,
    taxablePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    taxPaise: 0,
    totalPaise: 0,
  };
}

function addToGstTotals(
  totals: TaxReportGstTotals,
  row: Pick<
    TaxReportGstOutputRow,
    'taxablePaise' | 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'taxPaise' | 'totalPaise'
  >,
) {
  totals.documentCount += 1;
  totals.taxablePaise += row.taxablePaise;
  totals.cgstPaise += row.cgstPaise;
  totals.sgstPaise += row.sgstPaise;
  totals.igstPaise += row.igstPaise;
  totals.taxPaise += row.taxPaise;
  totals.totalPaise += row.totalPaise;
}

function inDateRange(date: IsoDate, fromDate: IsoDate, toDate: IsoDate): boolean {
  return date >= fromDate && date <= toDate;
}

const effectiveTdsRateBp = (tdsPaise: number, grossSubtotalPaise: number): number =>
  grossSubtotalPaise > 0 ? Math.round((tdsPaise * 10_000) / grossSubtotalPaise) : 0;

function buildSectionDescriptionMap(
  configs: readonly Pick<TdsSectionConfig, 'section' | 'description'>[] = [],
  partySectionRows: readonly Pick<PartyTdsSectionRow, 'section' | 'sectionDescription'>[] = [],
): Map<string, string> {
  const descriptions = new Map<string, string>();
  for (const builtIn of TDS_SECTIONS) {
    const [, desc] = builtIn.label.split(' · ');
    descriptions.set(builtIn.value, desc ?? builtIn.label);
  }
  for (const row of partySectionRows) {
    if (row.sectionDescription) {
      descriptions.set(normalizeTdsSectionCode(row.section), row.sectionDescription);
    }
  }
  for (const cfg of configs) {
    descriptions.set(normalizeTdsSectionCode(cfg.section), cfg.description);
  }
  return descriptions;
}

function buildTdsSectionRows(
  bills: readonly TdsBillRegisterRow[],
  descriptions: ReadonlyMap<string, string>,
): TdsSectionSummaryRow[] {
  const bySection = new Map<
    string,
    {
      section: string;
      sectionDescription: string;
      parties: Set<string>;
      billCount: number;
      totalGrossSubtotalPaise: number;
      totalTaxPaise: number;
      totalBillAmountPaise: number;
      totalTdsPaise: number;
      totalNetPayablePaise: number;
    }
  >();

  for (const bill of bills) {
    const section = normalizeTdsSectionCode(bill.tdsSection || 'UNSPECIFIED');
    const existing = bySection.get(section);
    if (existing) {
      existing.parties.add(bill.partyId);
      existing.billCount += 1;
      existing.totalGrossSubtotalPaise += bill.subtotalPaise;
      existing.totalTaxPaise += bill.taxPaise;
      existing.totalBillAmountPaise += bill.totalPaise;
      existing.totalTdsPaise += bill.tdsPaise;
      existing.totalNetPayablePaise += bill.netPayablePaise;
    } else {
      bySection.set(section, {
        section,
        sectionDescription: descriptions.get(section) ?? '',
        parties: new Set([bill.partyId]),
        billCount: 1,
        totalGrossSubtotalPaise: bill.subtotalPaise,
        totalTaxPaise: bill.taxPaise,
        totalBillAmountPaise: bill.totalPaise,
        totalTdsPaise: bill.tdsPaise,
        totalNetPayablePaise: bill.netPayablePaise,
      });
    }
  }

  return [...bySection.values()]
    .map((entry) => ({
      section: entry.section,
      sectionDescription: entry.sectionDescription,
      partyCount: entry.parties.size,
      billCount: entry.billCount,
      totalGrossSubtotalPaise: entry.totalGrossSubtotalPaise,
      totalTaxPaise: entry.totalTaxPaise,
      totalBillAmountPaise: entry.totalBillAmountPaise,
      totalTdsPaise: entry.totalTdsPaise,
      totalNetPayablePaise: entry.totalNetPayablePaise,
      effectiveRateBp: effectiveTdsRateBp(entry.totalTdsPaise, entry.totalGrossSubtotalPaise),
    }))
    .sort((a, b) => a.section.localeCompare(b.section));
}

function rescopeTdsSummaryToRange(
  summary: PartyTdsSummaryReport,
  fromDate: IsoDate,
  toDate: IsoDate,
  descriptions: ReadonlyMap<string, string>,
): PartyTdsSummaryReport {
  const hasOutOfRange = summary.bills.some(
    (bill) => !inDateRange(bill.invoiceDate, fromDate, toDate),
  );
  if (!hasOutOfRange) return summary;

  const scopedBills = summary.bills.filter((bill) =>
    inDateRange(bill.invoiceDate, fromDate, toDate),
  );

  const byParty = new Map<
    string,
    {
      partyId: string;
      partyLabel: string;
      partyPan: string;
      sections: Set<string>;
      billCount: number;
      totalGrossSubtotalPaise: number;
      totalTaxPaise: number;
      totalBillAmountPaise: number;
      totalTdsPaise: number;
      totalNetPayablePaise: number;
    }
  >();
  const byPartySection = new Map<
    string,
    {
      key: string;
      partyId: string;
      partyLabel: string;
      partyPan: string;
      section: string;
      sectionDescription: string;
      billCount: number;
      totalGrossSubtotalPaise: number;
      totalTaxPaise: number;
      totalBillAmountPaise: number;
      totalTdsPaise: number;
      totalNetPayablePaise: number;
    }
  >();

  let totalGrossSubtotalPaise = 0;
  let totalTaxPaise = 0;
  let totalBillAmountPaise = 0;
  let totalTdsPaise = 0;
  let totalNetPayablePaise = 0;

  for (const bill of scopedBills) {
    const section = normalizeTdsSectionCode(bill.tdsSection || 'UNSPECIFIED');
    totalGrossSubtotalPaise += bill.subtotalPaise;
    totalTaxPaise += bill.taxPaise;
    totalBillAmountPaise += bill.totalPaise;
    totalTdsPaise += bill.tdsPaise;
    totalNetPayablePaise += bill.netPayablePaise;

    const existingParty = byParty.get(bill.partyId);
    if (existingParty) {
      existingParty.sections.add(section);
      existingParty.billCount += 1;
      existingParty.totalGrossSubtotalPaise += bill.subtotalPaise;
      existingParty.totalTaxPaise += bill.taxPaise;
      existingParty.totalBillAmountPaise += bill.totalPaise;
      existingParty.totalTdsPaise += bill.tdsPaise;
      existingParty.totalNetPayablePaise += bill.netPayablePaise;
    } else {
      byParty.set(bill.partyId, {
        partyId: bill.partyId,
        partyLabel: bill.partyLabel,
        partyPan: bill.partyPan,
        sections: new Set([section]),
        billCount: 1,
        totalGrossSubtotalPaise: bill.subtotalPaise,
        totalTaxPaise: bill.taxPaise,
        totalBillAmountPaise: bill.totalPaise,
        totalTdsPaise: bill.tdsPaise,
        totalNetPayablePaise: bill.netPayablePaise,
      });
    }

    const psKey = `${bill.partyId}::${section}`;
    const existingPs = byPartySection.get(psKey);
    if (existingPs) {
      existingPs.billCount += 1;
      existingPs.totalGrossSubtotalPaise += bill.subtotalPaise;
      existingPs.totalTaxPaise += bill.taxPaise;
      existingPs.totalBillAmountPaise += bill.totalPaise;
      existingPs.totalTdsPaise += bill.tdsPaise;
      existingPs.totalNetPayablePaise += bill.netPayablePaise;
    } else {
      byPartySection.set(psKey, {
        key: psKey,
        partyId: bill.partyId,
        partyLabel: bill.partyLabel,
        partyPan: bill.partyPan,
        section,
        sectionDescription: descriptions.get(section) ?? '',
        billCount: 1,
        totalGrossSubtotalPaise: bill.subtotalPaise,
        totalTaxPaise: bill.taxPaise,
        totalBillAmountPaise: bill.totalPaise,
        totalTdsPaise: bill.tdsPaise,
        totalNetPayablePaise: bill.netPayablePaise,
      });
    }
  }

  const partyRows: PartyTdsSummaryRow[] = [...byParty.values()]
    .map((row) => ({
      partyId: row.partyId,
      partyLabel: row.partyLabel,
      partyPan: row.partyPan,
      sections: [...row.sections].sort(),
      billCount: row.billCount,
      totalGrossSubtotalPaise: row.totalGrossSubtotalPaise,
      totalTaxPaise: row.totalTaxPaise,
      totalBillAmountPaise: row.totalBillAmountPaise,
      totalTdsPaise: row.totalTdsPaise,
      totalNetPayablePaise: row.totalNetPayablePaise,
      effectiveRateBp: effectiveTdsRateBp(row.totalTdsPaise, row.totalGrossSubtotalPaise),
    }))
    .sort((a, b) => a.partyLabel.localeCompare(b.partyLabel));

  const partySectionRows: PartyTdsSectionRow[] = [...byPartySection.values()]
    .map((row) => ({
      ...row,
      effectiveRateBp: effectiveTdsRateBp(row.totalTdsPaise, row.totalGrossSubtotalPaise),
    }))
    .sort(
      (a, b) =>
        a.partyLabel.localeCompare(b.partyLabel) || a.section.localeCompare(b.section),
    );

  return {
    partyRows,
    partySectionRows,
    bills: scopedBills,
    totals: {
      partyCount: partyRows.length,
      billCount: scopedBills.length,
      totalGrossSubtotalPaise,
      totalTaxPaise,
      totalBillAmountPaise,
      totalTdsPaise,
      totalNetPayablePaise,
    },
  };
}

/**
 * Pure canonical tax report builder (Req 11.4):
 * - Filters strictly to `[fromDate, toDate]` and `status === 'posted'`.
 * - GST Output: posted client invoices minus posted credit notes linked to posted invoices
 *   (splitting credit-note GST via `splitGst(cn.taxPaise, parentInvoice.interState)`).
 * - GST Input: posted supplier bills plus posted GST-bearing office expenses (`taxPaise > 0`),
 *   minus posted debit notes linked to posted bills (carrying parent `interState` & `inputTaxEligible`),
 *   separated into Eligible ITC and Ineligible ITC (blocked credit).
 * - Net GST Position: Output minus Eligible Input per tax head (CGST, SGST, IGST, Total).
 * - TDS Summary: party-wise, section-wise, and bill-level TDS summary for the period.
 */
export function buildTaxReport(input: BuildTaxReportInput): TaxReport {
  const {
    company,
    fromDate,
    toDate,
    periodId = null,
    periodLabel = null,
    invoices,
    creditNotes,
    bills,
    debitNotes,
    officeExpenses,
    tdsConfigs = [],
  } = input;

  if (fromDate > toDate) {
    throw new RangeError(`fromDate (${fromDate}) cannot be after toDate (${toDate}).`);
  }

  const allInvoicesById = new Map(invoices.map((inv) => [inv.id, inv]));
  const allBillsById = new Map(bills.map((bill) => [bill.id, bill]));

  // 1. GST Output: posted client invoices - posted credit notes
  const outputRows: TaxReportGstOutputRow[] = [];
  const outputTotals = emptyGstTotals();

  for (const invoice of invoices) {
    if (invoice.status !== 'posted') continue;
    if (!inDateRange(invoice.invoiceDate, fromDate, toDate)) continue;

    const placeOfSupply = resolvePlaceOfSupply(invoice.placeOfSupply, null, company.stateCode);
    const interState = invoice.interState ?? isInterState(company.stateCode, placeOfSupply);
    const split = resolveStoredGstSplit(invoice.taxPaise, interState, {
      cgstPaise: invoice.cgstPaise,
      sgstPaise: invoice.sgstPaise,
      igstPaise: invoice.igstPaise,
    });
    const totalPaise = invoice.totalPaise ?? invoice.subtotalPaise + invoice.taxPaise;

    const row: TaxReportGstOutputRow = {
      id: `invoice:${invoice.id}`,
      documentType: 'invoice',
      documentId: invoice.id,
      parentDocumentId: null,
      parentDocumentNumber: null,
      documentNumber: invoice.invoiceNumber,
      date: invoice.invoiceDate,
      partyId: invoice.partyId,
      partyName: invoice.partyName,
      gstin: normalizeGstin(invoice.customerGstin),
      placeOfSupply,
      placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
      interState,
      supplyType: interState ? 'inter_state' : 'intra_state',
      sign: 1,
      taxablePaise: invoice.subtotalPaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      taxPaise: invoice.taxPaise,
      totalPaise,
    };
    outputRows.push(row);
    addToGstTotals(outputTotals, row);
  }

  for (const cn of creditNotes) {
    if (!inDateRange(cn.noteDate, fromDate, toDate)) continue;
    const parent = allInvoicesById.get(cn.invoiceId);
    const parentStatus = parent?.status ?? cn.invoiceStatus ?? 'posted';
    if (parentStatus !== 'posted') continue;

    const placeOfSupply = resolvePlaceOfSupply(
      cn.placeOfSupply ?? parent?.placeOfSupply,
      null,
      company.stateCode,
    );
    const interState =
      cn.interState ?? parent?.interState ?? isInterState(company.stateCode, placeOfSupply);
    const split = splitGst(cn.taxPaise, interState);
    const totalPaise = cn.totalPaise ?? cn.amountPaise + cn.taxPaise;

    const row: TaxReportGstOutputRow = {
      id: `credit_note:${cn.id}`,
      documentType: 'credit_note',
      documentId: cn.id,
      parentDocumentId: cn.invoiceId,
      parentDocumentNumber: cn.invoiceNumber ?? parent?.invoiceNumber ?? null,
      documentNumber: cn.creditNoteNumber,
      date: cn.noteDate,
      partyId: cn.partyId ?? parent?.partyId ?? '',
      partyName: cn.partyName ?? parent?.partyName ?? '—',
      gstin: normalizeGstin(cn.customerGstin ?? parent?.customerGstin),
      placeOfSupply,
      placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
      interState,
      supplyType: interState ? 'inter_state' : 'intra_state',
      sign: -1,
      taxablePaise: -cn.amountPaise,
      cgstPaise: -split.cgstPaise,
      sgstPaise: -split.sgstPaise,
      igstPaise: -split.igstPaise,
      taxPaise: -cn.taxPaise,
      totalPaise: -totalPaise,
    };
    outputRows.push(row);
    addToGstTotals(outputTotals, row);
  }

  outputRows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.documentNumber.localeCompare(b.documentNumber) ||
      a.id.localeCompare(b.id),
  );

  // 2. GST Input: posted bills + posted GST-bearing office expenses - posted debit notes
  const inputRows: TaxReportGstInputRow[] = [];
  const eligibleTotals = emptyGstTotals();
  const ineligibleTotals = emptyGstTotals();
  const totalInputTotals = emptyGstTotals();

  const recordInputRow = (row: TaxReportGstInputRow) => {
    inputRows.push(row);
    addToGstTotals(totalInputTotals, row);
    if (row.inputTaxEligible) {
      addToGstTotals(eligibleTotals, row);
    } else {
      addToGstTotals(ineligibleTotals, row);
    }
  };

  for (const bill of bills) {
    if (bill.status !== 'posted') continue;
    if (!inDateRange(bill.invoiceDate, fromDate, toDate)) continue;

    const placeOfSupply = resolvePlaceOfSupply(bill.placeOfSupply, null, company.stateCode);
    const interState = bill.interState ?? isInterState(company.stateCode, placeOfSupply);
    const split = resolveStoredGstSplit(bill.taxPaise, interState, {
      cgstPaise: bill.cgstPaise,
      sgstPaise: bill.sgstPaise,
      igstPaise: bill.igstPaise,
    });
    const inputTaxEligible = bill.inputTaxEligible ?? true;
    const totalPaise = bill.totalPaise ?? bill.subtotalPaise + bill.taxPaise;

    recordInputRow({
      id: `bill:${bill.id}`,
      documentType: 'bill',
      documentId: bill.id,
      parentDocumentId: null,
      parentDocumentNumber: null,
      documentNumber: bill.supplierInvoiceNumber,
      date: bill.invoiceDate,
      partyId: bill.partyId,
      partyName: bill.partyName,
      gstin: normalizeGstin(bill.supplierGstin),
      placeOfSupply,
      placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
      interState,
      supplyType: interState ? 'inter_state' : 'intra_state',
      inputTaxEligible,
      inputTaxIneligibleReason: inputTaxEligible ? '' : (bill.inputTaxIneligibleReason ?? '').trim(),
      sign: 1,
      taxablePaise: bill.subtotalPaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      taxPaise: bill.taxPaise,
      totalPaise,
    });
  }

  for (const expense of officeExpenses) {
    if (expense.status !== 'posted') continue;
    if (!inDateRange(expense.expenseDate, fromDate, toDate)) continue;
    if (expense.taxPaise <= 0) continue;

    const placeOfSupply = resolvePlaceOfSupply(expense.placeOfSupply, null, company.stateCode);
    const interState = expense.interState ?? isInterState(company.stateCode, placeOfSupply);
    const split = resolveStoredGstSplit(expense.taxPaise, interState, {
      cgstPaise: expense.cgstPaise,
      sgstPaise: expense.sgstPaise,
      igstPaise: expense.igstPaise,
    });
    const inputTaxEligible = expense.inputTaxEligible ?? true;
    const totalPaise = expense.totalPaise ?? expense.amountPaise + expense.taxPaise;
    const partyName =
      expense.payeeLabel?.trim() ||
      expense.partyName?.trim() ||
      expense.vendorName?.trim() ||
      '—';

    recordInputRow({
      id: `office_expense:${expense.id}`,
      documentType: 'office_expense',
      documentId: expense.id,
      parentDocumentId: null,
      parentDocumentNumber: null,
      documentNumber: expense.expenseNumber,
      date: expense.expenseDate,
      partyId: expense.partyId ?? null,
      partyName,
      gstin: normalizeGstin(expense.vendorGstin),
      placeOfSupply,
      placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
      interState,
      supplyType: interState ? 'inter_state' : 'intra_state',
      inputTaxEligible,
      inputTaxIneligibleReason: inputTaxEligible
        ? ''
        : (expense.inputTaxIneligibleReason ?? '').trim(),
      sign: 1,
      taxablePaise: expense.amountPaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      taxPaise: expense.taxPaise,
      totalPaise,
    });
  }

  for (const dn of debitNotes) {
    if (!inDateRange(dn.noteDate, fromDate, toDate)) continue;
    const parent = allBillsById.get(dn.billId);
    const parentStatus = parent?.status ?? dn.billStatus ?? 'posted';
    if (parentStatus !== 'posted') continue;

    const placeOfSupply = resolvePlaceOfSupply(
      dn.placeOfSupply ?? parent?.placeOfSupply,
      null,
      company.stateCode,
    );
    const interState =
      dn.interState ?? parent?.interState ?? isInterState(company.stateCode, placeOfSupply);
    const inputTaxEligible = dn.inputTaxEligible ?? parent?.inputTaxEligible ?? true;
    const split = splitGst(dn.taxPaise, interState);
    const totalPaise = dn.totalPaise ?? dn.amountPaise + dn.taxPaise;
    const docNum =
      dn.documentNumber?.trim() || dn.voucherNumber?.trim() || `DN-${dn.id.slice(0, 8)}`;

    recordInputRow({
      id: `debit_note:${dn.id}`,
      documentType: 'debit_note',
      documentId: dn.id,
      parentDocumentId: dn.billId,
      parentDocumentNumber: dn.supplierInvoiceNumber ?? parent?.supplierInvoiceNumber ?? null,
      documentNumber: docNum,
      date: dn.noteDate,
      partyId: dn.partyId ?? parent?.partyId ?? null,
      partyName: dn.partyName ?? parent?.partyName ?? '—',
      gstin: normalizeGstin(dn.supplierGstin ?? parent?.supplierGstin),
      placeOfSupply,
      placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
      interState,
      supplyType: interState ? 'inter_state' : 'intra_state',
      inputTaxEligible,
      inputTaxIneligibleReason: inputTaxEligible
        ? ''
        : (dn.inputTaxIneligibleReason ?? parent?.inputTaxIneligibleReason ?? '').trim(),
      sign: -1,
      taxablePaise: -dn.amountPaise,
      cgstPaise: -split.cgstPaise,
      sgstPaise: -split.sgstPaise,
      igstPaise: -split.igstPaise,
      taxPaise: -dn.taxPaise,
      totalPaise: -totalPaise,
    });
  }

  inputRows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.documentNumber.localeCompare(b.documentNumber) ||
      a.id.localeCompare(b.id),
  );

  // 3. Net GST Position = Output - Eligible Input
  const netGst: TaxReportNetGstPosition = {
    netCgstPaise: outputTotals.cgstPaise - eligibleTotals.cgstPaise,
    netSgstPaise: outputTotals.sgstPaise - eligibleTotals.sgstPaise,
    netIgstPaise: outputTotals.igstPaise - eligibleTotals.igstPaise,
    netTaxPayablePaise: outputTotals.taxPaise - eligibleTotals.taxPaise,
  };

  // 4. TDS Summary scoped to [fromDate, toDate]
  let rawTdsSummary = input.tdsSummary;
  if (!rawTdsSummary) {
    const tdsBills: TdsSummaryBillInput[] = bills
      .filter((b) => b.status === 'posted')
      .map((b) => ({
        id: b.id,
        partyId: b.partyId,
        partyCode: b.partyCode ?? '',
        partyName: b.partyRawName ?? b.partyName,
        partyPan: b.partyPan ?? '',
        supplierInvoiceNumber: b.supplierInvoiceNumber,
        invoiceDate: b.invoiceDate,
        tdsSection: b.tdsSection ?? null,
        tdsRateBp: b.tdsRateBp ?? 0,
        subtotalPaise: b.subtotalPaise,
        taxPaise: b.taxPaise,
        totalPaise: b.totalPaise ?? b.subtotalPaise + b.taxPaise,
        tdsPaise: b.tdsPaise ?? 0,
        deductionsPaise: b.deductionsPaise ?? 0,
      }));
    rawTdsSummary = buildPartyTdsSummary({
      bills: tdsBills,
      configs: tdsConfigs,
      filters: { from: fromDate, to: toDate },
    });
  }

  const descriptions = buildSectionDescriptionMap(tdsConfigs, rawTdsSummary.partySectionRows);
  const scopedTds = rescopeTdsSummaryToRange(rawTdsSummary, fromDate, toDate, descriptions);
  const sectionRows = buildTdsSectionRows(scopedTds.bills, descriptions);

  return {
    company,
    fromDate,
    toDate,
    periodId,
    periodLabel,
    gstOutput: {
      totals: outputTotals,
      rows: outputRows,
    },
    gstInput: {
      eligible: eligibleTotals,
      ineligible: ineligibleTotals,
      total: totalInputTotals,
      rows: inputRows,
    },
    netGst,
    tds: {
      ...scopedTds,
      sectionRows,
    },
  };
}

const rupeesNum = (paise: number): number => Number((paise / 100).toFixed(2));
const rupeesCsv = (paise: number): string => (paise / 100).toFixed(2);

const outputDocTypeLabel = (type: TaxReportGstOutputDocumentType): string =>
  type === 'invoice' ? 'Invoice' : 'Credit note';

const inputDocTypeLabel = (type: TaxReportGstInputDocumentType): string => {
  switch (type) {
    case 'bill':
      return 'Bill';
    case 'debit_note':
      return 'Debit note';
    case 'office_expense':
      return 'Office expense';
  }
};

const supplyTypeLabel = (interState: boolean): string =>
  interState ? 'Inter-state (IGST)' : 'Intra-state (CGST/SGST)';

const placeOfSupplyLabel = (code: string, name: string | null): string =>
  code ? (name ? `${code} · ${name}` : code) : '';

function buildSummarySheetRows(
  report: TaxReport,
  formatAmount: (paise: number) => SpreadsheetCell,
): SpreadsheetCell[][] {
  return [
    ['Tax Report — Summary'],
    ['Company', report.company.legalName],
    ['Company Code', report.company.code],
    ['GSTIN', report.company.gstin ?? ''],
    ['PAN', report.company.pan ?? ''],
    ['TAN', report.company.tan ?? ''],
    ['Period', report.periodLabel ?? `${report.fromDate} to ${report.toDate}`],
    ['From Date', report.fromDate],
    ['To Date', report.toDate],
    [],
    ['GST Summary (INR)', 'Documents', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total GST'],
    [
      'Output GST (Invoices - Credit Notes)',
      report.gstOutput.totals.documentCount,
      formatAmount(report.gstOutput.totals.taxablePaise),
      formatAmount(report.gstOutput.totals.cgstPaise),
      formatAmount(report.gstOutput.totals.sgstPaise),
      formatAmount(report.gstOutput.totals.igstPaise),
      formatAmount(report.gstOutput.totals.taxPaise),
    ],
    [
      'Input GST — Eligible ITC',
      report.gstInput.eligible.documentCount,
      formatAmount(report.gstInput.eligible.taxablePaise),
      formatAmount(report.gstInput.eligible.cgstPaise),
      formatAmount(report.gstInput.eligible.sgstPaise),
      formatAmount(report.gstInput.eligible.igstPaise),
      formatAmount(report.gstInput.eligible.taxPaise),
    ],
    [
      'Input GST — Ineligible ITC (Blocked)',
      report.gstInput.ineligible.documentCount,
      formatAmount(report.gstInput.ineligible.taxablePaise),
      formatAmount(report.gstInput.ineligible.cgstPaise),
      formatAmount(report.gstInput.ineligible.sgstPaise),
      formatAmount(report.gstInput.ineligible.igstPaise),
      formatAmount(report.gstInput.ineligible.taxPaise),
    ],
    [
      'Input GST — Total',
      report.gstInput.total.documentCount,
      formatAmount(report.gstInput.total.taxablePaise),
      formatAmount(report.gstInput.total.cgstPaise),
      formatAmount(report.gstInput.total.sgstPaise),
      formatAmount(report.gstInput.total.igstPaise),
      formatAmount(report.gstInput.total.taxPaise),
    ],
    [
      'Net GST Payable (Output - Eligible Input)',
      '',
      '',
      formatAmount(report.netGst.netCgstPaise),
      formatAmount(report.netGst.netSgstPaise),
      formatAmount(report.netGst.netIgstPaise),
      formatAmount(report.netGst.netTaxPayablePaise),
    ],
    [],
    [
      'TDS Summary (INR)',
      'Parties',
      'Bills',
      'Gross Subject to TDS',
      'GST',
      'Total Bill Amount',
      'Total TDS Deducted',
      'Net Payable',
    ],
    [
      'Total TDS Deducted',
      report.tds.totals.partyCount,
      report.tds.totals.billCount,
      formatAmount(report.tds.totals.totalGrossSubtotalPaise),
      formatAmount(report.tds.totals.totalTaxPaise),
      formatAmount(report.tds.totals.totalBillAmountPaise),
      formatAmount(report.tds.totals.totalTdsPaise),
      formatAmount(report.tds.totals.totalNetPayablePaise),
    ],
  ];
}

function buildGstOutputSheetRows(
  report: TaxReport,
  formatAmount: (paise: number) => SpreadsheetCell,
): SpreadsheetCell[][] {
  return [
    [
      'Date',
      'Doc #',
      'Type',
      'Parent Invoice',
      'Party',
      'GSTIN',
      'Place of Supply',
      'Supply Type',
      'Taxable Value (INR)',
      'CGST (INR)',
      'SGST (INR)',
      'IGST (INR)',
      'Total Tax (INR)',
      'Gross Total (INR)',
    ],
    ...report.gstOutput.rows.map((row) => [
      row.date,
      row.documentNumber,
      outputDocTypeLabel(row.documentType),
      row.parentDocumentNumber ?? '',
      row.partyName,
      row.gstin,
      placeOfSupplyLabel(row.placeOfSupply, row.placeOfSupplyName),
      supplyTypeLabel(row.interState),
      formatAmount(row.taxablePaise),
      formatAmount(row.cgstPaise),
      formatAmount(row.sgstPaise),
      formatAmount(row.igstPaise),
      formatAmount(row.taxPaise),
      formatAmount(row.totalPaise),
    ]),
    [
      'Total GST Output',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      formatAmount(report.gstOutput.totals.taxablePaise),
      formatAmount(report.gstOutput.totals.cgstPaise),
      formatAmount(report.gstOutput.totals.sgstPaise),
      formatAmount(report.gstOutput.totals.igstPaise),
      formatAmount(report.gstOutput.totals.taxPaise),
      formatAmount(report.gstOutput.totals.totalPaise),
    ],
  ];
}

function buildGstInputSheetRows(
  report: TaxReport,
  formatAmount: (paise: number) => SpreadsheetCell,
): SpreadsheetCell[][] {
  return [
    [
      'Date',
      'Doc #',
      'Type',
      'Parent Bill',
      'Party / Vendor',
      'GSTIN',
      'Place of Supply',
      'Supply Type',
      'ITC Eligibility',
      'Ineligible Reason',
      'Taxable Value (INR)',
      'CGST (INR)',
      'SGST (INR)',
      'IGST (INR)',
      'Total Tax (INR)',
      'Gross Total (INR)',
    ],
    ...report.gstInput.rows.map((row) => [
      row.date,
      row.documentNumber,
      inputDocTypeLabel(row.documentType),
      row.parentDocumentNumber ?? '',
      row.partyName,
      row.gstin,
      placeOfSupplyLabel(row.placeOfSupply, row.placeOfSupplyName),
      supplyTypeLabel(row.interState),
      row.inputTaxEligible ? 'Eligible' : 'Ineligible',
      row.inputTaxIneligibleReason,
      formatAmount(row.taxablePaise),
      formatAmount(row.cgstPaise),
      formatAmount(row.sgstPaise),
      formatAmount(row.igstPaise),
      formatAmount(row.taxPaise),
      formatAmount(row.totalPaise),
    ]),
    [
      'Eligible ITC Subtotal',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'Eligible',
      '',
      formatAmount(report.gstInput.eligible.taxablePaise),
      formatAmount(report.gstInput.eligible.cgstPaise),
      formatAmount(report.gstInput.eligible.sgstPaise),
      formatAmount(report.gstInput.eligible.igstPaise),
      formatAmount(report.gstInput.eligible.taxPaise),
      formatAmount(report.gstInput.eligible.totalPaise),
    ],
    [
      'Ineligible ITC Subtotal',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'Ineligible',
      '',
      formatAmount(report.gstInput.ineligible.taxablePaise),
      formatAmount(report.gstInput.ineligible.cgstPaise),
      formatAmount(report.gstInput.ineligible.sgstPaise),
      formatAmount(report.gstInput.ineligible.igstPaise),
      formatAmount(report.gstInput.ineligible.taxPaise),
      formatAmount(report.gstInput.ineligible.totalPaise),
    ],
    [
      'Total GST Input',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      formatAmount(report.gstInput.total.taxablePaise),
      formatAmount(report.gstInput.total.cgstPaise),
      formatAmount(report.gstInput.total.sgstPaise),
      formatAmount(report.gstInput.total.igstPaise),
      formatAmount(report.gstInput.total.taxPaise),
      formatAmount(report.gstInput.total.totalPaise),
    ],
  ];
}

function buildTdsSheetRows(
  report: TaxReport,
  formatAmount: (paise: number) => SpreadsheetCell,
): SpreadsheetCell[][] {
  return [
    ['TDS Section Summary'],
    [
      'Section',
      'Description',
      'Parties',
      'Bills',
      'Gross Amount (INR)',
      'Effective Rate',
      'Total TDS Deducted (INR)',
      'Net Payable (INR)',
    ],
    ...report.tds.sectionRows.map((row) => [
      row.section,
      row.sectionDescription,
      row.partyCount,
      row.billCount,
      formatAmount(row.totalGrossSubtotalPaise),
      formatTdsRate(row.effectiveRateBp),
      formatAmount(row.totalTdsPaise),
      formatAmount(row.totalNetPayablePaise),
    ]),
    [],
    ['Party-wise TDS Summary'],
    [
      'Party',
      'PAN',
      'Section(s)',
      'Bills',
      'Gross Amount (INR)',
      'Effective Rate',
      'Total TDS Deducted (INR)',
      'Net Payable (INR)',
    ],
    ...report.tds.partyRows.map((row) => [
      row.partyLabel,
      row.partyPan,
      row.sections.join(', '),
      row.billCount,
      formatAmount(row.totalGrossSubtotalPaise),
      formatTdsRate(row.effectiveRateBp),
      formatAmount(row.totalTdsPaise),
      formatAmount(row.totalNetPayablePaise),
    ]),
    [],
    ['TDS Deducted Bills'],
    [
      'Invoice Date',
      'Bill #',
      'Party',
      'PAN',
      'Section',
      'Rate',
      'Gross Amount (INR)',
      'GST (INR)',
      'Total Bill (INR)',
      'TDS Deducted (INR)',
      'Net Payable (INR)',
    ],
    ...report.tds.bills.map((row) => [
      row.invoiceDate,
      row.supplierInvoiceNumber,
      row.partyLabel,
      row.partyPan,
      row.tdsSection,
      formatTdsRate(row.tdsRateBp),
      formatAmount(row.subtotalPaise),
      formatAmount(row.taxPaise),
      formatAmount(row.totalPaise),
      formatAmount(row.tdsPaise),
      formatAmount(row.netPayablePaise),
    ]),
    [
      'Total TDS',
      '',
      '',
      '',
      '',
      '',
      formatAmount(report.tds.totals.totalGrossSubtotalPaise),
      formatAmount(report.tds.totals.totalTaxPaise),
      formatAmount(report.tds.totals.totalBillAmountPaise),
      formatAmount(report.tds.totals.totalTdsPaise),
      formatAmount(report.tds.totals.totalNetPayablePaise),
    ],
  ];
}

/**
 * Serializes a tax report into RFC-4180 CSV with UTF-8 BOM across Summary, GST Output,
 * GST Input, and TDS Summary sections.
 */
export function taxReportToCsv(report: TaxReport): string {
  const rows: SpreadsheetCell[][] = [
    ...buildSummarySheetRows(report, rupeesCsv),
    [],
    ['GST Output Register'],
    ...buildGstOutputSheetRows(report, rupeesCsv),
    [],
    ['GST Input Register'],
    ...buildGstInputSheetRows(report, rupeesCsv),
    [],
    ...buildTdsSheetRows(report, rupeesCsv),
  ];
  return serializeCsv(rows, { bom: true });
}

/**
 * Serializes a tax report into a multi-sheet OOXML `.xlsx` workbook (`Summary`, `GST Output`,
 * `GST Input`, and `TDS Summary`) via the zero-dependency `buildXlsx` builder.
 */
export function taxReportToXlsx(report: TaxReport): Uint8Array {
  return buildXlsx([
    { name: 'Summary', rows: buildSummarySheetRows(report, rupeesNum) },
    { name: 'GST Output', rows: buildGstOutputSheetRows(report, rupeesNum) },
    { name: 'GST Input', rows: buildGstInputSheetRows(report, rupeesNum) },
    { name: 'TDS Summary', rows: buildTdsSheetRows(report, rupeesNum) },
  ]);
}

export function taxReportExportFilename(
  report: Pick<TaxReport, 'fromDate' | 'toDate'> & {
    company: Pick<TaxReportCompanyInfo, 'code'>;
  },
  format: 'csv' | 'xlsx',
): string {
  const safeCode = report.company.code.replace(/[^A-Za-z0-9_-]+/g, '_') || 'company';
  return `tax-report-${safeCode}-${report.fromDate}-to-${report.toDate}.${format}`;
}
