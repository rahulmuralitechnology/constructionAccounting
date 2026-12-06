import { describe, expect, it } from 'vitest';
import { labourWages, validateLabourAttendance, type LabourAttendanceInput } from './labour';

describe('labourWages', () => {
  it('adds daily wages and OT (people × hours × hourly rate)', () => {
    // 2 masons at ₹1,200/day + 1 person × 2 hrs OT at ₹300/hr = ₹2,400 + ₹600.
    expect(
      labourWages({
        workers: 2,
        ratePaise: 120_000,
        otWorkers: 1,
        otHoursCenti: 200,
        otRatePaise: 30_000,
      }),
    ).toEqual({ wagesPaise: 240_000, otPaise: 60_000, totalPaise: 300_000 });
  });

  it('handles fractional OT hours and no rate', () => {
    expect(
      labourWages({ workers: 3, otWorkers: 2, otHoursCenti: 150, otRatePaise: 10_000 }),
    ).toEqual({
      wagesPaise: 0,
      otPaise: 30_000,
      totalPaise: 30_000,
    });
  });
});

describe('validateLabourAttendance wages', () => {
  const sites = [{ id: 's1', status: 'active' as const }];
  const parties = [{ id: 'p1', type: 'employee' as const, active: true }];
  const base: LabourAttendanceInput = {
    siteId: 's1',
    contractorId: 'p1',
    workDate: '2026-12-06',
    activity: 'Mason',
    workers: 2,
    hoursCenti: 800,
    ratePaise: 120_000,
  };

  it('accepts employees as labour', () => {
    expect(validateLabourAttendance(base, sites, parties)).toEqual({});
  });

  it('rejects more OT people than workers and OT without hours', () => {
    expect(
      validateLabourAttendance({ ...base, otWorkers: 3, otHoursCenti: 100 }, sites, parties),
    ).toHaveProperty('otWorkers');
    expect(validateLabourAttendance({ ...base, otWorkers: 1 }, sites, parties)).toHaveProperty(
      'otHoursCenti',
    );
  });
});
