import { describe, expect, it } from 'vitest';
import {
  attendanceEntryBillTotalPaise,
  attendanceOtAmountPaise,
  billableAttendance,
  buildAttendanceBillLine,
  buildAttendanceOtBillLine,
  buildLabourBillLines,
  isAttendanceParty,
  validateAttendanceWithBillsRequest,
  validateLabourAttendance,
  validateLabourBillRequest,
  type LabourAttendance,
} from './labour';

const entry = (over: Partial<LabourAttendance>): LabourAttendance => ({
  id: 'a',
  projectId: 'p',
  siteId: 's1',
  siteCode: 'S1',
  siteName: 'Tower A',
  contractorId: 'c1',
  contractorCode: 'LC1',
  contractorName: 'Gang',
  workDate: '2026-11-01',
  activity: 'Shuttering',
  workers: 10,
  hoursCenti: 8000,
  notes: '',
  createdAt: '2026-11-01T00:00:00Z',
  billedBillId: null,
  ...over,
});

describe('labour contractor bills', () => {
  const records = [
    entry({ id: 'a1', workers: 30 }),
    entry({ id: 'a2', workers: 50, workDate: '2026-11-02' }),
    entry({ id: 'a4', workers: 5, billedBillId: 'b0' }),
    entry({ id: 'a5', workers: 7, contractorId: 'c2' }),
  ];

  it('offers only unbilled attendance for the contractor', () => {
    expect(billableAttendance(records, 'c1').map((r) => r.id)).toEqual(['a1', 'a2']);
  });

  it('Ex 12: 80 man-days × ₹1,500 = ₹1,20,000', () => {
    const lines = buildLabourBillLines(billableAttendance(records, 'c1'), 150_000);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantityMilli: 80_000, ratePaise: 150_000 });
    expect(lines.reduce((s, l) => s + l.amountPaise, 0)).toBe(12_000_000);
  });

  it('groups lines by site and activity', () => {
    const lines = buildLabourBillLines(
      [entry({ id: 'x' }), entry({ id: 'y', siteId: 's2', siteCode: 'S2' })],
      100,
    );
    expect(lines.map((l) => l.siteId)).toEqual(['s1', 's2']);
  });

  it('validates the request against billable attendance', () => {
    const ok = {
      contractorId: 'c1',
      attendanceIds: ['a1', 'a2'],
      ratePaise: 150_000,
      supplierInvoiceNumber: 'LB-1',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
    };
    expect(validateLabourBillRequest(ok, records)).toEqual({});
    expect(validateLabourBillRequest({ ...ok, ledgerId: 'led-1' }, records)).toEqual({});
    expect(validateLabourBillRequest({ ...ok, attendanceIds: ['a4'] }, records)).toHaveProperty(
      'attendanceIds',
    );
    expect(validateLabourBillRequest({ ...ok, ratePaise: 0 }, records)).toHaveProperty('ratePaise');
  });

  it('allows labour contractors, subcontractors, suppliers, and other vendors in attendance', () => {
    expect(isAttendanceParty({ type: 'labour_contractor' })).toBe(true);
    expect(isAttendanceParty({ type: 'subcontractor' })).toBe(true);
    expect(isAttendanceParty({ type: 'supplier' })).toBe(true);
    expect(isAttendanceParty({ type: 'other' })).toBe(true);
    expect(isAttendanceParty({ type: 'customer' })).toBe(false);
    expect(isAttendanceParty({ type: 'employee' })).toBe(false);

    const sites = [{ id: 's1', status: 'active' as const }];
    const baseInput = {
      siteId: 's1',
      contractorId: 'p1',
      workDate: '2026-12-04',
      activity: 'Masonry',
      workers: 5,
      hoursCenti: 4000,
    };
    expect(
      validateLabourAttendance(baseInput, sites, [{ id: 'p1', type: 'supplier', active: true }]),
    ).toEqual({});
    expect(
      validateLabourAttendance(baseInput, sites, [{ id: 'p1', type: 'other', active: true }]),
    ).toEqual({});
    expect(
      validateLabourAttendance(baseInput, sites, [{ id: 'p1', type: 'customer', active: true }]),
    ).toHaveProperty('contractorId');
    expect(
      validateLabourAttendance(baseInput, sites, [{ id: 'p1', type: 'employee', active: true }]),
    ).toHaveProperty('contractorId');
  });

  it('builds per-day and fixed attendance bill lines and validates batch bill request', () => {
    const perDay = buildAttendanceBillLine({
      activity: 'Shuttering',
      siteCode: 'S1',
      siteId: 's1',
      workers: 6,
      pricingMode: 'per_day',
      ratePaise: 80_000,
    });
    expect(perDay).toMatchObject({
      quantityMilli: 6000,
      ratePaise: 80_000,
      amountPaise: 480_000,
      description: 'Shuttering · S1 · labour man-days',
    });

    const fixed = buildAttendanceBillLine({
      activity: 'Site Cleaning',
      siteCode: 'S1',
      siteId: 's1',
      workers: 4,
      pricingMode: 'fixed',
      ratePaise: 350_000,
      isBillable: true,
    });
    expect(fixed).toMatchObject({
      quantityMilli: 1000,
      ratePaise: 350_000,
      amountPaise: 350_000,
      description: 'Site Cleaning · S1 · 4 workers',
      isBillable: true,
    });
    expect(perDay.isBillable).toBe(false);

    expect(
      validateAttendanceWithBillsRequest({
        entries: [
          {
            siteId: 's1',
            contractorId: 'p1',
            workDate: '2026-12-04',
            activity: 'Masonry',
            workers: 4,
            hoursCenti: 3200,
            ratePaise: 75_000,
          },
        ],
        invoiceDate: '2026-12-04',
        dueDate: '2026-12-04',
      }),
    ).toEqual({});

    const bad = validateAttendanceWithBillsRequest({
      entries: [
        {
          siteId: 's1',
          contractorId: 'p1',
          workDate: '2026-12-04',
          activity: 'Masonry',
          workers: 4,
          hoursCenti: 3200,
          ratePaise: 0,
        },
      ],
      invoiceDate: '2026-12-05',
      dueDate: '2026-12-04',
    });
    expect(bad).toHaveProperty('dueDate');
    expect(bad).toHaveProperty('entries.0.ratePaise');
  });

  it('validates attendance selection against unbilled attendance and contractor', () => {
    const req = {
      contractorId: 'c1',
      attendanceIds: ['a1'],
      ratePaise: 100_000,
      supplierInvoiceNumber: 'LB-PEND',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
    };
    expect(validateLabourBillRequest(req, records)).toEqual({});
    expect(validateLabourBillRequest({ ...req, attendanceIds: ['a4'] }, records)).toHaveProperty(
      'attendanceIds',
    );
    expect(validateLabourBillRequest({ ...req, attendanceIds: ['a5'] }, records)).toHaveProperty(
      'attendanceIds',
    );
  });

  it('separates billable and non-billable attendance lines and tracks attendanceIds', () => {
    const mixed = [
      entry({ id: 'b1', workers: 5, isBillable: true }),
      entry({ id: 'b2', workers: 3, isBillable: false }),
      entry({ id: 'b3', workers: 2, isBillable: true }),
    ];
    const lines = buildLabourBillLines(mixed, 50_000);
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.isBillable)).toMatchObject({
      quantityMilli: 7000,
      amountPaise: 350_000,
      isBillable: true,
      attendanceIds: ['b1', 'b3'],
    });
    expect(lines.find((l) => !l.isBillable)).toMatchObject({
      quantityMilli: 3000,
      amountPaise: 150_000,
      isBillable: false,
      attendanceIds: ['b2'],
    });
  });

  it('allows 0 OT hours and rejects negative OT hours or negative OT rate per hour', () => {
    const sites = [{ id: 's1', status: 'active' as const }];
    const parties = [{ id: 'p1', type: 'labour_contractor' as const, active: true }];
    expect(
      validateLabourAttendance(
        {
          siteId: 's1',
          contractorId: 'p1',
          workDate: '2026-12-08',
          activity: 'Masonry',
          workers: 5,
          hoursCenti: 0,
          otRatePaise: 0,
        },
        sites,
        parties,
      ),
    ).toEqual({});

    const badHours = validateLabourAttendance(
      {
        siteId: 's1',
        contractorId: 'p1',
        workDate: '2026-12-08',
        activity: 'Masonry',
        workers: 5,
        hoursCenti: -100,
        otRatePaise: -500,
      },
      sites,
      parties,
    );
    expect(badHours).toHaveProperty('hoursCenti');
    expect(badHours).toHaveProperty('otRatePaise');
  });

  it('computes OT amount and adds OT line to total bill amount and labour bill lines', () => {
    expect(attendanceOtAmountPaise(1050, 20_000)).toBe(210_000); // 10.5 hrs * ₹200/hr = ₹2,100
    expect(attendanceOtAmountPaise(0, 20_000)).toBe(0);
    expect(attendanceOtAmountPaise(1050, 0)).toBe(0);

    expect(
      attendanceEntryBillTotalPaise({
        workers: 5,
        hoursCenti: 1050,
        pricingMode: 'per_day',
        ratePaise: 80_000,
        otRatePaise: 20_000,
      }),
    ).toBe(610_000); // 5 * ₹800 + 10.5 * ₹200 = ₹4,000 + ₹2,100 = ₹6,100

    expect(
      attendanceEntryBillTotalPaise({
        workers: 5,
        hoursCenti: 400,
        pricingMode: 'fixed',
        ratePaise: 500_000,
        otRatePaise: 15_000,
      }),
    ).toBe(560_000); // ₹5,000 + 4 * ₹150 = ₹5,600

    expect(
      buildAttendanceOtBillLine({
        activity: 'Shuttering',
        siteCode: 'S1',
        siteId: 's1',
        hoursCenti: 0,
        otRatePaise: 20_000,
      }),
    ).toBeNull();

    const otLine = buildAttendanceOtBillLine({
      activity: 'Shuttering',
      siteCode: 'S1',
      siteId: 's1',
      hoursCenti: 1050,
      otRatePaise: 20_000,
      isBillable: true,
    });
    expect(otLine).toMatchObject({
      description: 'Shuttering · S1 · OT hours',
      quantityMilli: 10_500,
      ratePaise: 20_000,
      amountPaise: 210_000,
      isBillable: true,
      isOt: true,
    });

    const billLinesWithOt = buildLabourBillLines(
      [
        entry({ id: 'ot-1', workers: 10, hoursCenti: 1500, isBillable: true }),
        entry({ id: 'ot-2', workers: 5, hoursCenti: 500, isBillable: true }),
      ],
      100_000,
      25_000,
    );
    expect(billLinesWithOt).toHaveLength(2);
    expect(billLinesWithOt[0]).toMatchObject({
      quantityMilli: 15_000,
      amountPaise: 1_500_000,
      isOt: false,
    });
    expect(billLinesWithOt[1]).toMatchObject({
      description: 'Shuttering · S1 · OT hours',
      quantityMilli: 20_000,
      ratePaise: 25_000,
      amountPaise: 500_000,
      isOt: true,
      attendanceIds: ['ot-1', 'ot-2'],
    });

    const badBatch = validateAttendanceWithBillsRequest({
      entries: [
        {
          siteId: 's1',
          contractorId: 'p1',
          workDate: '2026-12-08',
          activity: 'Masonry',
          workers: 4,
          hoursCenti: 400,
          ratePaise: 75_000,
          otRatePaise: -100,
        },
      ],
      invoiceDate: '2026-12-08',
      dueDate: '2026-12-08',
    });
    expect(badBatch).toHaveProperty('entries.0.otRatePaise');
  });
});
