import { describe, expect, it } from 'vitest';
import { TDS_SECTIONS, validateBill, type BillInput } from './bill';
import {
  buildPartyTdsSummary,
  DEFAULT_TDS_SECTION_SEED,
  evaluateTdsThreshold,
  normalizeTdsSectionConfigInput,
  tdsSectionAuditView,
  validateTdsSectionConfig,
  type TdsSectionConfig,
  type TdsSummaryBillInput,
} from './tds';

const makeConfig = (overrides: Partial<TdsSectionConfig> = {}): TdsSectionConfig => ({
  id: 'tds-1',
  companyId: 'comp-1',
  section: '194C',
  description: 'Contractors and subcontractors',
  rateBp: 200,
  singleBillThresholdPaise: 3_000_000,
  annualThresholdPaise: 10_000_000,
  active: true,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
  ...overrides,
});

describe('TDS section config normalization & validation', () => {
  it('matches built-in TDS_SECTIONS values and rates in DEFAULT_TDS_SECTION_SEED', () => {
    expect(DEFAULT_TDS_SECTION_SEED.map((s) => [s.section, s.rateBp])).toEqual(
      TDS_SECTIONS.map((s) => [s.value, s.rateBp]),
    );
  });

  it('normalizes section code and description and validates bounds', () => {
    const normalized = normalizeTdsSectionConfigInput({
      section: ' 194ia ',
      description: '  Transfer of immovable property ',
      rateBp: 100,
      singleBillThresholdPaise: 500_000_000,
      annualThresholdPaise: 0,
    });
    expect(normalized).toEqual({
      section: '194IA',
      description: 'Transfer of immovable property',
      rateBp: 100,
      singleBillThresholdPaise: 500_000_000,
      annualThresholdPaise: 0,
    });
    expect(validateTdsSectionConfig(normalized)).toEqual({});

    expect(
      validateTdsSectionConfig({
        section: '!',
        description: '',
        rateBp: 3500,
        singleBillThresholdPaise: -10,
        annualThresholdPaise: -1,
      }),
    ).toEqual({
      section: 'Use 2–20 uppercase letters, digits or hyphens (e.g. 194C, 194IA).',
      description: 'Enter a description for this TDS section.',
      rateBp: 'Enter a TDS rate from 0% to 30%.',
      singleBillThresholdPaise: 'Enter an amount of zero or more.',
      annualThresholdPaise: 'Enter an amount of zero or more.',
    });
  });

  it('produces readable audit views', () => {
    expect(tdsSectionAuditView(makeConfig())).toEqual({
      section: '194C',
      description: 'Contractors and subcontractors',
      rate: '2%',
      singleBillThreshold: '₹30,000.00',
      annualThreshold: '₹1,00,000.00',
      status: 'Active',
    });
  });
});

