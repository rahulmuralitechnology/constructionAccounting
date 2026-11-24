import {
  formatIsoDate,
  formatTaxRateBp,
  resolveEffectiveTaxRate,
  taxRatePercentFromBp,
  type IsoDate,
  type TaxCode,
} from '@ledgerworks/domain';

export interface ResolvedFormTax {
  taxCode: TaxCode | null;
  taxCodeId: string | null;
  taxRateBp: number | null;
  taxRate: number;
  effectiveFrom: IsoDate | null;
  missingForDate: boolean;
  helperText: string | undefined;
}

/**
 * Resolves the effective rate for a form line or document from its selected `taxCodeId` and
 * document date, falling back cleanly when manual rates are used.
 */
export function resolveFormTax(
  taxCodes: readonly TaxCode[],
  taxCodeId: string | null | undefined,
  documentDate: string,
  fallbackTaxRate: number,
): ResolvedFormTax {
  if (!taxCodeId) {
    return {
      taxCode: null,
      taxCodeId: null,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      effectiveFrom: null,
      missingForDate: false,
      helperText: undefined,
    };
  }
  const tc = taxCodes.find((candidate) => candidate.id === taxCodeId) ?? null;
  if (!tc) {
    return {
      taxCode: null,
      taxCodeId,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      effectiveFrom: null,
      missingForDate: false,
      helperText: undefined,
    };
  }
  const isoValid = /^\d{4}-\d{2}-\d{2}$/.test(documentDate);
  const effective = isoValid ? resolveEffectiveTaxRate(tc.rates, documentDate as IsoDate) : null;
  if (!effective) {
    return {
      taxCode: tc,
      taxCodeId: tc.id,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      effectiveFrom: null,
      missingForDate: isoValid,
      helperText: isoValid
        ? `No rate effective on ${formatIsoDate(documentDate as IsoDate)}.`
        : undefined,
    };
  }
  return {
    taxCode: tc,
    taxCodeId: tc.id,
    taxRateBp: effective.rateBp,
    taxRate: taxRatePercentFromBp(effective.rateBp),
    effectiveFrom: effective.effectiveFrom,
    missingForDate: false,
    helperText: `Effective from ${formatIsoDate(effective.effectiveFrom)}`,
  };
}

/** Formats a line or expense tax rate using basis points when present (e.g. `12.5%`). */
export function formatDocumentTaxLabel(rate: number, rateBp?: number | null): string {
  return rateBp !== undefined && rateBp !== null ? formatTaxRateBp(rateBp) : `${rate}%`;
}
