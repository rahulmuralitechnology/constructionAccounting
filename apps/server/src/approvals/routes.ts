import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { approvalWorkflows, attachments, projects, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  APPROVAL_DOCUMENT_TYPES,
  approvalBlocker,
  approvalDocumentLabel,
  DEFAULT_APPROVAL_STEPS,
  describeStepConditions,
  isApprovalDocumentType,
  roleLabel,
  validateApprovalSteps,
  validateDecision,
  type ApprovalRequest,
  type ApprovalStep,
  type ApprovalWorkflow,
  type CompanyRole,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { loadExpenseClaim } from '../claims/routes';
import { loadOfficeExpense } from '../expenses/routes';
import { ApprovalError, decide, loadRequest, pendingRequests, type ApprovalEffect } from './engine';

export interface ApprovalRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  effects: Partial<Record<ApprovalWorkflow['documentType'], ApprovalEffect>>;
}

const stepsBody = z.object({
  steps: z
    .array(
      z.object({
        name: z.string().max(200).default(''),
        approverRole: z.string().max(50).default(''),
        minAmountPaise: z.number().nullable().default(null),
        projectId: z.string().max(100).nullable().default(null),
      }),
    )
    .max(20)
    .default([]),
});
const decisionBody = z.object({
  decision: z.enum(['approve', 'reject', 'return']),
  comment: z.string().max(5000).default(''),
});
const requestParams = z.object({ requestId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Approval request not found.' };

const describeSteps = (steps: ApprovalStep[], projectName: (id: string) => string) =>
  steps
    .map((step) =>
      [
        step.name,
        ' (',
        [roleLabel(step.approverRole), describeStepConditions(step, projectName)]
          .filter(Boolean)
          .join(', '),
        ')',
      ].join(''),
    )
    .join(' → ');

export function registerApprovalRoutes(app: FastifyInstance, options: ApprovalRouteOptions) {
  const { db, companyAccess, effects } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ApprovalError) return reply.code(error.status).send(error.body);
    throw error;
  };

  app.get('/c/:companyId/approval-workflows', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx): Promise<ApprovalWorkflow[]> => {
      const rows = await tx.select().from(approvalWorkflows);
      return APPROVAL_DOCUMENT_TYPES.map(({ value }) => {
        const row = rows.find((candidate) => candidate.documentType === value);
        return {
          documentType: value,
          steps: row?.steps ?? DEFAULT_APPROVAL_STEPS,
          configured: Boolean(row),
        };
      });
    }),
  );

  app.put(
    '/c/:companyId/approval-workflows/:documentType',
    allowed('admin'),
    async (request, reply) => {
      const { documentType } = request.params as { documentType: string };
      if (!isApprovalDocumentType(documentType)) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Unknown document type.' });
      }
      const parsed = stepsBody.safeParse(request.body);
      const steps: ApprovalStep[] = (parsed.success ? parsed.data.steps : []).map((step) => ({
        name: step.name.trim(),
        approverRole: step.approverRole as CompanyRole,
        minAmountPaise: step.minAmountPaise,
        projectId: step.projectId || null,
      }));
      const fieldErrors = validateApprovalSteps(steps);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: fieldErrors.steps ?? 'Check the highlighted steps.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      return withCompany(db, companyId, async (tx) => {
        const projectIds = [
          ...new Set(steps.flatMap((step) => (step.projectId ? [step.projectId] : []))),
        ];
        const uuid = z.uuid();
        const found =
          projectIds.length > 0 && projectIds.every((id) => uuid.safeParse(id).success)
            ? await tx
                .select({ id: projects.id, name: projects.name })
                .from(projects)
                .where(inArray(projects.id, projectIds))
            : [];
        const unknown = steps.findIndex(
          (step) => step.projectId && !found.some((project) => project.id === step.projectId),
        );
        if (unknown >= 0) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'Choose a project from this company.',
            fieldErrors: { [`steps.${unknown}.projectId`]: 'Choose a project from this company.' },
          } satisfies ApiErrorBody);
        }
        const projectName = (id: string) => found.find((project) => project.id === id)?.name ?? id;
        const [existing] = await tx
          .select()
          .from(approvalWorkflows)
          .where(eq(approvalWorkflows.documentType, documentType))
          .for('update');
        const id = existing?.id ?? uuidv7();
        if (existing) {
          await tx
            .update(approvalWorkflows)
            .set({ steps, updatedAt: new Date() })
            .where(eq(approvalWorkflows.id, id));
        } else {
          await tx.insert(approvalWorkflows).values({ id, companyId, documentType, steps });
        }
        await recordAudit(tx, {
          companyId,
          entityType: 'approval_workflow',
          entityId: id,
          action: existing ? 'edit' : 'create',
          actor: request.auth!.user,
          summary: `${approvalDocumentLabel(documentType)}: ${describeSteps(steps, projectName)}`,
        });
        return { documentType, steps, configured: true } satisfies ApprovalWorkflow;
      });
    },
  );

  /** Requests waiting for a decision from this user. */
  app.get('/c/:companyId/approvals', allowed('view'), async (request) => {
    const user = { id: request.auth!.user.id, role: request.company!.role };
    return withCompany(db, request.company!.id, async (tx) => {
      const pending = await pendingRequests(tx);
      const visible = pending.filter((candidate) => approvalBlocker(candidate, user) === null);
      return enrichApprovalRequests(tx, visible);
    });
  });

  app.get('/c/:companyId/approvals/:requestId', allowed('view'), async (request, reply) => {
    const params = requestParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const found = await withCompany(db, request.company!.id, async (tx) => {
      const req = await loadRequest(tx, params.data.requestId);
      if (!req) return null;
      const [enriched] = await enrichApprovalRequests(tx, [req]);
      return enriched ?? req;
    });
    return found ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(
    '/c/:companyId/approvals/:requestId/decisions',
    allowed('approve'),
    async (request, reply) => {
      const params = requestParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const parsed = decisionBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose approve, return or reject.',
        } satisfies ApiErrorBody);
      }
      const comment = parsed.data.comment.trim();
      const problem = validateDecision(parsed.data.decision, comment);
      if (problem) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: problem,
          fieldErrors: { comment: problem },
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const { request: decided } = await decide(tx, {
            companyId,
            requestId: params.data.requestId,
            decision: parsed.data.decision,
            comment,
            actor: request.auth!.user,
            role: request.company!.role,
            effects,
          });
          const [enriched] = await enrichApprovalRequests(tx, [decided]);
          return enriched ?? decided;
        });
        return updated;
      } catch (error) {
        return fail(reply, error);
      }
    },
  );
}

