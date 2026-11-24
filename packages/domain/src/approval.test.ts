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
  { name: 'Site approval', approverRole: 'approver' },
  { name: 'Finance approval', approverRole: 'company_admin' },
];
const request = {
  status: 'pending' as const,
  steps,
  currentStep: 0,
  submittedById: 'u-accountant',
  documentType: 'bill' as const,
};

describe('validateApprovalSteps', () => {
  it('accepts named steps for roles that can approve', () => {
    expect(APPROVER_ROLES).toEqual(['company_admin', 'approver']);
    expect(validateApprovalSteps(steps)).toEqual({});
  });

  it('needs at least one step, names, distinct names and approving roles', () => {
    expect(validateApprovalSteps([])).toEqual({ steps: 'Add at least one approval step.' });
    expect(
      validateApprovalSteps([
        { name: ' ', approverRole: 'approver' },
        { name: 'Check', approverRole: 'accountant' },
        { name: 'check', approverRole: 'approver' },
      ]),
    ).toEqual({
      'steps.0.name': 'Name the step.',
      'steps.1.approverRole': 'Choose a role that can approve.',
      'steps.2.name': 'Each step needs a different name.',
    });
  });
});

describe('approvalBlocker', () => {
  it('lets the role of the current step decide', () => {
    expect(approvalBlocker(request, { id: 'u-approver', role: 'approver' })).toBeNull();
    expect(approvalBlocker(request, { id: 'u-owner', role: null })).toBeNull();
    expect(approvalBlocker(request, { id: 'u-admin', role: 'company_admin' })).toBe(
      'The Site approval step is for the Approver role.',
    );
  });

  it('never lets the submitter approve', () => {
    expect(approvalBlocker(request, { id: 'u-accountant', role: null })).toBe(
      'You submitted this bill, so another user must approve it.',
    );
  });

  it('refuses decisions once the request is closed', () => {
    expect(
      approvalBlocker({ ...request, status: 'approved' }, { id: 'u-approver', role: 'approver' }),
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
    expect(approvalStepLabel({ steps, currentStep: 1 })).toBe('Step 2 of 2 · Finance approval');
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
    { name: 'Site approval', approverRole: 'approver' },
    { name: 'Director approval', approverRole: 'company_admin', minAmountPaise: 10_000_000 },
    { name: 'Tower 2 review', approverRole: 'company_admin', projectId: 'p-t2' },
  ];

  it('adds the higher approver only at or above the limit', () => {
    const names = (amountPaise: number, projectIds: string[] = []) =>
      routeApprovalSteps(routed, { amountPaise, projectIds }).map((step) => step.name);
    expect(names(9_999_999)).toEqual(['Site approval']);
    expect(names(10_000_000)).toEqual(['Site approval', 'Director approval']);
    expect(names(5_900_000, ['p-t2'])).toEqual(['Site approval', 'Tower 2 review']);
  });

  it('describes conditions and keeps the first step unconditional', () => {
    expect(describeStepConditions(routed[1]!)).toBe('from ₹1,00,000.00');
    expect(describeStepConditions(routed[2]!, () => 'Wakad Tower 2')).toBe('Wakad Tower 2 only');
    expect(
      validateApprovalSteps([{ name: 'Site', approverRole: 'approver', minAmountPaise: 100 }]),
    ).toEqual({
      'steps.0.minAmountPaise':
        'The first step applies to every document, so it cannot have a limit or project.',
    });
    expect(
      validateApprovalSteps([
        { name: 'Site', approverRole: 'approver' },
        { name: 'Director', approverRole: 'company_admin', minAmountPaise: 0 },
      ]),
    ).toEqual({ 'steps.1.minAmountPaise': 'Enter an amount above zero, or leave it blank.' });
  });
});
