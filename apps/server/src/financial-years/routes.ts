import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { companies } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  financialYearLabel,
  validateFinancialYear,
  validateYearReopenReason,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { PostingError } from '../vouchers/routes';
import { closeYear, lockYear, reopenYear } from './close';
import { createFinancialYear, listFinancialYears } from './years';

export interface FinancialYearRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const yearBody = z.object({ startYear: z.number().default(Number.NaN) });
const yearParams = z.object({ yearId: z.uuid() });
const reopenBody = z.object({ reason: z.string().max(2000).default('') });

const notFound = (reply: FastifyReply) =>
  reply
    .code(404)
    .send({ code: 'NOT_FOUND', message: 'Financial year not found.' } satisfies ApiErrorBody);

export function registerFinancialYearRoutes(
  app: FastifyInstance,
  options: FinancialYearRouteOptions,
) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/financial-years',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) => withCompany(db, request.company!.id, listFinancialYears),
  );

  app.post(
    '/c/:companyId/financial-years',
    { preHandler: [...companyAccess, requirePermission('accounting', 'admin')] },
    async (request, reply) => {
      const parsed = yearBody.safeParse(request.body);
      const input = { startYear: parsed.success ? parsed.data.startYear : Number.NaN };
      const fieldErrors = validateFinancialYear(input);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the highlighted fields.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }

      const companyId = request.company!.id;
      const [company] = await db
        .select({ fyStartMonth: companies.fyStartMonth })
        .from(companies)
        .where(eq(companies.id, companyId));
      const startMonth = company!.fyStartMonth;
      const label = financialYearLabel(input.startYear, startMonth);
      try {
        const created = await withCompany(db, companyId, async (tx) => {
          const year = await createFinancialYear(tx, companyId, input.startYear, startMonth);
          await recordAudit(tx, {
            companyId,
            entityType: 'financial_year',
            entityId: year.id,
            action: 'create',
            actor: request.auth!.user,
            changes: [
              { field: 'label', label: 'Financial year', before: null, after: label },
              {
                field: 'dates',
                label: 'Dates',
                before: null,
                after: `${year.startDate} to ${year.endDate}`,
              },
            ],
            summary: '12 monthly periods created',
          });
          return (await listFinancialYears(tx)).find((candidate) => candidate.id === year.id)!;
        });
        return reply.code(201).send(created);
      } catch (error) {
        const code = (error as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505' && code !== '23P01') throw error;
        const message = `${label} overlaps a financial year this company already has.`;
        return reply.code(409).send({
          code: 'CONFLICT',
          message,
          fieldErrors: { startYear: message },
        } satisfies ApiErrorBody);
      }
    },
  );

  const ownerOnly = (request: FastifyRequest, reply: FastifyReply, action: string) => {
    if (request.auth!.user.isOwner) return true;
    void reply.code(403).send({
      code: 'FORBIDDEN',
      message: `Only the owner can ${action} a financial year.`,
    } satisfies ApiErrorBody);
    return false;
  };

  /** Owner-only hard close: profit to retained earnings, every month locked. */
  app.post(
    '/c/:companyId/financial-years/:yearId/close',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      if (!ownerOnly(request, reply, 'close')) return reply;
      const params = yearParams.safeParse(request.params);
      if (!params.success) return notFound(reply);
      const companyId = request.company!.id;
      const [company] = await db
        .select({ fyStartMonth: companies.fyStartMonth })
        .from(companies)
        .where(eq(companies.id, companyId));
      try {
        return await withCompany(db, companyId, async (tx) => {
          const year = await lockYear(tx, params.data.yearId);
          const result = await closeYear(tx, year, request.auth!.user, company!.fyStartMonth);
          const years = await listFinancialYears(tx);
          return { ...result, year: years.find((candidate) => candidate.id === year.id)! };
        });
      } catch (error) {
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/financial-years/:yearId/reopen',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      if (!ownerOnly(request, reply, 'reopen')) return reply;
      const params = yearParams.safeParse(request.params);
      if (!params.success) return notFound(reply);
      const reason = (reopenBody.safeParse(request.body).data?.reason ?? '').trim();
      const reasonError = validateYearReopenReason(reason);
      if (reasonError) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: reasonError,
          fieldErrors: { reason: reasonError },
        } satisfies ApiErrorBody);
      }
      try {
        return await withCompany(db, request.company!.id, async (tx) => {
          const year = await lockYear(tx, params.data.yearId);
          await reopenYear(tx, year, request.auth!.user, reason);
          return (await listFinancialYears(tx)).find((candidate) => candidate.id === year.id)!;
        });
      } catch (error) {
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        throw error;
      }
    },
  );

  app.get(
    '/c/:companyId/financial-years/:yearId/history',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const params = yearParams.safeParse(request.params);
      if (!params.success) return notFound(reply);
      return withCompany(db, request.company!.id, (tx) =>
        listAudit(tx, 'financial_year', params.data.yearId),
      );
    },
  );
}