async function enrichApprovalRequests(
  tx: Transaction,
  requests: readonly ApprovalRequest[],
): Promise<ApprovalRequest[]> {
  if (requests.length === 0) return [];
  const docIds = [...new Set(requests.map((item) => item.documentId))];
  const attachmentRows = await tx
    .select({ entityId: attachments.entityId })
    .from(attachments)
    .where(inArray(attachments.entityId, docIds));
  const counts = new Map<string, number>();
  for (const row of attachmentRows) {
    counts.set(row.entityId, (counts.get(row.entityId) ?? 0) + 1);
  }

  return Promise.all(
    requests.map(async (item): Promise<ApprovalRequest> => {
      const baseAttachmentCount = counts.get(item.documentId) ?? 0;
      if (item.documentType === 'claim') {
        const claim = await loadExpenseClaim(tx, item.documentId);
        return claim
          ? {
              ...item,
              policyFlags: claim.policyFlags ?? [],
              missingReceiptCount: claim.missingReceiptCount,
              attachmentCount: Math.max(
                baseAttachmentCount,
                claim.lines.filter((line) => Boolean(line.receiptAttachmentId)).length,
              ),
            }
          : { ...item, attachmentCount: baseAttachmentCount };
      }
      if (item.documentType === 'expense') {
        const expense = await loadOfficeExpense(tx, item.documentId);
        return expense
          ? {
              ...item,
              policyFlags: expense.policyFlags ?? [],
              attachmentCount: baseAttachmentCount,
            }
          : { ...item, attachmentCount: baseAttachmentCount };
      }
      return { ...item, attachmentCount: baseAttachmentCount };
    }),
  );
}
