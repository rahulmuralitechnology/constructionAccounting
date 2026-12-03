import type { PolicyFlag } from './expense-policy';
import { formatPaise } from './money';
import type { CompanyRole } from './users';

/** Records that go through approval before they take effect. */
export const APPROVAL_DOCUMENT_TYPES = [
  { value: 'bill', label: 'Supplier bills', noun: 'bill' },
  { value: 'expense', label: 'Expenses', noun: 'expense' },
  { value: 'payment', label: 'Payments', noun: 'payment' },
  { value: 'claim', label: 'Employee claims', noun: 'claim' },
  { value: 'journal', label: 'Journals', noun: 'journal' },
  { value: 'invoice', label: 'Client invoices', noun: 'invoice' },
  { value: 'netting', label: 'Payable/receivable nettings', noun: 'netting' },
] as const;
export type ApprovalDocumentType = (typeof APPROVAL_DOCUMENT_TYPES)[number]['value'];

export const isApprovalDocumentType = (value: string): value is ApprovalDocumentType =>
  APPROVAL_DOCUMENT_TYPES.some((type) => type.value === value);

export const approvalDocumentLabel = (type: ApprovalDocumentType) =>
  APPROVAL_DOCUMENT_TYPES.find((option) => option.value === type)!.label;

const documentNoun = (type: ApprovalDocumentType) =>
  APPROVAL_DOCUMENT_TYPES.find((option) => option.value === type)!.noun;

/** Only the Owner has approval authority in the two-role model. */
export const APPROVER_ROLES = ['owner'] as const;
export type ApproverRole = (typeof APPROVER_ROLES)[number];

export const approverRoleLabel = (role: ApproverRole | CompanyRole | null): string =>
  role === 'owner' || role === null ? 'Owner' : 'Accountant';

export interface ApprovalStep {
  name: string;
  approverRole: ApproverRole;
  /** The step applies only to documents of at least this amount; null for every amount. */
  minAmountPaise?: number | null;
  /** The step applies only to documents for this project; null for every project. */
  projectId?: string | null;
}

/** What a submitted document is routed on. */
export interface ApprovalSubject {
  amountPaise: number;
  projectIds: string[];
}

/** The steps a document goes through: those whose amount and project conditions it meets. */
export function routeApprovalSteps(steps: ApprovalStep[], subject: ApprovalSubject) {
  return steps
    .filter(
      (step) =>
        (step.minAmountPaise == null || subject.amountPaise >= step.minAmountPaise) &&
        (step.projectId == null || subject.projectIds.includes(step.projectId)),
    )
    .map(({ name, approverRole }) => ({ name, approverRole }));
}

