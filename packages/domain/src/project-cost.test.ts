import { describe, expect, it } from 'vitest';

import type { ProjectDetail } from './project';
import {
  buildProjectCostSummary,
  collectProjectCosts,
  resolveProjectCostCategory,
  UNASSIGNED_PROJECT_SITE_FILTER,
  type ProjectCostInputs,
  type ProjectCostPettyCashFundInput,
} from './project-cost';
import type { Voucher } from './voucher';

function makeProject(): ProjectDetail {
  return {
    id: 'proj-1',
    companyId: 'comp-1',
    code: 'PRJ-01',
    name: 'NH-48 Flyover Package',
    status: 'active',
    clientId: null,
    clientName: null,
    location: 'Bengaluru',
    managerUserId: null,
    managerName: null,
    contractValuePaise: 500_000_000,
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    notes: '',
    budgets: {
      labour: 60_000_000,
      subcontractor: 80_000_000,
      material: 120_000_000,
      equipment: 35_000_000,
      travel: 10_000_000,
      other: 15_000_000,
    },
    totalBudgetPaise: 320_000_000,
    siteCount: 2,
    createdAt: '2026-04-01T00:00:00Z',
    attendance: [],
    sites: [
      {
        id: 'site-1',
        projectId: 'proj-1',
        code: 'S1',
        name: 'Pier P1',
        location: 'KM 12',
        managerUserId: null,
        managerName: null,
        status: 'active',
        active: true,
        createdAt: '2026-04-01T00:00:00Z',
      },
      {
        id: 'site-2',
        projectId: 'proj-1',
        code: 'S2',
        name: 'Pier P2',
        location: 'KM 14',
        managerUserId: null,
        managerName: null,
        status: 'active',
        active: true,
        createdAt: '2026-04-01T00:00:00Z',
      },
    ],
    members: [],
  };
}

function makeVoucher(overrides: Partial<Voucher> & { id: string }): Voucher {
  return {
    id: overrides.id,
    type: overrides.type ?? 'journal',
    status: overrides.status ?? 'posted',
    number: overrides.number ?? `JV-${overrides.id}`,
    voucherDate: overrides.voucherDate ?? '2026-06-15',
    narration: overrides.narration ?? 'Journal entry',
    totalPaise: overrides.totalPaise ?? 10_000,
    postedAt: overrides.postedAt ?? '2026-06-15T10:00:00Z',
    reversalOf: overrides.reversalOf ?? null,
    reversedBy: overrides.reversedBy ?? null,
    lateEntry: overrides.lateEntry ?? null,
    lines: overrides.lines ?? [],
  };
}

