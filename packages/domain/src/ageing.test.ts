import { describe, expect, it } from 'vitest';
import {
  ageingBucket,
  allocateProportionally,
  buildPayablesAgeing,
  buildReceivablesAgeing,
  filterAgeingSection,
  type AgeingBillInput,
  type AgeingInvoiceInput,
} from './ageing';

const AS_AT = '2026-11-14';

const bill = (
  overrides: Partial<AgeingBillInput> & Pick<AgeingBillInput, 'billId'>,
): AgeingBillInput => ({
  partyId: 'sup-1',
  partyName: 'SUP-01 · Bharat Steel',
  partyType: 'supplier',
  supplierInvoiceNumber: 'BS/001',
  invoiceDate: '2026-08-01',
  dueDate: '2026-11-14',
  totalPaise: 100_000,
  tdsPaise: 0,
  paidPaise: 0,
  debitNotePaise: 0,
  lines: [
    {
      lineNo: 1,
      amountPaise: 100_000,
      taxPaise: 0,
      projectId: 'proj-a',
      projectLabel: 'P-01 — Tower A',
    },
  ],
  ...overrides,
});

const invoice = (
  overrides: Partial<AgeingInvoiceInput> & Pick<AgeingInvoiceInput, 'invoiceId'>,
): AgeingInvoiceInput => ({
  partyId: 'cus-1',
  partyName: 'CUS-01 · Shree Developers',
  partyType: 'customer',
  invoiceNumber: 'INV-00001',
  invoiceDate: '2026-08-01',
  dueDate: '2026-11-14',
  projectId: 'proj-a',
  projectLabel: 'P-01 — Tower A',
  totalPaise: 100_000,
  retentionPaise: 0,
  retentionReleasedPaise: 0,
  creditNotePaise: 0,
  receivedPaise: 0,
  ...overrides,
});

describe('ageingBucket', () => {
  it('places due dates into current, 1–30, 31–60, 61–90 and 90+ buckets', () => {
    expect(ageingBucket('2026-11-25', AS_AT)).toBe('current');
    expect(ageingBucket('2026-11-14', AS_AT)).toBe('current');
    expect(ageingBucket('2026-11-13', AS_AT)).toBe('days1To30');
    expect(ageingBucket('2026-10-15', AS_AT)).toBe('days1To30');
    expect(ageingBucket('2026-10-14', AS_AT)).toBe('days31To60');
    expect(ageingBucket('2026-09-15', AS_AT)).toBe('days31To60');
    expect(ageingBucket('2026-09-14', AS_AT)).toBe('days61To90');
    expect(ageingBucket('2026-08-16', AS_AT)).toBe('days61To90');
    expect(ageingBucket('2026-08-15', AS_AT)).toBe('daysOver90');
  });
});

describe('allocateProportionally', () => {
  it('distributes odd paise deterministically so shares sum to the total', () => {
    expect(allocateProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportionally(0, [2, 3])).toEqual([0, 0]);
  });
});

