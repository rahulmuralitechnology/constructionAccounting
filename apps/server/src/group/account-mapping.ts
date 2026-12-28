import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  companies,
  groupLedgerMappings,
  groupReportLines,
  ledgerGroups,
  ledgers,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  DEFAULT_GROUP_REPORT_LINES,
  checkConsolidationReadiness,
  expectedStatementForNature,
  nextSortOrderForNature,
  normalizeGroupReportLineInput,
  validateGroupReportLineInput,
  validateLedgerMappings,
  type CompanyLedgerMappingRow,
  type ConsolidationCheckResponse,
  type GroupAccountMappingsResponse,
  type GroupCompanySummary,
  type GroupLedgerInfo,
  type GroupReportLine,
  type LedgerNature,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import {
  mapCompaniesWithConcurrency,
  mapWithConcurrency,
  withCompany,
  type Transaction,
} from '../companies/context';
import { ledgerBalances } from '../ledgers/routes';

export interface GroupAccountMappingRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

export class GroupMappingError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const uuidSchema = z.uuid();

const mappingListQuerySchema = z.object({
  companyIds: z.union([z.string(), z.array(z.string())]).optional(),
});

const createReportLineBodySchema = z.object({
  code: z.string().max(80).default(''),
  name: z.string().max(200).default(''),
  nature: z.string().max(40).default(''),
  statement: z.string().max(40).optional(),
  isIntercompany: z.boolean().optional().default(false),
  sortOrder: z.number().optional(),
});

const updateMappingsBodySchema = z.object({
  updates: z
    .array(
      z.object({
        companyId: z.string().max(100),
        ledgerId: z.string().max(100),
        groupLineId: z.string().max(100).nullable(),
      }),
    )
    .max(2000),
  selectedCompanyIds: z.array(z.string().max(100)).optional(),
});

export type CompanyIdFilter = { kind: 'all' } | { kind: 'selected'; ids: string[] };

export function parseCompanyIdsFilter(raw: string | string[] | undefined): CompanyIdFilter | null {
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

function toGroupReportLine(row: typeof groupReportLines.$inferSelect): GroupReportLine {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    statement: row.statement,
    nature: row.nature,
    isIntercompany: row.isIntercompany,
    sortOrder: row.sortOrder,
    active: row.active,
  };
}

/** Inserts any missing canonical group report lines idempotently. */
export async function ensureDefaultGroupReportLines(db: Database | Transaction): Promise<void> {
  await db
    .insert(groupReportLines)
    .values(
      DEFAULT_GROUP_REPORT_LINES.map((line) => ({
        id: uuidv7(),
        code: line.code,
        name: line.name,
        statement: line.statement,
        nature: line.nature,
        isIntercompany: line.isIntercompany,
        sortOrder: line.sortOrder,
        active: true,
      })),
    )
    .onConflictDoNothing({ target: groupReportLines.code });
}

function compareCompanyLedgerRow(a: CompanyLedgerMappingRow, b: CompanyLedgerMappingRow): number {
  const companyDiff = a.companyName.localeCompare(b.companyName, 'en-IN', { sensitivity: 'base' });
  if (companyDiff !== 0) return companyDiff;
  const groupDiff = a.groupName.localeCompare(b.groupName, 'en-IN', { sensitivity: 'base' });
  if (groupDiff !== 0) return groupDiff;
  return a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' });
}