describe('resolveProjectCostCategory', () => {
  it('prioritises explicit costCategory over ledger costCategory, party type, and keywords', () => {
    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        explicitCategory: 'equipment',
        ledgerCostCategory: 'material',
        partyType: 'labour_contractor',
        ledgerName: 'Site Labour',
        description: 'Cement purchase',
      }),
    ).toEqual({ category: 'equipment', explicit: true });
  });

  it('uses ledger costCategory when document explicitCategory is absent', () => {
    expect(
      resolveProjectCostCategory({
        sourceType: 'office_expense',
        explicitCategory: null,
        ledgerCostCategory: 'equipment',
        expenseCategoryName: 'Site Miscellaneous',
        ledgerName: 'General Expenses',
        description: 'Generator diesel',
      }),
    ).toEqual({ category: 'equipment', explicit: false });
  });

  it('classifies TA/DA expense claims as travel', () => {
    expect(
      resolveProjectCostCategory({
        sourceType: 'expense_claim',
        description: 'Site inspection visit',
      }),
    ).toEqual({ category: 'travel', explicit: false });
  });

  it('classifies bills by party type and keyword rules deterministically', () => {
    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        partyType: 'labour_contractor',
        ledgerName: 'Direct Expenses',
        description: 'Monthly bar-bending gang',
      }).category,
    ).toBe('labour');

    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        partyType: 'subcontractor',
        ledgerName: 'Direct Expenses',
        description: 'RA Bill 01 piling works',
      }).category,
    ).toBe('subcontractor');

    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        partyType: 'supplier',
        ledgerName: 'Machinery Hire Charges',
        description: 'Hydra crane hire for girders',
      }).category,
    ).toBe('equipment');

    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        partyType: 'supplier',
        ledgerName: 'Direct Purchases',
        description: 'OPC 53 Grade Cement 400 bags',
      }).category,
    ).toBe('material');

    expect(
      resolveProjectCostCategory({
        sourceType: 'bill',
        partyType: 'customer',
        ledgerName: 'Testing Charges',
        description: 'Cube strength lab fee',
      }).category,
    ).toBe('other');
  });

  it('classifies office expenses, petty cash, and standalone vouchers by category/ledger/description', () => {
    expect(
      resolveProjectCostCategory({
        sourceType: 'petty_cash',
        expenseCategoryName: 'Local Conveyance',
        description: 'Auto fare to municipal office',
      }).category,
    ).toBe('travel');

    expect(
      resolveProjectCostCategory({
        sourceType: 'office_expense',
        expenseCategoryName: 'Site Welfare',
        description: 'Drinking water cans & tea',
      }).category,
    ).toBe('other');

    expect(
      resolveProjectCostCategory({
        sourceType: 'voucher',
        ledgerName: 'Daily Muster Wages',
        description: 'Casual labour settlement',
      }).category,
    ).toBe('labour');
  });
});

