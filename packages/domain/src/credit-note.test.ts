import { describe, expect, it } from 'vitest';
import {
  creditNotePostingLines,
  creditNoteTotals,
  nextCreditNoteNumber,
  nextRetentionReleaseNumber,
  retentionReleasePostingLines,
  validateCreditNote,
  validateRetentionRelease,
  type CreditNoteInput,
  type RetentionReleaseInput,
} from './credit-note';

const input = (overrides: Partial<CreditNoteInput> = {}): CreditNoteInput => ({
  noteDate: '2026-10-20',
  reason: 'Rate adjustment on RCC slab level 4',
  returnLedgerId: 'sales-returns',
  amountPaise: 1_000_000,
  taxRate: 18,
  taxLedgerId: 'output-gst',
  ...overrides,
});

const invoice = { invoiceDate: '2026-10-15', outstandingPaise: 5_900_000 };

describe('credit notes', () => {
  it('numbers credit notes consecutively', () => {
    expect(nextCreditNoteNumber([])).toBe('CN-00001');
    expect(nextCreditNoteNumber(['CN-00001', 'CN-00007', 'OTHER'])).toBe('CN-00008');
  });

  it('adds GST to the amount', () => {
    expect(creditNoteTotals(1_000_000, 18)).toEqual({
      taxPaise: 180_000,
      totalPaise: 1_180_000,
    });
  });

  it('accepts a credit note within the outstanding invoice amount', () => {
    expect(validateCreditNote(input(), invoice)).toEqual({});
  });

  it('refuses notes before the invoice, above the outstanding, or missing fields', () => {
    expect(
      validateCreditNote(
        input({
          noteDate: '2026-10-01',
          reason: '',
          amountPaise: 5_500_000,
          taxLedgerId: null,
        }),
        invoice,
      ),
    ).toEqual({
      noteDate: 'The credit note cannot be dated before the invoice.',
      reason: 'Say why the customer is credited.',
      amountPaise: 'With GST this is more than the ₹59,000.00 outstanding on the invoice.',
      taxLedgerId: 'Choose the output GST ledger.',
    });
  });

  it('debits sales returns and output GST and credits customer receivable', () => {
    expect(
      creditNotePostingLines(input(), {
        partyId: 'customer-1',
        receivableLedgerId: 'debtors',
        projectId: 'proj-1',
        siteId: 'site-1',
      }),
    ).toEqual([
      {
        ledgerId: 'sales-returns',
        debitPaise: 1_000_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1', site: 'site-1' },
        partyId: null,
      },
      {
        ledgerId: 'output-gst',
        debitPaise: 180_000,
        creditPaise: 0,
        dimensions: {},
        partyId: null,
      },
      {
        ledgerId: 'debtors',
        debitPaise: 0,
        creditPaise: 1_180_000,
        dimensions: { project: 'proj-1', site: 'site-1' },
        partyId: 'customer-1',
      },
    ]);
  });
});

describe('retention releases', () => {
  const release = (overrides: Partial<RetentionReleaseInput> = {}): RetentionReleaseInput => ({
    releaseDate: '2026-11-15',
    amountPaise: 2_000_000,
    notes: 'Completion certificate CC-14',
    ...overrides,
  });

  it('numbers retention release documents consecutively', () => {
    expect(nextRetentionReleaseNumber([])).toBe('RET-00001');
    expect(nextRetentionReleaseNumber(['RET-00002', 'RET-00004'])).toBe('RET-00005');
  });

  it('accepts a release on or after the scheduled release date within held retention', () => {
    expect(
      validateRetentionRelease(release(), {
        retentionReleaseDate: '2026-11-15',
        retentionHeldPaise: 2_000_000,
      }),
    ).toEqual({});
  });

  it('refuses a release before the scheduled release date or above held retention', () => {
    expect(
      validateRetentionRelease(release({ releaseDate: '2026-11-14', amountPaise: 2_500_000 }), {
        retentionReleaseDate: '2026-11-15',
        retentionHeldPaise: 2_000_000,
      }),
    ).toEqual({
      releaseDate: 'Retention cannot be released before its scheduled release date.',
      amountPaise: 'More than the ₹20,000.00 held in retention on this invoice.',
    });
    expect(
      validateRetentionRelease(release(), {
        retentionReleaseDate: null,
        retentionHeldPaise: 0,
      }),
    ).toEqual({
      amountPaise: 'There is no retention held on this invoice.',
    });
  });

  it('moves released retention from retention receivable to customer receivable', () => {
    expect(
      retentionReleasePostingLines(2_000_000, {
        partyId: 'customer-1',
        receivableLedgerId: 'debtors',
        retentionLedgerId: 'retention-asset',
        projectId: 'proj-1',
        siteId: null,
      }),
    ).toEqual([
      {
        ledgerId: 'debtors',
        debitPaise: 2_000_000,
        creditPaise: 0,
        dimensions: { project: 'proj-1' },
        partyId: 'customer-1',
      },
      {
        ledgerId: 'retention-asset',
        debitPaise: 0,
        creditPaise: 2_000_000,
        dimensions: { project: 'proj-1' },
        partyId: null,
      },
    ]);
  });
});
