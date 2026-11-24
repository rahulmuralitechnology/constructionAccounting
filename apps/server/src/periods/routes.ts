import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, between, count, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { accountingPeriods, financialYears, vouchers } from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode } from '@ledgerworks/core';
import {
  checklistMessage,
  CLOSE_CHECKS,
  isManualCheck,
  PERIOD_STATUS_LABELS,
  validateReopenReason,
  type CloseCheck,
  type PeriodClose,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';

export interface PeriodRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const periodParams = z.object({ periodId: z.uuid() });
const checkParams = z.object({ periodId: z.uuid(), checkKey: z.string().max(40) });
const checkBody = z.object({ done: z.boolean().default(false) });
const reopenBody = z.object({ reason: z.string().max(2000).default('') });

type PeriodRow = typeof accountingPeriods.$inferSelect;

const send = (reply: FastifyReply, status: number, code: ApiErrorCode, message: string) =>
  reply.code(status).send({ code, message } satisfies ApiErrorBody);

const NOT_FOUND = 'Accounting period not found.';

class PeriodError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function lockPeriod(tx: Transaction, periodId: string) {
  const [period] = await tx
    .select()
    .from(accountingPeriods)
    .where(eq(accountingPeriods.id, periodId))
    .for('update');
  if (!period) throw new PeriodError(404, 'NOT_FOUND', NOT_FOUND);
  return period;
}

export async function loadPeriodClose(tx: Transaction, period: PeriodRow): Promise<PeriodClose> {
  const [year] = await tx
    .select({ label: financialYears.label })
    .from(financialYears)
    .where(eq(financialYears.id, period.financialYearId));
  const [drafts] = await tx
    .select({ total: count() })
    .from(vouchers)
    .where(
      and(
        inArray(vouchers.status, ['draft', 'submitted', 'approved']),
        between(vouchers.voucherDate, period.startDate, period.endDate),
      ),
    );
  const draftCount = drafts?.total ?? 0;
  const checks: CloseCheck[] = CLOSE_CHECKS.map((check) => {
    if (check.automatic) {
      return {
        key: check.key,
        label: check.label,
        automatic: true,
        done: draftCount === 0,
        detail:
          draftCount === 0
            ? null
            : `${draftCount} draft ${draftCount === 1 ? 'voucher' : 'vouchers'} dated in ${period.label}`,
      };
    }
    const confirmed = period.checklist[check.key];
    return {
      key: check.key,
      label: check.label,
      automatic: false,
      done: Boolean(confirmed),
      detail: confirmed ? `Confirmed by ${confirmed.by}` : null,
    };
  });
  return {
    period: {
      id: period.id,
      periodNo: period.periodNo,
      label: period.label,
      startDate: period.startDate,
      endDate: period.endDate,
      status: period.status,
    },
    yearLabel: year?.label ?? '',
    checks,
    closedBy: period.closedBy,
    closedAt: period.closedAt?.toISOString() ?? null,
  };
}

export function registerPeriodRoutes(app: FastifyInstance, options: PeriodRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'admin') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  /** Runs a change to one period, mapping PeriodError to its response. */
  async function change(
    reply: FastifyReply,
    companyId: string,
    periodId: string,
    work: (tx: Transaction, period: PeriodRow) => Promise<void>,
  ) {
    try {
      return await withCompany(db, companyId, async (tx) => {
        const period = await lockPeriod(tx, periodId);
        await work(tx, period);
        return loadPeriodClose(tx, await lockPeriod(tx, periodId));
      });
    } catch (error) {
      if (error instanceof PeriodError) return send(reply, error.status, error.code, error.message);
      throw error;
    }
  }

  app.get('/c/:companyId/periods/:periodId/close', allowed('view'), async (request, reply) => {
    const params = periodParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', NOT_FOUND);
    const result = await withCompany(db, request.company!.id, async (tx) => {
      const [period] = await tx
        .select()
        .from(accountingPeriods)
        .where(eq(accountingPeriods.id, params.data.periodId));
      return period ? loadPeriodClose(tx, period) : null;
    });
    return result ?? send(reply, 404, 'NOT_FOUND', NOT_FOUND);
  });

  /** Confirms or clears a manual checklist item. */
  app.put(
    '/c/:companyId/periods/:periodId/checks/:checkKey',
    allowed('admin'),
    async (request, reply) => {
      const params = checkParams.safeParse(request.params);
      if (!params.success || !isManualCheck(params.data.checkKey)) {
        return send(reply, 404, 'NOT_FOUND', 'Checklist item not found.');
      }
      const key = params.data.checkKey;
      const done = checkBody.safeParse(request.body).data?.done ?? false;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      return change(reply, companyId, params.data.periodId, async (tx, period) => {
        if (period.status !== 'open') {
          throw new PeriodError(409, 'PERIOD_CLOSED', `${period.label} is already closed.`);
        }
        if (Boolean(period.checklist[key]) === done) return;
        const checklist = { ...period.checklist };
        if (done) checklist[key] = { by: actor.displayName, at: new Date().toISOString() };
        else delete checklist[key];
        await tx
          .update(accountingPeriods)
          .set({ checklist })
          .where(eq(accountingPeriods.id, period.id));
        const label = CLOSE_CHECKS.find((check) => check.key === key)!.label;
        await recordAudit(tx, {
          companyId,
          entityType: 'accounting_period',
          entityId: period.id,
          action: 'edit',
          actor,
          changes: [
            {
              field: key,
              label,
              before: done ? 'Not confirmed' : 'Confirmed',
              after: done ? 'Confirmed' : 'Not confirmed',
            },
          ],
        });
      });
    },
  );

  /** Soft close: only when every checklist item is done. */
  app.post('/c/:companyId/periods/:periodId/close', allowed('admin'), async (request, reply) => {
    const params = periodParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    return change(reply, companyId, params.data.periodId, async (tx, period) => {
      if (period.status !== 'open') {
        throw new PeriodError(409, 'PERIOD_CLOSED', `${period.label} is already closed.`);
      }
      const pending = checklistMessage((await loadPeriodClose(tx, period)).checks);
      if (pending) throw new PeriodError(409, 'CHECKLIST_PENDING', pending);
      await tx
        .update(accountingPeriods)
        .set({ status: 'soft_closed', closedBy: actor.displayName, closedAt: new Date() })
        .where(eq(accountingPeriods.id, period.id));
      await recordAudit(tx, {
        companyId,
        entityType: 'accounting_period',
        entityId: period.id,
        action: 'close',
        actor,
        summary: `${period.label} soft closed`,
        changes: [
          {
            field: 'status',
            label: 'Status',
            before: PERIOD_STATUS_LABELS.open,
            after: PERIOD_STATUS_LABELS.soft_closed,
          },
        ],
      });
    });
  });

  app.post('/c/:companyId/periods/:periodId/reopen', allowed('admin'), async (request, reply) => {
    const params = periodParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', NOT_FOUND);
    const reason = (reopenBody.safeParse(request.body).data?.reason ?? '').trim();
    const reasonError = validateReopenReason(reason);
    if (reasonError) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: reasonError,
        fieldErrors: { reason: reasonError },
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    return change(reply, companyId, params.data.periodId, async (tx, period) => {
      if (period.status === 'open') {
        throw new PeriodError(409, 'PERIOD_NOT_CLOSED', `${period.label} is already open.`);
      }
      if (period.status === 'closed') {
        throw new PeriodError(
          409,
          'YEAR_CLOSED',
          `${period.label} is locked by the year-end close. The owner must reopen the year first.`,
        );
      }
      await tx
        .update(accountingPeriods)
        .set({ status: 'open', closedBy: null, closedAt: null })
        .where(eq(accountingPeriods.id, period.id));
      await recordAudit(tx, {
        companyId,
        entityType: 'accounting_period',
        entityId: period.id,
        action: 'reopen',
        actor,
        summary: `Reason: ${reason}`,
        changes: [
          {
            field: 'status',
            label: 'Status',
            before: PERIOD_STATUS_LABELS[period.status],
            after: PERIOD_STATUS_LABELS.open,
          },
        ],
      });
    });
  });

  app.get('/c/:companyId/periods/:periodId/history', allowed('view'), async (request, reply) => {
    const params = periodParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'accounting_period', params.data.periodId),
    );
  });
}
