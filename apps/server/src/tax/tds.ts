import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, gte, isNotNull, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  companies,
  financialYears,
  parties,
  tdsSections,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  buildPartyTdsSummary,
  DEFAULT_TDS_SECTION_SEED,
  diffRecords,
  evaluateTdsThreshold,
  financialYearDates,
  isProjectScoped,
  isTdsSection,
  normalizeTdsSectionCode,
  normalizeTdsSectionConfigInput,
  TDS_SECTION_AUDIT_FIELDS,
  tdsSectionAuditView,
  todayInIndia,
  validateTdsSectionConfig,
  type IsoDate,
  type PartyTdsSummaryReport,
  type PermissionAction,
  type TdsSectionConfig,
  type TdsSectionConfigInput,
  type TdsThresholdEvaluation,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { assignedProjectSet } from '../projects/routes';

export interface TdsRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sectionParams = z.object({ sectionId: z.uuid() });
const listQuery = z.object({
  activeOnly: z.enum(['true', 'false']).optional(),
});

const createSectionBody = z.object({
  section: z.string().max(40).default(''),
  description: z.string().max(300).default(''),
  rateBp: z.number().default(Number.NaN),
  singleBillThresholdPaise: z.number().default(0),
  annualThresholdPaise: z.number().default(0),
  active: z.boolean().default(true),
});

const updateSectionBody = z.object({
  section: z.string().max(40).optional(),
  description: z.string().max(300).optional(),
  rateBp: z.number().optional(),
  singleBillThresholdPaise: z.number().optional(),
  annualThresholdPaise: z.number().optional(),
  active: z.boolean().optional(),
});

const thresholdCheckQuery = z.object({
  partyId: z.string().max(100).default(''),
  section: z.string().max(40).default(''),
  billDate: isoDate.optional(),
  subtotalPaise: z.coerce.number().int().min(0).default(0),
  excludeBillId: z.string().max(100).optional(),
});

const summaryQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  partyId: z.uuid().optional(),
  section: z.string().max(40).optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'TDS section not found.' };

export class TdsError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new TdsError(400, {
    code: 'VALIDATION_FAILED',
    message:
      fieldErrors.section ??
      fieldErrors.description ??
      fieldErrors.rateBp ??
      fieldErrors.singleBillThresholdPaise ??
      fieldErrors.annualThresholdPaise ??
      fallback,
    fieldErrors,
  });

const conflict = (field: string, message: string) =>
  new TdsError(409, {
    code: 'CONFLICT',
    message,
    fieldErrors: { [field]: message },
  });

