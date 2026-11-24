import { describe, expect, it } from 'vitest';
import { buildProjectProfitability } from './project-profitability';
import {
  buildVariationBillingPreview,
  computeApprovedVariationsPaise,
  effectiveContractValuePaise,
  formatVariationNumber,
  isVariationEligibleForBilling,
  nextVariationNumber,
  summarizeProjectVariations,
  validateProjectVariation,
  validateVariationBilling,
  validateVariationRejection,
  validateVariationSelection,
  variationApprovalError,
  variationRejectionError,
  type ProjectVariation,
} from './variation';

const rupee = (n: number) => Math.round(n * 100);

function makeVariation(overrides: Partial<ProjectVariation> = {}): ProjectVariation {
  return {
    id: 'var-1',
    companyId: 'comp-1',
    projectId: 'proj-1',
    variationNumber: 'VAR-00001',
    variationDate: '2026-11-18',
    title: 'Additional basement excavation',
    description: 'Hard rock blasting and extra RCC retaining wall',
    amountPaise: rupee(150_000),
    status: 'approved',
    approvedBy: 'user-approver',
    approvedByName: 'Approver',
    approvedAt: '2026-11-19T01:00:00.000Z',
    rejectedBy: null,
    rejectedByName: null,
    rejectedAt: null,
    rejectionReason: '',
    billedInvoiceId: null,
    billedInvoiceNumber: null,
    createdAt: '2026-11-18T00:00:00.000Z',
    updatedAt: '2026-11-19T01:00:00.000Z',
    ...overrides,
  };
}

