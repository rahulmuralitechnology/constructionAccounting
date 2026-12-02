import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { taxCodeRates, taxCodes, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  diffRecords,
  formatTaxRateBp,
  normalizeCreateTaxCodeInput,
  resolveEffectiveTaxRate,
  sortTaxCodeRates,
  TAX_CODE_AUDIT_FIELDS,
  taxCodeAuditView,
  taxCodeLabel,
  taxRatePercentFromBp,
  todayInIndia,
  validateAddTaxCodeRate,
  validateCreateTaxCode,
  validateUpdateTaxCode,
  type AddTaxCodeRateInput,
  type CreateTaxCodeInput,
  type IsoDate,
  type PermissionAction,
  type TaxCode,
  type TaxCodeRate,
  type TaxType,
  type UpdateTaxCodeInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';

export interface TaxCodeRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const taxCodeParams = z.object({ taxCodeId: z.uuid() });
const listQuery = z.object({
  asOf: isoDate.optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
});

const createTaxCodeBody = z.object({
  code: z.string().max(100).default(''),
  name: z.string().max(300).default(''),
  taxType: z.string().max(20).default('gst'),
  description: z.string().max(1000).default(''),
  effectiveFrom: z.string().max(30).default(''),
  rateBp: z.number().default(Number.NaN),
});

const updateTaxCodeBody = z.object({
  name: z.string().max(300).optional(),
  taxType: z.string().max(20).optional(),
  description: z.string().max(1000).optional(),
  active: z.boolean().optional(),
});

const addRateBody = z.object({
  effectiveFrom: z.string().max(30).default(''),
  rateBp: z.number().default(Number.NaN),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Tax code not found.' };

export class TaxCodeError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new TaxCodeError(400, {
    code: 'VALIDATION_FAILED',
    message:
      fieldErrors.code ??
      fieldErrors.name ??
      fieldErrors.taxType ??
      fieldErrors.effectiveFrom ??
      fieldErrors.rateBp ??
      fieldErrors.description ??
      fallback,
    fieldErrors,
  });

const conflict = (field: string, message: string) =>
  new TaxCodeError(409, {
    code: 'CONFLICT',
    message,
    fieldErrors: { [field]: message },
  });

function toTaxCodeRate(row: typeof taxCodeRates.$inferSelect): TaxCodeRate {
  return {
    id: row.id,
    taxCodeId: row.taxCodeId,
    effectiveFrom: row.effectiveFrom,
    rateBp: row.rateBp,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTaxCode(
  row: typeof taxCodes.$inferSelect,
  rates: TaxCodeRate[],
  asOf: IsoDate,
): TaxCode {
  const sorted = sortTaxCodeRates(rates);
  const effective = resolveEffectiveTaxRate(sorted, asOf);
  return {
    id: row.id,
    companyId: row.companyId,
    code: row.code,
    name: row.name,
    taxType: row.taxType,
    description: row.description,
    active: row.active,
    rates: sorted,
    currentRateBp: effective?.rateBp ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTaxCodesInTx(
  tx: Transaction,
  options?: { asOf?: IsoDate; activeOnly?: boolean },
): Promise<TaxCode[]> {
  const asOf = options?.asOf ?? todayInIndia();
  const [codeRows, rateRows] = await Promise.all([
    tx
      .select()
      .from(taxCodes)
      .where(options?.activeOnly ? eq(taxCodes.active, true) : undefined)
      .orderBy(asc(taxCodes.code)),
    tx.select().from(taxCodeRates).orderBy(asc(taxCodeRates.effectiveFrom)),
  ]);
  const ratesByCode = new Map<string, TaxCodeRate[]>();
  for (const row of rateRows) {
    const list = ratesByCode.get(row.taxCodeId) ?? [];
    list.push(toTaxCodeRate(row));
    ratesByCode.set(row.taxCodeId, list);
  }
  return codeRows.map((row) => toTaxCode(row, ratesByCode.get(row.id) ?? [], asOf));
}

export async function loadTaxCodeInTx(
  tx: Transaction,
  taxCodeId: string,
  asOf: IsoDate = todayInIndia(),
): Promise<TaxCode | null> {
  const [row] = await tx.select().from(taxCodes).where(eq(taxCodes.id, taxCodeId));
  if (!row) return null;
  const rates = (
    await tx
      .select()
      .from(taxCodeRates)
      .where(eq(taxCodeRates.taxCodeId, taxCodeId))
      .orderBy(asc(taxCodeRates.effectiveFrom))
  ).map(toTaxCodeRate);
  return toTaxCode(row, rates, asOf);
}

/**
 * Validates an optional `defaultTaxCodeId` reference on ledgers, parties, expense categories,
 * and materials. Inactive tax codes may remain on a record that already uses them, but cannot
 * be newly assigned.
 */
export async function checkDefaultTaxCodeRefInTx(
  tx: Transaction,
  taxCodeId: string | null | undefined,
  currentTaxCodeId?: string | null,
): Promise<{
  error: string | null;
  taxCode: { id: string; code: string; name: string; active: boolean } | null;
}> {
  if (!taxCodeId) return { error: null, taxCode: null };
  if (!z.uuid().safeParse(taxCodeId).success) {
    return { error: 'Choose a tax code from this company.', taxCode: null };
  }
  const [row] = await tx
    .select({
      id: taxCodes.id,
      code: taxCodes.code,
      name: taxCodes.name,
      active: taxCodes.active,
    })
    .from(taxCodes)
    .where(eq(taxCodes.id, taxCodeId));
  if (!row) {
    return { error: 'Choose a tax code from this company.', taxCode: null };
  }
  if (!row.active && row.id !== currentTaxCodeId) {
    return {
      error: `${taxCodeLabel(row)} is inactive, so it cannot be assigned.`,
      taxCode: null,
    };
  }
  return { error: null, taxCode: row };
}

/**
 * Resolves `taxRateBp` and `taxRate` for document lines that specify a `taxCodeId`, checking
 * that each tax code belongs to the company, is active (or already on the existing draft), and
 * has an effective rate as of `documentDate`.
 */
export async function resolveDocumentLinesTaxInTx<
  T extends { taxRate: number; taxCodeId?: string | null; taxRateBp?: number | null },
>(
  tx: Transaction,
  documentDate: IsoDate,
  lines: readonly T[],
  existingTaxCodeIds: ReadonlySet<string> = new Set(),
): Promise<{ lines: T[]; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const requestedIds = [
    ...new Set(
      lines.map((line) => line.taxCodeId).filter((id): id is string => Boolean(id)),
    ),
  ];
  if (requestedIds.length === 0) {
    return {
      lines: lines.map((line) => ({ ...line, taxCodeId: null, taxRateBp: null })),
      errors,
    };
  }

  const validIds: string[] = [];
  lines.forEach((line, index) => {
    if (!line.taxCodeId) return;
    if (!z.uuid().safeParse(line.taxCodeId).success) {
      errors[`lines.${index}.taxCodeId`] = 'Choose a tax code from this company.';
    } else {
      validIds.push(line.taxCodeId);
    }
  });

  const uniqueValidIds = [...new Set(validIds)];
  const [codeRows, rateRows] = uniqueValidIds.length
    ? await Promise.all([
        tx.select().from(taxCodes).where(inArray(taxCodes.id, uniqueValidIds)),
        tx
          .select()
          .from(taxCodeRates)
          .where(inArray(taxCodeRates.taxCodeId, uniqueValidIds))
          .orderBy(asc(taxCodeRates.effectiveFrom)),
      ])
    : [[], []];

  const codeById = new Map(codeRows.map((row) => [row.id, row]));
  const ratesByCode = new Map<string, TaxCodeRate[]>();
  for (const row of rateRows) {
    const list = ratesByCode.get(row.taxCodeId) ?? [];
    list.push(toTaxCodeRate(row));
    ratesByCode.set(row.taxCodeId, list);
  }

  const resolvedLines = lines.map((line, index) => {
    if (!line.taxCodeId) {
      return { ...line, taxCodeId: null, taxRateBp: null };
    }
    if (errors[`lines.${index}.taxCodeId`]) return line;
    const tc = codeById.get(line.taxCodeId);
    if (!tc) {
      errors[`lines.${index}.taxCodeId`] = 'Choose a tax code from this company.';
      return line;
    }
    if (!tc.active && !existingTaxCodeIds.has(tc.id)) {
      errors[`lines.${index}.taxCodeId`] = `${taxCodeLabel(tc)} is inactive, so it cannot be used.`;
      return line;
    }
    const effective = resolveEffectiveTaxRate(ratesByCode.get(tc.id) ?? [], documentDate);
    if (!effective) {
      errors[`lines.${index}.taxCodeId`] =
        `Tax code ${tc.code} has no rate effective on ${documentDate}.`;
      return line;
    }
    return {
      ...line,
      taxCodeId: tc.id,
      taxRateBp: effective.rateBp,
      taxRate: taxRatePercentFromBp(effective.rateBp),
    };
  });

  return { lines: resolvedLines, errors };
}

/**
 * Resolves effective rate for a single-line document (e.g. office expense) when `taxCodeId` is set.
 */
export async function resolveSingleDocumentTaxInTx(
  tx: Transaction,
  documentDate: IsoDate,
  taxCodeId: string | null | undefined,
  fallbackTaxRate: number,
  existingTaxCodeId?: string | null,
): Promise<{
  taxCodeId: string | null;
  taxRateBp: number | null;
  taxRate: number;
  error: string | null;
}> {
  if (!taxCodeId) {
    return { taxCodeId: null, taxRateBp: null, taxRate: fallbackTaxRate, error: null };
  }
  if (!z.uuid().safeParse(taxCodeId).success) {
    return {
      taxCodeId: null,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      error: 'Choose a tax code from this company.',
    };
  }
  const [tc] = await tx.select().from(taxCodes).where(eq(taxCodes.id, taxCodeId));
  if (!tc) {
    return {
      taxCodeId: null,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      error: 'Choose a tax code from this company.',
    };
  }
  if (!tc.active && tc.id !== existingTaxCodeId) {
    return {
      taxCodeId: null,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      error: `${taxCodeLabel(tc)} is inactive, so it cannot be used.`,
    };
  }
  const rateRows = await tx
    .select()
    .from(taxCodeRates)
    .where(eq(taxCodeRates.taxCodeId, tc.id))
    .orderBy(asc(taxCodeRates.effectiveFrom));
  const effective = resolveEffectiveTaxRate(rateRows.map(toTaxCodeRate), documentDate);
  if (!effective) {
    return {
      taxCodeId: tc.id,
      taxRateBp: null,
      taxRate: fallbackTaxRate,
      error: `Tax code ${tc.code} has no rate effective on ${documentDate}.`,
    };
  }
  return {
    taxCodeId: tc.id,
    taxRateBp: effective.rateBp,
    taxRate: taxRatePercentFromBp(effective.rateBp),
    error: null,
  };
}

export async function createTaxCodeInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TaxCode> {
  const parsed = createTaxCodeBody.safeParse(rawBody);
  const input: CreateTaxCodeInput = parsed.success
    ? normalizeCreateTaxCodeInput({
        code: parsed.data.code,
        name: parsed.data.name,
        taxType: parsed.data.taxType as TaxType,
        description: parsed.data.description,
        effectiveFrom: parsed.data.effectiveFrom,
        rateBp: parsed.data.rateBp,
      })
    : {
        code: '',
        name: '',
        taxType: 'gst',
        description: '',
        effectiveFrom: '',
        rateBp: Number.NaN,
      };

  const existing = await tx.select({ code: taxCodes.code }).from(taxCodes);
  const errors = validateCreateTaxCode(
    input,
    existing.map((row) => row.code),
  );
  if (Object.keys(errors).length > 0) {
    if (errors.code === 'A tax code with this code already exists.') {
      throw conflict('code', errors.code);
    }
    throw invalid(errors);
  }

  const taxCodeId = uuidv7();
  const rateId = uuidv7();
  const now = new Date();
  try {
    await tx.insert(taxCodes).values({
      id: taxCodeId,
      companyId,
      code: input.code,
      name: input.name,
      taxType: input.taxType,
      description: input.description ?? '',
      active: true,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(taxCodeRates).values({
      id: rateId,
      companyId,
      taxCodeId,
      effectiveFrom: input.effectiveFrom,
      rateBp: input.rateBp,
      createdBy: actor.id,
      createdAt: now,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      throw conflict('code', 'A tax code with this code already exists.');
    }
    throw error;
  }

  const created = (await loadTaxCodeInTx(tx, taxCodeId))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'tax_code',
    entityId: taxCodeId,
    action: 'create',
    actor,
    changes: diffRecords(null, taxCodeAuditView(created), TAX_CODE_AUDIT_FIELDS),
    summary: `Created tax code ${created.code} (${created.name}) at ${formatTaxRateBp(input.rateBp)} effective from ${input.effectiveFrom}`,
  });
  return created;
}

export async function updateTaxCodeInTx(
  tx: Transaction,
  companyId: string,
  taxCodeId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TaxCode> {
  const parsed = updateTaxCodeBody.safeParse(rawBody);
  if (!parsed.success) throw invalid({}, 'Check the tax code fields.');

  const [current] = await tx
    .select()
    .from(taxCodes)
    .where(eq(taxCodes.id, taxCodeId))
    .for('update');
  if (!current) throw new TaxCodeError(404, NOT_FOUND);

  const input: UpdateTaxCodeInput = {
    ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
    ...(parsed.data.taxType !== undefined
      ? { taxType: parsed.data.taxType.trim() as TaxType }
      : {}),
    ...(parsed.data.description !== undefined
      ? { description: parsed.data.description.trim() }
      : {}),
    ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
  };

  const errors = validateUpdateTaxCode(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const before = taxCodeAuditView(current);
  const nextName = input.name !== undefined ? input.name : current.name;
  const nextTaxType = input.taxType !== undefined ? input.taxType : current.taxType;
  const nextDescription =
    input.description !== undefined ? input.description : current.description;
  const nextActive = input.active !== undefined ? input.active : current.active;

  const [updatedRow] = await tx
    .update(taxCodes)
    .set({
      name: nextName,
      taxType: nextTaxType,
      description: nextDescription,
      active: nextActive,
      updatedAt: new Date(),
    })
    .where(eq(taxCodes.id, current.id))
    .returning();

  const after = taxCodeAuditView(updatedRow!);
  const changes = diffRecords(before, after, TAX_CODE_AUDIT_FIELDS);
  if (changes.length > 0) {
    const action =
      before.status !== after.status
        ? updatedRow!.active
          ? 'reactivate'
          : 'deactivate'
        : 'edit';
    await recordAudit(tx, {
      companyId,
      entityType: 'tax_code',
      entityId: current.id,
      action,
      actor,
      changes,
      summary: `Updated tax code ${updatedRow!.code}`,
    });
  }
  return (await loadTaxCodeInTx(tx, current.id))!;
}

export async function addTaxCodeRateInTx(
  tx: Transaction,
  companyId: string,
  taxCodeId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TaxCode> {
  const parsed = addRateBody.safeParse(rawBody);
  const input: AddTaxCodeRateInput = parsed.success
    ? {
        effectiveFrom: parsed.data.effectiveFrom.trim(),
        rateBp: parsed.data.rateBp,
      }
    : { effectiveFrom: '', rateBp: Number.NaN };

  const [current] = await tx
    .select()
    .from(taxCodes)
    .where(eq(taxCodes.id, taxCodeId))
    .for('update');
  if (!current) throw new TaxCodeError(404, NOT_FOUND);

  const existingRates = await tx
    .select({ effectiveFrom: taxCodeRates.effectiveFrom })
    .from(taxCodeRates)
    .where(eq(taxCodeRates.taxCodeId, current.id));
  const errors = validateAddTaxCodeRate(
    input,
    existingRates.map((row) => row.effectiveFrom),
  );
  if (Object.keys(errors).length > 0) {
    if (errors.effectiveFrom === 'A rate already exists for this effective date.') {
      throw conflict('effectiveFrom', errors.effectiveFrom);
    }
    throw invalid(errors);
  }

  const now = new Date();
  try {
    await tx.insert(taxCodeRates).values({
      id: uuidv7(),
      companyId,
      taxCodeId: current.id,
      effectiveFrom: input.effectiveFrom,
      rateBp: input.rateBp,
      createdBy: actor.id,
      createdAt: now,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      throw conflict('effectiveFrom', 'A rate already exists for this effective date.');
    }
    throw error;
  }

  await tx.update(taxCodes).set({ updatedAt: now }).where(eq(taxCodes.id, current.id));
  await recordAudit(tx, {
    companyId,
    entityType: 'tax_code',
    entityId: current.id,
    action: 'edit',
    actor,
    changes: [
      {
        field: 'rates',
        label: `Rate effective ${input.effectiveFrom}`,
        before: null,
        after: formatTaxRateBp(input.rateBp),
      },
    ],
    summary: `Added rate ${formatTaxRateBp(input.rateBp)} for ${current.code} effective from ${input.effectiveFrom}`,
  });

  return (await loadTaxCodeInTx(tx, current.id))!;
}

export function registerTaxCodeRoutes(app: FastifyInstance, options: TaxCodeRouteOptions) {
  const { db, companyAccess } = options;
  const base = '/c/:companyId/tax-codes';
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof TaxCodeError) return reply.code(error.status).send(error.body);
    throw error;
  };

  app.get(base, allowed('view'), async (request, reply) => {
    const query = listQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the query parameters.',
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, (tx) =>
      listTaxCodesInTx(tx, {
        asOf: query.data.asOf,
        activeOnly: query.data.activeOnly === 'true',
      }),
    );
  });

  app.get(`${base}/:taxCodeId`, allowed('view'), async (request, reply) => {
    const params = taxCodeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const query = listQuery.safeParse(request.query);
    const asOf = query.success ? query.data.asOf : undefined;
    const taxCode = await withCompany(db, request.company!.id, (tx) =>
      loadTaxCodeInTx(tx, params.data.taxCodeId, asOf),
    );
    return taxCode ?? reply.code(404).send(NOT_FOUND);
  });

  app.get(`${base}/:taxCodeId/history`, allowed('view'), async (request, reply) => {
    const params = taxCodeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const result = await withCompany(db, request.company!.id, async (tx) => {
      const [row] = await tx
        .select({ id: taxCodes.id })
        .from(taxCodes)
        .where(eq(taxCodes.id, params.data.taxCodeId));
      if (!row) return null;
      return listAudit(tx, 'tax_code', row.id);
    });
    return result ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(base, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const created = await withCompany(db, companyId, (tx) =>
        createTaxCodeInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put(`${base}/:taxCodeId`, allowed('edit'), async (request, reply) => {
    const params = taxCodeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateTaxCodeInTx(tx, companyId, params.data.taxCodeId, request.auth!.user, request.body),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(`${base}/:taxCodeId/rates`, allowed('edit'), async (request, reply) => {
    const params = taxCodeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      const updated = await withCompany(db, companyId, (tx) =>
        addTaxCodeRateInTx(tx, companyId, params.data.taxCodeId, request.auth!.user, request.body),
      );
      return reply.code(201).send(updated);
    } catch (error) {
      return fail(reply, error);
    }
  });
}

const DEFAULT_GST_SLABS: ReadonlyArray<{
  code: string;
  name: string;
  rateBp: number;
  description: string;
}> = [
  { code: 'GST0', name: 'GST 0% (Exempt / Nil)', rateBp: 0, description: 'Exempt or nil-rated GST supply' },
  { code: 'GST5', name: 'GST 5%', rateBp: 500, description: 'Standard 5% GST slab' },
  { code: 'GST12', name: 'GST 12%', rateBp: 1200, description: 'Standard 12% GST slab' },
  { code: 'GST18', name: 'GST 18%', rateBp: 1800, description: 'Standard 18% GST slab' },
  { code: 'GST28', name: 'GST 28%', rateBp: 2800, description: 'Standard 28% GST slab' },
];

/**
 * Idempotently seeds the standard Indian GST slabs (`GST0`, `GST5`, `GST12`, `GST18`, `GST28`)
 * for a company and returns a map of uppercase code → taxCodeId.
 */
export async function seedDefaultTaxCodesInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
): Promise<Map<string, string>> {
  const existing = await tx.select({ id: taxCodes.id, code: taxCodes.code }).from(taxCodes);
  const byUpper = new Map<string, string>();
  for (const row of existing) {
    byUpper.set(row.code.trim().toUpperCase(), row.id);
  }

  for (const slab of DEFAULT_GST_SLABS) {
    if (byUpper.has(slab.code)) continue;
    const taxCodeId = uuidv7();
    const rateId = uuidv7();
    const now = new Date();
    await tx.insert(taxCodes).values({
      id: taxCodeId,
      companyId,
      code: slab.code,
      name: slab.name,
      taxType: 'gst',
      description: slab.description,
      active: true,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(taxCodeRates).values({
      id: rateId,
      companyId,
      taxCodeId,
      effectiveFrom: '2017-07-01',
      rateBp: slab.rateBp,
      createdBy: actor.id,
      createdAt: now,
    });
    byUpper.set(slab.code, taxCodeId);
  }

  return byUpper;
}
