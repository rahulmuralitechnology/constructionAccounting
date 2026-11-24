import type { BillSummary } from './bill';
import { formatIsoDate } from './financial-year';
import { formatPaise } from './money';
import type { Party, PartyInput } from './party';

export type DuplicateReason = 'name' | 'pan' | 'gstin' | 'phone';

export const DUPLICATE_REASON_LABELS: Record<DuplicateReason, string> = {
  name: 'similar name',
  pan: 'same PAN',
  gstin: 'same GSTIN',
  phone: 'same phone',
};

export interface PartyDuplicate {
  id: string;
  code: string;
  name: string;
  active: boolean;
  reasons: DuplicateReason[];
}

/** Words that do not tell two businesses apart. */
const NOISE_WORDS = new Set([
  'm/s',
  'ms',
  'the',
  'and',
  'co',
  'company',
  'pvt',
  'private',
  'ltd',
  'limited',
  'llp',
  'inc',
  'corp',
  'corporation',
  'enterprises',
  'enterprise',
]);

/** "M/s. Shree Cement Pvt. Ltd." → "shree cement". */
export function partyNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/m\/s\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word && !NOISE_WORDS.has(word))
    .join(' ');
}

/** The last ten digits, so +91 and leading zeros do not matter. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-10);

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}

/** Same words in any order, or close enough to be a typing slip. */
export function namesLookAlike(first: string, second: string): boolean {
  const a = partyNameKey(first);
  const b = partyNameKey(second);
  if (!a || !b) return false;
  if (a === b) return true;
  if ([...a.split(' ')].sort().join(' ') === [...b.split(' ')].sort().join(' ')) return true;
  const longest = Math.max(a.length, b.length);
  return longest >= 6 && editDistance(a, b) / longest <= 0.15;
}

/** Existing parties that may be the same as the one being entered, closest first. */
export function findPartyDuplicates(
  input: Pick<PartyInput, 'name' | 'pan' | 'gstin' | 'phone'>,
  existing: Party[],
  excludeId?: string,
): PartyDuplicate[] {
  const phone = phoneKey(input.phone);
  const matches: PartyDuplicate[] = [];
  for (const party of existing) {
    if (party.id === excludeId) continue;
    const reasons: DuplicateReason[] = [];
    if (input.gstin && party.gstin === input.gstin) reasons.push('gstin');
    if (input.pan && party.pan === input.pan) reasons.push('pan');
    if (phone.length === 10 && phoneKey(party.phone) === phone) reasons.push('phone');
    if (namesLookAlike(input.name, party.name)) reasons.push('name');
    if (reasons.length > 0) {
      matches.push({
        id: party.id,
        code: party.code,
        name: party.name,
        active: party.active,
        reasons,
      });
    }
  }
  return matches.sort((a, b) => b.reasons.length - a.reasons.length);
}

/** "SUP-001 · Shree Cement (same PAN, similar name)". */
export const describeDuplicate = (duplicate: PartyDuplicate) =>
  `${duplicate.code} · ${duplicate.name} (${duplicate.reasons
    .map((reason) => DUPLICATE_REASON_LABELS[reason])
    .join(', ')})`;

export const duplicatePartyMessage = (duplicates: PartyDuplicate[]) =>
  duplicates.length === 1
    ? `This may be a duplicate of ${describeDuplicate(duplicates[0]!)}.`
    : `This may be a duplicate of ${duplicates.length} existing parties.`;

/** Supplier invoice numbers compared without case, spaces or punctuation: "UTC/26-417" = "utc 26 417". */
export const invoiceNumberKey = (invoiceNumber: string) =>
  invoiceNumber.toUpperCase().replace(/[^A-Z0-9]/g, '');

export type BillDuplicate = Pick<
  BillSummary,
  'id' | 'supplierInvoiceNumber' | 'invoiceDate' | 'totalPaise' | 'status'
>;

/** Bills from the same supplier with the same invoice number and amount. */
export function findBillDuplicates(
  input: Pick<BillSummary, 'partyId' | 'supplierInvoiceNumber' | 'totalPaise'>,
  existing: Pick<BillSummary, keyof BillDuplicate | 'partyId'>[],
  excludeId?: string,
): BillDuplicate[] {
  const key = invoiceNumberKey(input.supplierInvoiceNumber);
  if (!key) return [];
  return existing
    .filter(
      (bill) =>
        bill.id !== excludeId &&
        bill.partyId === input.partyId &&
        bill.totalPaise === input.totalPaise &&
        invoiceNumberKey(bill.supplierInvoiceNumber) === key,
    )
    .map(({ id, supplierInvoiceNumber, invoiceDate, totalPaise, status }) => ({
      id,
      supplierInvoiceNumber,
      invoiceDate,
      totalPaise,
      status,
    }));
}

/** "UTC/2026/0417 dated 15 Oct 2026 for ₹2,31,540.00". */
export const describeBillDuplicate = (duplicate: BillDuplicate) =>
  `${duplicate.supplierInvoiceNumber} dated ${formatIsoDate(duplicate.invoiceDate)} for ${formatPaise(duplicate.totalPaise)}`;

export const duplicateBillMessage = (duplicates: BillDuplicate[]) =>
  `This supplier invoice may already be entered: ${duplicates.map(describeBillDuplicate).join('; ')}.`;
