import { describe, expect, it } from 'vitest';
import {
  describeDue,
  filterPayables,
  payablesBySupplier,
  payablesTotals,
  payableStatus,
  type PayableBill,
} from './payables';

const bill = (overrides: Partial<PayableBill>): PayableBill => ({
  billId: 'b',
  partyId: 'p1',
  partyName: 'SUP-1 · Cement Co',
  partyType: 'supplier',
  supplierInvoiceNumber: 'INV',
  invoiceDate: '2026-09-01',
  dueDate: '2026-10-01',
  totalPaise: 100,
  tdsPaise: 0,
  paidPaise: 0,
  outstandingPaise: 100,
  ...overrides,
});

const asOf = '2026-11-03';
const bills = [
  bill({ billId: 'late', dueDate: '2026-10-04', outstandingPaise: 5_000_000 }),
  bill({ billId: 'soon', dueDate: '2026-11-06', outstandingPaise: 2_000_000 }),
  bill({
    billId: 'later',
    partyId: 'p2',
    partyName: 'SUB-1 · RCC Works',
    partyType: 'subcontractor',
    dueDate: '2026-12-03',
    outstandingPaise: 1_000_000,
  }),
];

describe('payableStatus and describeDue', () => {
  it('classifies against the as-of date', () => {
    expect(payableStatus('2026-11-02', asOf)).toBe('overdue');
    expect(payableStatus('2026-11-03', asOf)).toBe('due_soon');
    expect(payableStatus('2026-11-10', asOf)).toBe('due_soon');
    expect(payableStatus('2026-11-11', asOf)).toBe('not_due');
    expect(describeDue('2026-10-04', asOf)).toBe('Overdue by 30 days');
    expect(describeDue('2026-11-02', asOf)).toBe('Overdue by 1 day');
    expect(describeDue(asOf, asOf)).toBe('Due today');
    expect(describeDue('2026-11-06', asOf)).toBe('Due in 3 days');
  });
});

describe('payables totals and grouping', () => {
  it('adds outstanding, due-soon and overdue amounts', () => {
    expect(payablesTotals(bills, asOf)).toEqual({
      outstandingPaise: 8_000_000,
      dueSoonPaise: 2_000_000,
      overduePaise: 5_000_000,
    });
  });

  it('groups by supplier, most overdue first', () => {
    expect(payablesBySupplier(bills, asOf)).toMatchObject([
      { partyId: 'p1', bills: 2, overduePaise: 5_000_000, oldestDueDate: '2026-10-04' },
      { partyId: 'p2', bills: 1, overduePaise: 0, outstandingPaise: 1_000_000 },
    ]);
  });

  it('filters by status, supplier and party type', () => {
    const ids = (filter: Parameters<typeof filterPayables>[2]) =>
      filterPayables(bills, asOf, filter).map((entry) => entry.billId);
    expect(ids({ status: 'overdue', partyId: null, partyType: 'all' })).toEqual(['late']);
    expect(ids({ status: 'all', partyId: 'p1', partyType: 'all' })).toEqual(['late', 'soon']);
    expect(ids({ status: 'all', partyId: null, partyType: 'subcontractor' })).toEqual(['later']);
  });
});
