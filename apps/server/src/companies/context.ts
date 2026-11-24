import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { companies, companyMembers } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  can,
  forbiddenMessage,
  type CompanySummary,
  type PermissionAction,
  type PermissionArea,
} from '@ledgerworks/domain';
import type { Database } from '../services';

declare module 'fastify' {
  interface FastifyRequest {
    company?: CompanySummary;
  }
}

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Runs `work` in a transaction scoped to one company. Row-level security on company tables
 * only exposes that company's rows, so a query that forgets its company filter still cannot
 * read or write another company's data.
 */
export function withCompany<T>(
  db: Database,
  companyId: string,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.company_id', ${companyId}, true)`);
    return work(tx);
  });
}

/** Runs `work` over `items` with bounded concurrency so multi-company queries stay within pg.Pool limits. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
}

/**
 * Runs read-only `work` over many companies using `limit` concurrent transactions, updating
 * `app.company_id` per company inside each worker transaction to keep RLS enforced while avoiding
 * per-company BEGIN/COMMIT roundtrips on large deployments.
 */
export async function mapCompaniesWithConcurrency<T extends { id: string }, R>(
  db: Database,
  items: readonly T[],
  limit: number,
  work: (tx: Transaction, item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  if (items.length === 1) {
    const only = items[0]!;
    return [await withCompany(db, only.id, (tx) => work(tx, only))];
  }
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      await db.transaction(async (tx) => {
        while (nextIndex < items.length) {
          const index = nextIndex++;
          const item = items[index]!;
          await tx.execute(sql`select set_config('app.company_id', ${item.id}, true)`);
          results[index] = await work(tx, item);
        }
      });
    }),
  );
  return results;
}

const companyColumns = {
  id: companies.id,
  code: companies.code,
  legalName: companies.legalName,
  status: companies.status,
};

/**
 * Companies the user may open, with their role in each: every company for the owner,
 * otherwise their memberships. Pass `companyId` to look up a single company.
 */
export async function accessibleCompanies(
  db: Database,
  user: AuthUser,
  companyId?: string,
): Promise<CompanySummary[]> {
  if (user.isOwner) {
    const rows = await db
      .select(companyColumns)
      .from(companies)
      .where(companyId ? eq(companies.id, companyId) : undefined)
      .orderBy(asc(companies.legalName));
    return rows.map((row) => ({ ...row, role: null, approvalLimitPaise: null }));
  }
  return db
    .select({
      ...companyColumns,
      role: companyMembers.role,
      approvalLimitPaise: companyMembers.approvalLimitPaise,
    })
    .from(companies)
    .innerJoin(companyMembers, eq(companyMembers.companyId, companies.id))
    .where(
      and(eq(companyMembers.userId, user.id), companyId ? eq(companies.id, companyId) : undefined),
    )
    .orderBy(asc(companies.legalName));
}

/** preHandler for company routes, run after companyContext: checks the role's permission matrix. */
export function requirePermission(area: PermissionArea, action: PermissionAction) {
  return async function checkPermission(request: FastifyRequest, reply: FastifyReply) {
    const { role } = request.company!;
    if (can(role, area, action)) return;
    return reply.code(403).send({
      code: 'FORBIDDEN',
      message: forbiddenMessage(role!, area, action),
    } satisfies ApiErrorBody);
  };
}

const companyParams = z.object({ companyId: z.uuid() });

const NO_ACCESS: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You do not have access to this company.',
};

/**
 * preHandler for `/c/:companyId/...` routes; run after requireSession. Unknown companies get
 * the same answer as forbidden ones so IDs cannot be probed.
 */
export function companyContext(db: Database) {
  return async function requireCompany(request: FastifyRequest, reply: FastifyReply) {
    const params = companyParams.safeParse(request.params);
    if (!params.success) return reply.code(403).send(NO_ACCESS);
    const [company] = await accessibleCompanies(db, request.auth!.user, params.data.companyId);
    if (!company) return reply.code(403).send(NO_ACCESS);
    request.company = company;
  };
}
