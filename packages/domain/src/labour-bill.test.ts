import { describe, expect, it } from 'vitest';
import {
  attendanceApprovalError,
  billableAttendance,
  buildLabourBillLines,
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
  status: 'approved',
  approvedAt: '2026-11-02T00:00:00Z',
  billedBillId: null,
  ...over,
});

describe('labour contractor bills', () => {
  const records = [
    entry({ id: 'a1', workers: 30 }),
    entry({ id: 'a2', workers: 50, workDate: '2026-11-02' }),
    entry({ id: 'a3', workers: 20, status: 'pending' }),
    entry({ id: 'a4', workers: 5, billedBillId: 'b0' }),
    entry({ id: 'a5', workers: 7, contractorId: 'c2' }),
  ];

  it('offers only approved, unbilled attendance for the contractor', () => {
    expect(billableAttendance(records, 'c1').map((r) => r.id)).toEqual(['a1', 'a2']);
    expect(billableAttendance([entry({ status: undefined })], 'c1')).toEqual([]);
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
    expect(validateLabourBillRequest({ ...ok, attendanceIds: ['a3'] }, records)).toHaveProperty(
      'attendanceIds',
    );
    expect(validateLabourBillRequest({ ...ok, attendanceIds: ['a4'] }, records)).toHaveProperty(
      'attendanceIds',
    );
    expect(validateLabourBillRequest({ ...ok, ratePaise: 0 }, records)).toHaveProperty('ratePaise');
  });

  it('blocks approving billed or approved attendance', () => {
    expect(attendanceApprovalError({ status: 'pending', billedBillId: null })).toBeNull();
    expect(attendanceApprovalError({ status: 'approved' })).toMatch(/already approved/);
    expect(attendanceApprovalError({ status: 'approved', billedBillId: 'b' })).toMatch(/billed/);
  });
});
