import { describe, expect, it } from 'vitest';
import {
  billOutstanding,
  debitNotePostingLines,
  debitNoteTotals,
  validateDebitNote,
  type DebitNoteInput,
} from './debit-note';

const input = (overrides: Partial<DebitNoteInput> = {}): DebitNoteInput => ({
  noteDate: '2026-10-20',
  reason: '20 damaged cement bags returned',
  returnLedgerId: 'returns',
  amountPaise: 760_000,
  taxRate: 28,
  taxLedgerId: 'gst',
  ...overrides,
});
const bill = { invoiceDate: '2026-10-15', outstandingPaise: 4_864_000 };

describe('debit notes', () => {
  it('adds GST to the amount', () => {
    expect(debitNoteTotals(760_000, 28)).toEqual({ taxPaise: 212_800, totalPaise: 972_800 });
  });

  it('accepts a note within the outstanding amount', () => {
    expect(validateDebitNote(input(), bill)).toEqual({});
  });

  it('refuses notes before the bill, above the outstanding, or without a reason', () => {
    expect(
      validateDebitNote(
        input({ noteDate: '2026-10-01', reason: '', amountPaise: 4_000_000, taxLedgerId: null }),
        bill,
      ),
    ).toEqual({
      noteDate: 'The debit note cannot be dated before the bill.',
      reason: 'Say why the supplier is debited.',
      amountPaise: 'With GST this is more than the ₹48,640.00 outstanding on the bill.',
      taxLedgerId: 'Choose the input GST ledger.',
    });
  });

  it('debits the payable and credits returns and input GST', () => {
    expect(
      debitNotePostingLines(input(), { partyId: 'p1', payableLedgerId: 'creditors' }).map(
        ({ ledgerId, debitPaise, creditPaise, partyId }) => [
          ledgerId,
          debitPaise,
          creditPaise,
          partyId,
        ],
      ),
    ).toEqual([
      ['creditors', 972_800, 0, 'p1'],
      ['returns', 0, 760_000, null],
      ['gst', 0, 212_800, null],
    ]);
  });

  it('nets debit notes off what is outstanding', () => {
    expect(
      billOutstanding({ totalPaise: 100, tdsPaise: 2, paidPaise: 50, debitNotePaise: 10 }),
    ).toBe(38);
  });
});
