import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { companies, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  COMPANY_FIELD_LABELS,
  diffRecords,
  formatCompanyField,
  normalizeCompanyInput,
  validateCompany,
  type Company,
  type CompanyInput,
  type CurrencyCode,
  type EntityType,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { listAudit, recordAudit } from '../audit/audit';
import { seedChartOfAccounts, seedStarterLedgers } from '../chart/chart';
import { seedExpenseCategories } from '../expenses/routes';
import { createCurrentFinancialYear } from '../financial-years/years';
import { seedDefaultTaxCodesInTx } from '../tax/tax-codes';
import { seedDefaultTdsSectionsInTx } from '../tax/tds';
import { accessibleCompanies, withCompany } from './context';

export interface CompanyRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
  /** requireSession followed by the company context check. */
  companyAccess: preHandlerHookHandler[];
}

const text = z.string().max(500).default('');

const companyBody = z.object({
  code: text,
  legalName: text,
  tradeName: text,
  entityType: text,
  addressLine1: text,
  addressLine2: text,
  city: text,
  stateCode: text,
  pincode: text,
  pan: text,
  gstin: text,
  cin: text,
  tan: text,
  contactName: text,
  contactEmail: text,
  contactPhone: text,
  currency: text,
  fyStartMonth: z.number().int().default(4),
});

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({ status: z.enum(['active', 'inactive', 'all']).default('all') });

const UNIQUE_FIELD_BY_CONSTRAINT: Record<string, [keyof CompanyInput, string]> = {
  companies_code_key: ['code', 'Another company already uses this code.'],
  companies_gstin_key: ['gstin', 'Another company already has this GSTIN.'],
};

type CompanyRow = typeof companies.$inferSelect;

