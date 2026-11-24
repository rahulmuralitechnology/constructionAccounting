import { GST_RATES, lineAmount, lineTax, QUANTITY_SCALE, type BillInput } from './bill';
import type { AuditEntry } from './audit';
import { formatIsoDate, type IsoDate } from './financial-year';

/** What a recurring bill is for; drives the reference given to generated bills. */
export const RECURRING_BILL_CATEGORIES = [
  { value: 'rent', label: 'Rent', prefix: 'RENT' },
  { value: 'utilities', label: 'Utilities', prefix: 'UTIL' },
  { value: 'subscription', label: 'Subscription', prefix: 'SUBS' },
  { value: 'other', label: 'Other', prefix: 'REC' },
] as const;

export type RecurringBillCategory = (typeof RECURRING_BILL_CATEGORIES)[number]['value'];

export const RECURRING_FREQUENCIES = [
  { value: 'monthly', label: 'Monthly', months: 1 },
  { value: 'quarterly', label: 'Quarterly', months: 3 },
  { value: 'yearly', label: 'Yearly', months: 12 },
] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number]['value'];

/** On each bill date the template either creates a draft bill or only reminds the user. */
export type RecurringBillAction = 'draft' | 'reminder';

export const RECURRING_ACTION_LABELS: Record<RecurringBillAction, string> = {
  draft: 'Create draft bill',
  reminder: 'Remind me',
};

export const MAX_REMINDER_DAYS = 60;
/** Occurrences generated for one template in one run, so a long-idle template cannot flood bills. */
export const MAX_OCCURRENCES_PER_RUN = 12;
/** How far ahead of today bills may be generated. */
export const MAX_RUN_AHEAD_DAYS = 90;

export interface RecurringBillInput {
  name: string;
  category: RecurringBillCategory;
  partyId: string;
  /** Expense ledger the bill line is charged to. */
  ledgerId: string;
  projectId: string | null;
  description: string;
  /** Amount before GST. */
  amountPaise: number;
  taxRate: number;
  frequency: RecurringFrequency;
  /** Date of the first bill; later bills fall on the same day of the month. */
  startDate: IsoDate;
  /** No bills after this date; null to continue indefinitely. */
  endDate: IsoDate | null;
  action: RecurringBillAction;
  /** Days before each bill date that a reminder starts showing. */
  reminderDays: number;
  active: boolean;
}

export interface RecurringBill extends RecurringBillInput {
  id: string;
  partyName: string;
  ledgerName: string;
  taxPaise: number;
  totalPaise: number;
  /** Occurrences already generated or skipped; the next bill is occurrence `nextIndex`. */
  nextIndex: number;
  /** The next bill date, or null once the schedule has ended. */
  nextDate: IsoDate | null;
  generatedCount: number;
  createdAt: string;
}

export interface RecurringBillReminder {
  recurringBillId: string;
  name: string;
  partyName: string;
  action: RecurringBillAction;
  /** `due`: the bill date has come; `upcoming`: within the reminder window. */
  kind: 'due' | 'upcoming';
  date: IsoDate;
  totalPaise: number;
  message: string;
}

export interface GeneratedRecurringBill {
  billId: string;
  recurringBillId: string;
  name: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  totalPaise: number;
}

export interface RecurringRunResult {
  asOf: IsoDate;
  created: GeneratedRecurringBill[];
}

export const recurringCategoryLabel = (category: RecurringBillCategory) =>
  RECURRING_BILL_CATEGORIES.find((option) => option.value === category)?.label ?? category;

export const recurringFrequencyLabel = (frequency: RecurringFrequency) =>
  RECURRING_FREQUENCIES.find((option) => option.value === frequency)?.label ?? frequency;

export const isRecurringCategory = (value: unknown): value is RecurringBillCategory =>
  RECURRING_BILL_CATEGORIES.some((option) => option.value === value);

export const isRecurringFrequency = (value: unknown): value is RecurringFrequency =>
  RECURRING_FREQUENCIES.some((option) => option.value === value);

