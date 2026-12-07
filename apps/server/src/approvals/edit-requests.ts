import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { clientBills, editRequests, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  EDIT_REQUEST_STATUS_LABELS,
  validateCreateEditRequest,
  validateEditRequestDecision,
  type EditRequestSnapshot,
  type EditRequestStatus,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { loadClientBills } from '../client-bills/routes';
import { listEditRequestsInTx, toEditRequestDto } from './edit-request-store';

export interface EditRequestRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const createBody = z.object({
  documentType: z.literal('client_bill'),
  documentId: z.uuid(),
  requestedChanges: z.string().max(4000).default(''),
  reason: z.string().max(2000).default(''),
});

const decisionBody = z.object({
  decision: z.enum(['approve', 'reject']),
  comment: z.string().max(2000).default(''),
});

const editRequestParams = z.object({ editRequestId: z.uuid() });

const listQuerySchema = z.object({
  status: z.enum(['all', 'pending', 'approved', 'rejected', 'completed']).optional(),
  documentType: z.literal('client_bill').optional(),
  documentId: z.uuid().optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Edit request not found.' };

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

async function loadBillForEditRequest(tx: Transaction, billId: string) {
  const [bill] = await loadClientBills(tx, and(eq(clientBills.id, billId)));
  if (!bill) return null;
  const snapshot: EditRequestSnapshot = {
    documentNumber: bill.number,
    documentDate: bill.to,
    amountPaise: bill.closingPaise,
    status: 'billed',
    partyName: bill.partyName,
    partyId: bill.partyId,
    projectId: bill.projectId,
    narration: `${bill.from} to ${bill.to}`,
    lines: [
      { description: 'Work done', accountOrCategory: 'Debit', amountPaise: bill.workPaise },
      { description: 'CP', accountOrCategory: 'Debit', amountPaise: bill.cpPaise },
      { description: 'Received', accountOrCategory: 'Credit', amountPaise: bill.receivedPaise },
    ],
  };
  return {
    title: `${bill.number} — ${bill.partyName}${bill.projectLabel ? ` · ${bill.projectLabel}` : ''}`,
    partyId: bill.partyId,
    snapshot,
  };
}

export function registerEditRequestRoutes(app: FastifyInstance, options: EditRequestRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/edit-requests', allowed('view'), async (request, reply) => {
    const parsedQuery = listQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Invalid edit request filter.',
      });
    }
    const { status, documentId } = parsedQuery.data;
    const statusFilter: EditRequestStatus | undefined =
      status && status !== 'all' ? status : undefined;
    return withCompany(db, request.company!.id, (tx) =>
      listEditRequestsInTx(tx, {
        status: statusFilter,
        documentId,
      }),
    );
  });

  app.post('/c/:companyId/edit-requests', allowed('edit'), async (request, reply) => {
    const parsed = createBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose the client bill to edit.',
      });
    }

    const { documentType, documentId } = parsed.data;
    const requestedChanges = parsed.data.requestedChanges.trim();
    const reason = parsed.data.reason.trim();
    const fieldErrors = validateCreateEditRequest({ requestedChanges, reason });
    if (Object.keys(fieldErrors).length > 0) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0]!,
        fieldErrors,
      });
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;

    const outcome = await withCompany(db, companyId, async (tx) => {
      const doc = await loadBillForEditRequest(tx, documentId);
      if (!doc) {
        return { kind: 'error' as const, status: 404, body: NOT_FOUND };
      }
      const [existingActive] = await tx
        .select({ id: editRequests.id, status: editRequests.status })
        .from(editRequests)
        .where(
          and(
            eq(editRequests.documentType, documentType),
            eq(editRequests.documentId, documentId),
            inArray(editRequests.status, ['pending', 'approved']),
          ),
        )
        .limit(1);
      if (existingActive) {
        return {
          kind: 'error' as const,
          status: 409,
          body: {
            code: 'CONFLICT',
            message:
              existingActive.status === 'pending'
                ? 'An edit request for this entry is already awaiting Owner approval.'
                : 'An approved edit request is already active for this entry.',
          } satisfies ApiErrorBody,
        };
      }

      const id = uuidv7();
      const [inserted] = await tx
        .insert(editRequests)
        .values({
          id,
          companyId,
          documentType,
          documentId,
          documentTitle: doc.title,
          originalSnapshot: doc.snapshot as unknown as Record<string, unknown>,
          requestedChanges,
          reason,
          status: 'pending',
          requestedBy: actor.id,
          requestedByName: actor.displayName,
        })
        .returning();

      await recordAudit(tx, {
        companyId,
        entityType: 'party',
        entityId: doc.partyId,
        action: 'edit',
        actor,
        summary: `Submitted edit request (${EDIT_REQUEST_STATUS_LABELS.pending}): ${reason}`,
      });

      return { kind: 'created' as const, editRequest: toEditRequestDto(inserted!) };
    });

    if (outcome.kind === 'error') {
      return sendError(reply, outcome.status, outcome.body);
    }
    return reply.code(201).send(outcome.editRequest);
  });

  app.post(
    '/c/:companyId/edit-requests/:editRequestId/decisions',
    allowed('approve'),
    async (request, reply) => {
      if (request.company!.role !== null) {
        return sendError(reply, 403, {
          code: 'FORBIDDEN',
          message: 'Only the Owner can approve or reject edit requests.',
        });
      }

      const params = editRequestParams.safeParse(request.params);
      if (!params.success) return sendError(reply, 404, NOT_FOUND);

      const parsed = decisionBody.safeParse(request.body);
      if (!parsed.success) {
        return sendError(reply, 400, {
          code: 'VALIDATION_FAILED',
          message: 'Choose approve or reject.',
        });
      }

      const comment = parsed.data.comment.trim();
      const problem = validateEditRequestDecision(parsed.data.decision, comment);
      if (problem) {
        return sendError(reply, 400, {
          code: 'VALIDATION_FAILED',
          message: problem,
          fieldErrors: { comment: problem },
        });
      }

      const companyId = request.company!.id;
      const actor = request.auth!.user;

      const outcome = await withCompany(db, companyId, async (tx) => {
        const [locked] = await tx
          .select()
          .from(editRequests)
          .where(eq(editRequests.id, params.data.editRequestId))
          .for('update');
        if (!locked) {
          return { kind: 'error' as const, status: 404, body: NOT_FOUND };
        }
        if (locked.status !== 'pending') {
          return {
            kind: 'error' as const,
            status: 409,
            body: {
              code: 'CONFLICT',
              message: 'This edit request has already been decided.',
            } satisfies ApiErrorBody,
          };
        }

        const now = new Date();
        if (parsed.data.decision === 'approve') {
          const [updated] = await tx
            .update(editRequests)
            .set({
              status: 'approved',
              decidedBy: actor.id,
              decidedByName: actor.displayName,
              decidedAt: now,
              decisionComment: comment,
              updatedAt: now,
            })
            .where(eq(editRequests.id, locked.id))
            .returning();

          await recordAudit(tx, {
            companyId,
            entityType: 'party',
            entityId: String(locked.originalSnapshot.partyId),
            action: 'approve',
            actor,
            summary: `Approved edit of ${locked.documentTitle}: ${locked.reason}${comment ? ` — ${comment}` : ''}`,
          });

          return { kind: 'ok' as const, editRequest: toEditRequestDto(updated!) };
        }

        const [updated] = await tx
          .update(editRequests)
          .set({
            status: 'rejected',
            decidedBy: actor.id,
            decidedByName: actor.displayName,
            decidedAt: now,
            decisionComment: comment,
            updatedAt: now,
          })
          .where(eq(editRequests.id, locked.id))
          .returning();

        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: String(locked.originalSnapshot.partyId),
          action: 'reject',
          actor,
          summary: `Rejected edit request: ${comment}`,
        });

        return { kind: 'ok' as const, editRequest: toEditRequestDto(updated!) };
      });

      if (outcome.kind === 'error') {
        return sendError(reply, outcome.status, outcome.body);
      }
      return outcome.editRequest;
    },
  );
}
