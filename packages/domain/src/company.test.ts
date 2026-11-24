import { describe, expect, it } from 'vitest';
import {
  EMPTY_COMPANY,
  normalizeCompanyInput,
  validateCompany,
  type CompanyInput,
} from './company';
import { checkGstin, gstinCheckCharacter, panFromGstin } from './india';

const valid: CompanyInput = {
  ...EMPTY_COMPANY,
  code: 'LWC',
  legalName: 'LedgerWorks Constructions Private Limited',
  addressLine1: '12 MG Road',
  city: 'Pune',
  stateCode: '27',
  pincode: '411001',
  pan: 'AAPFU0939F',
  gstin: '27AAPFU0939F1ZV',
};

describe('checkGstin', () => {
  it('accepts published sample GSTINs', () => {
    expect(checkGstin('27AAPFU0939F1ZV')).toBeNull();
    expect(checkGstin('29AAGCB7383J1Z4')).toBeNull();
  });

  it('detects a single mistyped character through the check digit', () => {
    expect(checkGstin('27AAPFU0939F1ZW')).toBe('checksum');
    expect(checkGstin('27AAPFU0930F1ZV')).toBe('checksum');
  });

  it('rejects malformed and unknown-state GSTINs', () => {
    expect(checkGstin('27AAPFU0939F1Z')).toBe('format');
    expect(checkGstin('27aapfu0939f1zv')).toBe('format');
    const unknownState = `99AAPFU0939F1Z`;
    expect(checkGstin(unknownState + gstinCheckCharacter(unknownState))).toBe('state');
  });

  it('extracts the PAN', () => {
    expect(panFromGstin('27AAPFU0939F1ZV')).toBe('AAPFU0939F');
  });
});

describe('validateCompany', () => {
  it('accepts a complete profile', () => {
    expect(validateCompany(valid)).toEqual({});
  });

  it('names every missing required field', () => {
    expect(Object.keys(validateCompany(EMPTY_COMPANY)).sort()).toEqual(
      ['addressLine1', 'city', 'code', 'legalName', 'pincode', 'stateCode'].sort(),
    );
  });

  it('checks the GSTIN against the state and PAN', () => {
    expect(validateCompany({ ...valid, stateCode: '29' }).gstin).toBe(
      'The GSTIN belongs to a different state from the address.',
    );
    expect(validateCompany({ ...valid, pan: 'AAACL1234F' }).gstin).toBe(
      "The GSTIN does not contain the company's PAN.",
    );
  });

  it('validates identifier formats', () => {
    const errors = validateCompany({
      ...valid,
      pan: 'ABC',
      tan: '123',
      pincode: '011001',
      contactEmail: 'not-an-email',
      fyStartMonth: 13,
    });
    expect(Object.keys(errors).sort()).toEqual(
      ['contactEmail', 'fyStartMonth', 'pan', 'pincode', 'tan', 'gstin'].sort(),
    );
  });
});

it('normalises whitespace and identifier case', () => {
  const normalised = normalizeCompanyInput({
    ...valid,
    code: ' lwc ',
    gstin: '27aapfu0939f1zv ',
    contactEmail: ' Accounts@Example.COM',
  });
  expect(normalised).toMatchObject({
    code: 'LWC',
    gstin: '27AAPFU0939F1ZV',
    contactEmail: 'accounts@example.com',
  });
});
