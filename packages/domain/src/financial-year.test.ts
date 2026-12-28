import { describe, expect, it } from 'vitest';
import {
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  monthlyPeriods,
  todayInIndia,
  type FinancialYear,
} from './financial-year';

describe('financial years', () => {
  it('[FR-002] [evidence:unit_test] runs April to March by default', () => {
    expect(financialYearDates(2026, 4)).toEqual({
      label: 'FY 2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(financialYearDates(2026, 1)).toEqual({
      label: 'FY 2026',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
  });

  it('has twelve monthly periods, including leap-year February', () => {
    const periods = monthlyPeriods(2027, 4);
    expect(periods).toHaveLength(12);
    expect(periods[0]).toEqual({
      periodNo: 1,
      label: 'Apr 2027',
      startDate: '2027-04-01',
      endDate: '2027-04-30',
    });
    expect(periods[10]).toMatchObject({ label: 'Feb 2028', endDate: '2028-02-29' });
    expect(periods[11]).toMatchObject({ label: 'Mar 2028', endDate: '2028-03-31' });
  });

  it('finds the year and period containing a date', () => {
    expect(financialYearStartFor('2027-02-10', 4)).toBe(2026);
    expect(financialYearStartFor('2027-04-01', 4)).toBe(2027);
    const year = {
      ...financialYearDates(2026, 4),
      id: 'fy',
      companyId: 'c',
      createdAt: '',
      status: 'open',
      closedBy: null,
      closedAt: null,
      closingVoucher: null,
      periods: monthlyPeriods(2026, 4).map((p) => ({ ...p, id: p.label, status: 'open' as const })),
    } satisfies FinancialYear;
    expect(currentPeriod([year], '2026-10-26')?.period.label).toBe('Oct 2026');
    expect(currentPeriod([year], '2027-04-01')).toBeNull();
  });

  it('uses the Indian calendar date', () => {
    expect(todayInIndia(new Date('2026-10-25T20:00:00Z'))).toBe('2026-10-26');
  });
});