export async function loadGroupMappingState(params: {
  db: Database;
  idFilter: CompanyIdFilter;
  includeInactive?: boolean;
  includeBalances?: boolean;
}): Promise<GroupAccountMappingsResponse> {
  const { db, idFilter, includeInactive = false, includeBalances = true } = params;

  const [allCompanies, initialGroupLineRows] = await Promise.all([
    db
      .select({
        id: companies.id,
        code: companies.code,
        legalName: companies.legalName,
        status: companies.status,
      })
      .from(companies)
      .orderBy(asc(companies.legalName)),
    db
      .select()
      .from(groupReportLines)
      .orderBy(asc(groupReportLines.sortOrder), asc(groupReportLines.name)),
  ]);
  let groupLineRows = initialGroupLineRows;
  if (groupLineRows.length < DEFAULT_GROUP_REPORT_LINES.length) {
    await ensureDefaultGroupReportLines(db);
    groupLineRows = await db
      .select()
      .from(groupReportLines)
      .orderBy(asc(groupReportLines.sortOrder), asc(groupReportLines.name));
  }

  const companyById = new Map<string, GroupCompanySummary>(
    allCompanies.map((company) => [company.id, company]),
  );

  let selectedCompanies: GroupCompanySummary[];
  if (idFilter.kind === 'all') {
    selectedCompanies = allCompanies.filter(
      (company) => includeInactive || company.status === 'active',
    );
  } else {
    for (const id of idFilter.ids) {
      if (!companyById.has(id)) {
        throw new GroupMappingError(400, {
          code: 'VALIDATION_FAILED',
          message: 'Choose valid companies.',
        });
      }
    }
    const selectedSet = new Set(idFilter.ids);
    selectedCompanies = allCompanies.filter((company) => selectedSet.has(company.id));
  }

  const selectedSet = new Set(selectedCompanies.map((company) => company.id));
  const availableCompanies = allCompanies.filter(
    (company) => includeInactive || company.status === 'active' || selectedSet.has(company.id),
  );
  const selectedCompanyIds = selectedCompanies.map((company) => company.id);
  const groupLines = groupLineRows.map(toGroupReportLine);
  const lineById = new Map(groupLines.map((line) => [line.id, line]));

  const ledgerEntries = await mapCompaniesWithConcurrency(
    db,
    selectedCompanies,
    4,
    async (tx, company) => {
      const ledgerRows = await tx
        .select({
          id: ledgers.id,
          name: ledgers.name,
          groupId: ledgers.groupId,
          groupName: ledgerGroups.name,
          nature: ledgers.nature,
        })
        .from(ledgers)
        .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId))
        .orderBy(asc(ledgers.name));
      const balances = includeBalances ? await ledgerBalances(tx) : null;
      return [
        company.id,
        ledgerRows.map((row): GroupLedgerInfo => ({
          id: row.id,
          name: row.name,
          nature: row.nature,
          groupId: row.groupId,
          groupName: row.groupName,
          balancePaise: balances ? (balances.get(row.id) ?? 0) : 0,
        })),
      ] as const;
    },
  );
  const ledgersByCompany = new Map<string, GroupLedgerInfo[]>(ledgerEntries);

  const mappingRows =
    selectedCompanyIds.length > 0
      ? await db
          .select()
          .from(groupLedgerMappings)
          .where(inArray(groupLedgerMappings.companyId, selectedCompanyIds))
      : [];

  const mappingByKey = new Map(mappingRows.map((row) => [`${row.companyId}:${row.ledgerId}`, row]));

  const readiness = checkConsolidationReadiness({
    companies: selectedCompanies,
    ledgersByCompany,
    mappings: mappingRows,
    groupLines,
  });

  const companyLedgers: CompanyLedgerMappingRow[] = [];
  for (const company of selectedCompanies) {
    for (const ledger of ledgersByCompany.get(company.id) ?? []) {
      const mapping = mappingByKey.get(`${company.id}:${ledger.id}`);
      const line = mapping ? lineById.get(mapping.groupLineId) : undefined;
      const validLine = line && line.nature === ledger.nature ? line : undefined;
      companyLedgers.push({
        id: ledger.id,
        companyId: company.id,
        companyCode: company.code,
        companyName: company.legalName,
        ledgerId: ledger.id,
        ledgerName: ledger.name,
        groupId: ledger.groupId ?? '',
        groupName: ledger.groupName ?? '',
        nature: ledger.nature,
        balancePaise: ledger.balancePaise ?? 0,
        groupLineId: validLine?.id ?? null,
        groupLineCode: validLine?.code ?? null,
        groupLineName: validLine?.name ?? null,
        groupLineIsIntercompany: validLine?.isIntercompany ?? false,
        updatedAt: validLine && mapping ? mapping.updatedAt.toISOString() : null,
      });
    }
  }
  companyLedgers.sort(compareCompanyLedgerRow);

  return {
    companies: availableCompanies,
    selectedCompanyIds,
    groupLines,
    companyLedgers,
    readiness,
  };
}