describe('evaluateTdsThreshold', () => {
  const sec194C = makeConfig();

  it('stays untriggered at or below single and annual thresholds', () => {
    expect(
      evaluateTdsThreshold({
        config: sec194C,
        partyFyCumulativeGrossPaise: 0,
        currentBillSubtotalPaise: 2_500_000, // ₹25,000
      }),
    ).toMatchObject({
      configured: true,
      triggered: false,
      reason: 'none',
      suggestedRateBp: 200,
      suggestedTdsPaise: 0,
    });

    // Strict > boundary: exact ₹30,000 single and exact ₹1,00,000 cumulative do not trigger
    expect(
      evaluateTdsThreshold({
        config: sec194C,
        partyFyCumulativeGrossPaise: 7_000_000, // ₹70,000
        currentBillSubtotalPaise: 3_000_000, // ₹30,000 -> cumulative ₹1,00,000
      }),
    ).toMatchObject({
      triggered: false,
      reason: 'none',
      cumulativeGrossPaise: 10_000_000,
      suggestedTdsPaise: 0,
    });
  });

  it('triggers on single-bill threshold crossing', () => {
    expect(
      evaluateTdsThreshold({
        config: sec194C,
        partyFyCumulativeGrossPaise: 0,
        currentBillSubtotalPaise: 3_000_001, // ₹30,000.01
      }),
    ).toMatchObject({
      triggered: true,
      reason: 'single_bill',
      suggestedRateBp: 200,
      suggestedTdsPaise: 60_000,
    });
  });

  it('triggers on annual aggregate crossing even when current bill is under single threshold', () => {
    // 3 prior below-threshold bills of ₹25,000 (₹75,000 total) + current bill ₹28,000 = ₹1,03,000
    expect(
      evaluateTdsThreshold({
        config: sec194C,
        partyFyCumulativeGrossPaise: 7_500_000,
        currentBillSubtotalPaise: 2_800_000,
      }),
    ).toMatchObject({
      triggered: true,
      reason: 'annual_aggregate',
      priorFyGrossPaise: 7_500_000,
      cumulativeGrossPaise: 10_300_000,
      suggestedRateBp: 200,
      suggestedTdsPaise: 56_000, // 2% of ₹28,000 = ₹560
    });
  });

  it('reports both when single-bill and annual aggregate thresholds are exceeded together', () => {
    expect(
      evaluateTdsThreshold({
        config: sec194C,
        partyFyCumulativeGrossPaise: 7_500_000,
        currentBillSubtotalPaise: 3_500_000,
      }),
    ).toMatchObject({
      triggered: true,
      reason: 'both',
      suggestedTdsPaise: 70_000,
    });
  });

  it('handles annual-only sections (single=0) and zero-threshold custom sections', () => {
    const sec194J = makeConfig({
      section: '194J',
      rateBp: 1000,
      singleBillThresholdPaise: 0,
      annualThresholdPaise: 3_000_000,
    });
    expect(
      evaluateTdsThreshold({
        config: sec194J,
        partyFyCumulativeGrossPaise: 0,
        currentBillSubtotalPaise: 2_000_000,
      }),
    ).toMatchObject({ triggered: false, reason: 'none' });
    expect(
      evaluateTdsThreshold({
        config: sec194J,
        partyFyCumulativeGrossPaise: 2_000_000,
        currentBillSubtotalPaise: 1_500_000,
      }),
    ).toMatchObject({ triggered: true, reason: 'annual_aggregate', suggestedTdsPaise: 150_000 });

    const noLimit = makeConfig({
      section: '194O',
      rateBp: 100,
      singleBillThresholdPaise: 0,
      annualThresholdPaise: 0,
    });
    expect(
      evaluateTdsThreshold({
        config: noLimit,
        partyFyCumulativeGrossPaise: 0,
        currentBillSubtotalPaise: 1_000_000,
      }),
    ).toMatchObject({ triggered: true, reason: 'single_bill', suggestedTdsPaise: 10_000 });
    expect(
      evaluateTdsThreshold({
        config: noLimit,
        partyFyCumulativeGrossPaise: 0,
        currentBillSubtotalPaise: 0,
      }),
    ).toMatchObject({ triggered: false, reason: 'none' });
  });

  it('never triggers for inactive or unconfigured sections', () => {
    expect(
      evaluateTdsThreshold({
        config: makeConfig({ active: false }),
        partyFyCumulativeGrossPaise: 50_000_000,
        currentBillSubtotalPaise: 10_000_000,
      }),
    ).toMatchObject({ triggered: false, reason: 'none', suggestedTdsPaise: 0 });

    expect(
      evaluateTdsThreshold({
        config: null,
        partyFyCumulativeGrossPaise: 50_000_000,
        currentBillSubtotalPaise: 10_000_000,
      }),
    ).toMatchObject({ configured: false, triggered: false, suggestedTdsPaise: 0 });
  });
});

