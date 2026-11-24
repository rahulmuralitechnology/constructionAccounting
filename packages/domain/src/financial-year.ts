/** Dates are ISO calendar dates (`YYYY-MM-DD`), so they compare correctly as strings. */
export type IsoDate = string;

export type PeriodStatus = 'open' | 'soft_closed' | 'closed';

export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = {
  open: 'Open',
  soft_closed: 'Soft closed',
  closed: 'Closed',
};

export interface AccountingPeriod {
  id: string;
  periodNo: number;
  label: string;
  startDate: IsoDate;
  endDate: IsoDate;
  status: PeriodStatus;
}

export type YearStatus = 'open' | 'closed';

export interface FinancialYear {
  id: string;
  companyId: string;
  label: string;
  startDate: IsoDate;
  endDate: IsoDate;
  status: YearStatus;
  closedBy: string | null;
  closedAt: string | null;
  /** The journal that moved the year's profit or loss to retained earnings. */
  closingVoucher: { id: string; number: string | null } | null;
  periods: AccountingPeriod[];
  createdAt: string;
}

export interface FinancialYearInput {
  /** Calendar year in which the financial year starts, e.g. 2026 for FY 2026-27. */
  startYear: number;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

/** `month` is 1–12. */
export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Adds months to a (year, month) pair, month 1–12. */
function addMonths(year: number, month: number, count: number) {
  const index = year * 12 + (month - 1) + count;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** "FY 2026-27" for April starts; "FY 2026" when the year runs January to December. */
export function financialYearLabel(startYear: number, startMonth: number): string {
  return startMonth === 1 ? `FY ${startYear}` : `FY ${startYear}-${pad((startYear + 1) % 100)}`;
}

export function financialYearDates(startYear: number, startMonth: number) {
  const end = addMonths(startYear, startMonth, 11);
  return {
    label: financialYearLabel(startYear, startMonth),
    startDate: isoDate(startYear, startMonth, 1),
    endDate: isoDate(end.year, end.month, lastDayOfMonth(end.year, end.month)),
  };
}

/** The twelve monthly periods of a financial year. */
export function monthlyPeriods(startYear: number, startMonth: number) {
  return Array.from({ length: 12 }, (_, offset) => {
    const { year, month } = addMonths(startYear, startMonth, offset);
    return {
      periodNo: offset + 1,
      label: `${SHORT_MONTHS[month - 1]} ${year}`,
      startDate: isoDate(year, month, 1),
      endDate: isoDate(year, month, lastDayOfMonth(year, month)),
    };
  });
}

/** A labelled date range a report covers. */
export interface ReportRange {
  label: string;
  from: IsoDate;
  to: IsoDate;
}

/** The calendar month before the one starting on `startDate`. */
export function previousMonth(startDate: IsoDate): ReportRange {
  const { year, month } = addMonths(
    Number(startDate.slice(0, 4)),
    Number(startDate.slice(5, 7)),
    -1,
  );
  return {
    label: `${SHORT_MONTHS[month - 1]} ${year}`,
    from: isoDate(year, month, 1),
    to: isoDate(year, month, lastDayOfMonth(year, month)),
  };
}

/** The financial year before the one starting on `startDate`. */
export function previousFinancialYear(startDate: IsoDate): ReportRange {
  const dates = financialYearDates(
    Number(startDate.slice(0, 4)) - 1,
    Number(startDate.slice(5, 7)),
  );
  return { label: dates.label, from: dates.startDate, to: dates.endDate };
}

/** The calendar year in which the financial year containing `date` starts. */
export function financialYearStartFor(date: IsoDate, startMonth: number): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return month >= startMonth ? year : year - 1;
}

/** Today's date in India, where the companies operate. */
export function todayInIndia(now = new Date()): IsoDate {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function currentPeriod(years: FinancialYear[], today: IsoDate) {
  for (const year of years) {
    const period = year.periods.find((p) => p.startDate <= today && today <= p.endDate);
    if (period) return { year, period };
  }
  return null;
}

export function validateFinancialYear(input: FinancialYearInput) {
  const errors: Partial<Record<keyof FinancialYearInput, string>> = {};
  if (!Number.isInteger(input.startYear) || input.startYear < 2000 || input.startYear > 2100) {
    errors.startYear = 'Choose the financial year.';
  }
  return errors;
}

/** "01 Apr 2026" */
export function formatIsoDate(date: IsoDate): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