/** "from ₹1,00,000.00, Wakad Tower 2 only" or "" for an unconditional step. */
export function describeStepConditions(
  step: ApprovalStep,
  projectName: (id: string) => string = (id) => id,
): string {
  return [
    step.minAmountPaise != null ? `from ${formatPaise(step.minAmountPaise)}` : '',
    step.projectId ? `${projectName(step.projectId)} only` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export interface ApprovalWorkflow {
  documentType: ApprovalDocumentType;
  steps: ApprovalStep[];
  /** False while the company still uses the default single step. */
  configured: boolean;
}

export const DEFAULT_APPROVAL_STEPS: ApprovalStep[] = [
  { name: 'Owner approval', approverRole: 'owner' },
];

export const MAX_APPROVAL_STEPS = 5;

/** Errors are keyed `steps` or `steps.<index>.<field>`. */
export function validateApprovalSteps(steps: ApprovalStep[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (steps.length === 0) errors.steps = 'Add at least one approval step.';
  if (steps.length > MAX_APPROVAL_STEPS) {
    errors.steps = `Use at most ${MAX_APPROVAL_STEPS} approval steps.`;
  }
  const names = new Set<string>();
  steps.forEach((step, index) => {
    const name = step.name.trim();
    if (!name) errors[`steps.${index}.name`] = 'Name the step.';
    else if (name.length > 60) errors[`steps.${index}.name`] = 'Use at most 60 characters.';
    else if (names.has(name.toLowerCase())) {
      errors[`steps.${index}.name`] = 'Each step needs a different name.';
    }
    names.add(name.toLowerCase());
    if (!(APPROVER_ROLES as readonly string[]).includes(step.approverRole)) {
      errors[`steps.${index}.approverRole`] = 'Choose a role that can approve.';
    }
    const min = step.minAmountPaise;
    if (min != null && (!Number.isSafeInteger(min) || min <= 0)) {
      errors[`steps.${index}.minAmountPaise`] = 'Enter an amount above zero, or leave it blank.';
    }
    if (index === 0 && (min != null || step.projectId)) {
      errors[`steps.${index}.minAmountPaise`] =
        'The first step applies to every document, so it cannot have a limit or project.';
    }
  });
  return errors;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'returned';

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  returned: 'Returned for correction',
};

export type ApprovalAction = 'submit' | 'approve' | 'reject' | 'return';
export type ApprovalDecision = Exclude<ApprovalAction, 'submit'>;

export const APPROVAL_ACTION_LABELS: Record<ApprovalAction, string> = {
  submit: 'Submitted',
  approve: 'Approved',
  reject: 'Rejected',
  return: 'Returned',
};

export interface ApprovalEvent {
  action: ApprovalAction;
  stepName: string | null;
  actorName: string;
  comment: string;
  at: string;
}

export interface ApprovalRequest {
  id: string;
  documentType: ApprovalDocumentType;
  documentId: string;
  /** Short description such as "SUP-UTC · UltraTech — UTC/0417". */
  title: string;
  amountPaise: number;
  status: ApprovalStatus;
  /** Index into `steps` of the step waiting for a decision. */
  currentStep: number;
  steps: ApprovalStep[];
  submittedById: string;
  submittedByName: string;
  submittedAt: string;
  events: ApprovalEvent[];
  policyFlags?: PolicyFlag[];
  attachmentCount?: number;
  missingReceiptCount?: number;
}

export const BULK_APPROVE_MAX_AMOUNT_PAISE = 25_000_00;

/**
 * Guarded bulk approval check: returns a plain-English reason why an item must be
 * reviewed individually in the drawer, or null when clean and safe to bulk approve.
 */
export function bulkApproveBlocker(
  request: Pick<
    ApprovalRequest,
    'documentType' | 'amountPaise' | 'policyFlags' | 'attachmentCount' | 'missingReceiptCount'
  >,
  maxAmountPaise = BULK_APPROVE_MAX_AMOUNT_PAISE,
): string | null {
  if ((request.policyFlags?.length ?? 0) > 0) {
    return 'Policy-flagged — inspect in review drawer.';
  }
  if ((request.missingReceiptCount ?? 0) > 0) {
    return 'Missing receipt(s) — inspect in review drawer.';
  }
  if (
    (request.documentType === 'bill' ||
      request.documentType === 'expense' ||
      request.documentType === 'claim') &&
    (request.attachmentCount ?? 0) === 0
  ) {
    return 'No supporting attachment uploaded — inspect in review drawer.';
  }
  if (request.amountPaise > maxAmountPaise) {
    return `Above ${formatPaise(maxAmountPaise)} bulk-approve limit — inspect in review drawer.`;
  }
  return null;
}

export const currentApprovalStep = (request: Pick<ApprovalRequest, 'steps' | 'currentStep'>) =>
  request.steps[request.currentStep] ?? null;

/** "Step 2 of 3 · Finance approval". */
export const approvalStepLabel = (request: Pick<ApprovalRequest, 'steps' | 'currentStep'>) =>
  `Step ${request.currentStep + 1} of ${request.steps.length} · ${currentApprovalStep(request)?.name ?? ''}`;

/**
 * Why `role` (`null` for the Owner) cannot decide the request's current step, or `null` when it
 * can. Only the Owner can approve or reject requests; Accountants cannot approve anything.
 */
export function approvalBlocker(
  request: Pick<
    ApprovalRequest,
    'status' | 'steps' | 'currentStep' | 'submittedById' | 'documentType'
  >,
  user: { id: string; role: CompanyRole | null },
): string | null {
  const noun = documentNoun(request.documentType);
  if (request.status !== 'pending') return `This ${noun} is not waiting for approval.`;
  if (user.role !== null) {
    if (request.submittedById === user.id) {
      return `You submitted this ${noun}, so the Owner must approve it.`;
    }
    return 'Only the Owner can approve or reject requests.';
  }
  const step = currentApprovalStep(request);
  if (!step) return `This ${noun} is not waiting for approval.`;
  return null;
}

/** Returning or rejecting needs a reason the submitter can act on. */
export function validateDecision(decision: ApprovalDecision, comment: string): string | null {
  if (comment.length > 1000) return 'Use at most 1000 characters.';
  if (decision === 'return' && !comment.trim()) return 'Say what needs to be corrected.';
  if (decision === 'reject' && !comment.trim()) return 'Say why it is rejected.';
  return null;
}

export type ApprovalOutcome = 'advanced' | 'approved' | 'rejected' | 'returned';

/** The request after a decision on its current step. */
export function applyDecision(
  request: Pick<ApprovalRequest, 'steps' | 'currentStep'>,
  decision: ApprovalDecision,
): { status: ApprovalStatus; currentStep: number; outcome: ApprovalOutcome } {
  if (decision === 'reject') {
    return { status: 'rejected', currentStep: request.currentStep, outcome: 'rejected' };
  }
  if (decision === 'return') {
    return { status: 'returned', currentStep: request.currentStep, outcome: 'returned' };
  }
  if (request.currentStep + 1 < request.steps.length) {
    return { status: 'pending', currentStep: request.currentStep + 1, outcome: 'advanced' };
  }
  return { status: 'approved', currentStep: request.currentStep, outcome: 'approved' };
}
