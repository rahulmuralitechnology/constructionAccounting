import { describe, expect, it } from 'vitest';
import {
  applyDecision,
  describeStepConditions,
  routeApprovalSteps,
  approvalBlocker,
  approvalStepLabel,
  APPROVER_ROLES,
  validateApprovalSteps,
  validateDecision,
  type ApprovalStep,
} from './approval';

const steps: ApprovalStep[] = [
  { name: 'Owner review', approverRole: 'owner' },
  { name: 'Final Owner sign-off', approverRole: 'owner' },
];
const request = {
  status: 'pending' as const,
  steps,
  currentStep: 0,
  submittedById: 'u-accountant',
  documentType: 'bill' as const,
};

describe('validateApprovalSteps', () => {
  it('accepts named steps for the Owner role only', () => {
    expect(APPROVER_ROLES).toEqual(['owner']);
    expect(validateApprovalSteps(steps)).toEqual({});
  });

  it('needs at least one step, names, distinct names and owner role', () => {
    expect(validateApprovalSteps([])).toEqual({ steps: 'Add at least one approval step.' });
    expect(
      validateApprovalSteps([
        { name: ' ', approverRole: 'owner' },
        { name: 'Check', approverRole: 'accountant' as unknown as 'owner' },
        { name: 'check', approverRole: 'owner' },
      ]),
    ).toEqual({
      'steps.0.name': 'Name the step.',
      'steps.1.approverRole': 'Choose a role that can approve.',
      'steps.2.name': 'Each step needs a different name.',
    });
  });
});

describe('approvalBlocker', () => {
  it('allows only the Owner to decide and blocks Accountants', () => {
    expect(approvalBlocker(request, { id: 'u-owner', role: null })).toBeNull();
    expect(approvalBlocker(request, { id: 'u-accountant', role: 'accountant' })).toBe(
      'You submitted this bill, so the Owner must approve it.',
    );
    expect(approvalBlocker(request, { id: 'u-other-accountant', role: 'accountant' })).toBe(
      'Only the Owner can approve or reject requests.',
    );
  });

  it('allows the Owner to decide requests they created themselves if needed', () => {
    expect(approvalBlocker(request, { id: 'u-accountant', role: null })).toBeNull();
  });

  it('refuses decisions once the request is closed', () => {
    expect(
      approvalBlocker({ ...request, status: 'approved' }, { id: 'u-owner', role: null }),
    ).toBe('This bill is not waiting for approval.');
  });
});

describe('applyDecision', () => {
  it('moves to the next step, then approves at the last one', () => {
    expect(applyDecision(request, 'approve')).toEqual({
      status: 'pending',
      currentStep: 1,
      outcome: 'advanced',
    });
    expect(applyDecision({ steps, currentStep: 1 }, 'approve')).toEqual({
      status: 'approved',
      currentStep: 1,
      outcome: 'approved',
    });
    expect(approvalStepLabel({ steps, currentStep: 1 })).toBe('Step 2 of 2 · Final Owner sign-off');
  });

  it('returns or rejects at the current step', () => {
    expect(applyDecision({ steps, currentStep: 1 }, 'return').status).toBe('returned');
    expect(applyDecision(request, 'reject').status).toBe('rejected');
  });

  it('requires a comment to return or reject', () => {
    expect(validateDecision('approve', '')).toBeNull();
    expect(validateDecision('return', ' ')).toBe('Say what needs to be corrected.');
    expect(validateDecision('reject', '')).toBe('Say why it is rejected.');
  });
});

describe('routeApprovalSteps', () => {
  const routed: ApprovalStep[] = [
    { name: 'Initial owner review', approverRole: 'owner' },
    { name: 'Director approval', approverRole: 'owner', minAmountPaise: 10_000_000 },
    { name: 'Tower 2 review', approverRole: 'owner', projectId: 'p-t2' },
  ];

  it('adds conditional steps only at or above the limit or for the project', () => {
    const names = (amountPaise: number, projectIds: string[] = []) =>
      routeApprovalSteps(routed, { amountPaise, projectIds }).map((step) => step.name);
    expect(names(9_999_999)).toEqual(['Initial owner review']);
    expect(names(10_000_000)).toEqual(['Initial owner review', 'Director approval']);
    expect(names(5_900_000, ['p-t2'])).toEqual(['Initial owner review', 'Tower 2 review']);
  });

  it('describes conditions and keeps the first step unconditional', () => {
    expect(describeStepConditions(routed[1]!)).toBe('from ₹1,00,000.00');
    expect(describeStepConditions(routed[2]!, () => 'Wakad Tower 2')).toBe('Wakad Tower 2 only');
    expect(
      validateApprovalSteps([{ name: 'Owner', approverRole: 'owner', minAmountPaise: 100 }]),
    ).toEqual({
      'steps.0.minAmountPaise':
        'The first step applies to every document, so it cannot have a limit or project.',
    });
    expect(
      validateApprovalSteps([
        { name: 'Owner', approverRole: 'owner' },
        { name: 'Director', approverRole: 'owner', minAmountPaise: 0 },
      ]),
    ).toEqual({ 'steps.1.minAmountPaise': 'Enter an amount above zero, or leave it blank.' });
  });
});
