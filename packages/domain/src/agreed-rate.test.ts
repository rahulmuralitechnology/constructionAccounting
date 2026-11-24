import { describe, expect, it } from 'vitest';
import {
  agreedRateAmountPaise,
  buildAgreedRateBillingPreview,
  isWorkEntryEligibleForBilling,
  validateAgreedRateBilling,
  validateAgreedRateSelection,
  validateRateSchedule,
  validateWorkEntry,
  workEntryApprovalError,
  type ProjectRateSchedule,
  type ProjectWorkEntry,
} from './agreed-rate';

const rupee = (n: number) => Math.round(n * 100);

function makeSchedule(overrides: Partial<ProjectRateSchedule> = {}): ProjectRateSchedule {
  return {
    id: 'sched-1',
    companyId: 'comp-1',
    projectId: 'proj-1',
    itemName: 'Retaining Wall Masonry',
    unit: 'Units',
    ratePaise: rupee(2_500),
    ledgerId: 'led-income',
    ledgerName: 'Contract Revenue',
    taxRate: 18,
    active: true,
    createdAt: '2026-11-19T00:00:00.000Z',
    updatedAt: '2026-11-19T00:00:00.000Z',
    ...overrides,
  };
}

function makeWorkEntry(overrides: Partial<ProjectWorkEntry> = {}): ProjectWorkEntry {
  const quantityMilli = overrides.quantityMilli ?? 40_000;
  const ratePaise = overrides.ratePaise ?? rupee(2_500);
  return {
    id: 'entry-1',
    companyId: 'comp-1',
    projectId: 'proj-1',
    siteId: 'site-1',
    siteCode: 'SITE-A',
    siteName: 'Block A',
    rateScheduleId: 'sched-1',
    itemName: 'Retaining Wall Masonry',
    unit: 'Units',
    ratePaise,
    defaultLedgerId: 'led-income',
    defaultTaxRate: 18,
    workDate: '2026-11-19',
    description: 'Sector 4 perimeter wall',
    quantityMilli,
    amountPaise: agreedRateAmountPaise(quantityMilli, ratePaise),
    status: 'approved',
    isBillable: true,
    billedInvoiceId: null,
    billedInvoiceNumber: null,
    approvedAt: '2026-11-19T01:00:00.000Z',
    createdAt: '2026-11-19T00:00:00.000Z',
    updatedAt: '2026-11-19T01:00:00.000Z',
    ...overrides,
  };
}