const monthsFor = (frequency: RecurringFrequency) =>
  RECURRING_FREQUENCIES.find((option) => option.value === frequency)?.months ?? 1;

const daysInMonth = (year: number, monthIndex: number) =>
  new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

/**
 * The date of occurrence `index` (0 is the start date). Bills stay on the start date's day of
 * the month, falling back to the month's last day when it is shorter (31 Jan → 28 Feb → 31 Mar).
 */
export function occurrenceDate(
  startDate: IsoDate,
  frequency: RecurringFrequency,
  index: number,
): IsoDate {
  const [year, month, day] = startDate.split('-').map(Number) as [number, number, number];
  const total = month - 1 + index * monthsFor(frequency);
  const targetYear = year + Math.floor(total / 12);
  const targetMonth = ((total % 12) + 12) % 12;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return new Date(Date.UTC(targetYear, targetMonth, targetDay)).toISOString().slice(0, 10);
}

/** Adds whole days to an ISO date. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

type Schedule = Pick<RecurringBillInput, 'startDate' | 'frequency' | 'endDate'> & {
  nextIndex: number;
};

/** The next bill date, or null when the schedule has passed its end date. */
export function nextOccurrence(schedule: Schedule): IsoDate | null {
  const date = occurrenceDate(schedule.startDate, schedule.frequency, schedule.nextIndex);
  return schedule.endDate && date > schedule.endDate ? null : date;
}

/** Occurrences from `nextIndex` whose date has come by `asOf`, oldest first. */
export function dueOccurrences(
  schedule: Schedule,
  asOf: IsoDate,
  limit = MAX_OCCURRENCES_PER_RUN,
): { index: number; date: IsoDate }[] {
  const due: { index: number; date: IsoDate }[] = [];
  for (let index = schedule.nextIndex; due.length < limit; index += 1) {
    const date = occurrenceDate(schedule.startDate, schedule.frequency, index);
    if (date > asOf || (schedule.endDate && date > schedule.endDate)) break;
    due.push({ index, date });
  }
  return due;
}

const MONTHS = [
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
];

