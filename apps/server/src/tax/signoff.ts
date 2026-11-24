import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { desc, max } from 'drizzle-orm';
import { z } from 'zod';
import { taxCodes, taxConfigSignoffs, tdsSections, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  diffRecords,
  evaluateTaxSignoffStatus,
  normalizeTaxSignoffInput,
  TAX_SIGNOFF_AUDIT_FIELDS,
  taxSignoffAuditView,
  validateTaxSignoffInput,
  type PermissionAction,
  type TaxConfigSignoff,
  type TaxSignoffInput,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';

export interface TaxSignoffRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const recordSignoffBody = z.object({
  caName: z.string().max(300).default(''),
  caMembershipNumber: z.string().max(100).default(''),
  reviewDate: z.string().max(30).default(''),
  notes: z.string().max(2000).default(''),
});

export class TaxSignoffError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new TaxSignoffError(400, {
    code: 'VALIDATION_FAILED',
    message:
      fieldErrors.caName ??
      fieldErrors.reviewDate ??
      fieldErrors.caMembershipNumber ??
      fieldErrors.notes ??
      fallback,
    fieldErrors,
  });

function toTaxConfigSignoff(row: typeof taxConfigSignoffs.$inferSelect): TaxConfigSignoff {
  return {
    id: row.id,
    companyId: row.companyId,
    caName: row.caName,
    caMembershipNumber: row.caMembershipNumber,
    reviewDate: row.reviewDate,
    notes: row.notes,
    signedOffBy: row.signedOffBy,
    signedOffByName: row.signedOffByName,
    signedOffAt: row.signedOffAt.toISOString(),
  };
}

function toIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function pickLatestTimestamp(values: readonly (string | null)[]): string | null {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latest = value;
      latestMs = ms;
    }
  }
  return latest;
}

export async function getTaxSignoffStateInTx(
  tx: Transaction,
  companyId: string,
): Promise<TaxSignoffState> {
  const [signoffRows, [taxCodeMax], [tdsMax], history] = await Promise.all([
    tx
      .select()
      .from(taxConfigSignoffs)
      .orderBy(desc(taxConfigSignoffs.signedOffAt), desc(taxConfigSignoffs.id)),
    tx.select({ latest: max(taxCodes.updatedAt) }).from(taxCodes),
    tx.select({ latest: max(tdsSections.updatedAt) }).from(tdsSections),
    listAudit(tx, 'tax_signoff', companyId),
  ]);

  const signoffs = signoffRows.map(toTaxConfigSignoff);
  const latestTaxConfigUpdatedAt = pickLatestTimestamp([
    toIsoTimestamp(taxCodeMax?.latest),
    toIsoTimestamp(tdsMax?.latest),
  ]);
  const evaluation = evaluateTaxSignoffStatus({ signoffs, latestTaxConfigUpdatedAt });

  return {
    ...evaluation,
    latestTaxConfigUpdatedAt,
    signoffs,
    history,
  };
}

export async function recordTaxSignoffInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TaxSignoffState> {
  const parsed = recordSignoffBody.safeParse(rawBody);
  const input: TaxSignoffInput = normalizeTaxSignoffInput(
    parsed.success
      ? {
          caName: parsed.data.caName,
          caMembershipNumber: parsed.data.caMembershipNumber,
          reviewDate: parsed.data.reviewDate,
          notes: parsed.data.notes,
        }
      : { caName: '', caMembershipNumber: '', reviewDate: '', notes: '' },
  );

  const errors = validateTaxSignoffInput(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const previousState = await getTaxSignoffStateInTx(tx, companyId);

  const id = uuidv7();
  const now = new Date();
  const [inserted] = await tx
    .insert(taxConfigSignoffs)
    .values({
      id,
      companyId,
      caName: input.caName,
      caMembershipNumber: input.caMembershipNumber ?? '',
      reviewDate: input.reviewDate,
      notes: input.notes ?? '',
      signedOffBy: actor.id,
      signedOffByName: actor.displayName,
      signedOffAt: now,
    })
    .returning();

  const created = toTaxConfigSignoff(inserted!);
  await recordAudit(tx, {
    companyId,
    entityType: 'tax_signoff',
    entityId: companyId,
    action: 'approve',
    actor,
    changes: diffRecords(null, taxSignoffAuditView(created), TAX_SIGNOFF_AUDIT_FIELDS),
    summary:
      previousState.status === 'stale'
        ? `Re-recorded CA tax configuration sign-off by ${created.caName} (reviewed ${created.reviewDate})`
        : `Recorded CA tax configuration sign-off by ${created.caName} (reviewed ${created.reviewDate})`,
  });

  return getTaxSignoffStateInTx(tx, companyId);
}

export function registerTaxSignoffRoutes(app: FastifyInstance, options: TaxSignoffRouteOptions) {
  const { db, companyAccess } = options;
  const base = '/c/:companyId/tax-signoff';
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof TaxSignoffError) return reply.code(error.status).send(error.body);
    throw error;
  };

  app.get(base, allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) =>
      getTaxSignoffStateInTx(tx, request.company!.id),
    ),
  );

  app.get(`${base}/history`, allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'tax_signoff', request.company!.id),
    ),
  );

  app.post(base, allowed('admin'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const updated = await withCompany(db, companyId, (tx) =>
        recordTaxSignoffInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(updated);
    } catch (error) {
      return fail(reply, error);
    }
  });
}
