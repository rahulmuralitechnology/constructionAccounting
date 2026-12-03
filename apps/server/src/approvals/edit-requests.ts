import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { editRequests, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  APPROVAL_DOCUMENT_TYPES,
  EDIT_REQUEST_STATUS_LABELS,
  isApprovalDocumentType,
  validateCreateEditRequest,
  validateEditRequestDecision,
  type ApprovalDocumentType,
  type AuditEntityType,
  type EditRequestSnapshot,
  type EditRequestStatus,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { loadBill } from '../bills/routes';
import { loadExpenseClaim } from '../claims/routes';
import { loadOfficeExpense } from '../expenses/routes';
import { loadInvoice } from '../invoices/routes';
import { loadNetting } from '../netting/routes';
import { loadVoucher } from '../vouchers/routes';
import {
  listEditRequestsInTx,
  toEditRequestDto,
  unlockApprovedDocumentToDraftInTx,
} from './edit-request-store';

export interface EditRequestRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const docTypes = APPROVAL_DOCUMENT_TYPES.map((item) => item.value) as [
  ApprovalDocumentType,
  ...ApprovalDocumentType[],
];

const createBody = z.object({
  documentType: z.enum(docTypes),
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
  documentType: z.enum(docTypes).optional(),
  documentId: z.uuid().optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Edit request not found.' };

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

function auditEntityForDocument(documentType: ApprovalDocumentType): AuditEntityType {
  return documentType === 'journal' ? 'voucher' : documentType;
}

export interface LoadedDocumentForEditRequest {
  status: string;
  title: string;
  amountPaise: number;
  voucherId: string | null;
  snapshot: EditRequestSnapshot;
}

export async function loadDocumentForEditRequest(
  tx: Transaction,
  documentType: ApprovalDocumentType,
  documentId: string,
): Promise<LoadedDocumentForEditRequest | null> {
  switch (documentType) {
    case 'journal': {
      const voucher = await loadVoucher(tx, documentId);
      if (!voucher) return null;
      const voucherId = voucher.status === 'posted' ? voucher.id : null;
      return {
        status: voucher.status,
        title: voucher.number
          ? `${voucher.number} (${voucher.voucherDate})`
          : `Journal (${voucher.voucherDate})`,
        amountPaise: voucher.totalPaise,
        voucherId,
        snapshot: {
          documentNumber: voucher.number,
          documentDate: voucher.voucherDate,
          amountPaise: voucher.totalPaise,
          status: voucher.status,
          partyName: null,
          narration: voucher.narration,
          voucherId,
          lines: voucher.lines.map((line) => ({
            description: line.partyName ?? line.ledgerName,
            accountOrCategory: line.ledgerName,
            amountPaise: line.debitPaise > 0 ? line.debitPaise : line.creditPaise,
            debitPaise: line.debitPaise,
            creditPaise: line.creditPaise,
          })),
        },
      };
    }
    case 'bill': {
      const bill = await loadBill(tx, documentId);
      if (!bill) return null;
      const voucherId = bill.voucher?.id ?? null;
      return {
        status: bill.status,
        title: `${bill.supplierInvoiceNumber} — ${bill.partyName}`,
        amountPaise: bill.totalPaise,
        voucherId,
        snapshot: {
          documentNumber: bill.supplierInvoiceNumber,
          documentDate: bill.invoiceDate,
          amountPaise: bill.totalPaise,
          status: bill.status,
          partyName: bill.partyName,
          narration: bill.narration,
          voucherId,
          lines: bill.lines.map((line) => ({
            description: line.description,
            accountOrCategory: line.ledgerName,
            amountPaise: line.amountPaise + line.taxPaise,
          })),
        },
      };
    }
    case 'invoice': {
      const invoice = await loadInvoice(tx, documentId);
      if (!invoice) return null;
      const voucherId = invoice.voucher?.id ?? null;
      return {
        status: invoice.status,
        title: `${invoice.invoiceNumber} — ${invoice.partyName}`,
        amountPaise: invoice.totalPaise,
        voucherId,
        snapshot: {
          documentNumber: invoice.invoiceNumber,
          documentDate: invoice.invoiceDate,
          amountPaise: invoice.totalPaise,
          status: invoice.status,
          partyName: invoice.partyName,
          narration: invoice.narration,
          voucherId,
          lines: invoice.lines.map((line) => ({
            description: line.description,
            accountOrCategory: line.ledgerName,
            amountPaise: line.amountPaise + line.taxPaise,
          })),
        },
      };
    }
    case 'expense': {
      const expense = await loadOfficeExpense(tx, documentId);
      if (!expense) return null;
      const voucherId = expense.voucher?.id ?? null;
      return {
        status: expense.status,
        title: `${expense.expenseNumber} — ${expense.payeeLabel}`,
        amountPaise: expense.totalPaise,
        voucherId,
        snapshot: {
          documentNumber: expense.expenseNumber,
          documentDate: expense.expenseDate,
          amountPaise: expense.totalPaise,
          status: expense.status,
          partyName: expense.payeeLabel,
          narration: expense.narration || expense.description,
          voucherId,
          lines: [
            {
              description: expense.description,
              accountOrCategory: `${expense.categoryName} · ${expense.expenseLedgerName}`,
              amountPaise: expense.totalPaise,
            },
          ],
        },
      };
    }
    case 'claim': {
      const claim = await loadExpenseClaim(tx, documentId);
      if (!claim) return null;
      const voucherId = claim.voucher?.id ?? null;
      return {
        status: claim.status,
        title: `${claim.claimNumber} — ${claim.employeeName}`,
        amountPaise: claim.totalPaise,
        voucherId,
        snapshot: {
          documentNumber: claim.claimNumber,
          documentDate: claim.fromDate,
          amountPaise: claim.totalPaise,
          status: claim.status,
          partyName: claim.employeeName,
          narration: claim.purpose,
          voucherId,
          lines: claim.lines.map((line) => ({
            description: line.description,
            accountOrCategory: line.ledgerName ?? line.lineType,
            amountPaise: line.amountPaise,
          })),
        },
      };
    }
    case 'netting': {
      const netting = await loadNetting(tx, documentId);
      if (!netting) return null;
      const voucherId = netting.voucher?.id ?? null;
      return {
        status: netting.status,
        title: `${netting.nettingNumber} — ${netting.partyName}`,
        amountPaise: netting.amountPaise,
        voucherId,
        snapshot: {
          documentNumber: netting.nettingNumber,
          documentDate: netting.nettingDate,
          amountPaise: netting.amountPaise,
          status: netting.status,
          partyName: netting.partyName,
          narration: netting.narration,
          voucherId,
          lines: [
            {
              description: `Payable: ${netting.payable.label}`,
              accountOrCategory: netting.payable.ledgerName,
              amountPaise: netting.amountPaise,
            },
            {
              description: `Receivable: ${netting.receivable.label}`,
              accountOrCategory: netting.receivable.ledgerName,
              amountPaise: netting.amountPaise,
            },
          ],
        },
      };
    }
    default:
      return null;
  }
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
    const { status, documentType, documentId } = parsedQuery.data;
    const statusFilter: EditRequestStatus | undefined =
      status && status !== 'all' ? status : undefined;
    return withCompany(db, request.company!.id, (tx) =>
      listEditRequestsInTx(tx, {
        status: statusFilter,
        documentType,
        documentId,
      }),
    );
  });

  app.post('/c/:companyId/edit-requests', allowed('edit'), async (request, reply) => {
    const parsed = createBody.safeParse(request.body);
    if (!parsed.success || !isApprovalDocumentType(parsed.data.documentType)) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a valid approved or posted entry to request edits for.',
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
      const doc = await loadDocumentForEditRequest(tx, documentType, documentId);
      if (!doc) {
        return { kind: 'error' as const, status: 404, body: NOT_FOUND };
      }
      if (doc.status !== 'approved' && doc.status !== 'posted') {
        return {
          kind: 'error' as const,
          status: 409,
          body: {
            code: 'CONFLICT',
            message: 'Edit requests can only be submitted for approved or posted entries.',
          } satisfies ApiErrorBody,
        };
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
        entityType: auditEntityForDocument(documentType),
        entityId: documentId,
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
          const doc = await loadDocumentForEditRequest(tx, locked.documentType, locked.documentId);
          if (!doc) {
            return {
              kind: 'error' as const,
              status: 404,
              body: {
                code: 'NOT_FOUND',
                message: 'The underlying entry no longer exists.',
              } satisfies ApiErrorBody,
            };
          }
          if (doc.status !== 'approved' && doc.status !== 'posted') {
            return {
              kind: 'error' as const,
              status: 409,
              body: {
                code: 'CONFLICT',
                message: 'The underlying entry is no longer in approved or posted status.',
              } satisfies ApiErrorBody,
            };
          }

          if (doc.status === 'approved') {
            await unlockApprovedDocumentToDraftInTx(tx, locked.documentType, locked.documentId);
          }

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
            entityType: auditEntityForDocument(locked.documentType),
            entityId: locked.documentId,
            action: 'approve',
            actor,
            summary:
              doc.status === 'approved'
                ? `Approved edit request (unlocked to Draft): ${locked.reason}${comment ? ` — ${comment}` : ''}`
                : `Approved edit request (unlocked reversal): ${locked.reason}${comment ? ` — ${comment}` : ''}`,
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
          entityType: auditEntityForDocument(locked.documentType),
          entityId: locked.documentId,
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
