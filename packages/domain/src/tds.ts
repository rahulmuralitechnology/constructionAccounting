import {
  billNetPayable,
  formatTdsRate,
  MAX_TDS_RATE_BP,
  TDS_SECTIONS,
  tdsAmount,
} from './bill';
import type { IsoDate } from './financial-year';
import { formatPaise } from './money';
import { partyLabel } from './party';

export const TDS_SECTION_CODE_PATTERN = /^[0-9A-Z][0-9A-Z-]{1,19}$/;

export interface TdsSectionConfig {
  id: string;
  companyId: string;
  section: string;
  description: string;
  /** Default TDS rate in basis points (200 = 2%, 10 = 0.1%). */
  rateBp: number;
  /** Single-bill subtotal threshold in paise (`> 0`); `0` disables single-bill check when annual > 0. */
  singleBillThresholdPaise: number;
  /** Financial-year cumulative gross threshold in paise (`> 0`); `0` disables annual check. */
  annualThresholdPaise: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TdsSectionConfigInput {
  section: string;
  description: string;
  rateBp: number;
  singleBillThresholdPaise: number;
  annualThresholdPaise: number;
  active?: boolean;
}

/** Statutory Indian Income Tax Act reference TDS sections matching `TDS_SECTIONS` in `bill.ts`. */
export const DEFAULT_TDS_SECTION_SEED: readonly TdsSectionConfigInput[] = [
  {
    section: '194C',
    description: 'Contractors and subcontractors',
    rateBp: 200,
    singleBillThresholdPaise: 3_000_000, // ₹30,000
    annualThresholdPaise: 10_000_000, // ₹1,00,000
    active: true,
  },
  {
    section: '194J',
    description: 'Professional or technical fees',
    rateBp: 1000,
    singleBillThresholdPaise: 0,
    annualThresholdPaise: 3_000_000, // ₹30,000
    active: true,
  },
  {
    section: '194I',
    description: 'Rent',
    rateBp: 1000,
    singleBillThresholdPaise: 0,
    annualThresholdPaise: 24_000_000, // ₹2,40,000
    active: true,
  },
  {
    section: '194H',
    description: 'Commission or brokerage',
    rateBp: 200,
    singleBillThresholdPaise: 0,
    annualThresholdPaise: 1_500_000, // ₹15,000
    active: true,
  },
  {
    section: '194Q',
    description: 'Purchase of goods',
    rateBp: 10,
    singleBillThresholdPaise: 0,
    annualThresholdPaise: 500_000_000, // ₹50,00,000
    active: true,
  },
];

export const normalizeTdsSectionCode = (value: string): string => value.trim().toUpperCase();

export function normalizeTdsSectionConfigInput(
  input: TdsSectionConfigInput,
): TdsSectionConfigInput {
  return {
    section: normalizeTdsSectionCode(input.section),
    description: input.description.trim(),
    rateBp: input.rateBp,
    singleBillThresholdPaise: input.singleBillThresholdPaise,
    annualThresholdPaise: input.annualThresholdPaise,
    ...(input.active !== undefined ? { active: input.active } : {}),
  };
}

export function validateTdsSectionConfig(
  input: TdsSectionConfigInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.section) {
    errors.section = 'Enter the TDS section code (e.g. 194C).';
  } else if (!TDS_SECTION_CODE_PATTERN.test(input.section)) {
    errors.section = 'Use 2–20 uppercase letters, digits or hyphens (e.g. 194C, 194IA).';
  }
  if (!input.description) {
    errors.description = 'Enter a description for this TDS section.';
  } else if (input.description.length > 200) {
    errors.description = 'Use at most 200 characters.';
  }
  if (
    !Number.isSafeInteger(input.rateBp) ||
    input.rateBp < 0 ||
    input.rateBp > MAX_TDS_RATE_BP
  ) {
    errors.rateBp = 'Enter a TDS rate from 0% to 30%.';
  }
  if (!Number.isSafeInteger(input.singleBillThresholdPaise) || input.singleBillThresholdPaise < 0) {
    errors.singleBillThresholdPaise = 'Enter an amount of zero or more.';
  }
  if (!Number.isSafeInteger(input.annualThresholdPaise) || input.annualThresholdPaise < 0) {
    errors.annualThresholdPaise = 'Enter an amount of zero or more.';
  }
  return errors;
}

