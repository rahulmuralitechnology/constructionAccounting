import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { companies } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildCompanyCashPosition,
  buildConsolidatedCashPosition,
  todayInIndia,
  type CompanyCashPosition,
  type ConsolidatedCashPosition,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany } from '../companies/context';
import { listBankAccountsInTx } from './accounts';

export interface CashPositionRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
  companyAccess: preHandlerHookHandler[];
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });

const companyQuerySchema = z.object({
  asAt: isoDate.optional(),
});

const consolidatedQuerySchema = z.object({
  asAt: isoDate.optional(),
  companyIds: z.union([z.string(), z.array(z.string())]).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});

const uuidSchema = z.uuid();

type CompanyIdFilter = { kind: 'all' } | { kind: 'selected'; ids: string[] };

function parseCompanyIdsFilter(raw: string | string[] | undefined): CompanyIdFilter | null {
  if (raw === undefined) return { kind: 'all' };
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((item) => item.split(','))
    .map((item) => item.trim())
    .filter(Boolean);

  for (const id of parts) {
    if (!uuidSchema.safeParse(id).success) return null;
  }
  return { kind: 'selected', ids: [...new Set(parts)] };
}

export function registerCashPositionRoutes(
  app: FastifyInstance,
  options: CashPositionRouteOptions,
) {
  const { db, requireSession, companyAccess } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the owner can view the consolidated cash position.',
      } satisfies ApiErrorBody);
    }
  }

  app.get(
    '/c/:companyId/cash-position',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = companyQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter the date as YYYY-MM-DD.',
        } satisfies ApiErrorBody);
      }
      const asAtDate = parsed.data.asAt ?? todayInIndia();
      const company = request.company!;

      return withCompany(db, company.id, async (tx) => {
        const accounts = await listBankAccountsInTx(tx, { companyId: company.id, asAtDate });
        return buildCompanyCashPosition({
          company: {
            id: company.id,
            code: company.code,
            legalName: company.legalName,
            status: company.status,
          },
          accounts,
          asAtDate,
        }) satisfies CompanyCashPosition;
      });
    },
  );

  app.get(
    '/cash-position',
    { preHandler: [requireSession, requireOwner] },
    async (request, reply) => {
      const parsed = consolidatedQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter the date as YYYY-MM-DD and valid cash position filters.',
        } satisfies ApiErrorBody);
      }

      const idFilter = parseCompanyIdsFilter(parsed.data.companyIds);
      if (!idFilter) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose valid companies.',
        } satisfies ApiErrorBody);
      }

      const asAtDate = parsed.data.asAt ?? todayInIndia();
      const includeInactive = parsed.data.includeInactive === 'true';

      const allCompanies = await db
        .select({
          id: companies.id,
          code: companies.code,
          legalName: companies.legalName,
          status: companies.status,
        })
        .from(companies)
        .orderBy(asc(companies.legalName));

      const selectedSet = idFilter.kind === 'selected' ? new Set(idFilter.ids) : null;
      const hasExplicitInactive =
        selectedSet !== null &&
        allCompanies.some(
          (company) => company.status === 'inactive' && selectedSet.has(company.id),
        );
      const effectiveIncludeInactive = includeInactive || hasExplicitInactive;

      const availableCompanies = allCompanies.filter(
        (company) => effectiveIncludeInactive || company.status === 'active',
      );
      const targetCompanies = availableCompanies.filter((company) =>
        selectedSet ? selectedSet.has(company.id) : true,
      );

      // Each company's tables are RLS-isolated via app.company_id inside withCompany.
      const companyPositions: CompanyCashPosition[] = [];
      for (const company of targetCompanies) {
        const position = await withCompany(db, company.id, async (tx) => {
          const accounts = await listBankAccountsInTx(tx, { companyId: company.id, asAtDate });
          return buildCompanyCashPosition({
            company,
            accounts,
            asAtDate,
          });
        });
        companyPositions.push(position);
      }

      return buildConsolidatedCashPosition({
        companyPositions,
        selectedCompanyIds: targetCompanies.map((company) => company.id),
        includeInactiveCompanies: effectiveIncludeInactive,
        availableCompanies,
        asAtDate,
      }) satisfies ConsolidatedCashPosition;
    },
  );
}