describe('buildPayablesAgeing', () => {
  it('aggregates open bills across all five buckets after TDS, debit notes and payments', () => {
    const ap = buildPayablesAgeing(
      [
        bill({
          billId: 'b-cur',
          supplierInvoiceNumber: 'BS/CUR',
          dueDate: '2026-11-20',
          totalPaise: 10_000,
        }),
        bill({
          billId: 'b-15',
          supplierInvoiceNumber: 'BS/15',
          dueDate: '2026-10-30',
          totalPaise: 25_000,
          tdsPaise: 500,
          debitNotePaise: 2_500,
          paidPaise: 2_000,
        }),
        bill({
          billId: 'b-45',
          partyId: 'sup-2',
          partyName: 'SUP-02 · Patil Plumbing',
          supplierInvoiceNumber: 'PP/45',
          dueDate: '2026-09-30',
          totalPaise: 30_000,
        }),
        bill({
          billId: 'b-75',
          partyId: 'sup-2',
          partyName: 'SUP-02 · Patil Plumbing',
          supplierInvoiceNumber: 'PP/75',
          dueDate: '2026-08-31',
          totalPaise: 40_000,
        }),
        bill({
          billId: 'b-100',
          partyId: 'sup-2',
          partyName: 'SUP-02 · Patil Plumbing',
          supplierInvoiceNumber: 'PP/100',
          dueDate: '2026-08-06',
          totalPaise: 50_000,
        }),
        bill({ billId: 'b-paid', dueDate: '2026-09-01', totalPaise: 15_000, paidPaise: 15_000 }),
        bill({
          billId: 'b-future',
          invoiceDate: '2026-11-20',
          dueDate: '2026-11-30',
          totalPaise: 99_000,
        }),
      ],
      AS_AT,
    );

    expect(ap.totals).toEqual({
      currentPaise: 10_000,
      days1To30Paise: 20_000,
      days31To60Paise: 30_000,
      days61To90Paise: 40_000,
      daysOver90Paise: 50_000,
      totalPaise: 150_000,
    });
    expect(ap.overduePaise).toBe(140_000);
    expect(ap.parties.map((row) => [row.partyId, row.totalPaise])).toEqual([
      ['sup-2', 120_000],
      ['sup-1', 30_000],
    ]);
  });

  it('splits multi-line bills across projects pro-rata and reconciles to company total', () => {
    const splitBill = bill({
      billId: 'b-split',
      dueDate: '2026-10-20',
      totalPaise: 100_000,
      paidPaise: 25_000,
      lines: [
        {
          lineNo: 1,
          amountPaise: 60_000,
          taxPaise: 0,
          projectId: 'proj-a',
          projectLabel: 'P-01 — Tower A',
        },
        {
          lineNo: 2,
          amountPaise: 40_000,
          taxPaise: 0,
          projectId: 'proj-b',
          projectLabel: 'P-02 — Tower B',
        },
      ],
    });

    const companyWide = buildPayablesAgeing([splitBill], AS_AT);
    const towerA = buildPayablesAgeing([splitBill], AS_AT, { projectId: 'proj-a' });
    const towerB = buildPayablesAgeing([splitBill], AS_AT, { projectId: 'proj-b' });
    const towerC = buildPayablesAgeing([splitBill], AS_AT, { projectId: 'proj-c' });

    expect(companyWide.totals.days1To30Paise).toBe(75_000);
    expect(towerA.totals.days1To30Paise).toBe(45_000);
    expect(towerB.totals.days1To30Paise).toBe(30_000);
    expect(towerC.totals.totalPaise).toBe(0);
    expect(towerA.totals.totalPaise + towerB.totals.totalPaise).toBe(companyWide.totals.totalPaise);
  });
});

describe('buildReceivablesAgeing', () => {
  it('buckets open client invoices after retention holdback, credit notes and receipts, and filters by project and party', () => {
    const items = [
      invoice({
        invoiceId: 'inv-cur',
        invoiceNumber: 'INV-00001',
        dueDate: '2026-11-14',
        projectId: 'proj-a',
        totalPaise: 118_000,
        retentionPaise: 10_000,
        retentionReleasedPaise: 4_000,
        creditNotePaise: 8_000,
        receivedPaise: 20_000,
      }),
      invoice({
        invoiceId: 'inv-45',
        partyId: 'cus-2',
        partyName: 'CUS-02 · Prestige Estates',
        invoiceNumber: 'INV-00002',
        dueDate: '2026-09-30',
        projectId: 'proj-b',
        projectLabel: 'P-02 — Tower B',
        totalPaise: 60_000,
      }),
    ];

    const all = buildReceivablesAgeing(items, AS_AT);
    expect(all.totals).toEqual({
      currentPaise: 84_000,
      days1To30Paise: 0,
      days31To60Paise: 60_000,
      days61To90Paise: 0,
      daysOver90Paise: 0,
      totalPaise: 144_000,
    });

    const projB = buildReceivablesAgeing(items, AS_AT, { projectId: 'proj-b' });
    expect(projB.totals.totalPaise).toBe(60_000);
    expect(projB.parties).toHaveLength(1);
    expect(projB.parties[0]!.partyId).toBe('cus-2');

    const onlyCus1 = filterAgeingSection(all, 'cus-1');
    expect(onlyCus1.totals.totalPaise).toBe(84_000);
    expect(onlyCus1.parties).toHaveLength(1);
  });
});