export function tdsSectionConfigLabel(
  config: Pick<TdsSectionConfig, 'section' | 'description'>,
): string {
  return config.description ? `${config.section} · ${config.description}` : config.section;
}

export const TDS_SECTION_AUDIT_FIELDS = {
  section: 'Section',
  description: 'Description',
  rate: 'Default rate',
  singleBillThreshold: 'Single-bill threshold',
  annualThreshold: 'Annual FY threshold',
  status: 'Status',
} as const;

export function tdsSectionAuditView(
  config: Pick<
    TdsSectionConfig,
    'section' | 'description' | 'rateBp' | 'singleBillThresholdPaise' | 'annualThresholdPaise' | 'active'
  >,
) {
  return {
    section: config.section,
    description: config.description,
    rate: formatTdsRate(config.rateBp),
    singleBillThreshold: formatPaise(config.singleBillThresholdPaise),
    annualThreshold: formatPaise(config.annualThresholdPaise),
    status: config.active ? 'Active' : 'Inactive',
  };
}

export type TdsThresholdReason = 'none' | 'single_bill' | 'annual_aggregate' | 'both';

export interface TdsThresholdEvaluation {
  configured: boolean;
  section: string;
  active: boolean;
  triggered: boolean;
  reason: TdsThresholdReason;
  singleThresholdPaise: number;
  annualThresholdPaise: number;
  priorFyGrossPaise: number;
  currentSubtotalPaise: number;
  cumulativeGrossPaise: number;
  suggestedRateBp: number;
  suggestedTdsPaise: number;
}

/**
 * Evaluates statutory threshold crossing for a bill in a financial year:
 * - Single-bill threshold triggers when `singleBillThresholdPaise > 0` and
 *   `currentBillSubtotalPaise > singleBillThresholdPaise`.
 * - Annual aggregate threshold triggers when `annualThresholdPaise > 0` and
 *   `(priorFyGrossPaise + currentBillSubtotalPaise) > annualThresholdPaise`.
 * - When both thresholds are configured as `0`, any positive bill subtotal triggers TDS.
 */
export function evaluateTdsThreshold({
  config,
  partyFyCumulativeGrossPaise,
  currentBillSubtotalPaise,
}: {
  config: Pick<
    TdsSectionConfig,
    'section' | 'rateBp' | 'singleBillThresholdPaise' | 'annualThresholdPaise' | 'active'
  > | null;
  partyFyCumulativeGrossPaise: number;
  currentBillSubtotalPaise: number;
}): TdsThresholdEvaluation {
  const priorFyGrossPaise = Math.max(0, Math.round(partyFyCumulativeGrossPaise));
  const currentSubtotalPaise = Math.max(0, Math.round(currentBillSubtotalPaise));
  const cumulativeGrossPaise = priorFyGrossPaise + currentSubtotalPaise;

  if (!config) {
    return {
      configured: false,
      section: '',
      active: false,
      triggered: false,
      reason: 'none',
      singleThresholdPaise: 0,
      annualThresholdPaise: 0,
      priorFyGrossPaise,
      currentSubtotalPaise,
      cumulativeGrossPaise,
      suggestedRateBp: 0,
      suggestedTdsPaise: 0,
    };
  }

  if (!config.active || currentSubtotalPaise <= 0) {
    return {
      configured: true,
      section: config.section,
      active: config.active,
      triggered: false,
      reason: 'none',
      singleThresholdPaise: config.singleBillThresholdPaise,
      annualThresholdPaise: config.annualThresholdPaise,
      priorFyGrossPaise,
      currentSubtotalPaise,
      cumulativeGrossPaise,
      suggestedRateBp: config.rateBp,
      suggestedTdsPaise: 0,
    };
  }

  const noThresholdConfigured =
    config.singleBillThresholdPaise === 0 && config.annualThresholdPaise === 0;
  const exceedsSingle = noThresholdConfigured
    ? currentSubtotalPaise > 0
    : config.singleBillThresholdPaise > 0 &&
      currentSubtotalPaise > config.singleBillThresholdPaise;
  const exceedsAnnual =
    config.annualThresholdPaise > 0 && cumulativeGrossPaise > config.annualThresholdPaise;

  const reason: TdsThresholdReason =
    exceedsSingle && exceedsAnnual
      ? 'both'
      : exceedsSingle
        ? 'single_bill'
        : exceedsAnnual
          ? 'annual_aggregate'
          : 'none';
  const triggered = reason !== 'none';

  return {
    configured: true,
    section: config.section,
    active: config.active,
    triggered,
    reason,
    singleThresholdPaise: config.singleBillThresholdPaise,
    annualThresholdPaise: config.annualThresholdPaise,
    priorFyGrossPaise,
    currentSubtotalPaise,
    cumulativeGrossPaise,
    suggestedRateBp: config.rateBp,
    suggestedTdsPaise: triggered ? tdsAmount(currentSubtotalPaise, config.rateBp) : 0,
  };
}

