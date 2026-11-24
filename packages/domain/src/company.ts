import {
  checkGstin,
  isIndianStateCode,
  isValidPan,
  isValidPincode,
  isValidTan,
  panFromGstin,
  stateName,
} from './india';
import type { CompanyRole } from './users';

export const ENTITY_TYPES = [
  { value: 'private_limited', label: 'Private limited company' },
  { value: 'public_limited', label: 'Public limited company' },
  { value: 'llp', label: 'Limited liability partnership' },
  { value: 'partnership', label: 'Partnership firm' },
  { value: 'proprietorship', label: 'Sole proprietorship' },
  { value: 'other', label: 'Other' },
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number]['value'];

export const CURRENCIES = [{ code: 'INR', label: 'Indian rupee (INR)' }] as const;
export type CurrencyCode = (typeof CURRENCIES)[number]['code'];

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Editable company profile fields. Optional text fields are empty strings when not provided. */
export interface CompanyInput {
  code: string;
  legalName: string;
  tradeName: string;
  entityType: EntityType;
  addressLine1: string;
  addressLine2: string;
  city: string;
  stateCode: string;
  pincode: string;
  pan: string;
  gstin: string;
  cin: string;
  tan: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  currency: CurrencyCode;
  /** 1 = January … 12 = December. Indian companies normally start in April (4). */
  fyStartMonth: number;
}

export type CompanyStatus = 'active' | 'inactive';

export interface Company extends CompanyInput {
  id: string;
  status: CompanyStatus;
  createdAt: string;
  updatedAt: string;
}

/** What a user sees about a company they can open. */
export interface CompanySummary {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
  /** The user's role in this company; null for the group owner, who is not a member. */
  role: CompanyRole | null;
  /** Maximum voucher/document amount (in paise) this user may post without escalation; null = no per-user cap. */
  approvalLimitPaise?: number | null;
}

export type CompanyField = keyof CompanyInput;
export type CompanyFieldErrors = Partial<Record<CompanyField, string>>;

/** Labels used in the company's change history. */
export const COMPANY_FIELD_LABELS: Record<CompanyField, string> = {
  code: 'Company code',
  legalName: 'Legal name',
  tradeName: 'Trade name',
  entityType: 'Entity type',
  addressLine1: 'Address line 1',
  addressLine2: 'Address line 2',
  city: 'City',
  stateCode: 'State',
  pincode: 'PIN code',
  pan: 'PAN',
  gstin: 'GSTIN',
  cin: 'CIN / LLPIN',
  tan: 'TAN',
  contactName: 'Contact person',
  contactEmail: 'Contact email',
  contactPhone: 'Contact phone',
  currency: 'Base currency',
  fyStartMonth: 'Financial year starts',
};

/** Readable value of a company field for history and summaries. */
export function formatCompanyField(
  field: CompanyField,
  value: string | number | boolean | null | undefined,
): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (field === 'stateCode') return stateName(String(value)) ?? String(value);
  if (field === 'fyStartMonth') return MONTHS[Number(value) - 1] ?? String(value);
  if (field === 'entityType') {
    return ENTITY_TYPES.find((type) => type.value === value)?.label ?? String(value);
  }
  return String(value);
}

export const EMPTY_COMPANY: CompanyInput = {
  code: '',
  legalName: '',
  tradeName: '',
  entityType: 'private_limited',
  addressLine1: '',
  addressLine2: '',
  city: '',
  stateCode: '',
  pincode: '',
  pan: '',
  gstin: '',
  cin: '',
  tan: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  currency: 'INR',
  fyStartMonth: 4,
};

const UPPERCASE_FIELDS = ['code', 'pan', 'gstin', 'cin', 'tan'] as const;

/** Trims every text field and upper-cases identifiers. */
export function normalizeCompanyInput(input: CompanyInput): CompanyInput {
  const result = { ...input };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') (result as Record<string, unknown>)[key] = value.trim();
  }
  for (const key of UPPERCASE_FIELDS) result[key] = result[key].toUpperCase();
  result.contactEmail = result.contactEmail.toLowerCase();
  return result;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_PATTERN = /^\+?[0-9][0-9 -]{6,18}[0-9]$/;
const CODE_PATTERN = /^[A-Z0-9]{2,10}$/;

/** Validates a normalised company profile; returns a message per invalid field. */
export function validateCompany(input: CompanyInput): CompanyFieldErrors {
  const errors: CompanyFieldErrors = {};
  const required: [CompanyField, string][] = [
    ['code', 'Enter a short company code.'],
    ['legalName', 'Enter the legal name.'],
    ['addressLine1', 'Enter the registered address.'],
    ['city', 'Enter the city.'],
    ['stateCode', 'Choose the state.'],
    ['pincode', 'Enter the PIN code.'],
  ];
  for (const [field, message] of required) {
    if (!input[field]) errors[field] = message;
  }

  if (input.code && !CODE_PATTERN.test(input.code)) {
    errors.code = 'Use 2–10 letters or digits, e.g. LWC.';
  }
  if (input.legalName.length > 200) errors.legalName = 'Use at most 200 characters.';
  if (!ENTITY_TYPES.some((type) => type.value === input.entityType)) {
    errors.entityType = 'Choose the type of entity.';
  }
  if (input.stateCode && !isIndianStateCode(input.stateCode))
    errors.stateCode = 'Choose the state.';
  if (input.pincode && !isValidPincode(input.pincode)) errors.pincode = 'Enter a 6-digit PIN code.';
  if (input.pan && !isValidPan(input.pan))
    errors.pan = 'Enter a 10-character PAN, e.g. AAACL1234F.';
  if (input.tan && !isValidTan(input.tan))
    errors.tan = 'Enter a 10-character TAN, e.g. MUMA12345B.';
  if (input.cin && !/^[A-Z0-9-]{8,21}$/.test(input.cin)) {
    errors.cin = 'Enter the CIN or LLPIN exactly as registered.';
  }

  if (input.gstin) {
    const problem = checkGstin(input.gstin);
    if (problem === 'format') {
      errors.gstin = 'Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.';
    } else if (problem) {
      errors.gstin = 'This GSTIN is not valid. Check it for typing mistakes.';
    } else if (input.stateCode && input.gstin.slice(0, 2) !== input.stateCode) {
      errors.gstin = 'The GSTIN belongs to a different state from the address.';
    } else if (input.pan && panFromGstin(input.gstin) !== input.pan) {
      errors.gstin = "The GSTIN does not contain the company's PAN.";
    }
  }

  if (input.contactEmail && !EMAIL_PATTERN.test(input.contactEmail)) {
    errors.contactEmail = 'Enter a valid email address.';
  }
  if (input.contactPhone && !PHONE_PATTERN.test(input.contactPhone)) {
    errors.contactPhone = 'Enter a valid phone number.';
  }
  if (!CURRENCIES.some((currency) => currency.code === input.currency)) {
    errors.currency = 'Choose the currency.';
  }
  if (!Number.isInteger(input.fyStartMonth) || input.fyStartMonth < 1 || input.fyStartMonth > 12) {
    errors.fyStartMonth = 'Choose the month the financial year starts.';
  }
  return errors;
}