describe('F5.12 agreed-rate billing domain logic', () => {
  it('computes Ex 9 amount: 40 units × ₹2,500 = ₹1,00,000 pre-tax + 18% GST = ₹1,18,000', () => {
    expect(agreedRateAmountPaise(40_000, rupee(2_500))).toBe(rupee(100_000));
    expect(agreedRateAmountPaise(2_500, rupee(3_000))).toBe(rupee(7_500));

    const entry = makeWorkEntry();
    const preview = buildAgreedRateBillingPreview([entry]);
    expect(preview.entryCount).toBe(1);
    expect(preview.subtotalPaise).toBe(rupee(100_000));
    expect(preview.taxPaise).toBe(rupee(18_000));
    expect(preview.cgstPaise).toBe(rupee(9_000));
    expect(preview.sgstPaise).toBe(rupee(9_000));
    expect(preview.igstPaise).toBe(0);
    expect(preview.totalPaise).toBe(rupee(118_000));

    const interStatePreview = buildAgreedRateBillingPreview([entry], { interState: true });
    expect(interStatePreview.igstPaise).toBe(rupee(18_000));
    expect(interStatePreview.cgstPaise).toBe(0);
  });

  it('validates rate schedules', () => {
    expect(
      validateRateSchedule({
        itemName: 'Site Engineer Day Rate',
        unit: 'Days',
        ratePaise: rupee(4_500),
        taxRate: 18,
      }),
    ).toEqual({});

    expect(
      validateRateSchedule({
        itemName: '',
        unit: '',
        ratePaise: 0,
        taxRate: 7,
      }),
    ).toMatchObject({
      itemName: expect.any(String),
      unit: expect.any(String),
      ratePaise: expect.any(String),
      taxRate: expect.any(String),
    });
  });

  it('validates work entries and blocks closed projects, closed sites, and inactive schedules', () => {
    const schedules = [
      makeSchedule(),
      makeSchedule({ id: 'sched-inactive', itemName: 'Old Item', active: false }),
    ];
    const sites = [
      { id: 'site-1', status: 'active' as const },
      { id: 'site-closed', status: 'closed' as const },
    ];

    expect(
      validateWorkEntry(
        {
          rateScheduleId: 'sched-1',
          siteId: 'site-1',
          workDate: '2026-11-19',
          quantityMilli: 40_000,
        },
        schedules,
        sites,
        { projectStatus: 'active' },
      ),
    ).toEqual({});

    expect(
      validateWorkEntry(
        {
          rateScheduleId: 'sched-1',
          siteId: 'site-1',
          workDate: '2026-11-19',
          quantityMilli: 1_000,
        },
        schedules,
        sites,
        { projectStatus: 'closed' },
      ),
    ).toMatchObject({ form: expect.any(String) });

    expect(
      validateWorkEntry(
        {
          rateScheduleId: 'sched-inactive',
          siteId: 'site-closed',
          workDate: '2026-02-30',
          quantityMilli: 0,
        },
        schedules,
        sites,
      ),
    ).toMatchObject({
      rateScheduleId: expect.any(String),
      siteId: expect.any(String),
      workDate: expect.any(String),
      quantityMilli: expect.any(String),
    });
  });

  it('allows billing only approved, billable, unbilled entries', () => {
    const okEntry = makeWorkEntry({ id: 'e-ok' });
    const draftEntry = makeWorkEntry({ id: 'e-draft', status: 'draft' });
    const nonBillableEntry = makeWorkEntry({ id: 'e-nb', isBillable: false });
    const billedEntry = makeWorkEntry({
      id: 'e-billed',
      billedInvoiceId: 'inv-1',
      billedInvoiceNumber: 'INV-00001',
    });

    expect(isWorkEntryEligibleForBilling(okEntry)).toBe(true);
    expect(isWorkEntryEligibleForBilling(draftEntry)).toBe(false);
    expect(isWorkEntryEligibleForBilling(nonBillableEntry)).toBe(false);
    expect(isWorkEntryEligibleForBilling(billedEntry)).toBe(false);

    expect(workEntryApprovalError(draftEntry)).toBeNull();
    expect(workEntryApprovalError(okEntry)).toBe('This work entry is already approved.');
    expect(workEntryApprovalError(billedEntry)).toBe('This work entry is already billed.');

    const byId = new Map([
      ['e-ok', okEntry],
      ['e-draft', draftEntry],
      ['e-nb', nonBillableEntry],
      ['e-billed', billedEntry],
    ]);

    expect(validateAgreedRateSelection([], byId).fieldErrors.workEntryIds).toBeTruthy();
    expect(validateAgreedRateSelection(['e-draft'], byId).conflictMessage).toBeTruthy();
    expect(validateAgreedRateSelection(['e-nb'], byId).fieldErrors.workEntryIds).toContain(
      'non-billable',
    );
    expect(validateAgreedRateSelection(['e-billed'], byId).conflictMessage).toContain('INV-00001');
  });

  it('builds a valid agreed-rate invoice input using schedule defaults or overrides, and requires client', () => {
    const unitEntry = makeWorkEntry({ id: 'e-1' });
    const dayEntry = makeWorkEntry({
      id: 'e-2',
      rateScheduleId: 'sched-2',
      itemName: 'Excavator Crew',
      unit: 'Days',
      ratePaise: rupee(5_000),
      quantityMilli: 2_500,
      defaultLedgerId: null,
      defaultTaxRate: 12,
      workDate: '2026-11-20',
      description: 'Trenching',
    });

    // Missing client fails
    const noClient = validateAgreedRateBilling(
      [unitEntry],
      {
        workEntryIds: ['e-1'],
        invoiceDate: '2026-11-19',
        dueDate: '2026-12-04',
      },
      { id: 'proj-1', clientId: null },
    );
    expect(noClient.fieldErrors.partyId).toBeTruthy();
    expect(noClient.invoiceInput).toBeNull();

    // Missing ledger when schedule has no default ledger fails unless supplied
    const noLedger = validateAgreedRateBilling(
      [dayEntry],
      {
        workEntryIds: ['e-2'],
        partyId: 'party-1',
        invoiceDate: '2026-11-20',
        dueDate: '2026-12-05',
      },
      { id: 'proj-1', clientId: null },
    );
    expect(noLedger.fieldErrors.incomeLedgerId).toBeTruthy();
    expect(noLedger.invoiceInput).toBeNull();

    // Multi-unit billing (Units + Days) with supplied ledger override succeeds
    const valid = validateAgreedRateBilling(
      [unitEntry, dayEntry],
      {
        workEntryIds: ['e-1', 'e-2'],
        incomeLedgerId: 'led-override',
        invoiceDate: '2026-11-20',
        dueDate: '2026-12-05',
        narration: 'Progress claim 1',
      },
      { id: 'proj-1', clientId: 'client-1' },
    );
    expect(valid.fieldErrors).toEqual({});
    expect(valid.invoiceInput).not.toBeNull();
    expect(valid.invoiceInput!.partyId).toBe('client-1');
    expect(valid.invoiceInput!.lines).toHaveLength(2);
    expect(valid.preview.subtotalPaise).toBe(rupee(100_000) + rupee(12_500));
    expect(valid.invoiceInput!.lines[0]!.taxRate).toBe(18);
    expect(valid.invoiceInput!.lines[1]!.taxRate).toBe(12);
  });
});
