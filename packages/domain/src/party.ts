import { EMAIL_PATTERN, PHONE_PATTERN } from './company';
import {
  checkGstin,
  isIndianStateCode,
  isValidPan,
  isValidPincode,
  panFromGstin,
  stateName,
} from './india';
import { formatPaise } from './money';
import { MAX_LINE_PAISE } from './voucher';

export const PARTY_TYPES = [
  { value: 'customer', label: 'Client' },
  { value: 'supplier', label: 'Supplier' },
  { value: 'subcontractor', label: 'Subcontractor' },
  { value: 'labour_contractor', label: 'Labour contractor' },
  { value: 'employee', label: 'Employee' },
  { value: 'other', label: 'Other' },
] as const;

export type PartyType = (typeof PARTY_TYPES)[number]['value'];

export const PARTY_CODE_PREFIX: Record<PartyType, string> = {
  supplier: 'SUP',
  customer: 'CLI',
  subcontractor: 'SUB',
  labour_contractor: 'LAB',
  employee: 'EMP',
  other: 'OTH',
};

export const OPENING_BALANCE_TYPES = [
  { value: 'debit', label: 'Debit (Dr)' },
  { value: 'credit', label: 'Credit (Cr)' },
] as const;

export type OpeningBalanceType = (typeof OPENING_BALANCE_TYPES)[number]['value'];

export const isOpeningBalanceType = (value: unknown): value is OpeningBalanceType =>
  OPENING_BALANCE_TYPES.some((option) => option.value === value);

/** Default opening balance side for a contact type: Clients owe us (Dr), others are owed (Cr). */
export const defaultOpeningBalanceType = (type: PartyType): OpeningBalanceType =>
  type === 'customer' ? 'debit' : 'credit';

export const partyTypeLabel = (type: PartyType) =>
  PARTY_TYPES.find((option) => option.value === type)?.label ?? type;

export const isPartyType = (value: unknown): value is PartyType =>
  PARTY_TYPES.some((option) => option.value === value);

/** Only Client contacts (`customer`) are scoped to a single company; all other contact types are shared across companies. */
export const isCompanyScopedPartyType = (type: PartyType): boolean => type === 'customer';

/** Non-client contacts (`supplier`, `subcontractor`, `labour_contractor`, `employee`, `other`) are accessible across all companies. */
export const isSharedPartyType = (type: PartyType): boolean => type !== 'customer';

/** Editable party fields. Optional text fields are empty strings when not provided. */
export interface PartyInput {
  code: string;
  name: string;
  type: PartyType;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  stateCode: string;
  pincode: string;
  pan: string;
  gstin: string;
  /** Days after the document date that payment falls due; null when not agreed. */
  paymentTermsDays: number | null;
  /** Null when no credit limit is used for this party. */
  creditLimitPaise: number | null;
  /** TA/DA employee grade ID when party type is 'employee'; null otherwise. */
  gradeId?: string | null;
  /** Optional default tax code applied when creating bills or invoices for this party. */
  defaultTaxCodeId?: string | null;
  /** Optional default TDS section applied when entering bills for this party (e.g. `194C`). */
  defaultTdsSection?: string | null;
}

export interface Party extends PartyInput {
  id: string;
  gradeId: string | null;
  defaultTaxCodeId?: string | null;
  defaultTdsSection?: string | null;
  /** Signed opening balance recorded for this contact in the current company (Debit = +, Credit = -). */
  openingBalancePaise?: number;
  /** Net credits (credit - debit) on receivable asset ledgers from standalone (non-subledger, non-opening) posted vouchers. */
  standaloneReceivableCreditPaise?: number;
  /** Unallocated supplier payments plus net debits (debit - credit) on payable liability ledgers from standalone posted vouchers. */
  unallocatedPaymentPaise?: number;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

/** Converts a non-negative contact opening balance magnitude + Debit/Credit side into signed paise. */
export function signedPartyOpeningBalancePaise(
  amountPaise: number,
  type: OpeningBalanceType = 'debit',
): number {
  if (!amountPaise) return 0;
  return type === 'credit' ? -amountPaise : amountPaise;
}

export type PartyField = keyof PartyInput;
export type AuditedPartyField = Exclude<PartyField, 'code'>;
export type PartyFieldErrors = Partial<Record<PartyField, string>>;

/** Optional opening balance submitted when creating a contact. */
export interface PartyOpeningBalanceInput {
  openingBalancePaise?: number;
  openingBalanceType?: OpeningBalanceType;
  /** Optional posting date (YYYY-MM-DD) for the opening balance journal; defaults to earliest open FY start. */
  openingBalanceDate?: string;
}

export type PartyCreateInput = PartyInput & PartyOpeningBalanceInput;
export type PartyCreateFieldErrors = PartyFieldErrors & {
  openingBalancePaise?: string;
  openingBalanceType?: string;
};

export const EMPTY_PARTY: Required<PartyInput> = {
  code: '',
  name: '',
  type: 'supplier',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  stateCode: '',
  pincode: '',
  pan: '',
  gstin: '',
  paymentTermsDays: null,
  creditLimitPaise: null,
  gradeId: null,
  defaultTaxCodeId: null,
  defaultTdsSection: null,
};

/** Labels used in the party's change history. */
export const PARTY_FIELD_LABELS: Record<AuditedPartyField, string> = {
  name: 'Name',
  type: 'Party type',
  contactName: 'Contact person',
  phone: 'Phone',
  email: 'Email',
  address: 'Address',
  stateCode: 'State',
  pincode: 'PIN code',
  pan: 'PAN',
  gstin: 'GSTIN',
  paymentTermsDays: 'Payment terms',
  creditLimitPaise: 'Credit limit',
  gradeId: 'TA/DA grade',
  defaultTaxCodeId: 'Default tax code',
  defaultTdsSection: 'Default TDS section',
};

/** Readable value of a party field for history. */
export function formatPartyField(
  field: PartyField,
  value: string | number | boolean | null | undefined,
): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (field === 'type') return partyTypeLabel(value as PartyType);
  if (field === 'stateCode') return stateName(String(value)) ?? String(value);
  if (field === 'paymentTermsDays') return paymentTermsLabel(Number(value));
  if (field === 'creditLimitPaise') return formatPaise(Number(value));
  return String(value);
}