export interface TdsSummaryBillInput {
  id: string;
  partyId: string;
  partyCode: string;
  partyName: string;
  partyPan: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  tdsSection: string | null;
  tdsRateBp: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  tdsPaise: number;
  deductionsPaise?: number;
}

export interface TdsSummaryFilters {
  from?: IsoDate | null;
  to?: IsoDate | null;
  partyId?: string | null;
  section?: string | null;
}

export interface PartyTdsSectionRow {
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
  effectiveRateBp: number;
}

export interface PartyTdsSummaryRow {
  partyId: string;
  partyLabel: string;
  partyPan: string;
  sections: string[];
  billCount: number;
  totalGrossSubtotalPaise: number;
  totalTaxPaise: number;
  totalBillAmountPaise: number;
  totalTdsPaise: number;
  totalNetPayablePaise: number;
  effectiveRateBp: number;
}

export interface TdsBillRegisterRow {
  id: string;
  billId: string;
  partyId: string;
  partyLabel: string;
  partyPan: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  tdsSection: string;
  tdsRateBp: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  tdsPaise: number;
  netPayablePaise: number;
}

export interface PartyTdsSummaryReport {
  partyRows: PartyTdsSummaryRow[];
  partySectionRows: PartyTdsSectionRow[];
  bills: TdsBillRegisterRow[];
  totals: {
    partyCount: number;
    billCount: number;
    totalGrossSubtotalPaise: number;
    totalTaxPaise: number;
    totalBillAmountPaise: number;
    totalTdsPaise: number;
    totalNetPayablePaise: number;
  };
}

const effectiveRate = (tdsPaise: number, grossSubtotalPaise: number) =>
  grossSubtotalPaise > 0 ? Math.round((tdsPaise * 10_000) / grossSubtotalPaise) : 0;

/**
 * Aggregates posted TDS-deducted bills by party and by `(party, section)`, keeping exact totals
 * matching the underlying bills.
 */
