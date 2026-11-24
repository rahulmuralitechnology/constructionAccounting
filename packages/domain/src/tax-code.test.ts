import { describe, expect, it } from 'vitest';
import {
  formatTaxRateBp,
  lineTaxFromBp,
  normalizeCreateTaxCodeInput,
  parseTaxRatePercent,
  resolveDefaultTaxCodeId,
  resolveEffectiveTaxRate,
  sortTaxCodeRates,
  validateAddTaxCodeRate,
  validateCreateTaxCode,
  validateUpdateTaxCode,
} from './tax-code';

describe('resolveEffectiveTaxRate', () => {
  const rates = [
    { effectiveFrom: '2026-10-01', rateBp: 1800 },
    { effectiveFrom: '2026-04-01', rateBp: 1200 },
    { effectiveFrom: '2027-01-01', rateBp: 2800 },
  ];

  it('returns null when documentDate is earlier than every effective rate or invalid', () => {
    expect(resolveEffectiveTaxRate(rates, '2026-03-31')).toBeNull();
    expect(resolveEffectiveTaxRate(rates, '2025-12-31')).toBeNull();
    expect(resolveEffectiveTaxRate([], '2026-10-15')).toBeNull();
    expect(resolveEffectiveTaxRate(rates, 'bad-date')).toBeNull();
  });

  it('resolves exact boundary dates and intermediate dates cleanly regardless of input order', () => {
    expect(resolveEffectiveTaxRate(rates, '2026-04-01')?.rateBp).toBe(1200);
    expect(resolveEffectiveTaxRate(rates, '2026-09-30')?.rateBp).toBe(1200);
    expect(resolveEffectiveTaxRate(rates, '2026-10-01')?.rateBp).toBe(1800);
    expect(resolveEffectiveTaxRate(rates, '2026-12-31')?.rateBp).toBe(1800);
    expect(resolveEffectiveTaxRate(rates, '2027-01-01')?.rateBp).toBe(2800);
    expect(resolveEffectiveTaxRate(rates, '2028-06-15')?.rateBp).toBe(2800);
  });

  it('sorts rate history chronologically ascending', () => {
    expect(sortTaxCodeRates(rates).map((r) => r.effectiveFrom)).toEqual([
      '2026-04-01',
      '2026-10-01',
      '2027-01-01',
    ]);
  });
});

describe('resolveDefaultTaxCodeId', () => {
  it('applies item/category -> ledger -> party precedence', () => {
    expect(
      resolveDefaultTaxCodeId({
        itemTaxCodeId: 'item-tc',
        ledgerTaxCodeId: 'ledger-tc',
        partyTaxCodeId: 'party-tc',
      }),
    ).toBe('item-tc');

    expect(
      resolveDefaultTaxCodeId({
        itemTaxCodeId: null,
        ledgerTaxCodeId: 'ledger-tc',
        partyTaxCodeId: 'party-tc',
      }),
    ).toBe('ledger-tc');

    expect(
      resolveDefaultTaxCodeId({
        itemTaxCodeId: '',
        ledgerTaxCodeId: '  ',
        partyTaxCodeId: 'party-tc',
      }),
    ).toBe('party-tc');

    expect(
      resolveDefaultTaxCodeId({
        itemTaxCodeId: null,
        ledgerTaxCodeId: null,
        partyTaxCodeId: null,
      }),
    ).toBeNull();
  });
});

describe('lineTaxFromBp and rate formatting/parsing', () => {
  it('computes exact integer paise tax from basis points', () => {
    expect(lineTaxFromBp(100_000, 1800)).toBe(18_000);
    expect(lineTaxFromBp(100_000, 1250)).toBe(12_500);
    expect(lineTaxFromBp(100_000, 500)).toBe(5_000);
    expect(lineTaxFromBp(100_000, 2800)).toBe(28_000);
    expect(lineTaxFromBp(100_000, 0)).toBe(0);
    expect(lineTaxFromBp(10_050, 1250)).toBe(1_256);
  });

  it('formats and parses percent rates to and from basis points', () => {
    expect(formatTaxRateBp(1800)).toBe('18%');
    expect(formatTaxRateBp(1250)).toBe('12.5%');
    expect(formatTaxRateBp(0)).toBe('0%');
    expect(parseTaxRatePercent('18')).toBe(1800);
    expect(parseTaxRatePercent('12.5')).toBe(1250);
    expect(parseTaxRatePercent('100')).toBe(10_000);
    expect(parseTaxRatePercent('0')).toBe(0);
    expect(parseTaxRatePercent('100.5')).toBeNaN();
    expect(parseTaxRatePercent('-5')).toBeNaN();
    expect(parseTaxRatePercent('12.345')).toBeNaN();
    expect(parseTaxRatePercent('')).toBeNaN();
  });
});

describe('tax code validation', () => {
  it('normalizes and validates new tax codes and rejects case-insensitive duplicate codes', () => {
    const normalized = normalizeCreateTaxCodeInput({
      code: ' gst-mat ',
      name: '  Materials GST ',
      taxType: 'gst',
      description: ' Construction materials ',
      effectiveFrom: '2026-04-01',
      rateBp: 1200,
    });
    expect(normalized).toEqual({
      code: 'GST-MAT',
      name: 'Materials GST',
      taxType: 'gst',
      description: 'Construction materials',
      effectiveFrom: '2026-04-01',
      rateBp: 1200,
    });
    expect(validateCreateTaxCode(normalized, ['GST-18'])).toEqual({});
    expect(validateCreateTaxCode(normalized, ['gst-mat'])).toEqual({
      code: 'A tax code with this code already exists.',
    });
    expect(
      validateCreateTaxCode({
        code: '',
        name: '',
        taxType: 'invalid' as 'gst',
        effectiveFrom: 'bad',
        rateBp: 10_001,
      }),
    ).toEqual({
      code: 'Enter a tax code.',
      name: 'Enter the tax code name.',
      taxType: 'Choose a valid tax type.',
      effectiveFrom: 'Enter the effective date.',
      rateBp: 'Enter a tax rate between 0% and 100%.',
    });
  });

  it('validates updates and rejects duplicate effectiveFrom dates when adding rates', () => {
    expect(validateUpdateTaxCode({ name: '  ', description: 'ok' })).toEqual({
      name: 'Enter the tax code name.',
    });
    expect(
      validateAddTaxCodeRate({ effectiveFrom: '2026-10-01', rateBp: 1800 }, ['2026-04-01']),
    ).toEqual({});
    expect(
      validateAddTaxCodeRate({ effectiveFrom: '2026-10-01', rateBp: 1800 }, [
        '2026-04-01',
        '2026-10-01',
      ]),
    ).toEqual({
      effectiveFrom: 'A rate already exists for this effective date.',
    });
    expect(validateAddTaxCodeRate({ effectiveFrom: 'bad', rateBp: -1 }, [])).toEqual({
      effectiveFrom: 'Enter the effective date.',
      rateBp: 'Enter a tax rate between 0% and 100%.',
    });
  });
});