describe('collectProjectCosts & buildProjectCostSummary', () => {
  const baseLedgers: NonNullable<ProjectCostInputs['ledgers']> = [
    { id: 'led-mat', name: 'Construction Materials', nature: 'expense', costCategory: null },
    { id: 'led-direct', name: 'Direct Site Works', nature: 'expense', costCategory: null },
    {
      id: 'led-equip',
      name: 'Plant & Machinery Hire',
      nature: 'expense',
      costCategory: 'equipment',
    },
    { id: 'led-travel', name: 'Travelling & Conveyance', nature: 'expense', costCategory: null },
    { id: 'led-misc', name: 'Site Sundry Expenses', nature: 'expense', costCategory: null },
    { id: 'led-asset', name: 'Fixed Asset — Tower Crane', nature: 'asset', costCategory: null },
    { id: 'led-bank', name: 'HDFC Current Account', nature: 'asset', costCategory: null },
    { id: 'led-ap', name: 'Accounts Payable', nature: 'liability', costCategory: null },
  ];

  const baseParties: NonNullable<ProjectCostInputs['parties']> = [
    { id: 'p-sup', code: 'SUP-01', name: 'UltraTech Supplies', type: 'supplier' },
    { id: 'p-lab', code: 'LAB-01', name: 'Ramesh Labour Gang', type: 'labour_contractor' },
    { id: 'p-sub', code: 'SUB-01', name: 'Apex Piling Subcontractors', type: 'subcontractor' },
    { id: 'p-emp', code: 'EMP-01', name: 'Kiran Rao', type: 'employee' },
  ];

  it('collects all 6 cost categories across posted documents with zero double-counting', () => {
    const project = makeProject();

    const pettyCashFund: ProjectCostPettyCashFundInput = {
      id: 'fund-1',
      name: 'Pier P2 Site Imprest',
      custodianId: 'p-emp',
      custodianCode: 'EMP-01',
      custodianName: 'Kiran Rao',
      projectId: 'proj-1',
      siteId: 'site-2',
      entries: [
        {
          id: 'pce-float',
          companyId: 'comp-1',
          fundId: 'fund-1',
          entryType: 'float',
          entryNumber: 'PCF-001',
          entryDate: '2026-06-01',
          amountPaise: 5_000_000,
          mode: 'bank_transfer',
          reference: '',
          sourceLedgerId: 'led-bank',
          sourceLedgerName: 'HDFC Current Account',
          payeeName: '',
          partyId: null,
          partyName: null,
          categoryId: null,
          categoryName: null,
          expenseLedgerId: null,
          expenseLedgerName: null,
          description: 'Initial float',
          narration: 'Initial float',
          departmentId: null,
          departmentName: null,
          projectId: 'proj-1',
          projectName: project.name,
          siteId: 'site-2',
          siteName: 'Pier P2',
          costCategory: null,
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          voucher: { id: 'v-pc-float', number: 'PAY-001' },
          createdAt: '2026-06-01T09:00:00Z',
        },
        {
          id: 'pce-exp-1',
          companyId: 'comp-1',
          fundId: 'fund-1',
          entryType: 'expense',
          entryNumber: 'PCV-001',
          entryDate: '2026-06-08',
          amountPaise: 350_000,
          mode: null,
          reference: 'CASH-11',
          sourceLedgerId: null,
          sourceLedgerName: null,
          payeeName: 'Gate Security Tea Stall',
          partyId: null,
          partyName: null,
          categoryId: 'cat-misc',
          categoryName: 'Site Welfare',
          expenseLedgerId: 'led-misc',
          expenseLedgerName: 'Site Sundry Expenses',
          description: 'Drinking water & refreshments',
          narration: 'Drinking water & refreshments',
          departmentId: null,
          departmentName: null,
          projectId: null, // Inherits projectId & siteId from fund!
          projectName: null,
          siteId: null,
          siteName: null,
          costCategory: null,
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          voucher: { id: 'v-pc-exp-1', number: 'JV-PC-001' },
          createdAt: '2026-06-08T12:00:00Z',
        },
      ],
    };

    const inputs: ProjectCostInputs = {
      project,
      sites: [
        { id: 'site-1', code: 'S1', name: 'Pier P1', projectId: 'proj-1', active: true },
        { id: 'site-2', code: 'S2', name: 'Pier P2', projectId: 'proj-1', active: true },
        {
          id: 'site-other',
          code: 'S9',
          name: 'Other Project Site',
          projectId: 'proj-2',
          active: true,
        },
      ],
      ledgers: baseLedgers,
      parties: baseParties,
      bills: [
        {
          id: 'bill-mat',
          partyId: 'p-sup',
          partyName: 'UltraTech Supplies',
          supplierInvoiceNumber: 'INV-MAT-101',
          invoiceDate: '2026-06-03',
          status: 'posted',
          lines: [
            {
              lineNo: 1,
              description: 'TMT Fe550D Steel Bars',
              ledgerId: 'led-mat',
              ledgerName: 'Construction Materials',
              amountPaise: 10_000_000, // ₹1,00,000 pre-tax
              projectId: 'proj-1',
              siteId: 'site-1',
              costCategory: null,
            },
            {
              // Asset purchase on same bill should NOT be counted as expense cost
              lineNo: 2,
              description: 'Capitalised Crane Attachment',
              ledgerId: 'led-asset',
              ledgerName: 'Fixed Asset — Tower Crane',
              amountPaise: 25_000_000,
              projectId: 'proj-1',
              siteId: 'site-1',
              costCategory: null,
            },
          ],
          debitNotes: [
            {
              id: 'dn-1',
              noteDate: '2026-06-05',
              reason: 'Damaged bundle returned',
              returnLedgerId: 'led-mat',
              returnLedgerName: 'Construction Materials',
              amountPaise: 1_000_000, // -₹10,000 pre-tax adjustment
              voucher: { id: 'v-dn-1', number: 'JV-DN-001' },
            },
          ],
          voucher: { id: 'v-bill-mat', number: 'PUR-001' },
        },
        {
          id: 'bill-lab-sub',
          partyId: 'p-lab',
          partyName: 'Ramesh Labour Gang',
          supplierInvoiceNumber: 'LAB-RA-01',
          invoiceDate: '2026-06-06',
          status: 'posted',
          lines: [
            {
              lineNo: 1,
              description: 'Shuttering & bar-bending labour',
              ledgerId: 'led-direct',
              ledgerName: 'Direct Site Works',
              amountPaise: 4_500_000, // ₹45,000 -> labour via partyType
              projectId: null, // Site-only tag: inferred to proj-1 via site-1!
              siteId: 'site-1',
              costCategory: null,
            },
            {
              lineNo: 2,
              description: 'Excavator hire included in bill',
              ledgerId: 'led-direct',
              ledgerName: 'Direct Site Works',
              amountPaise: 2_000_000, // ₹20,000 -> explicit override to equipment
              projectId: 'proj-1',
              siteId: 'site-2',
              costCategory: 'equipment',
            },
          ],
          debitNotes: [],
          voucher: { id: 'v-bill-lab', number: 'PUR-002' },
        },
        {
          id: 'bill-sub',
          partyId: 'p-sub',
          partyName: 'Apex Piling Subcontractors',
          supplierInvoiceNumber: 'SUB-RA-01',
          invoiceDate: '2026-06-07',
          status: 'posted',
          lines: [
            {
              lineNo: 1,
              description: 'Bored cast-in-situ piling',
              ledgerId: 'led-direct',
              ledgerName: 'Direct Site Works',
              amountPaise: 15_000_000, // ₹1,50,000 -> subcontractor
              projectId: 'proj-1',
              siteId: 'site-2',
              costCategory: null,
            },
          ],
          debitNotes: [],
          voucher: { id: 'v-bill-sub', number: 'PUR-003' },
        },
        {
          // Draft bill must be excluded!
          id: 'bill-draft',
          partyId: 'p-sup',
          partyName: 'UltraTech Supplies',
          supplierInvoiceNumber: 'DRAFT-999',
          invoiceDate: '2026-06-09',
          status: 'draft',
          lines: [
            {
              lineNo: 1,
              description: 'Unposted cement bill',
              ledgerId: 'led-mat',
              ledgerName: 'Construction Materials',
              amountPaise: 9_900_000,
              projectId: 'proj-1',
              siteId: 'site-1',
              costCategory: null,
            },
          ],
          debitNotes: [],
          voucher: null,
        },
      ],
      officeExpenses: [
        {
          id: 'exp-1',
          expenseNumber: 'EXP-001',
          expenseDate: '2026-06-10',
          categoryId: 'cat-hire',
          categoryName: 'Equipment Rental',
          expenseLedgerId: 'led-equip',
          expenseLedgerName: 'Plant & Machinery Hire',
          partyId: null,
          partyName: null,
          vendorName: 'Metro GenSet Rentals',
          payeeLabel: 'Metro GenSet Rentals',
          description: '125 kVA DG set hire',
          status: 'posted',
          amountPaise: 1_200_000, // ₹12,000 pre-tax -> equipment
          projectId: 'proj-1',
          siteId: null, // Project-wide (unassigned site)
          costCategory: null,
          voucher: { id: 'v-exp-1', number: 'PAY-EXP-001' },
        },
        {
          // Approved (not yet posted) office expense must be excluded
          id: 'exp-approved',
          expenseNumber: 'EXP-002',
          expenseDate: '2026-06-10',
          categoryId: 'cat-hire',
          categoryName: 'Equipment Rental',
          expenseLedgerId: 'led-equip',
          expenseLedgerName: 'Plant & Machinery Hire',
          partyId: null,
          partyName: null,
          vendorName: 'Pending Vendor',
          payeeLabel: 'Pending Vendor',
          description: 'Not posted yet',
          status: 'approved',
          amountPaise: 800_000,
          projectId: 'proj-1',
          siteId: 'site-1',
          costCategory: null,
          voucher: null,
        },
      ],
      expenseClaims: [
        {
          id: 'clm-1',
          claimNumber: 'CLM-001',
          employeeId: 'p-emp',
          employeeCode: 'EMP-01',
          employeeName: 'Kiran Rao',
          fromDate: '2026-06-11',
          toDate: '2026-06-12',
          purpose: 'Highway alignment survey',
          origin: 'Bengaluru',
          destination: 'Tumakuru',
          projectId: 'proj-1',
          siteId: 'site-1',
          totalPaise: 650_000, // ₹6,500 -> travel
          status: 'settled',
          voucher: {
            id: 'v-clm-1',
            number: 'JV-CLM-001',
            type: 'journal',
            voucherDate: '2026-06-12',
          },
          settlementVoucher: {
            id: 'v-clm-settle-1',
            number: 'PAY-CLM-001',
            type: 'payment',
            voucherDate: '2026-06-12',
          },
        },
        {
          // Submitted (unposted) claim must be excluded
          id: 'clm-submitted',
          claimNumber: 'CLM-002',
          employeeId: 'p-emp',
          employeeCode: 'EMP-01',
          employeeName: 'Kiran Rao',
          fromDate: '2026-06-13',
          toDate: '2026-06-13',
          purpose: 'Unposted visit',
          origin: 'Bengaluru',
          destination: 'Mysuru',
          projectId: 'proj-1',
          siteId: 'site-1',
          totalPaise: 400_000,
          status: 'submitted',
          voucher: null,
          settlementVoucher: null,
        },
      ],
      pettyCashFunds: [pettyCashFund],
      vouchers: [
        // Underlying vouchers generated by posted documents above — MUST NOT be double-counted!
        makeVoucher({
          id: 'v-bill-mat',
          type: 'journal',
          number: 'PUR-001',
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-mat',
              ledgerName: 'Construction Materials',
              partyId: null,
              partyName: null,
              debitPaise: 10_000_000,
              creditPaise: 0,
              dimensions: { project: 'proj-1', site: 'site-1' },
              tags: [],
            },
            {
              lineNo: 2,
              ledgerId: 'led-ap',
              ledgerName: 'Accounts Payable',
              partyId: 'p-sup',
              partyName: 'UltraTech Supplies',
              debitPaise: 0,
              creditPaise: 10_000_000,
              dimensions: {},
              tags: [],
            },
          ],
        }),
        makeVoucher({
          id: 'v-clm-1',
          type: 'journal',
          number: 'JV-CLM-001',
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-travel',
              ledgerName: 'Travelling & Conveyance',
              partyId: null,
              partyName: null,
              debitPaise: 650_000,
              creditPaise: 0,
              dimensions: { project: 'proj-1', site: 'site-1' },
              tags: [],
            },
            {
              lineNo: 2,
              ledgerId: 'led-ap',
              ledgerName: 'Accounts Payable',
              partyId: 'p-emp',
              partyName: 'Kiran Rao',
              debitPaise: 0,
              creditPaise: 650_000,
              dimensions: {},
              tags: [],
            },
          ],
        }),
        makeVoucher({
          id: 'v-pc-exp-1',
          type: 'journal',
          number: 'JV-PC-001',
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-misc',
              ledgerName: 'Site Sundry Expenses',
              partyId: null,
              partyName: null,
              debitPaise: 350_000,
              creditPaise: 0,
              dimensions: { project: 'proj-1', site: 'site-2' },
              tags: [],
            },
            {
              lineNo: 2,
              ledgerId: 'led-bank',
              ledgerName: 'HDFC Current Account',
              partyId: null,
              partyName: null,
              debitPaise: 0,
              creditPaise: 350_000,
              dimensions: {},
              tags: [],
            },
          ],
        }),
        // Standalone posted journal adjustment on expense ledger — MUST be included once!
        makeVoucher({
          id: 'v-jv-standalone',
          type: 'journal',
          number: 'JV-ADJ-009',
          voucherDate: '2026-06-14',
          narration: 'Soil cube testing charges accrued',
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-misc',
              ledgerName: 'Site Sundry Expenses',
              partyId: null,
              partyName: null,
              debitPaise: 250_000, // ₹2,500 -> other
              creditPaise: 0,
              dimensions: { project: 'proj-1', site: 'site-1' },
              tags: [],
            },
            {
              lineNo: 2,
              ledgerId: 'led-ap',
              ledgerName: 'Accounts Payable',
              partyId: null,
              partyName: null,
              debitPaise: 0,
              creditPaise: 250_000,
              dimensions: {},
              tags: [],
            },
          ],
        }),
        // Reversed + reversal standalone vouchers — MUST both be excluded!
        makeVoucher({
          id: 'v-orig-rev',
          number: 'JV-REV-1',
          reversedBy: { id: 'v-reversal', number: 'JV-REV-2' },
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-mat',
              ledgerName: 'Construction Materials',
              partyId: null,
              partyName: null,
              debitPaise: 5_000_000,
              creditPaise: 0,
              dimensions: { project: 'proj-1', site: 'site-1' },
              tags: [],
            },
          ],
        }),
        makeVoucher({
          id: 'v-reversal',
          number: 'JV-REV-2',
          reversalOf: { id: 'v-orig-rev', number: 'JV-REV-1' },
          lines: [
            {
              lineNo: 1,
              ledgerId: 'led-mat',
              ledgerName: 'Construction Materials',
              partyId: null,
              partyName: null,
              debitPaise: 0,
              creditPaise: 5_000_000,
              dimensions: { project: 'proj-1', site: 'site-1' },
              tags: [],
            },
          ],
        }),
      ],
    };

    const entries = collectProjectCosts(inputs);
    expect(entries).toHaveLength(9);

    const summary = buildProjectCostSummary(inputs);
    expect(summary.byCategory).toEqual({
      labour: 4_500_000,
      subcontractor: 15_000_000,
      material: 9_000_000, // 10,000,000 bill - 1,000,000 debit note
      equipment: 3_200_000, // 2,000,000 bill line + 1,200,000 office expense
      travel: 650_000, // settled TA/DA claim
      other: 600_000, // 350,000 petty cash + 250,000 standalone JV
    });
    expect(summary.totalCostPaise).toBe(32_950_000);
    expect(summary.totalBudgetPaise).toBe(320_000_000);

    // Per-site breakdown: S1, S2, and Project-wide (no site)
    expect(summary.bySite.map((s) => ({ siteId: s.siteId, totalPaise: s.totalPaise }))).toEqual([
      {
        siteId: 'site-1',
        // 10,000,000 - 1,000,000 + 4,500,000 + 650,000 + 250,000 = 14,400,000
        totalPaise: 14_400_000,
      },
      {
        siteId: 'site-2',
        // 2,000,000 + 15,000,000 + 350,000 = 17,350_000
        totalPaise: 17_350_000,
      },
      {
        siteId: null,
        // 1,200,000 office expense without site
        totalPaise: 1_200_000,
      },
    ]);

    // Filter by site-2
    const site2Summary = buildProjectCostSummary(inputs, { siteId: 'site-2' });
    expect(site2Summary.totalCostPaise).toBe(17_350_000);
    expect(site2Summary.byCategory).toEqual({
      labour: 0,
      subcontractor: 15_000_000,
      material: 0,
      equipment: 2_000_000,
      travel: 0,
      other: 350_000,
    });

    // Filter by unassigned (project-wide) site
    const unassignedSummary = buildProjectCostSummary(inputs, {
      siteId: UNASSIGNED_PROJECT_SITE_FILTER,
    });
    expect(unassignedSummary.totalCostPaise).toBe(1_200_000);
    expect(unassignedSummary.entries.map((e) => e.id)).toEqual(['office_expense:exp-1']);

    // Filter by category + date window
    const filteredCat = buildProjectCostSummary(inputs, {
      category: 'other',
      fromDate: '2026-06-01',
      toDate: '2026-06-10',
    });
    expect(filteredCat.totalCostPaise).toBe(350_000);
    expect(filteredCat.entries.map((e) => e.id)).toEqual(['petty_cash:pce-exp-1']);
  });
});
