import { describe, expect, it } from 'vitest';
import {
  duplicateBillMessage,
  findBillDuplicates,
  findPartyDuplicates,
  invoiceNumberKey,
  namesLookAlike,
  partyNameKey,
} from './duplicates';
import { EMPTY_PARTY, type Party } from './party';

const party = (id: string, fields: Partial<Party>): Party => ({
  ...EMPTY_PARTY,
  id,
  code: id.toUpperCase(),
  name: 'Party',
  active: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  ...fields,
});

describe('namesLookAlike', () => {
  it('ignores legal suffixes, punctuation and word order', () => {
    expect(partyNameKey('M/s. Shree Cement Pvt. Ltd.')).toBe('shree cement');
    expect(namesLookAlike('Shree Cement Pvt Ltd', 'SHREE CEMENT')).toBe(true);
    expect(namesLookAlike('Cement Shree', 'Shree Cement')).toBe(true);
  });

  it('catches small typing slips but not different names', () => {
    expect(namesLookAlike('Kalpataru Constructions', 'Kalpatharu Constructions')).toBe(true);
    expect(namesLookAlike('Ganesh Steel', 'Ganesh Hardware')).toBe(false);
  });
});

describe('findPartyDuplicates', () => {
  const existing = [
    party('a', { name: 'Shree Cement Traders', pan: 'AAPFU0939F', phone: '+91 98200 12345' }),
    party('b', { name: 'Ganesh Steel' }),
  ];

  it('reports each reason, strongest match first', () => {
    const matches = findPartyDuplicates(
      { name: 'Shree Cement Traders Pvt Ltd', pan: 'AAPFU0939F', gstin: '', phone: '9820012345' },
      existing,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]!.reasons).toEqual(['pan', 'phone', 'name']);
  });

  it('skips the party being edited', () => {
    expect(
      findPartyDuplicates({ name: 'Ganesh Steel', pan: '', gstin: '', phone: '' }, existing, 'b'),
    ).toEqual([]);
  });
});

describe('findBillDuplicates', () => {
  const entered = {
    id: 'b1',
    partyId: 'p1',
    supplierInvoiceNumber: 'UTC/2026/0417',
    invoiceDate: '2026-10-15',
    totalPaise: 23_154_000,
    status: 'draft' as const,
  };

  it('ignores case, spaces and punctuation in invoice numbers', () => {
    expect(invoiceNumberKey(' utc-2026 / 0417 ')).toBe('UTC20260417');
  });

  it('flags the same supplier, invoice number and amount', () => {
    const input = { partyId: 'p1', supplierInvoiceNumber: 'utc 2026 0417', totalPaise: 23_154_000 };
    expect(findBillDuplicates(input, [entered])).toEqual([
      {
        id: 'b1',
        supplierInvoiceNumber: 'UTC/2026/0417',
        invoiceDate: '2026-10-15',
        totalPaise: 23_154_000,
        status: 'draft',
      },
    ]);
    expect(duplicateBillMessage(findBillDuplicates(input, [entered]))).toBe(
      'This supplier invoice may already be entered: UTC/2026/0417 dated 15 Oct 2026 for ₹2,31,540.00.',
    );
  });

  it('does not flag another supplier, another amount, or the bill itself', () => {
    const input = { partyId: 'p1', supplierInvoiceNumber: 'UTC/2026/0417', totalPaise: 23_154_000 };
    expect(findBillDuplicates({ ...input, partyId: 'p2' }, [entered])).toEqual([]);
    expect(findBillDuplicates({ ...input, totalPaise: 1 }, [entered])).toEqual([]);
    expect(findBillDuplicates(input, [entered], 'b1')).toEqual([]);
  });
});
