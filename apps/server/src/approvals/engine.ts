import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { approvalEvents, approvalRequests, approvalWorkflows, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  applyDecision,
  approvalBlocker,
  currentApprovalStep,
  DEFAULT_APPROVAL_STEPS,
  routeApprovalSteps,
  type ApprovalDecision,
  type ApprovalDocumentType,
  type ApprovalOutcome,
  type ApprovalRequest,
  type ApprovalStep,
  type ApprovalSubject,
  type CompanyRole,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export class ApprovalError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

/** What a decision means for the document itself, e.g. a bill moving to approved. */
export type ApprovalEffect = (
  tx: Transaction,
  context: {
    companyId: string;
    request: ApprovalRequest;
    outcome: ApprovalOutcome;
    stepName: string;
    comment: string;
    actor: AuthUser;
  },
) => Promise<void>;

export async function workflowSteps(
  tx: Transaction,
  documentType: ApprovalDocumentType,
): Promise<ApprovalStep[]> {
  const [row] = await tx
    .select({ steps: approvalWorkflows.steps })
    .from(approvalWorkflows)
    .where(eq(approvalWorkflows.documentType, documentType));
  return row?.steps ?? DEFAULT_APPROVAL_STEPS;
}

async function withEvents(
  tx: Transaction,
  rows: (typeof approvalRequests.$inferSelect & { submittedByName: string })[],
): Promise<ApprovalRequest[]> {
  if (rows.length === 0) return [];
  const events = await tx
    .select()
    .from(approvalEvents)
    .where(
      inArray(
        approvalEvents.requestId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(approvalEvents.createdAt), asc(approvalEvents.id));
  return rows.map((row) => ({
    id: row.id,
    documentType: row.documentType,
    documentId: row.documentId,
    title: row.title,
    amountPaise: row.amountPaise,
    status: row.status,
    currentStep: row.currentStep,
    steps: row.steps,
    submittedById: row.submittedBy,
    submittedByName: row.submittedByName,
    submittedAt: row.submittedAt.toISOString(),
    events: events
      .filter((event) => event.requestId === row.id)
      .map((event) => ({
        action: event.action,
        stepName: event.stepName,
        actorName: event.actorName,
        comment: event.comment,
        at: event.createdAt.toISOString(),
      })),
  }));
}

/** The submitter's name is taken from the submit event so no user lookup crosses companies. */
async function selectRequests(tx: Transaction, where: ReturnType<typeof and>) {
  const rows = await tx
    .select({ request: approvalRequests, submittedByName: approvalEvents.actorName })
    .from(approvalRequests)
    .innerJoin(
      approvalEvents,
      and(eq(approvalEvents.requestId, approvalRequests.id), eq(approvalEvents.action, 'submit')),
    )
    .where(where)
    .orderBy(desc(approvalRequests.submittedAt), desc(approvalRequests.id));
  return withEvents(
    tx,
    rows.map(({ request, submittedByName }) => ({ ...request, submittedByName })),
  );
}

export async function loadRequest(tx: Transaction, requestId: string) {
  const [request] = await selectRequests(tx, and(eq(approvalRequests.id, requestId)));
  return request ?? null;
}

/** The most recent submission of a document, or null if it was never submitted. */
export async function latestRequest(
  tx: Transaction,
  documentType: ApprovalDocumentType,
  documentId: string,
) {
  const [request] = await selectRequests(
    tx,
    and(
      eq(approvalRequests.documentType, documentType),
      eq(approvalRequests.documentId, documentId),
    ),
  );
  return request ?? null;
}

export function pendingRequests(tx: Transaction) {
  return selectRequests(tx, and(eq(approvalRequests.status, 'pending')));
}

export function allRequests(tx: Transaction) {
  return selectRequests(tx, undefined);
}

export async function submitForApproval(
  tx: Transaction,
  input: {
    companyId: string;
    documentType: ApprovalDocumentType;
    documentId: string;
    title: string;
    amountPaise: number;
    projectIds: string[];
    actor: AuthUser;
  },
): Promise<ApprovalRequest> {
  const subject: ApprovalSubject = { amountPaise: input.amountPaise, projectIds: input.projectIds };
  const id = uuidv7();
  await tx.insert(approvalRequests).values({
    id,
    companyId: input.companyId,
    documentType: input.documentType,
    documentId: input.documentId,
    title: input.title,
    amountPaise: input.amountPaise,
    steps: routeApprovalSteps(await workflowSteps(tx, input.documentType), subject),
    submittedBy: input.actor.id,
  });
  await tx.insert(approvalEvents).values({
    id: uuidv7(),
    companyId: input.companyId,
    requestId: id,
    action: 'submit',
    actorId: input.actor.id,
    actorName: input.actor.displayName,
  });
  return (await loadRequest(tx, id))!;
}

export async function decide(
  tx: Transaction,
  input: {
    companyId: string;
    requestId: string;
    decision: ApprovalDecision;
    comment: string;
    actor: AuthUser;
    role: CompanyRole | null;
    effects: Partial<Record<ApprovalDocumentType, ApprovalEffect>>;
  },
): Promise<{ request: ApprovalRequest; outcome: ApprovalOutcome }> {
  const [locked] = await tx
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(eq(approvalRequests.id, input.requestId))
    .for('update');
  const request = locked ? await loadRequest(tx, locked.id) : null;
  if (!request) {
    throw new ApprovalError(404, { code: 'NOT_FOUND', message: 'Approval request not found.' });
  }
  const blocker = approvalBlocker(request, { id: input.actor.id, role: input.role });
  if (blocker) {
    throw new ApprovalError(request.status === 'pending' ? 403 : 409, {
      code: request.status === 'pending' ? 'FORBIDDEN' : 'CONFLICT',
      message: blocker,
    });
  }
  const step = currentApprovalStep(request)!;
  const next = applyDecision(request, input.decision);
  await tx
    .update(approvalRequests)
    .set({ status: next.status, currentStep: next.currentStep, updatedAt: new Date() })
    .where(eq(approvalRequests.id, request.id));
  await tx.insert(approvalEvents).values({
    id: uuidv7(),
    companyId: input.companyId,
    requestId: request.id,
    action: input.decision,
    stepName: step.name,
    actorId: input.actor.id,
    actorName: input.actor.displayName,
    comment: input.comment,
  });
  const updated = (await loadRequest(tx, request.id))!;
  await input.effects[request.documentType]?.(tx, {
    companyId: input.companyId,
    request: updated,
    outcome: next.outcome,
    stepName: step.name,
    comment: input.comment,
    actor: input.actor,
  });
  return { request: updated, outcome: next.outcome };
}
