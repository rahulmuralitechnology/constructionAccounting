import { describe, expect, it } from 'vitest';
import { billTotals } from './bill';
import {
  addDays,
  dueOccurrences,
  nextOccurrence,
  occurrenceDate,
  recurringBillDraft,
  recurringBillTotals,
  recurringInvoiceReference,
  recurringReminder,
  validateRecurringBill,
  validateRunDate,
  type RecurringBillInput,
} from './recurring-bill';

const input = (overrides: Partial<RecurringBillInput> = {}): RecurringBillInput => ({
  name: 'Site office rent',
  category: 'rent',
  partyId: 'landlord',
  ledgerId: 'rent',
  projectId: null,
  description: 'Rent for site office',
  amountPaise: 4_500_000,
  taxRate: 18,
  frequency: 'monthly',
  startDate: '2026-12-05',
  endDate: null,
  action: 'draft',
  reminderDays: 7,
  active: true,
  ...overrides,
});

describe('recurring bill schedule', () => {
  it('keeps the day of the month, clamping to shorter months', () => {
    expect(occurrenceDate('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
    expect(occurrenceDate('2026-01-31', 'monthly', 2)).toBe('2026-03-31');
    expect(occurrenceDate('2026-11-05', 'monthly', 2)).toBe('2027-01-05');
    expect(occurrenceDate('2026-04-01', 'quarterly', 3)).toBe('2027-01-01');
    expect(occurrenceDate('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
  });

  it('lists occurrences due by a date, from the next one and within the end date', () => {
    const schedule = { startDate: '2026-12-05', frequency: 'monthly' as const, endDate: null };
    expect(dueOccurrences({ ...schedule, nextIndex: 0 }, '2026-12-04')).toEqual([]);
    expect(dueOccurrences({ ...schedule, nextIndex: 0 }, '2026-12-05')).toEqual([
      { index: 0, date: '2026-12-05' },
    ]);
    expect(dueOccurrences({ ...schedule, nextIndex: 1 }, '2027-02-10')).toEqual([
      { index: 1, date: '2027-01-05' },
      { index: 2, date: '2027-02-05' },
    ]);
    expect(
      dueOccurrences({ ...schedule, nextIndex: 0, endDate: '2027-01-01' }, '2027-06-01'),
    ).toEqual([{ index: 0, date: '2026-12-05' }]);
    expect(dueOccurrences({ ...schedule, nextIndex: 0 }, '2030-01-01')).toHaveLength(12);
    expect(nextOccurrence({ ...schedule, nextIndex: 1, endDate: '2027-01-01' })).toBeNull();
  });

  it('adds days across months', () => {
    expect(addDays('2026-12-29', 5)).toBe('2027-01-03');
    expect(addDays('2026-12-05', -7)).toBe('2026-11-28');
  });
});

describe('generated bills', () => {
  it('builds a draft bill for the occurrence', () => {
    const draft = recurringBillDraft(input(), '2026-12-05', '2026-12-20');
    expect(draft).toMatchObject({
      partyId: 'landlord',
      supplierInvoiceNumber: 'RENT-2026-12',
      invoiceDate: '2026-12-05',
      dueDate: '2026-12-20',
      narration: 'Generated from recurring bill "Site office rent" for December 2026',
    });
    expect(draft.lines[0]!.description).toBe('Rent for site office — December 2026');
    expect(billTotals(draft.lines).totalPaise).toBe(recurringBillTotals(4_500_000, 18).totalPaise);
    expect(recurringBillTotals(4_500_000, 18)).toEqual({
      taxPaise: 810_000,
      totalPaise: 5_310_000,
    });
    expect(recurringInvoiceReference('subscription', '2027-01-03')).toBe('SUBS-2027-01');
  });
});

describe('reminders', () => {
  const template = {
    ...input(),
    id: 't1',
    partyName: 'LL-01 · Sharma Estates',
    nextIndex: 0,
    totalPaise: 5_310_000,
  };

  it('reminds within the window and when due', () => {
    expect(recurringReminder(template, '2026-11-27')).toBeNull();
    expect(recurringReminder(template, '2026-11-28')).toMatchObject({
      kind: 'upcoming',
      message:
        'Site office rent for LL-01 · Sharma Estates: a draft bill will be created on 05 Dec 2026.',
    });
    expect(recurringReminder({ ...template, action: 'reminder' }, '2026-12-06')).toMatchObject({
      kind: 'due',
      message:
        'Site office rent for LL-01 · Sharma Estates was due on 05 Dec 2026. Enter the bill.',
    });
  });

  it('stays quiet for paused or ended templates', () => {
    expect(recurringReminder({ ...template, active: false }, '2026-12-05')).toBeNull();
    expect(
      recurringReminder({ ...template, nextIndex: 1, endDate: '2026-12-31' }, '2027-01-05'),
    ).toBeNull();
  });
});

describe('validation', () => {
  it('accepts a complete template', () => {
    expect(validateRecurringBill(input())).toEqual({});
  });

  it('reports missing and invalid fields', () => {
    expect(
      validateRecurringBill(
        input({
          name: '',
          partyId: '',
          ledgerId: '',
          description: '',
          amountPaise: 0,
          taxRate: 7,
          endDate: '2026-12-01',
          reminderDays: 61,
        }),
      ),
    ).toEqual({
      name: 'Name the recurring bill.',
      partyId: 'Choose the supplier.',
      ledgerId: 'Choose the expense ledger.',
      description: 'Describe what is billed.',
      amountPaise: 'Enter an amount above zero.',
      taxRate: 'Choose the GST rate.',
      endDate: 'The end date cannot be before the first bill date.',
      reminderDays: 'Enter whole days from 0 to 60.',
    });
  });

  it('limits how far ahead bills are generated', () => {
    expect(validateRunDate('2026-12-05', '2026-11-14')).toBeNull();
    expect(validateRunDate('2027-03-01', '2026-11-14')).toBe(
      'Bills can be generated at most 90 days ahead.',
    );
    expect(validateRunDate('nope', '2026-11-14')).toBe('Enter the date to generate bills up to.');
  });
});