describe('F5.15 variations and change orders domain logic', () => {
  it('validates variation request fields and blocks closed projects', () => {
    expect(
      validateProjectVariation(
        {
          variationDate: '2026-11-18',
          title: 'Extra mezzanine slab',
          description: 'Structural change order #4',
          amountPaise: rupee(150_000),
        },
        { projectStatus: 'active' },
      ),
    ).toEqual({});

    expect(
      validateProjectVariation(
        {
          variationDate: '2026-11-18',
          title: 'Post-close variation',
          amountPaise: rupee(50_000),
        },
        { projectStatus: 'closed' },
      ),
    ).toMatchObject({ form: expect.any(String) });

    expect(
      validateProjectVariation({
        variationDate: '2026-02-30',
        title: '   ',
        description: 'a'.repeat(1001),
        amountPaise: 0,
      }),
    ).toMatchObject({
      variationDate: expect.any(String),
      title: expect.any(String),
      description: expect.any(String),
      amountPaise: expect.any(String),
    });

    expect(validateVariationRejection({ rejectionReason: 'Out of scope' })).toEqual({});
    expect(
      validateVariationRejection({ rejectionReason: 'x'.repeat(501) }).rejectionReason,
    ).toBeTruthy();

    expect(formatVariationNumber(1)).toBe('VAR-00001');
    expect(nextVariationNumber([])).toBe('VAR-00001');
    expect(nextVariationNumber(['VAR-00001', 'VAR-00003'])).toBe('VAR-00004');
  });

  it('excludes pending and rejected variations from contract value and includes approved and billed', () => {
    const base = rupee(1_000_000);
    const pending = makeVariation({
      id: 'v-pend',
      variationNumber: 'VAR-00001',
      amountPaise: rupee(150_000),
      status: 'pending',
      approvedBy: null,
      approvedAt: null,
    });
    const rejected = makeVariation({
      id: 'v-rej',
      variationNumber: 'VAR-00002',
      amountPaise: rupee(50_000),
      status: 'rejected',
      approvedBy: null,
      approvedAt: null,
      rejectedBy: 'user-approver',
      rejectedAt: '2026-11-19T02:00:00.000Z',
      rejectionReason: 'Duplicate claim',
    });
    const approved = makeVariation({
      id: 'v-app',
      variationNumber: 'VAR-00003',
      amountPaise: rupee(150_000),
      status: 'approved',
    });
    const billed = makeVariation({
      id: 'v-bill',
      variationNumber: 'VAR-00004',
      amountPaise: rupee(75_000),
      status: 'billed',
      billedInvoiceId: 'inv-1',
      billedInvoiceNumber: 'INV-00001',
    });

    // Pending and rejected alone do not adjust contract value
    expect(computeApprovedVariationsPaise([pending, rejected])).toBe(0);
    expect(effectiveContractValuePaise(base, [pending, rejected])).toBe(rupee(1_000_000));

    // Approved + billed adjust contract value; pending + rejected remain excluded
    const all = [pending, rejected, approved, billed];
    expect(computeApprovedVariationsPaise(all)).toBe(rupee(225_000));
    expect(effectiveContractValuePaise(base, all)).toBe(rupee(1_225_000));

    const summary = summarizeProjectVariations(base, all);
    expect(summary).toEqual({
      baseContractValuePaise: rupee(1_000_000),
      approvedVariationsPaise: rupee(225_000),
      effectiveContractValuePaise: rupee(1_225_000),
      variationCount: 4,
      pendingCount: 1,
      pendingPaise: rupee(150_000),
      rejectedCount: 1,
      rejectedPaise: rupee(50_000),
      approvedUnbilledCount: 1,
      approvedUnbilledPaise: rupee(150_000),
      billedCount: 1,
      billedPaise: rupee(75_000),
    });

    // Profitability wiring matches adjusted contract value
    const prof = buildProjectProfitability({
      contractValuePaise: base,
      approvedVariationsPaise: computeApprovedVariationsPaise(all),
      postedInvoices: [{ id: 'inv-1', status: 'posted', subtotalPaise: rupee(75_000) }],
      postedCreditNotes: [],
      directCostPaise: 0,
      overheads: [],
    });
    expect(prof.effectiveContractValuePaise).toBe(rupee(1_225_000));
    expect(prof.unbilledContractPaise).toBe(rupee(1_150_000));
  });

  it('enforces approval/rejection state transitions and blocks billing of pending, rejected, billed, or no-client', () => {
    const pending = makeVariation({
      id: 'v-pend',
      variationNumber: 'VAR-00001',
      status: 'pending',
      approvedBy: null,
      approvedAt: null,
    });
    const approved = makeVariation({
      id: 'v-app',
      variationNumber: 'VAR-00002',
      status: 'approved',
    });
    const rejected = makeVariation({
      id: 'v-rej',
      variationNumber: 'VAR-00003',
      status: 'rejected',
      approvedBy: null,
      approvedAt: null,
      rejectedBy: 'user-approver',
      rejectedAt: '2026-11-19T02:00:00.000Z',
    });
    const billed = makeVariation({
      id: 'v-bill',
      variationNumber: 'VAR-00004',
      status: 'billed',
      billedInvoiceId: 'inv-1',
      billedInvoiceNumber: 'INV-00001',
    });

    expect(isVariationEligibleForBilling(pending)).toBe(false);
    expect(isVariationEligibleForBilling(rejected)).toBe(false);
    expect(isVariationEligibleForBilling(billed)).toBe(false);
    expect(isVariationEligibleForBilling(approved)).toBe(true);

    expect(variationApprovalError(pending)).toBeNull();
    expect(variationApprovalError(approved)).toContain('already approved');
    expect(variationApprovalError(rejected)).toContain('Rejected');
    expect(variationApprovalError(billed)).toContain('already billed');

    expect(variationRejectionError(pending)).toBeNull();
    expect(variationRejectionError(approved)).toContain('Approved');
    expect(variationRejectionError(rejected)).toContain('already rejected');
    expect(variationRejectionError(billed)).toContain('Billed');

    const byId = new Map([
      [pending.id, pending],
      [approved.id, approved],
      [rejected.id, rejected],
      [billed.id, billed],
    ]);

    expect(validateVariationSelection([], byId).fieldErrors.variationIds).toBeTruthy();
    expect(validateVariationSelection(['v-pend'], byId).conflictMessage).toContain(
      'pending approval',
    );
    expect(validateVariationSelection(['v-rej'], byId).conflictMessage).toContain('rejected');
    expect(validateVariationSelection(['v-bill'], byId).conflictMessage).toContain('INV-00001');
    expect(
      validateVariationSelection(['v-app'], byId, { clientId: null }).fieldErrors.partyId,
    ).toContain('Assign a client');
    expect(validateVariationSelection(['v-app'], byId, { clientId: 'client-1' })).toMatchObject({
      fieldErrors: {},
      conflictMessage: null,
    });
  });

  it('computes billing preview with GST and supports unlocking after invoice rejection', () => {
    const var1 = makeVariation({
      id: 'v-1',
      variationNumber: 'VAR-00001',
      amountPaise: rupee(150_000),
      status: 'approved',
    });

    const preview = buildVariationBillingPreview([var1], {
      incomeLedgerId: 'led-income',
      taxRate: 18,
    });
    expect(preview.variationCount).toBe(1);
    expect(preview.subtotalPaise).toBe(rupee(150_000));
    expect(preview.cgstPaise).toBe(rupee(13_500));
    expect(preview.sgstPaise).toBe(rupee(13_500));
    expect(preview.igstPaise).toBe(0);
    expect(preview.taxPaise).toBe(rupee(27_000));
    expect(preview.totalPaise).toBe(rupee(177_000));

    // When a variation invoice is rejected, the variation returns to approved + null billedInvoiceId
    const unlocked: ProjectVariation = {
      ...var1,
      status: 'approved',
      billedInvoiceId: null,
      billedInvoiceNumber: null,
    };
    const billing = validateVariationBilling(
      [unlocked],
      {
        variationIds: [unlocked.id],
        incomeLedgerId: 'led-income',
        taxRate: 18,
        invoiceDate: '2026-11-19',
        dueDate: '2026-12-04',
        narration: 'Change order billing',
      },
      { id: 'proj-1', clientId: 'client-1' },
    );
    expect(billing.fieldErrors).toEqual({});
    expect(billing.conflictMessage).toBeNull();
    expect(billing.invoiceInput).not.toBeNull();
    expect(billing.invoiceInput!.lines).toHaveLength(1);
    expect(billing.invoiceInput!.lines[0]!.quantityMilli).toBe(1_000);
    expect(billing.invoiceInput!.lines[0]!.ratePaise).toBe(rupee(150_000));

    // Refuses billing when project has no clientId and no partyId
    const noClient = validateVariationBilling(
      [unlocked],
      {
        variationIds: [unlocked.id],
        incomeLedgerId: 'led-income',
        taxRate: 18,
        invoiceDate: '2026-11-19',
        dueDate: '2026-12-04',
      },
      { id: 'proj-1', clientId: null },
    );
    expect(noClient.fieldErrors.partyId).toBeTruthy();
    expect(noClient.invoiceInput).toBeNull();
  });
});
