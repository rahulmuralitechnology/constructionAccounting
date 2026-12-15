import { describe, expect, it } from 'vitest';
import {
  EMPTY_PARTY,
  formatPartyField,
  isCompanyScopedPartyType,
  isSharedPartyType,
  normalizePartyInput,
  PARTY_TYPES,
  validateParty,
} from './party';

const valid = { ...EMPTY_PARTY, code: 'SUP-001', name: 'Shree Cement' };

describe('validateParty', () => {
  it('accepts a minimal party', () => {
    expect(validateParty(valid)).toEqual({});
  });

  it('requires a code and a name', () => {
    expect(validateParty(EMPTY_PARTY)).toMatchObject({
      code: 'Enter a short party code.',
      name: 'Enter the party name.',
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
