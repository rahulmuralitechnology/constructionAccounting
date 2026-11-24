import { describe, expect, it } from 'vitest';
import {
  buildMilestoneBillingPreview,
  calculateMilestoneAmountPaise,
  formatMilestonePercentage,
  isMilestoneEligibleForBilling,
  milestoneApprovalError,
  milestoneClaimError,
  milestoneEditError,
  parseMilestonePercentage,
  summarizeProjectMilestones,
  validateMilestone,
  validateMilestoneBilling,
  validateMilestoneSelection,
  type ProjectMilestone,
} from './milestone';

const rupee = (n: number) => Math.round(n * 100);

function makeMilestone(overrides: Partial<ProjectMilestone> = {}): ProjectMilestone {
  const contractValuePaise = rupee(1_200_000);
  const percentageBp = overrides.percentageBp ?? 2500;
  return {
    id: 'ms-1',
    companyId: 'comp-1',
    projectId: 'proj-1',
    sequenceNo: 1,
    title: 'Foundation & Plinth Completion',
    description: 'Completion of excavation, PCC, and plinth beams',
    percentageBp,
    amountPaise: calculateMilestoneAmountPaise(contractValuePaise, percentageBp),
    dueDate: '2026-12-01',
    claimSubmittedAt: '2026-11-18T10:00:00.000Z',
    claimNotes: 'Plinth cube test passed',
    status: 'approved',
    approvedBy: 'user-approver',
    approvedByName: 'Approver',
    approvedAt: '2026-11-19T01:00:00.000Z',
    billedInvoiceId: null,
    billedInvoiceNumber: null,
    createdAt: '2026-11-15T00:00:00.000Z',
    updatedAt: '2026-11-19T01:00:00.000Z',
    ...overrides,
  };
}