export function buildPartyTdsSummary({
  bills,
  configs = [],
  filters,
}: {
  bills: readonly TdsSummaryBillInput[];
  configs?: readonly Pick<TdsSectionConfig, 'section' | 'description'>[];
  filters?: TdsSummaryFilters;
}): PartyTdsSummaryReport {
  const descriptionBySection = new Map<string, string>();
  for (const builtIn of TDS_SECTIONS) {
    const [, desc] = builtIn.label.split(' · ');
    descriptionBySection.set(builtIn.value, desc ?? builtIn.label);
  }
  for (const config of configs) {
    descriptionBySection.set(normalizeTdsSectionCode(config.section), config.description);
  }

  const sectionFilter = filters?.section ? normalizeTdsSectionCode(filters.section) : null;
  const filtered = bills.filter((bill) => {
    if (bill.tdsPaise <= 0 && !bill.tdsSection) return false;
    if (filters?.from && bill.invoiceDate < filters.from) return false;
    if (filters?.to && bill.invoiceDate > filters.to) return false;
    if (filters?.partyId && bill.partyId !== filters.partyId) return false;
    if (sectionFilter && normalizeTdsSectionCode(bill.tdsSection ?? '') !== sectionFilter) {
      return false;
    }
    return true;
  });

  const billRows: TdsBillRegisterRow[] = [];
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

  for (const bill of filtered) {
    const pLabel = partyLabel({ code: bill.partyCode, name: bill.partyName });
    const section = bill.tdsSection ? normalizeTdsSectionCode(bill.tdsSection) : 'UNSPECIFIED';
    const netPayablePaise = billNetPayable({
      totalPaise: bill.totalPaise,
      tdsPaise: bill.tdsPaise,
      deductionsPaise: bill.deductionsPaise ?? 0,
    });

    billRows.push({
      id: bill.id,
      billId: bill.id,
      partyId: bill.partyId,
      partyLabel: pLabel,
      partyPan: bill.partyPan,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      tdsSection: section,
      tdsRateBp: bill.tdsRateBp,
      subtotalPaise: bill.subtotalPaise,
      taxPaise: bill.taxPaise,
      totalPaise: bill.totalPaise,
      tdsPaise: bill.tdsPaise,
      netPayablePaise,
    });

    totalGrossSubtotalPaise += bill.subtotalPaise;
    totalTaxPaise += bill.taxPaise;
    totalBillAmountPaise += bill.totalPaise;
    totalTdsPaise += bill.tdsPaise;
    totalNetPayablePaise += netPayablePaise;

    const existingParty = byParty.get(bill.partyId);
    if (existingParty) {
      existingParty.sections.add(section);
      existingParty.billCount += 1;
      existingParty.totalGrossSubtotalPaise += bill.subtotalPaise;
      existingParty.totalTaxPaise += bill.taxPaise;
      existingParty.totalBillAmountPaise += bill.totalPaise;
      existingParty.totalTdsPaise += bill.tdsPaise;
      existingParty.totalNetPayablePaise += netPayablePaise;
    } else {
      byParty.set(bill.partyId, {
        partyId: bill.partyId,
        partyLabel: pLabel,
        partyPan: bill.partyPan,
        sections: new Set([section]),
        billCount: 1,
        totalGrossSubtotalPaise: bill.subtotalPaise,
        totalTaxPaise: bill.taxPaise,
        totalBillAmountPaise: bill.totalPaise,
        totalTdsPaise: bill.tdsPaise,
        totalNetPayablePaise: netPayablePaise,
      });
    }

    const psKey = `${bill.partyId}::${section}`;
    const existingSection = byPartySection.get(psKey);
    if (existingSection) {
      existingSection.billCount += 1;
      existingSection.totalGrossSubtotalPaise += bill.subtotalPaise;
      existingSection.totalTaxPaise += bill.taxPaise;
      existingSection.totalBillAmountPaise += bill.totalPaise;
      existingSection.totalTdsPaise += bill.tdsPaise;
      existingSection.totalNetPayablePaise += netPayablePaise;
    } else {
      byPartySection.set(psKey, {
        key: psKey,
        partyId: bill.partyId,
        partyLabel: pLabel,
        partyPan: bill.partyPan,
        section,
        sectionDescription: descriptionBySection.get(section) ?? '',
        billCount: 1,
        totalGrossSubtotalPaise: bill.subtotalPaise,
        totalTaxPaise: bill.taxPaise,
        totalBillAmountPaise: bill.totalPaise,
        totalTdsPaise: bill.tdsPaise,
        totalNetPayablePaise: netPayablePaise,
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
      effectiveRateBp: effectiveRate(row.totalTdsPaise, row.totalGrossSubtotalPaise),
    }))
    .sort((a, b) => a.partyLabel.localeCompare(b.partyLabel));

  const partySectionRows: PartyTdsSectionRow[] = [...byPartySection.values()]
    .map((row) => ({
      ...row,
      effectiveRateBp: effectiveRate(row.totalTdsPaise, row.totalGrossSubtotalPaise),
    }))
    .sort(
      (a, b) =>
        a.partyLabel.localeCompare(b.partyLabel) || a.section.localeCompare(b.section),
    );

  billRows.sort(
    (a, b) =>
      b.invoiceDate.localeCompare(a.invoiceDate) ||
      a.supplierInvoiceNumber.localeCompare(b.supplierInvoiceNumber),
  );

  return {
    partyRows,
    partySectionRows,
    bills: billRows,
    totals: {
      partyCount: partyRows.length,
      billCount: billRows.length,
      totalGrossSubtotalPaise,
      totalTaxPaise,
      totalBillAmountPaise,
      totalTdsPaise,
      totalNetPayablePaise,
    },
  };
}