function toTdsSectionConfig(row: typeof tdsSections.$inferSelect): TdsSectionConfig {
  return {
    id: row.id,
    companyId: row.companyId,
    section: row.section,
    description: row.description,
    rateBp: row.rateBp,
    singleBillThresholdPaise: row.singleBillThresholdPaise,
    annualThresholdPaise: row.annualThresholdPaise,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTdsSectionsInTx(
  tx: Transaction,
  options?: { activeOnly?: boolean },
): Promise<TdsSectionConfig[]> {
  const rows = await tx
    .select()
    .from(tdsSections)
    .where(options?.activeOnly ? eq(tdsSections.active, true) : undefined)
    .orderBy(asc(tdsSections.section));
  return rows.map(toTdsSectionConfig);
}

/** Active company-configured TDS section codes (plus an optional preserved section on a draft). */
export async function listAllowedTdsSectionsInTx(
  tx: Transaction,
  preservedSection?: string | null,
): Promise<string[]> {
  const rows = await tx
    .select({ section: tdsSections.section, active: tdsSections.active })
    .from(tdsSections);
  const allowed = new Set<string>();
  for (const row of rows) {
    if (row.active || (preservedSection && row.section === preservedSection)) {
      allowed.add(row.section);
    }
  }
  if (preservedSection && isTdsSection(preservedSection)) {
    allowed.add(preservedSection);
  }
  return [...allowed];
}

/**
 * Checks an optional `defaultTdsSection` on a party against built-in sections and active
 * company-configured TDS sections.
 */
export async function checkDefaultTdsSectionRefInTx(
  tx: Transaction,
  section: string | null | undefined,
  currentSection?: string | null,
): Promise<{ error: string | null; section: string | null }> {
  if (!section) return { error: null, section: null };
  const normalized = normalizeTdsSectionCode(section);
  const [configured] = await tx
    .select({ section: tdsSections.section, active: tdsSections.active })
    .from(tdsSections)
    .where(sql`upper(${tdsSections.section}) = ${normalized}`);
  if (configured) {
    if (!configured.active && configured.section !== currentSection) {
      return {
        error: `TDS section ${configured.section} is inactive, so it cannot be assigned.`,
        section: null,
      };
    }
    return { error: null, section: configured.section };
  }
  if (isTdsSection(normalized)) {
    return { error: null, section: normalized };
  }
  return {
    error: 'Choose a valid TDS section configured for this company.',
    section: null,
  };
}

export async function createTdsSectionInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TdsSectionConfig> {
  const parsed = createSectionBody.safeParse(rawBody);
  const input: TdsSectionConfigInput = normalizeTdsSectionConfigInput(
    parsed.success
      ? parsed.data
      : {
          section: '',
          description: '',
          rateBp: Number.NaN,
          singleBillThresholdPaise: Number.NaN,
          annualThresholdPaise: Number.NaN,
        },
  );
  const errors = validateTdsSectionConfig(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const [existing] = await tx
    .select({ id: tdsSections.id })
    .from(tdsSections)
    .where(sql`upper(${tdsSections.section}) = ${input.section}`);
  if (existing) {
    throw conflict('section', `A TDS section with code ${input.section} already exists.`);
  }

  const id = uuidv7();
  const now = new Date();
  let createdRow: typeof tdsSections.$inferSelect;
  try {
    const [inserted] = await tx
      .insert(tdsSections)
      .values({
        id,
        companyId,
        section: input.section,
        description: input.description,
        rateBp: input.rateBp,
        singleBillThresholdPaise: input.singleBillThresholdPaise,
        annualThresholdPaise: input.annualThresholdPaise,
        active: input.active ?? true,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    createdRow = inserted!;
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      throw conflict('section', `A TDS section with code ${input.section} already exists.`);
    }
    throw error;
  }

  const created = toTdsSectionConfig(createdRow);
  await recordAudit(tx, {
    companyId,
    entityType: 'tds_section',
    entityId: created.id,
    action: 'create',
    actor,
    changes: diffRecords(null, tdsSectionAuditView(created), TDS_SECTION_AUDIT_FIELDS),
    summary: `Configured TDS section ${created.section}`,
  });
  return created;
}

export async function updateTdsSectionInTx(
  tx: Transaction,
  companyId: string,
  sectionId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<TdsSectionConfig> {
  const parsed = updateSectionBody.safeParse(rawBody);
  if (!parsed.success) throw invalid({});

  const [current] = await tx
    .select()
    .from(tdsSections)
    .where(eq(tdsSections.id, sectionId))
    .for('update');
  if (!current) throw new TdsError(404, NOT_FOUND);

  const merged = normalizeTdsSectionConfigInput({
    section: parsed.data.section ?? current.section,
    description: parsed.data.description ?? current.description,
    rateBp: parsed.data.rateBp ?? current.rateBp,
    singleBillThresholdPaise:
      parsed.data.singleBillThresholdPaise ?? current.singleBillThresholdPaise,
    annualThresholdPaise: parsed.data.annualThresholdPaise ?? current.annualThresholdPaise,
    active: parsed.data.active ?? current.active,
  });

  const errors = validateTdsSectionConfig(merged);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const [duplicate] = await tx
    .select({ id: tdsSections.id })
    .from(tdsSections)
    .where(
      and(sql`upper(${tdsSections.section}) = ${merged.section}`, ne(tdsSections.id, current.id)),
    );
  if (duplicate) {
    throw conflict('section', `A TDS section with code ${merged.section} already exists.`);
  }

  const before = tdsSectionAuditView(toTdsSectionConfig(current));
  let updatedRow: typeof tdsSections.$inferSelect;
  try {
    const [row] = await tx
      .update(tdsSections)
      .set({
        section: merged.section,
        description: merged.description,
        rateBp: merged.rateBp,
        singleBillThresholdPaise: merged.singleBillThresholdPaise,
        annualThresholdPaise: merged.annualThresholdPaise,
        active: merged.active ?? current.active,
        updatedAt: new Date(),
      })
      .where(eq(tdsSections.id, current.id))
      .returning();
    updatedRow = row!;
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      throw conflict('section', `A TDS section with code ${merged.section} already exists.`);
    }
    throw error;
  }

  const updated = toTdsSectionConfig(updatedRow);
  const after = tdsSectionAuditView(updated);
  const changes = diffRecords(before, after, TDS_SECTION_AUDIT_FIELDS);
  if (changes.length > 0) {
    const action =
      changes.length === 1 && before.status !== after.status
        ? updated.active
          ? 'reactivate'
          : 'deactivate'
        : 'edit';
    await recordAudit(tx, {
      companyId,
      entityType: 'tds_section',
      entityId: updated.id,
      action,
      actor,
      changes,
      summary: `Updated TDS section ${updated.section}`,
    });
  }
  return updated;
}

export async function seedDefaultTdsSectionsInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
): Promise<{ seededCount: number; sections: TdsSectionConfig[] }> {
  const existing = await tx.select({ section: tdsSections.section }).from(tdsSections);
  const existingUpper = new Set(existing.map((row) => normalizeTdsSectionCode(row.section)));
  let seededCount = 0;

  for (const seed of DEFAULT_TDS_SECTION_SEED) {
    if (existingUpper.has(seed.section)) continue;
    const id = uuidv7();
    const now = new Date();
    const [inserted] = await tx
      .insert(tdsSections)
      .values({
        id,
        companyId,
        section: seed.section,
        description: seed.description,
        rateBp: seed.rateBp,
        singleBillThresholdPaise: seed.singleBillThresholdPaise,
        annualThresholdPaise: seed.annualThresholdPaise,
        active: true,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const config = toTdsSectionConfig(inserted!);
    await recordAudit(tx, {
      companyId,
      entityType: 'tds_section',
      entityId: config.id,
      action: 'create',
      actor,
      changes: diffRecords(null, tdsSectionAuditView(config), TDS_SECTION_AUDIT_FIELDS),
      summary: `Loaded statutory default TDS section ${config.section}`,
    });
    seededCount += 1;
  }

  return { seededCount, sections: await listTdsSectionsInTx(tx) };
}

async function resolveFinancialYearRangeInTx(
  tx: Transaction,
  companyId: string,
  billDate: IsoDate,
): Promise<{ fyLabel: string; fyStartDate: IsoDate; fyEndDate: IsoDate }> {
  const [fy] = await tx
    .select({
      label: financialYears.label,
      startDate: financialYears.startDate,
      endDate: financialYears.endDate,
    })
    .from(financialYears)
    .where(and(lte(financialYears.startDate, billDate), gte(financialYears.endDate, billDate)));
  if (fy) {
    return { fyLabel: fy.label, fyStartDate: fy.startDate, fyEndDate: fy.endDate };
  }

  const [company] = await tx
    .select({ fyStartMonth: companies.fyStartMonth })
    .from(companies)
    .where(eq(companies.id, companyId));
  const startMonth = company?.fyStartMonth ?? 4;
  const calYear = Number(billDate.slice(0, 4));
  const calMonth = Number(billDate.slice(5, 7));
  const startYear = calMonth >= startMonth ? calYear : calYear - 1;
  const fallback = financialYearDates(startYear, startMonth);
  return {
    fyLabel: fallback.label,
    fyStartDate: fallback.startDate,
    fyEndDate: fallback.endDate,
  };
}

export interface TdsThresholdCheckResponse extends TdsThresholdEvaluation {
  fyLabel: string;
  fyStartDate: IsoDate;
  fyEndDate: IsoDate;
}

export async function evaluateTdsThresholdInTx(
  tx: Transaction,
  companyId: string,
  params: {
    partyId: string;
    section: string;
    billDate: IsoDate;
    subtotalPaise: number;
    excludeBillId?: string;
  },
): Promise<TdsThresholdCheckResponse> {
  const normalizedSection = normalizeTdsSectionCode(params.section);
  const fyRange = await resolveFinancialYearRangeInTx(tx, companyId, params.billDate);

  const uuid = z.uuid();
  let priorFyGrossPaise = 0;
  if (uuid.safeParse(params.partyId).success) {
    const excludeOk = params.excludeBillId && uuid.safeParse(params.excludeBillId).success;
    const [sumRow] = await tx
      .select({
        totalSubtotal: sql<number>`coalesce(sum(${bills.subtotalPaise}), 0)`.mapWith(Number),
      })
      .from(bills)
      .where(
        and(
          eq(bills.partyId, params.partyId),
          eq(bills.status, 'posted'),
          gte(bills.invoiceDate, fyRange.fyStartDate),
          lte(bills.invoiceDate, fyRange.fyEndDate),
          excludeOk ? ne(bills.id, params.excludeBillId!) : undefined,
        ),
      );
    priorFyGrossPaise = sumRow?.totalSubtotal ?? 0;
  }

  const [configRow] = await tx
    .select()
    .from(tdsSections)
    .where(sql`upper(${tdsSections.section}) = ${normalizedSection}`);
  const config = configRow ? toTdsSectionConfig(configRow) : null;

  const evaluation = evaluateTdsThreshold({
    config,
    partyFyCumulativeGrossPaise: priorFyGrossPaise,
    currentBillSubtotalPaise: params.subtotalPaise,
  });

  return {
    ...evaluation,
    section: config?.section ?? normalizedSection,
    ...fyRange,
  };
}

export async function buildPartyTdsSummaryInTx(
  tx: Transaction,
  options: {
    userId: string;
    role: Parameters<typeof isProjectScoped>[0];
    from?: IsoDate;
    to?: IsoDate;
    partyId?: string;
    section?: string;
  },
): Promise<PartyTdsSummaryReport> {
  const [configs, rows] = await Promise.all([
    listTdsSectionsInTx(tx),
    tx
      .select({
        id: bills.id,
        partyId: bills.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        partyPan: parties.pan,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        invoiceDate: bills.invoiceDate,
        tdsSection: bills.tdsSection,
        tdsRateBp: bills.tdsRateBp,
        subtotalPaise: bills.subtotalPaise,
        taxPaise: bills.taxPaise,
        totalPaise: bills.totalPaise,
        tdsPaise: bills.tdsPaise,
        deductionsPaise: bills.deductionsPaise,
      })
      .from(bills)
      .innerJoin(parties, eq(parties.id, bills.partyId))
      .where(
        and(
          eq(bills.status, 'posted'),
          or(sql`${bills.tdsPaise} > 0`, isNotNull(bills.tdsSection)),
        ),
      ),
  ]);

  let scopedRows = rows;
  if (isProjectScoped(options.role) && rows.length > 0) {
    const [assigned, lineRows] = await Promise.all([
      assignedProjectSet(tx, options.userId),
      tx.select({ billId: billLines.billId, projectId: billLines.projectId }).from(billLines),
    ]);
    const linesByBill = new Map<string, { projectId: string | null }[]>();
    for (const line of lineRows) {
      const list = linesByBill.get(line.billId) ?? [];
      list.push({ projectId: line.projectId });
      linesByBill.set(line.billId, list);
    }
    scopedRows = rows.filter((row) => {
      const lines = linesByBill.get(row.id) ?? [];
      return (
        lines.some((line) => line.projectId !== null && assigned.has(line.projectId)) &&
        lines.every((line) => line.projectId === null || assigned.has(line.projectId))
      );
    });
  }

  return buildPartyTdsSummary({
    bills: scopedRows,
    configs,
    filters: {
      from: options.from ?? null,
      to: options.to ?? null,
      partyId: options.partyId ?? null,
      section: options.section ?? null,
    },
  });
}

export function registerTdsRoutes(app: FastifyInstance, options: TdsRouteOptions) {
  const { db, companyAccess } = options;
  const sectionsBase = '/c/:companyId/tds-sections';
  const tdsBase = '/c/:companyId/tds';
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof TdsError) return reply.code(error.status).send(error.body);
    throw error;
  };

  app.get(sectionsBase, allowed('view'), async (request, reply) => {
    const query = listQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the query parameters.',
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, (tx) =>
      listTdsSectionsInTx(tx, { activeOnly: query.data.activeOnly === 'true' }),
    );
  });

  app.post(sectionsBase, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const created = await withCompany(db, companyId, (tx) =>
        createTdsSectionInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(`${sectionsBase}/seed-defaults`, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        seedDefaultTdsSectionsInTx(tx, companyId, request.auth!.user),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put(`${sectionsBase}/:sectionId`, allowed('edit'), async (request, reply) => {
    const params = sectionParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateTdsSectionInTx(
          tx,
          companyId,
          params.data.sectionId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${sectionsBase}/:sectionId/history`, allowed('view'), async (request, reply) => {
    const params = sectionParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const result = await withCompany(db, request.company!.id, async (tx) => {
      const [row] = await tx
        .select({ id: tdsSections.id })
        .from(tdsSections)
        .where(eq(tdsSections.id, params.data.sectionId));
      if (!row) return null;
      return listAudit(tx, 'tds_section', row.id);
    });
    return result ?? reply.code(404).send(NOT_FOUND);
  });

  app.get(`${tdsBase}/threshold-check`, allowed('view'), async (request, reply) => {
    const parsed = thresholdCheckQuery.safeParse(request.query);
    if (!parsed.success || !normalizeTdsSectionCode(parsed.data.section)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Specify a valid TDS section and subtotal.',
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const billDate = parsed.data.billDate ?? todayInIndia();
    return withCompany(db, companyId, (tx) =>
      evaluateTdsThresholdInTx(tx, companyId, {
        partyId: parsed.data.partyId,
        section: parsed.data.section,
        billDate,
        subtotalPaise: parsed.data.subtotalPaise,
        excludeBillId: parsed.data.excludeBillId,
      }),
    );
  });

  app.get(`${tdsBase}/summary`, allowed('view'), async (request, reply) => {
    const parsed = summaryQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the summary filter parameters.',
      } satisfies ApiErrorBody);
    }
    const { from, to, partyId, section } = parsed.data;
    if (from && to && from > to) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'From date cannot be after to date.',
        fieldErrors: { from: 'From date cannot be after to date.' },
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, (tx) =>
      buildPartyTdsSummaryInTx(tx, {
        userId: request.auth!.user.id,
        role: request.company!.role,
        from,
        to,
        partyId,
        section,
      }),
    );
  });
}
