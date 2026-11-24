import type { IsoDate } from './financial-year';

export const TAX_TYPES = [
  { value: 'gst', label: 'GST' },
  { value: 'other', label: 'Other' },
] as const;

export type TaxType = (typeof TAX_TYPES)[number]['value'];

export const isTaxType = (value: unknown): value is TaxType =>
  typeof value === 'string' && TAX_TYPES.some((option) => option.value === value);

export const taxTypeLabel = (type: TaxType): string =>
  TAX_TYPES.find((option) => option.value === type)?.label ?? type;

/** Basis-point scale: 100 bp = 1%, 10,000 bp = 100%. */
export const TAX_RATE_BP_SCALE = 100;
export const MAX_TAX_RATE_BP = 10_000;

export interface TaxCodeRate {
  id: string;
  taxCodeId: string;
  effectiveFrom: IsoDate;
  /** Rate in basis points (1800 = 18%, 1250 = 12.5%). */
  rateBp: number;
  createdAt: string;
}

export interface TaxCode {
  id: string;
  companyId: string;
  code: string;
  name: string;
  taxType: TaxType;
  description: string;
  active: boolean;
  rates: TaxCodeRate[];
  /** Effective rate in bp as of the query date (`asOf` or today), or null if none effective yet. */
  currentRateBp: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaxCodeInput {
  code: string;
  name: string;
  taxType: TaxType;
  description?: string;
  effectiveFrom: IsoDate;
  rateBp: number;
}

export interface UpdateTaxCodeInput {
  name?: string;
  taxType?: TaxType;
  description?: string;
  active?: boolean;
}

export interface AddTaxCodeRateInput {
  effectiveFrom: IsoDate;
  rateBp: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isIsoDate = (value: string): boolean =>
  ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

export const taxCodeLabel = (tc: Pick<TaxCode, 'code' | 'name'>): string =>
  `${tc.code} · ${tc.name}`;

export function formatTaxRateBp(rateBp: number): string {
  return `${rateBp / TAX_RATE_BP_SCALE}%`;
}

/** Parses "18" or "12.5" percent into basis points (`0..10000`); invalid is NaN. */
export function parseTaxRatePercent(text: string): number {
  const cleaned = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  const bp = Math.round(Number(cleaned) * TAX_RATE_BP_SCALE);
  return bp >= 0 && bp <= MAX_TAX_RATE_BP ? bp : Number.NaN;
}

export function taxRatePercentFromBp(rateBp: number): number {
  return Math.round(rateBp / TAX_RATE_BP_SCALE);
}

export function lineTaxFromBp(amountPaise: number, rateBp: number): number {
  return Math.round((amountPaise * rateBp) / 10_000);
}

export function sortTaxCodeRates<T extends Pick<TaxCodeRate, 'effectiveFrom'>>(
  rates: readonly T[],
): T[] {
  return [...rates].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/**
 * Resolves the effective tax rate for a document date: returns the rate entry with the latest
 * `effectiveFrom <= documentDate`, or `null` when `documentDate` precedes every configured rate.
 */
export function resolveEffectiveTaxRate<
  T extends Pick<TaxCodeRate, 'effectiveFrom' | 'rateBp'>,
>(rates: readonly T[], documentDate: IsoDate): T | null {
  if (!isIsoDate(documentDate) || rates.length === 0) return null;
  let match: T | null = null;
  for (const rate of rates) {
    if (!isIsoDate(rate.effectiveFrom)) continue;
    if (rate.effectiveFrom <= documentDate) {
      if (!match || rate.effectiveFrom > match.effectiveFrom) {
        match = rate;
      }
    }
  }
  return match;
}

const nonEmptyId = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

/**
 * Resolves the default tax code ID with precedence: item/category -> ledger -> party.
 */
export function resolveDefaultTaxCodeId(sources: {
  itemTaxCodeId?: string | null;
  ledgerTaxCodeId?: string | null;
  partyTaxCodeId?: string | null;
}): string | null {
  return (
    nonEmptyId(sources.itemTaxCodeId) ??
    nonEmptyId(sources.ledgerTaxCodeId) ??
    nonEmptyId(sources.partyTaxCodeId) ??
    null
  );
}

export function normalizeCreateTaxCodeInput(input: CreateTaxCodeInput): CreateTaxCodeInput {
  return {
    code: String(input.code ?? '')
      .trim()
      .toUpperCase(),
    name: String(input.name ?? '').trim(),
    taxType: input.taxType,
    description: String(input.description ?? '').trim(),
    effectiveFrom: String(input.effectiveFrom ?? '').trim(),
    rateBp: input.rateBp,
  };
}

export function validateCreateTaxCode(
  input: CreateTaxCodeInput,
  existingCodes: readonly string[] = [],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const code = input.code.trim().toUpperCase();
  if (!code) errors.code = 'Enter a tax code.';
  else if (!/^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(code)) {
    errors.code = 'Use up to 30 letters, digits, hyphens or underscores.';
  } else if (existingCodes.some((existing) => existing.trim().toUpperCase() === code)) {
    errors.code = 'A tax code with this code already exists.';
  }

  const name = input.name.trim();
  if (!name) errors.name = 'Enter the tax code name.';
  else if (name.length > 120) errors.name = 'Use at most 120 characters.';

  if (!isTaxType(input.taxType)) errors.taxType = 'Choose a valid tax type.';

  const description = (input.description ?? '').trim();
  if (description.length > 500) errors.description = 'Use at most 500 characters.';

  if (!isIsoDate(input.effectiveFrom)) errors.effectiveFrom = 'Enter the effective date.';
  if (
    !Number.isSafeInteger(input.rateBp) ||
    input.rateBp < 0 ||
    input.rateBp > MAX_TAX_RATE_BP
  ) {
    errors.rateBp = 'Enter a tax rate between 0% and 100%.';
  }
  return errors;
}

export function validateUpdateTaxCode(input: UpdateTaxCodeInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) errors.name = 'Enter the tax code name.';
    else if (name.length > 120) errors.name = 'Use at most 120 characters.';
  }
  if (input.taxType !== undefined && !isTaxType(input.taxType)) {
    errors.taxType = 'Choose a valid tax type.';
  }
  if (input.description !== undefined && input.description.trim().length > 500) {
    errors.description = 'Use at most 500 characters.';
  }
  return errors;
}

export function validateAddTaxCodeRate(
  input: AddTaxCodeRateInput,
  existingEffectiveDates: readonly IsoDate[] = [],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isIsoDate(input.effectiveFrom)) {
    errors.effectiveFrom = 'Enter the effective date.';
  } else if (existingEffectiveDates.includes(input.effectiveFrom)) {
    errors.effectiveFrom = 'A rate already exists for this effective date.';
  }
  if (
    !Number.isSafeInteger(input.rateBp) ||
    input.rateBp < 0 ||
    input.rateBp > MAX_TAX_RATE_BP
  ) {
    errors.rateBp = 'Enter a tax rate between 0% and 100%.';
  }
  return errors;
}

export const TAX_CODE_AUDIT_FIELDS = {
  code: 'Tax code',
  name: 'Name',
  taxType: 'Tax type',
  description: 'Description',
  status: 'Status',
} as const;

export function taxCodeAuditView(
  taxCode: Pick<TaxCode, 'code' | 'name' | 'taxType' | 'description' | 'active'>,
) {
  return {
    code: taxCode.code,
    name: taxCode.name,
    taxType: taxTypeLabel(taxCode.taxType),
    description: taxCode.description || null,
    status: taxCode.active ? 'Active' : 'Inactive',
  };
}