export const paymentTermsLabel = (days: number | null) =>
  days === null ? 'Not set' : days === 0 ? 'Due immediately' : `${days} days`;

/** "Shree Cement" for pickers and display labels. */
export const partyLabel = (party: Pick<Party, 'name'> & { code?: string }) => party.name;

export function normalizePartyInput(input: PartyInput): PartyInput {
  const result = { ...input };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') (result as Record<string, unknown>)[key] = value.trim();
  }
  result.code = result.code.toUpperCase();
  result.pan = result.pan.toUpperCase();
  result.gstin = result.gstin.toUpperCase();
  result.email = result.email.toLowerCase();
  result.gradeId =
    result.type === 'employee' && typeof result.gradeId === 'string' && result.gradeId !== ''
      ? result.gradeId
      : null;
  result.defaultTaxCodeId =
    typeof result.defaultTaxCodeId === 'string' && result.defaultTaxCodeId !== ''
      ? result.defaultTaxCodeId
      : null;
  result.defaultTdsSection =
    typeof result.defaultTdsSection === 'string' && result.defaultTdsSection !== ''
      ? result.defaultTdsSection.toUpperCase()
      : null;
  return result;
}

/** Validates an optional opening balance submitted during contact creation. */
export function validatePartyOpeningBalance(
  input: PartyOpeningBalanceInput,
): Pick<PartyCreateFieldErrors, 'openingBalancePaise' | 'openingBalanceType'> {
  const errors: Pick<PartyCreateFieldErrors, 'openingBalancePaise' | 'openingBalanceType'> = {};
  const amount = input.openingBalancePaise ?? 0;
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_LINE_PAISE) {
    errors.openingBalancePaise = 'Enter a valid non-negative amount.';
  }
  if (input.openingBalanceType !== undefined && !isOpeningBalanceType(input.openingBalanceType)) {
    errors.openingBalanceType = 'Choose Debit or Credit.';
  }
  return errors;
}

/** Validates a normalised party; returns a message per invalid field. */
export function validateParty(input: PartyInput): PartyFieldErrors {
  const errors: PartyFieldErrors = {};
  if (input.code && !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(input.code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  }
  if (!input.name) errors.name = 'Enter the party name.';
  else if (input.name.length > 200) errors.name = 'Use at most 200 characters.';
  if (!isPartyType(input.type)) errors.type = 'Choose the party type.';
  if (input.contactName.length > 120) errors.contactName = 'Use at most 120 characters.';
  if (input.address.length > 500) errors.address = 'Use at most 500 characters.';
  if (input.email && !EMAIL_PATTERN.test(input.email))
    errors.email = 'Enter a valid email address.';
  if (input.phone && !PHONE_PATTERN.test(input.phone)) errors.phone = 'Enter a valid phone number.';
  if (input.stateCode && !isIndianStateCode(input.stateCode))
    errors.stateCode = 'Choose the state.';
  if (input.pincode && !isValidPincode(input.pincode)) errors.pincode = 'Enter a 6-digit PIN code.';
  if (input.pan && !isValidPan(input.pan)) {
    errors.pan = 'Enter a 10-character PAN, e.g. AAACL1234F.';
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
      errors.gstin = "The GSTIN does not contain the party's PAN.";
    }
  }
  const days = input.paymentTermsDays;
  if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) {
    errors.paymentTermsDays = 'Enter whole days from 0 to 365.';
  }
  const limit = input.creditLimitPaise;
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) {
    errors.creditLimitPaise = 'Enter a valid amount.';
  }
  if (input.gradeId && input.type !== 'employee') {
    errors.gradeId = 'Only employee parties can have a TA/DA grade.';
  }
  if (
    input.defaultTdsSection &&
    !/^[0-9A-Z][0-9A-Z-]{1,19}$/.test(input.defaultTdsSection)
  ) {
    errors.defaultTdsSection = 'Choose a valid TDS section.';
  }
  return errors;
}

/** Message when a document line uses a party that has been deactivated. */
export const inactivePartyMessage = (party: Pick<Party, 'code' | 'name'>) =>
  `${partyLabel(party)} is inactive, so it cannot be used on new documents.`;
