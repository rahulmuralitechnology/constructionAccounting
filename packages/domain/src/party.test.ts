import { describe, expect, it } from 'vitest';
import {
  defaultOpeningBalanceType,
  EMPTY_PARTY,
  formatPartyField,
  isCompanyScopedPartyType,
  isSharedPartyType,
  normalizePartyInput,
  PARTY_TYPES,
  signedPartyOpeningBalancePaise,
  validateParty,
  validatePartyOpeningBalance,
} from './party';
import { MAX_LINE_PAISE } from './voucher';

const valid = { ...EMPTY_PARTY, code: 'SUP-001', name: 'Shree Cement' };

describe('validateParty', () => {
  it('[FR-003] [evidence:unit_test] accepts a minimal party without a code', () => {
    expect(validateParty({ ...EMPTY_PARTY, name: 'Shree Cement' })).toEqual({});
    expect(validateParty(valid)).toEqual({});
  });

  it('requires a name and validates optional code format', () => {
    expect(validateParty(EMPTY_PARTY)).toEqual({
      name: 'Enter the party name.',
    });
    expect(
      validateParty({ ...EMPTY_PARTY, code: 'BAD CODE!', name: 'Shree Cement' }),
    ).toMatchObject({
      code: 'Use up to 20 letters, digits or hyphens.',
    });
  });

  it('checks the GSTIN against the PAN and state', () => {
    const gstin = '27AAPFU0939F1ZV';
    expect(validateParty({ ...valid, gstin: '27AAPFU0939F1ZW' }).gstin).toMatch(/not valid/);
    expect(validateParty({ ...valid, gstin, stateCode: '29' }).gstin).toMatch(/different state/);
    expect(validateParty({ ...valid, gstin, pan: 'AAACL9999F' }).gstin).toMatch(/PAN/);
  });

  it('limits payment terms and credit limit', () => {
    expect(validateParty({ ...valid, paymentTermsDays: 400 }).paymentTermsDays).toBeDefined();
    expect(validateParty({ ...valid, paymentTermsDays: 30 })).toEqual({});
    expect(validateParty({ ...valid, creditLimitPaise: -1 }).creditLimitPaise).toBeDefined();
  });
});

describe('normalizePartyInput', () => {
  it('trims and upper-cases identifiers', () => {
    expect(
      normalizePartyInput({ ...valid, code: ' sup-1 ', pan: 'aaacl1234f', email: 'A@B.IN ' }),
    ).toMatchObject({ code: 'SUP-1', pan: 'AAACL1234F', email: 'a@b.in' });
  });
});

describe('formatPartyField', () => {
  it('describes payment terms', () => {
    expect(formatPartyField('paymentTermsDays', 0)).toBe('Due immediately');
    expect(formatPartyField('paymentTermsDays', 30)).toBe('30 days');
    expect(formatPartyField('type', 'labour_contractor')).toBe('Labour contractor');
  });
});

describe('party visibility scope helpers', () => {
  it('marks only customer (Client) as company-scoped and all other types as shared', () => {
    for (const option of PARTY_TYPES) {
      if (option.value === 'customer') {
        expect(isCompanyScopedPartyType(option.value)).toBe(true);
        expect(isSharedPartyType(option.value)).toBe(false);
      } else {
        expect(isCompanyScopedPartyType(option.value)).toBe(false);
        expect(isSharedPartyType(option.value)).toBe(true);
      }
    }
  });
});

describe('opening balance helpers', () => {
  it('defaults opening balance side to debit for clients and credit for other types', () => {
    for (const option of PARTY_TYPES) {
      expect(defaultOpeningBalanceType(option.value)).toBe(
        option.value === 'customer' ? 'debit' : 'credit',
      );
    }
  });

  it('validates optional opening balance amounts and types', () => {
    expect(validatePartyOpeningBalance({})).toEqual({});
    expect(validatePartyOpeningBalance({ openingBalancePaise: 0 })).toEqual({});
    expect(
      validatePartyOpeningBalance({ openingBalancePaise: 250_000, openingBalanceType: 'credit' }),
    ).toEqual({});
    expect(validatePartyOpeningBalance({ openingBalancePaise: -1 })).toMatchObject({
      openingBalancePaise: 'Enter a valid non-negative amount.',
    });
    expect(validatePartyOpeningBalance({ openingBalancePaise: Number.NaN })).toMatchObject({
      openingBalancePaise: 'Enter a valid non-negative amount.',
    });
    expect(validatePartyOpeningBalance({ openingBalancePaise: MAX_LINE_PAISE + 1 })).toMatchObject({
      openingBalancePaise: 'Enter a valid non-negative amount.',
    });
    expect(
      validatePartyOpeningBalance({
        openingBalancePaise: 100,
        openingBalanceType: 'other' as never,
      }),
    ).toMatchObject({
      openingBalanceType: 'Choose Debit or Credit.',
    });
  });

  it('converts contact opening balance magnitude and side into signed paise', () => {
    expect(signedPartyOpeningBalancePaise(0, 'debit')).toBe(0);
    expect(signedPartyOpeningBalancePaise(0, 'credit')).toBe(0);
    expect(signedPartyOpeningBalancePaise(125_000, 'debit')).toBe(125_000);
    expect(signedPartyOpeningBalancePaise(125_000, 'credit')).toBe(-125_000);
  });
});