describe('buildPartyTdsSummary', () => {
  const sampleBills: TdsSummaryBillInput[] = [
    {
      id: 'b-0',
      partyId: 'p-1',
      partyCode: 'SUB-01',
      partyName: 'Alpha Civil',
      partyPan: 'AAACA1234A',
      supplierInvoiceNumber: 'AC/001',
      invoiceDate: '2026-06-01',
      tdsSection: null,
      tdsRateBp: 0,
      subtotalPaise: 2_500_000,
      taxPaise: 450_000,
      totalPaise: 2_950_000,
      tdsPaise: 0,
    },
    {
      id: 'b-1',
      partyId: 'p-1',
      partyCode: 'SUB-01',
      partyName: 'Alpha Civil',
      partyPan: 'AAACA1234A',
      supplierInvoiceNumber: 'AC/004',
      invoiceDate: '2026-09-15',
      tdsSection: '194C',
      tdsRateBp: 200,
      subtotalPaise: 2_800_000,
      taxPaise: 504_000,
      totalPaise: 3_304_000,
      tdsPaise: 56_000,
    },
    {
      id: 'b-2',
      partyId: 'p-1',
      partyCode: 'SUB-01',
      partyName: 'Alpha Civil',
      partyPan: 'AAACA1234A',
      supplierInvoiceNumber: 'AC/005',
      invoiceDate: '2026-10-10',
      tdsSection: '194J',
      tdsRateBp: 1000,
      subtotalPaise: 5_000_000,
      taxPaise: 900_000,
      totalPaise: 5_900_000,
      tdsPaise: 500_000,
    },
    {
      id: 'b-3',
      partyId: 'p-2',
      partyCode: 'CON-02',
      partyName: 'Beta Earthmovers',
      partyPan: 'AAACB5678B',
      supplierInvoiceNumber: 'BE/010',
      invoiceDate: '2026-10-20',
      tdsSection: '194C',
      tdsRateBp: 200,
      subtotalPaise: 4_000_000,
      taxPaise: 720_000,
      totalPaise: 4_720_000,
      tdsPaise: 80_000,
      deductionsPaise: 200_000,
    },
  ];

  it('aggregates TDS-bearing bills by party and section and matches grand totals', () => {
    const summary = buildPartyTdsSummary({
      bills: sampleBills,
      configs: [makeConfig()],
    });

    expect(summary.bills).toHaveLength(3);
    expect(summary.partyRows).toEqual([
      {
        partyId: 'p-2',
        partyLabel: 'CON-02 · Beta Earthmovers',
        partyPan: 'AAACB5678B',
        sections: ['194C'],
        billCount: 1,
        totalGrossSubtotalPaise: 4_000_000,
        totalTaxPaise: 720_000,
        totalBillAmountPaise: 4_720_000,
        totalTdsPaise: 80_000,
        totalNetPayablePaise: 4_440_000, // 4,720,000 - 80,000 - 200,000
        effectiveRateBp: 200,
      },
      {
        partyId: 'p-1',
        partyLabel: 'SUB-01 · Alpha Civil',
        partyPan: 'AAACA1234A',
        sections: ['194C', '194J'],
        billCount: 2,
        totalGrossSubtotalPaise: 7_800_000,
        totalTaxPaise: 1_404_000,
        totalBillAmountPaise: 9_204_000,
        totalTdsPaise: 556_000,
        totalNetPayablePaise: 8_648_000,
        effectiveRateBp: 713,
      },
    ]);
    expect(summary.partySectionRows).toHaveLength(3);
    expect(summary.totals).toEqual({
      partyCount: 2,
      billCount: 3,
      totalGrossSubtotalPaise: 11_800_000,
      totalTaxPaise: 2_124_000,
      totalBillAmountPaise: 13_924_000,
      totalTdsPaise: 636_000,
      totalNetPayablePaise: 13_088_000,
    });
  });

  it('applies date, party, and case-insensitive section filters', () => {
    const bySection = buildPartyTdsSummary({
      bills: sampleBills,
      filters: { section: ' 194c ' },
    });
    expect(bySection.totals.billCount).toBe(2);
    expect(bySection.totals.totalTdsPaise).toBe(136_000);

    const byDateAndParty = buildPartyTdsSummary({
      bills: sampleBills,
      filters: { from: '2026-10-01', to: '2026-10-31', partyId: 'p-1' },
    });
    expect(byDateAndParty.totals.billCount).toBe(1);
    expect(byDateAndParty.totals.totalTdsPaise).toBe(500_000);
  });
});

describe('validateBill with company-configured TDS sections', () => {
  const bill: BillInput = {
    partyId: 'p1',
    supplierInvoiceNumber: 'INV-1',
    invoiceDate: '2026-10-01',
    dueDate: '2026-10-31',
    narration: '',
    lines: [
      {
        description: 'E-commerce supply',
        ledgerId: 'l1',
        quantityMilli: 1000,
        ratePaise: 100_000,
        taxRate: 18,
      },
    ],
    tdsSection: '194O',
    tdsRateBp: 100,
  };

  it('rejects unconfigured custom sections by default and accepts them when allowed', () => {
    expect(validateBill(bill)).toEqual({ tdsSection: 'Choose the TDS section.' });
    expect(validateBill(bill, { allowedTdsSections: ['194O'] })).toEqual({});
  });
});
