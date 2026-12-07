import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { approvalEvents, approvalRequests } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { ApprovalDocumentType, ApprovalOutcome, ApprovalRequest } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

/** What a decision means for the document itself, e.g. a bill moving to approved. */
export type ApprovalEffect = (
  tx: Transaction,
  context: {
    companyId: string;
    documentId: string;
    outcome: ApprovalOutcome;
    stepName: string;
    comment: string;
    actor: AuthUser;
  },
) => Promise<void>;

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

export function allRequests(tx: Transaction) {
  return selectRequests(tx, undefined);
}