/** "December 2026". */
export const billingPeriodLabel = (date: IsoDate) =>
  `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

const displayDate = (date: IsoDate) => formatIsoDate(date);

/** Reference given to a generated bill until the supplier's invoice number is entered: RENT-2026-12. */
export function recurringInvoiceReference(category: RecurringBillCategory, date: IsoDate) {
  const prefix = RECURRING_BILL_CATEGORIES.find((option) => option.value === category)?.prefix;
  return `${prefix ?? 'REC'}-${date.slice(0, 7)}`;
}

export function recurringBillTotals(amountPaise: number, taxRate: number) {
  const taxPaise = lineTax(amountPaise, taxRate);
  return { taxPaise, totalPaise: amountPaise + taxPaise };
}

/** The draft bill created for one occurrence; quantity 1 at the template amount. */
export function recurringBillDraft(
  template: Pick<
    RecurringBillInput,
    | 'name'
    | 'category'
    | 'partyId'
    | 'ledgerId'
    | 'projectId'
    | 'description'
    | 'amountPaise'
    | 'taxRate'
  >,
  date: IsoDate,
  dueDate: IsoDate,
): BillInput {
  const line = {
    description: `${template.description} — ${billingPeriodLabel(date)}`,
    ledgerId: template.ledgerId,
    quantityMilli: QUANTITY_SCALE,
    ratePaise: template.amountPaise,
    taxRate: template.taxRate,
    projectId: template.projectId,
    siteId: null,
  };
  return {
    partyId: template.partyId,
    supplierInvoiceNumber: recurringInvoiceReference(template.category, date),
    invoiceDate: date,
    dueDate,
    narration: `Generated from recurring bill "${template.name}" for ${billingPeriodLabel(date)}`,
    lines: [line],
    tdsSection: null,
    tdsRateBp: 0,
  };
}

/**
 * What to remind the user about on `today`: a bill date that has come (for reminder-only
 * templates, a bill still to be entered) or one within the reminder window.
 */
export function recurringReminder(
  template: Pick<
    RecurringBill,
    'id' | 'name' | 'partyName' | 'action' | 'reminderDays' | 'active'
  > &
    Schedule & { totalPaise: number },
  today: IsoDate,
): RecurringBillReminder | null {
  if (!template.active) return null;
  const date = nextOccurrence(template);
  if (!date) return null;
  const base = {
    recurringBillId: template.id,
    name: template.name,
    partyName: template.partyName,
    action: template.action,
    date,
    totalPaise: template.totalPaise,
  };
  if (date <= today) {
    return {
      ...base,
      kind: 'due',
      message:
        template.action === 'reminder'
          ? `${template.name} for ${template.partyName} was due on ${displayDate(date)}. Enter the bill.`
          : `${template.name} for ${template.partyName} is due on ${displayDate(date)}; its draft bill will be created.`,
    };
  }
  if (addDays(date, -template.reminderDays) <= today) {
    return {
      ...base,
      kind: 'upcoming',
      message:
        template.action === 'reminder'
          ? `${template.name} for ${template.partyName} is due on ${displayDate(date)}.`
          : `${template.name} for ${template.partyName}: a draft bill will be created on ${displayDate(date)}.`,
    };
  }
  return null;
}

const MAX_AMOUNT_PAISE = 10_000_000_000_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

export function validateRecurringBill(input: RecurringBillInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.name) errors.name = 'Name the recurring bill.';
  else if (input.name.length > 100) errors.name = 'Use at most 100 characters.';
  if (!isRecurringCategory(input.category)) errors.category = 'Choose the category.';
  if (!input.partyId) errors.partyId = 'Choose the supplier.';
  if (!input.ledgerId) errors.ledgerId = 'Choose the expense ledger.';
  if (!input.description) errors.description = 'Describe what is billed.';
  else if (input.description.length > 200) errors.description = 'Use at most 200 characters.';
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount above zero.';
  } else if (
    lineAmount({ quantityMilli: QUANTITY_SCALE, ratePaise: input.amountPaise }) > MAX_AMOUNT_PAISE
  ) {
    errors.amountPaise = 'The amount is too large.';
  }
  if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
    errors.taxRate = 'Choose the GST rate.';
  }
  if (!isRecurringFrequency(input.frequency)) errors.frequency = 'Choose how often.';
  if (!isDate(input.startDate)) errors.startDate = 'Enter the first bill date.';
  if (input.endDate !== null) {
    if (!isDate(input.endDate)) errors.endDate = 'Enter a valid end date.';
    else if (isDate(input.startDate) && input.endDate < input.startDate) {
      errors.endDate = 'The end date cannot be before the first bill date.';
    }
  }
  if (input.action !== 'draft' && input.action !== 'reminder') {
    errors.action = 'Choose what happens on each bill date.';
  }
  if (
    !Number.isSafeInteger(input.reminderDays) ||
    input.reminderDays < 0 ||
    input.reminderDays > MAX_REMINDER_DAYS
  ) {
    errors.reminderDays = `Enter whole days from 0 to ${MAX_REMINDER_DAYS}.`;
  }
  return errors;
}

/** Checks the date generation runs up to: valid, and not further ahead than allowed. */
export function validateRunDate(asOf: string, today: IsoDate): string | null {
  if (!isDate(asOf)) return 'Enter the date to generate bills up to.';
  if (asOf > addDays(today, MAX_RUN_AHEAD_DAYS)) {
    return `Bills can be generated at most ${MAX_RUN_AHEAD_DAYS} days ahead.`;
  }
  return null;
}

export interface RecurringBillDetail {
  template: RecurringBill;
  /** Bills generated from the template, newest first. */
  bills: {
    id: string;
    supplierInvoiceNumber: string;
    invoiceDate: IsoDate;
    totalPaise: number;
    status: string;
    statusLabel: string;
  }[];
  history: AuditEntry[];
}