export function registerGroupAccountMappingRoutes(
  app: FastifyInstance,
  options: GroupAccountMappingRouteOptions,
) {
  const { db, requireSession } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the group owner can manage group account mappings.',
      } satisfies ApiErrorBody);
    }
  }

  const ownerOnly = { preHandler: [requireSession, requireOwner] };

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof GroupMappingError) {
      return reply.code(error.status).send(error.body);
    }
    throw error;
  };

  app.get('/group/account-mappings', ownerOnly, async (request, reply) => {
    const parsed = mappingListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the company filter parameters.',
      } satisfies ApiErrorBody);
    }

    const idFilter = parseCompanyIdsFilter(parsed.data.companyIds);
    if (!idFilter) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose valid companies.',
      } satisfies ApiErrorBody);
    }

    try {
      return await loadGroupMappingState({ db, idFilter });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post('/group/report-lines', ownerOnly, async (request, reply) => {
    const parsed = createReportLineBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the group report line details.',
      } satisfies ApiErrorBody);
    }

    const fieldErrors = validateGroupReportLineInput(parsed.data);
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const normalized = normalizeGroupReportLineInput(parsed.data);
    const nature = normalized.nature as LedgerNature;
    const statement = expectedStatementForNature(nature);

    await ensureDefaultGroupReportLines(db);
    const existingLines = await db
      .select({ nature: groupReportLines.nature, sortOrder: groupReportLines.sortOrder })
      .from(groupReportLines);

    const sortOrder = normalized.sortOrder ?? nextSortOrderForNature(nature, existingLines);

    try {
      const [inserted] = await db
        .insert(groupReportLines)
        .values({
          id: uuidv7(),
          code: normalized.code,
          name: normalized.name,
          nature,
          statement,
          isIntercompany: normalized.isIntercompany,
          sortOrder,
          active: true,
        })
        .returning();
      return reply.code(201).send(toGroupReportLine(inserted!));
    } catch (error) {
      const pgError = error as { cause?: { code?: string; constraint?: string } };
      if (pgError.cause?.code === '23505') {
        const message = 'A group report line with this code already exists.';
        return reply.code(409).send({
          code: 'CONFLICT',
          message,
          fieldErrors: { code: message },
        } satisfies ApiErrorBody);
      }
      throw error;
    }
  });

  app.put('/group/account-mappings', ownerOnly, async (request, reply) => {
    const parsed = updateMappingsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the mapping updates.',
      } satisfies ApiErrorBody);
    }

    const { updates, selectedCompanyIds } = parsed.data;
    for (const item of updates) {
      if (
        !uuidSchema.safeParse(item.companyId).success ||
        !uuidSchema.safeParse(item.ledgerId).success ||
        (item.groupLineId !== null && !uuidSchema.safeParse(item.groupLineId).success)
      ) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Every mapping update must reference valid company, ledger, and line IDs.',
        } satisfies ApiErrorBody);
      }
    }
    if (selectedCompanyIds) {
      for (const id of selectedCompanyIds) {
        if (!uuidSchema.safeParse(id).success) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'Choose valid companies.',
          } satisfies ApiErrorBody);
        }
      }
    }

    try {
      await ensureDefaultGroupReportLines(db);

      const [allCompanies, groupLineRows] = await Promise.all([
        db.select({ id: companies.id }).from(companies),
        db.select().from(groupReportLines),
      ]);
      const knownCompanyIds = new Set(allCompanies.map((c) => c.id));
      const groupLines = groupLineRows.map(toGroupReportLine);

      const updateCompanyIds = [...new Set(updates.map((item) => item.companyId))];
      for (const companyId of updateCompanyIds) {
        if (!knownCompanyIds.has(companyId)) {
          throw new GroupMappingError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Selected company was not found.',
          });
        }
      }

      const ledgerEntries = await mapWithConcurrency(
        updateCompanyIds,
        8,
        async (companyId) =>
          [
            companyId,
            await withCompany(db, companyId, async (tx) =>
              tx
                .select({
                  id: ledgers.id,
                  name: ledgers.name,
                  nature: ledgers.nature,
                })
                .from(ledgers),
            ),
          ] as const,
      );
      const ledgersByCompany = new Map<string, GroupLedgerInfo[]>(ledgerEntries);

      const validation = validateLedgerMappings({
        ledgersByCompany,
        mappings: updates,
        groupLines,
      });
      if (!validation.valid) {
        const first = validation.errors[0]!;
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: first.message,
        } satisfies ApiErrorBody);
      }

      if (updates.length > 0) {
        const actorId = request.auth!.user.id;
        await db.transaction(async (tx) => {
          const now = new Date();
          for (const item of updates) {
            if (item.groupLineId === null) {
              await tx
                .delete(groupLedgerMappings)
                .where(
                  and(
                    eq(groupLedgerMappings.companyId, item.companyId),
                    eq(groupLedgerMappings.ledgerId, item.ledgerId),
                  ),
                );
            } else {
              await tx
                .insert(groupLedgerMappings)
                .values({
                  id: uuidv7(),
                  companyId: item.companyId,
                  ledgerId: item.ledgerId,
                  groupLineId: item.groupLineId,
                  mappedBy: actorId,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: [groupLedgerMappings.companyId, groupLedgerMappings.ledgerId],
                  set: {
                    groupLineId: item.groupLineId,
                    mappedBy: actorId,
                    updatedAt: now,
                  },
                });
            }
          }
        });
      }

      const idFilter: CompanyIdFilter = selectedCompanyIds
        ? { kind: 'selected', ids: [...new Set(selectedCompanyIds)] }
        : { kind: 'all' };
      return await loadGroupMappingState({ db, idFilter });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/group/consolidation-check', ownerOnly, async (request, reply) => {
    const parsed = mappingListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the company filter parameters.',
      } satisfies ApiErrorBody);
    }

    const idFilter = parseCompanyIdsFilter(parsed.data.companyIds);
    if (!idFilter) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose valid companies.',
      } satisfies ApiErrorBody);
    }

    try {
      const state = await loadGroupMappingState({ db, idFilter, includeBalances: false });
      if (state.selectedCompanyIds.length === 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Select at least one company before running consolidated reports.',
        } satisfies ApiErrorBody);
      }

      if (!state.readiness.ready) {
        return reply.code(409).send({
          code: 'UNMAPPED_LEDGERS',
          message: 'Map every company ledger before running consolidated reports.',
          unmappedLedgers: state.readiness.unmappedLedgers,
        });
      }

      return {
        ready: true,
        selectedCompanyIds: state.selectedCompanyIds,
        companies: state.companies,
        readiness: state.readiness,
        groupLines: state.groupLines,
      } satisfies ConsolidationCheckResponse;
    } catch (error) {
      return fail(reply, error);
    }
  });
}