describe('F5.13 fixed / lump-sum and milestone billing domain logic', () => {
  it('computes Ex 10 math: ₹12,00,000 contract × 25% milestone = ₹3,00,000 pre-tax + 18% GST = ₹3,54,000', () => {
    const contract = rupee(1_200_000);
    expect(calculateMilestoneAmountPaise(contract, 2500)).toBe(rupee(300_000));
    expect(calculateMilestoneAmountPaise(contract, 3000)).toBe(rupee(360_000));
    expect(calculateMilestoneAmountPaise(contract, 1250)).toBe(rupee(150_000));
    expect(calculateMilestoneAmountPaise(0, 2500)).toBe(0);

    expect(formatMilestonePercentage(2500)).toBe('25%');
    expect(formatMilestonePercentage(1250)).toBe('12.5%');
    expect(formatMilestonePercentage(3333)).toBe('33.33%');
    expect(parseMilestonePercentage('25')).toBe(2500);
    expect(parseMilestonePercentage('12.5')).toBe(1250);
    expect(parseMilestonePercentage('')).toBeNaN();

    const m1 = makeMilestone();
    const preview = buildMilestoneBillingPreview(contract, [m1], {
      incomeLedgerId: 'led-income',
      taxRate: 18,
    });
    expect(preview.milestoneCount).toBe(1);
    expect(preview.totalPercentageBp).toBe(2500);
    expect(preview.subtotalPaise).toBe(rupee(300_000));
    expect(preview.taxPaise).toBe(rupee(54_000));
    expect(preview.cgstPaise).toBe(rupee(27_000));
    expect(preview.sgstPaise).toBe(rupee(27_000));
    expect(preview.igstPaise).toBe(0);
    expect(preview.totalPaise).toBe(rupee(354_000));

    const interState = buildMilestoneBillingPreview(contract, [m1], {
      incomeLedgerId: 'led-income',
      taxRate: 18,
      interState: true,
    });
    expect(interState.igstPaise).toBe(rupee(54_000));
    expect(interState.cgstPaise).toBe(0);
  });

  it('validates milestones and rejects >100% cumulative project milestone percentage', () => {
    const existing = [
      makeMilestone({ id: 'ms-1', sequenceNo: 1, percentageBp: 2500 }),
      makeMilestone({ id: 'ms-2', sequenceNo: 2, percentageBp: 5000 }),
    ];

    // 25% + 50% + 25% = 100% succeeds
    expect(
      validateMilestone(
        { title: 'Handover', percentageBp: 2500, dueDate: '2026-12-31' },
        existing,
        { projectStatus: 'active' },
      ),
    ).toEqual({});

    // 25% + 50% + 30% = 105% fails
    const over100 = validateMilestone({ title: 'Superstructure', percentageBp: 3000 }, existing, {
      projectStatus: 'active',
    });
    expect(over100.percentageBp).toContain('cannot exceed 100%');
    expect(over100.percentageBp).toContain('25% remaining');

    // Editing an existing milestone excludes its own previous percentage
    expect(
      validateMilestone({ title: 'Milestone 2 updated', percentageBp: 7500 }, existing, {
        editingId: 'ms-2',
        projectStatus: 'active',
      }),
    ).toEqual({});

    // Closed project blocks milestone creation/edits
    expect(
      validateMilestone({ title: 'Closed test', percentageBp: 1000 }, existing, {
        projectStatus: 'closed',
      }),
    ).toMatchObject({ form: expect.any(String) });

    // Duplicate sequence number or invalid fields
    expect(
      validateMilestone(
        { sequenceNo: 1, title: '', percentageBp: 0, dueDate: '2026-02-30' },
        existing,
      ),
    ).toMatchObject({
      sequenceNo: expect.any(String),
      title: expect.any(String),
      percentageBp: expect.any(String),
      dueDate: expect.any(String),
    });
  });

  it('blocks unapproved billing, already-billed re-billing, and edits after approval', () => {
    const approved = makeMilestone({ id: 'm-ok', status: 'approved' });
    const pending = makeMilestone({ id: 'm-pend', status: 'pending', claimSubmittedAt: null });
    const claimSubmitted = makeMilestone({ id: 'm-claim', status: 'claim_submitted' });
    const billed = makeMilestone({
      id: 'm-billed',
      status: 'billed',
      billedInvoiceId: 'inv-1',
      billedInvoiceNumber: 'INV-00001',
    });

    expect(isMilestoneEligibleForBilling(approved)).toBe(true);
    expect(isMilestoneEligibleForBilling(pending)).toBe(false);
    expect(isMilestoneEligibleForBilling(claimSubmitted)).toBe(false);
    expect(isMilestoneEligibleForBilling(billed)).toBe(false);
    expect(isMilestoneEligibleForBilling({ ...approved, amountPaise: 0 })).toBe(false);

    expect(milestoneEditError(pending)).toBeNull();
    expect(milestoneEditError(claimSubmitted)).toBeNull();
    expect(milestoneEditError(approved)).toContain('Approved');
    expect(milestoneEditError(billed)).toContain('Billed');

    expect(milestoneClaimError(pending)).toBeNull();
    expect(milestoneClaimError(claimSubmitted)).toContain('already been submitted');
    expect(milestoneClaimError(approved)).toContain('already approved');
    expect(milestoneClaimError(billed)).toContain('already billed');

    expect(milestoneApprovalError(pending)).toBeNull();
    expect(milestoneApprovalError(claimSubmitted)).toBeNull();
    expect(milestoneApprovalError(approved)).toContain('already approved');
    expect(milestoneApprovalError(billed)).toContain('already billed');

    const byId = new Map([
      ['m-ok', approved],
      ['m-pend', pending],
      ['m-claim', claimSubmitted],
      ['m-billed', billed],
    ]);

    expect(
      validateMilestoneSelection([], byId, rupee(1_200_000)).fieldErrors.milestoneIds,
    ).toBeTruthy();
    expect(
      validateMilestoneSelection(['m-pend'], byId, rupee(1_200_000)).conflictMessage,
    ).toContain('must be approved');
    expect(
      validateMilestoneSelection(['m-claim'], byId, rupee(1_200_000)).conflictMessage,
    ).toContain('must be approved');
    expect(
      validateMilestoneSelection(['m-billed'], byId, rupee(1_200_000)).conflictMessage,
    ).toContain('INV-00001');
    expect(validateMilestoneSelection(['m-ok'], byId, 0).fieldErrors.contractValuePaise).toContain(
      'contract value greater than zero',
    );
  });

  it('tracks milestone summary and validates milestone invoice payload & release state', () => {
    const contract = rupee(1_200_000);
    const m1 = makeMilestone({
      id: 'ms-1',
      sequenceNo: 1,
      percentageBp: 2500,
      status: 'billed',
      billedInvoiceId: 'inv-1',
      billedInvoiceNumber: 'INV-00001',
    });
    const m2 = makeMilestone({
      id: 'ms-2',
      sequenceNo: 2,
      title: 'Superstructure',
      percentageBp: 3000,
      status: 'approved',
    });
    const m3 = makeMilestone({
      id: 'ms-3',
      sequenceNo: 3,
      title: 'Finishing',
      percentageBp: 2000,
      status: 'claim_submitted',
    });

    const summary = summarizeProjectMilestones(contract, [m1, m2, m3]);
    expect(summary.contractValuePaise).toBe(rupee(1_200_000));
    expect(summary.totalScheduledPercentageBp).toBe(7500);
    expect(summary.totalScheduledPaise).toBe(rupee(900_000));
    expect(summary.unscheduledPercentageBp).toBe(2500);
    expect(summary.unscheduledPaise).toBe(rupee(300_000));
    expect(summary.billedCount).toBe(1);
    expect(summary.billedPaise).toBe(rupee(300_000));
    expect(summary.approvedUnbilledCount).toBe(1);
    expect(summary.approvedUnbilledPaise).toBe(rupee(360_000));
    expect(summary.claimSubmittedCount).toBe(1);
    expect(summary.claimSubmittedPaise).toBe(rupee(240_000));
    expect(summary.remainingUnbilledPaise).toBe(rupee(900_000));

    // Released milestone (returned from rejected invoice back to approved with null billedInvoiceId) is eligible again
    const releasedM2 = makeMilestone({
      ...m2,
      status: 'approved',
      billedInvoiceId: null,
      billedInvoiceNumber: null,
    });
    const valid = validateMilestoneBilling(
      contract,
      [m1, releasedM2, m3],
      {
        milestoneIds: ['ms-2'],
        incomeLedgerId: 'led-income',
        taxRate: 18,
        invoiceDate: '2026-11-19',
        dueDate: '2026-12-04',
        narration: 'Milestone 2 billing',
      },
      { id: 'proj-1', clientId: 'client-1' },
    );
    expect(valid.fieldErrors).toEqual({});
    expect(valid.conflictMessage).toBeNull();
    expect(valid.invoiceInput).not.toBeNull();
    expect(valid.invoiceInput!.lines).toHaveLength(1);
    expect(valid.invoiceInput!.lines[0]!.ratePaise).toBe(rupee(360_000));
    expect(valid.preview.subtotalPaise).toBe(rupee(360_000));
  });
});
