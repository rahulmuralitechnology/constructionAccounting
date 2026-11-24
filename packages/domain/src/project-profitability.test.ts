import { describe, expect, it } from 'vitest';
import {
  buildProjectProfitability,
  normalizeProjectOverheadInput,
  validateProjectOverhead,
  type ProjectOverheadAllocation,
} from './project-profitability';

const rupee = (amount: number) => Math.round(amount * 100);

describe('project profitability', () => {
  it('computes sample profitability with net billed revenue, direct costs, overheads, and margin %', () => {
    const overheads: ProjectOverheadAllocation[] = [
      {
        id: 'ovh-1',
        companyId: 'comp-1',
        projectId: 'proj-1',
        allocationDate: '2026-11-10',
        description: 'Head office engineering supervision',
        amountPaise: rupee(25_000),
        notes: 'November share',
        createdBy: 'user-1',
        createdAt: '2026-11-10T10:00:00.000Z',
      },
      {
        id: 'ovh-2',
        companyId: 'comp-1',
        projectId: 'proj-1',
        allocationDate: '2026-11-15',
        description: 'Central admin & insurance share',
        amountPaise: rupee(15_000),
        notes: '',
        createdBy: 'user-1',
        createdAt: '2026-11-15T10:00:00.000Z',
      },
    ];

    const result = buildProjectProfitability({
      contractValuePaise: rupee(1_000_000),
      postedInvoices: [
        { id: 'inv-1', status: 'posted', subtotalPaise: rupee(400_000) },
        { id: 'inv-2', status: 'posted', subtotalPaise: rupee(200_000) },
        { id: 'inv-draft', status: 'draft', subtotalPaise: rupee(150_000) },
        { id: 'inv-sub', status: 'submitted', subtotalPaise: rupee(50_000) },
        { id: 'inv-app', status: 'approved', subtotalPaise: rupee(50_000) },
        { id: 'inv-rej', status: 'rejected', subtotalPaise: rupee(50_000) },
      ],
      postedCreditNotes: [
        { id: 'cn-1', invoiceId: 'inv-1', amountPaise: rupee(50_000) },
        { id: 'cn-ignored', invoiceId: 'inv-draft', amountPaise: rupee(10_000) },
        { id: 'cn-other', invoiceId: 'inv-other-project', amountPaise: rupee(20_000) },
      ],
      directCostPaise: rupee(320_000),
      overheads,
    });

    expect(result).toEqual({
      contractValuePaise: rupee(1_000_000),
      approvedVariationsPaise: 0,
      effectiveContractValuePaise: rupee(1_000_000),
      grossBilledPaise: rupee(600_000),
      creditNotesPaise: rupee(50_000),
      billedRevenuePaise: rupee(550_000),
      unbilledContractPaise: rupee(450_000),
      directCostsPaise: rupee(320_000),
      allocatedOverheadsPaise: rupee(40_000),
      totalCostsPaise: rupee(360_000),
      grossMarginPaise: rupee(230_000),
      grossMarginPercent: 41.82,
      marginPaise: rupee(190_000),
      marginPercent: 34.55,
      invoiceCount: 2,
      creditNoteCount: 1,
      overheadCount: 2,
    });
  });

  it('includes approved variations in effective contract value and unbilled contract', () => {
    const result = buildProjectProfitability({
      contractValuePaise: rupee(1_000_000),
      approvedVariationsPaise: rupee(250_000),
      postedInvoices: [{ subtotalPaise: rupee(750_000) }],
      postedCreditNotes: [],
      directCostPaise: rupee(500_000),
      overheads: [{ amountPaise: rupee(50_000) }],
    });

    expect(result.effectiveContractValuePaise).toBe(rupee(1_250_000));
    expect(result.unbilledContractPaise).toBe(rupee(500_000));
    expect(result.grossMarginPaise).toBe(rupee(250_000));
    expect(result.marginPaise).toBe(rupee(200_000));
    expect(result.marginPercent).toBe(26.67);
  });

  it('handles negative margins and zero revenue with null margin percent', () => {
    const negative = buildProjectProfitability({
      contractValuePaise: rupee(500_000),
      postedInvoices: [{ subtotalPaise: rupee(200_000) }],
      postedCreditNotes: [],
      directCostPaise: rupee(220_000),
      overheads: [{ amountPaise: rupee(30_000) }],
    });
    expect(negative.grossMarginPaise).toBe(rupee(-20_000));
    expect(negative.marginPaise).toBe(rupee(-50_000));
    expect(negative.marginPercent).toBe(-25);

    const zeroRevenue = buildProjectProfitability({
      contractValuePaise: rupee(500_000),
      postedInvoices: [{ status: 'draft', subtotalPaise: rupee(100_000) }],
      postedCreditNotes: [],
      directCostPaise: rupee(75_000),
      overheads: [{ amountPaise: rupee(10_000) }],
    });
    expect(zeroRevenue.billedRevenuePaise).toBe(0);
    expect(zeroRevenue.unbilledContractPaise).toBe(rupee(500_000));
    expect(zeroRevenue.marginPaise).toBe(rupee(-85_000));
    expect(zeroRevenue.grossMarginPercent).toBeNull();
    expect(zeroRevenue.marginPercent).toBeNull();
  });

  it('validates and normalizes overhead allocation inputs', () => {
    expect(
      normalizeProjectOverheadInput({
        allocationDate: ' 2026-11-18 ',
        description: ' Site quality audit ',
        amountPaise: rupee(12_000),
        notes: ' Monthly share ',
      }),
    ).toEqual({
      allocationDate: '2026-11-18',
      description: 'Site quality audit',
      amountPaise: rupee(12_000),
      notes: 'Monthly share',
    });

    expect(
      validateProjectOverhead({
        allocationDate: '2026-11-18',
        description: 'Site quality audit',
        amountPaise: rupee(12_000),
        notes: 'Monthly share',
      }),
    ).toEqual({});

    expect(
      validateProjectOverhead({
        allocationDate: '2026-02-30',
        description: '   ',
        amountPaise: 0,
      }),
    ).toEqual({
      allocationDate: 'Enter a valid allocation date.',
      description: 'Enter an overhead description.',
      amountPaise: 'Enter an amount greater than zero.',
    });

    expect(
      validateProjectOverhead({
        allocationDate: '2026-11-18',
        description: 'Valid',
        amountPaise: 123.45,
      }),
    ).toEqual({
      amountPaise: 'Enter an amount greater than zero.',
    });

    expect(
      validateProjectOverhead({
        allocationDate: '2026-11-18',
        description: 'a'.repeat(201),
        amountPaise: 100,
        notes: 'b'.repeat(1001),
      }),
    ).toEqual({
      description: 'Use at most 200 characters.',
      notes: 'Use at most 1,000 characters.',
    });
  });
});