export function toCompany(row: CompanyRow): Company {
  return {
    id: row.id,
    code: row.code,
    legalName: row.legalName,
    tradeName: row.tradeName ?? '',
    entityType: row.entityType as EntityType,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2 ?? '',
    city: row.city,
    stateCode: row.stateCode,
    pincode: row.pincode,
    pan: row.pan ?? '',
    gstin: row.gstin ?? '',
    cin: row.cin ?? '',
    tan: row.tan ?? '',
    contactName: row.contactName ?? '',
    contactEmail: row.contactEmail ?? '',
    contactPhone: row.contactPhone ?? '',
    currency: row.currency as CurrencyCode,
    fyStartMonth: row.fyStartMonth,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toColumns(input: CompanyInput) {
  const orNull = (value: string) => value || null;
  return {
    code: input.code,
    legalName: input.legalName,
    tradeName: orNull(input.tradeName),
    entityType: input.entityType,
    addressLine1: input.addressLine1,
    addressLine2: orNull(input.addressLine2),
    city: input.city,
    stateCode: input.stateCode,
    pincode: input.pincode,
    pan: orNull(input.pan),
    gstin: orNull(input.gstin),
    cin: orNull(input.cin),
    tan: orNull(input.tan),
    contactName: orNull(input.contactName),
    contactEmail: orNull(input.contactEmail),
    contactPhone: orNull(input.contactPhone),
    currency: input.currency,
    fyStartMonth: input.fyStartMonth,
  };
}

const companyChanges = (before: CompanyInput | null, after: CompanyInput) =>
  diffRecords(before, after, COMPANY_FIELD_LABELS, formatCompanyField);

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Company not found.' };

export function registerCompanyRoutes(app: FastifyInstance, options: CompanyRouteOptions) {
  const { db, requireSession, companyAccess } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only the owner can manage companies.',
      });
    }
  }

  const ownerOnly = { preHandler: [requireSession, requireOwner] };

  app.get('/me/companies', { preHandler: requireSession }, async (request) =>
    accessibleCompanies(db, request.auth!.user),
  );

  app.get('/c/:companyId', { preHandler: companyAccess }, async (request) => request.company);

  /** Parses and validates a company body, sending a 400 with field messages when invalid. */
  function parseCompany(request: FastifyRequest, reply: FastifyReply): CompanyInput | null {
    const parsed = companyBody.safeParse(request.body);
    if (!parsed.success) {
      void sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'The company details could not be read.',
      });
      return null;
    }
    const input = normalizeCompanyInput(parsed.data as CompanyInput);
    const fieldErrors = validateCompany(input);
    if (Object.keys(fieldErrors).length > 0) {
      void sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      });
      return null;
    }
    return input;
  }

  /** Turns a unique-index violation into a field message; rethrows anything else. */
  function sendConflict(reply: FastifyReply, error: unknown) {
    const pgError = error as { cause?: { code?: string; constraint?: string } };
    const unique =
      pgError.cause?.code === '23505'
        ? UNIQUE_FIELD_BY_CONSTRAINT[pgError.cause.constraint ?? '']
        : undefined;
    if (!unique) throw error;
    const [field, message] = unique;
    return sendError(reply, 409, { code: 'CONFLICT', message, fieldErrors: { [field]: message } });
  }

  app.get('/companies', ownerOnly, async (request, reply) => {
    const parsed = listQuery.safeParse(request.query);
    if (!parsed.success) {
      return sendError(reply, 400, { code: 'VALIDATION_FAILED', message: 'Unknown status.' });
    }
    const { status } = parsed.data;
    const rows = await db
      .select()
      .from(companies)
      .where(status === 'all' ? undefined : eq(companies.status, status))
      .orderBy(asc(companies.legalName));
    return rows.map(toCompany);
  });

  app.post('/companies', ownerOnly, async (request, reply) => {
    const input = parseCompany(request, reply);
    if (!input) return reply;
    const id = uuidv7();
    try {
      const row = await withCompany(db, id, async (tx) => {
        const [created] = await tx
          .insert(companies)
          .values({ id, ...toColumns(input) })
          .returning();
        await seedChartOfAccounts(tx, id);
        const taxCodeIds = await seedDefaultTaxCodesInTx(tx, id, request.auth!.user);
        const starterLedgerIds = await seedStarterLedgers(tx, id, taxCodeIds);
        await seedDefaultTdsSectionsInTx(tx, id, request.auth!.user);
        await seedExpenseCategories(tx, id, {
          defaultLedgerId: starterLedgerIds.get('Office & Admin Expenses') ?? null,
          defaultTaxCodeId: taxCodeIds.get('GST18') ?? null,
        });
        await createCurrentFinancialYear(tx, id, input.fyStartMonth);
        await recordAudit(tx, {
          companyId: id,
          entityType: 'company',
          entityId: id,
          action: 'create',
          actor: request.auth!.user,
          changes: companyChanges(null, input),
        });
        return created!;
      });
      return reply.code(201).send(toCompany(row));
    } catch (error) {
      return sendConflict(reply, error);
    }
  });

  app.get('/companies/:id/history', ownerOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    return withCompany(db, params.data.id, (tx) => listAudit(tx, 'company', params.data.id));
  });

  app.get('/companies/:id', ownerOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    const [row] = await db.select().from(companies).where(eq(companies.id, params.data.id));
    return row ? toCompany(row) : sendError(reply, 404, NOT_FOUND);
  });

  app.put('/companies/:id', ownerOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    const input = parseCompany(request, reply);
    if (!input) return reply;
    const id = params.data.id;
    try {
      const row = await withCompany(db, id, async (tx) => {
        const [current] = await tx
          .select()
          .from(companies)
          .where(eq(companies.id, id))
          .for('update');
        if (!current) return null;
        const changes = companyChanges(toCompany(current), input);
        if (changes.length === 0) return current;
        const [updated] = await tx
          .update(companies)
          .set({ ...toColumns(input), updatedAt: new Date() })
          .where(eq(companies.id, id))
          .returning();
        await recordAudit(tx, {
          companyId: id,
          entityType: 'company',
          entityId: id,
          action: 'edit',
          actor: request.auth!.user,
          changes,
        });
        return updated!;
      });
      return row ? toCompany(row) : sendError(reply, 404, NOT_FOUND);
    } catch (error) {
      return sendConflict(reply, error);
    }
  });

  for (const [action, status] of [
    ['deactivate', 'inactive'],
    ['reactivate', 'active'],
  ] as const) {
    app.post(`/companies/:id/${action}`, ownerOnly, async (request, reply) => {
      const params = idParams.safeParse(request.params);
      if (!params.success) return sendError(reply, 404, NOT_FOUND);
      const now = new Date();
      const id = params.data.id;
      const row = await withCompany(db, id, async (tx) => {
        const [updated] = await tx
          .update(companies)
          .set({ status, deactivatedAt: status === 'inactive' ? now : null, updatedAt: now })
          .where(and(eq(companies.id, id), ne(companies.status, status)))
          .returning();
        if (updated) {
          await recordAudit(tx, {
            companyId: id,
            entityType: 'company',
            entityId: id,
            action,
            actor: request.auth!.user,
          });
          return updated;
        }
        const [unchanged] = await tx.select().from(companies).where(eq(companies.id, id));
        return unchanged ?? null;
      });
      return row ? toCompany(row) : sendError(reply, 404, NOT_FOUND);
    });
  }
}
