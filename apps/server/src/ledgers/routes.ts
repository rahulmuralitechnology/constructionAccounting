import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, between, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  financialYears,
  ledgers,
  openingBalances,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  currentPeriod,
  diffRecords,
  DIMENSIONS,
  isDimensionKey,
  isLedgerNature,
  type DimensionKey,
  natureLabel,
  projectCostCategoryLabel,
  taxCodeLabel,
  todayInIndia,
  validateLedger,
  type LedgerEntry,
  type LedgerStatement,
  type Ledger,
  type LedgerInput,
  type ProjectCostCategory,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { findGroup, findPrimaryGroup, seedStarterLedgers } from '../chart/chart';
import { listFinancialYears } from '../financial-years/years';
import { DIMENSION_COLUMNS, rowDimensions, withTags } from '../dimensions/columns';
import { checkDefaultTaxCodeRefInTx } from '../tax/tax-codes';

export interface LedgerRouteOptions {
  db: Database;
  /** requireSession followed by the company context check. */
  companyAccess: preHandlerHookHandler[];
}

/** `nature` alone files the ledger under that nature's primary group. */
const ledgerBody = z.object({
  name: z.string().max(500).default(''),
  groupId: z.string().max(100).default(''),
  nature: z.string().max(50).default(''),
  requiredDimensions: z.array(z.string().max(30)).max(10).optional(),
  costCategory: z.string().max(40).nullable().optional(),
  defaultTaxCodeId: z.string().max(100).nullable().optional(),
});
const ledgerParams = z.object({ companyId: z.uuid(), ledgerId: z.uuid() });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const statementQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  dimension: z.enum(DIMENSIONS.map((option) => option.value)).optional(),
  value: z.uuid().optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Ledger not found.' };
const DUPLICATE_NAME = 'This company already has a ledger with this name.';
const UNKNOWN_GROUP = 'Choose a group from this company.';
const IN_USE: ApiErrorBody = {
  code: 'LEDGER_IN_USE',
  message: 'This ledger has transactions, so it cannot be deleted.',
};

const LEDGER_FIELDS = {
  name: 'Ledger name',
  group: 'Group',
  nature: 'Nature',
  required: 'Required dimensions',
  costCategory: 'Project cost category',
  defaultTaxCode: 'Default tax code',
} as const;

interface LedgerSnapshot {
  name: string;
  group: string;
  nature: string;
  required: string;
  costCategory: string;
  defaultTaxCode: string;
}

const requiredLabel = (keys: readonly string[]) =>
  DIMENSIONS.filter((dimension) => keys.includes(dimension.value))
    .map((dimension) => dimension.label)
    .join(', ');

/** Known dimension keys, in display order. */
const requiredKeys = (keys: readonly string[]): DimensionKey[] =>
  DIMENSIONS.map((dimension) => dimension.value).filter((key) => keys.includes(key));

const ledgerChanges = (before: LedgerSnapshot | null, after: LedgerSnapshot) =>
  diffRecords(before, after, LEDGER_FIELDS);

export function toLedger(row: typeof ledgers.$inferSelect, balancePaise = 0): Ledger {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    groupId: row.groupId,
    nature: row.nature,
    balancePaise,
    requiredDimensions: requiredKeys(row.requiredDimensions),
    costCategory: row.costCategory ?? null,
    defaultTaxCodeId: row.defaultTaxCodeId ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Opening balances plus posted debits minus posted credits; drafts do not affect balances. */
export async function ledgerBalances(tx: Transaction, ledgerIds?: string[]) {
  const [posted, opening] = await Promise.all([
    tx
      .select({
        ledgerId: voucherLines.ledgerId,
        balance: sql<string>`sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise})`,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .where(
        and(
          eq(vouchers.status, 'posted'),
          ledgerIds ? inArray(voucherLines.ledgerId, ledgerIds) : undefined,
        ),
      )
      .groupBy(voucherLines.ledgerId),
    tx
      .select({
        ledgerId: openingBalances.ledgerId,
        balance: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
      })
      .from(openingBalances)
      .where(ledgerIds ? inArray(openingBalances.ledgerId, ledgerIds) : undefined)
      .groupBy(openingBalances.ledgerId),
  ]);
  const balances = new Map<string, number>();
  for (const row of [...opening, ...posted]) {
    balances.set(row.ledgerId, (balances.get(row.ledgerId) ?? 0) + Number(row.balance));
  }
  return balances;
}

class FieldError extends Error {
  constructor(readonly fieldErrors: Record<string, string>) {
    super('Check the highlighted fields.');
  }
}

/** Parses the body; the group is resolved later, inside the company's transaction. */
function parseLedger(request: FastifyRequest, reply: FastifyReply) {
  const parsed = ledgerBody.safeParse(request.body);
  const body = parsed.success ? parsed.data : { name: '', groupId: '', nature: '' };
  const input: LedgerInput = {
    name: body.name.trim(),
    groupId: body.groupId || (isLedgerNature(body.nature) ? `nature:${body.nature}` : ''),
    ...(body.requiredDimensions
      ? { requiredDimensions: requiredKeys(body.requiredDimensions) }
      : {}),
    ...(body.costCategory !== undefined
      ? { costCategory: (body.costCategory?.trim() || null) as ProjectCostCategory | null }
      : {}),
    ...(body.defaultTaxCodeId !== undefined
      ? { defaultTaxCodeId: body.defaultTaxCodeId?.trim() || null }
      : {}),
  };
  const fieldErrors: Record<string, string> = validateLedger(input);
  if (body.requiredDimensions?.some((key) => !isDimensionKey(key))) {
    fieldErrors.requiredDimensions = 'Choose dimensions from the list.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    void sendFieldErrors(reply, fieldErrors);
    return null;
  }
  return input;
}

function sendFieldErrors(reply: FastifyReply, fieldErrors: Record<string, string>) {
  return reply.code(400).send({
    code: 'VALIDATION_FAILED',
    message: 'Check the highlighted fields.',
    fieldErrors,
  } satisfies ApiErrorBody);
}

async function resolveGroup(tx: Transaction, groupId: string) {
  const nature = groupId.startsWith('nature:') ? groupId.slice('nature:'.length) : null;
  const group = nature
    ? isLedgerNature(nature)
      ? await findPrimaryGroup(tx, nature)
      : undefined
    : z.uuid().safeParse(groupId).success
      ? await findGroup(tx, groupId)
      : undefined;
  if (!group) throw new FieldError({ groupId: UNKNOWN_GROUP });
  return group;
}

async function resolveDefaultTaxCode(
  tx: Transaction,
  taxCodeId: string | null | undefined,
  currentTaxCodeId?: string | null,
) {
  const { error, taxCode } = await checkDefaultTaxCodeRefInTx(tx, taxCodeId, currentTaxCodeId);
  if (error) throw new FieldError({ defaultTaxCodeId: error });
  return taxCode;
}

async function snapshot(
  tx: Transaction,
  row: typeof ledgers.$inferSelect,
): Promise<LedgerSnapshot> {
  const [group, tcRow] = await Promise.all([
    findGroup(tx, row.groupId),
    row.defaultTaxCodeId
      ? tx
          .select({ code: taxCodes.code, name: taxCodes.name })
          .from(taxCodes)
          .where(eq(taxCodes.id, row.defaultTaxCodeId))
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ]);
  return {
    name: row.name,
    group: group?.name ?? '',
    nature: natureLabel(row.nature),
    required: requiredLabel(row.requiredDimensions),
    costCategory: row.costCategory ? projectCostCategoryLabel(row.costCategory) : '',
    defaultTaxCode: tcRow ? taxCodeLabel(tcRow) : '',
  };
}

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof FieldError) return sendFieldErrors(reply, error.fieldErrors);
  if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
  return reply.code(409).send({
    code: 'CONFLICT',
    message: DUPLICATE_NAME,
    fieldErrors: { name: DUPLICATE_NAME },
  } satisfies ApiErrorBody);
}

export function registerLedgerRoutes(app: FastifyInstance, options: LedgerRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'create' | 'edit') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/ledgers', allowed('view'), async (request) => {
    const query = request.query as { balances?: string } | undefined;
    const includeBalances = query?.balances !== 'false' && query?.balances !== '0';
    const companyId = request.company!.id;
    return withCompany(db, companyId, async (tx) => {
      let rows = await tx.select().from(ledgers).orderBy(asc(ledgers.name));
      if (rows.length === 0) {
        await seedStarterLedgers(tx, companyId);
        rows = await tx.select().from(ledgers).orderBy(asc(ledgers.name));
      }
      if (!includeBalances) {
        return rows.map((row) => toLedger(row));
      }
      const balances = await ledgerBalances(tx);
      return rows.map((row) => toLedger(row, balances.get(row.id)));
    });
  });

  app.post('/c/:companyId/ledgers/ensure-defaults', allowed('create'), async (request) => {
    const companyId = request.company!.id;
    return withCompany(db, companyId, async (tx) => {
      await seedStarterLedgers(tx, companyId);
      const rows = await tx.select().from(ledgers).orderBy(asc(ledgers.name));
      const balances = await ledgerBalances(tx);
      return rows.map((row) => toLedger(row, balances.get(row.id)));
    });
  });

  app.post('/c/:companyId/ledgers', allowed('create'), async (request, reply) => {
    const input = parseLedger(request, reply);
    if (!input) return reply;
    const companyId = request.company!.id;
    try {
      const row = await withCompany(db, companyId, async (tx) => {
        const group = await resolveGroup(tx, input.groupId);
        await resolveDefaultTaxCode(tx, input.defaultTaxCodeId);
        const [created] = await tx
          .insert(ledgers)
          .values({
            id: uuidv7(),
            companyId,
            name: input.name,
            groupId: group.id,
            nature: group.nature,
            requiredDimensions: input.requiredDimensions ?? [],
            costCategory: group.nature === 'expense' ? (input.costCategory ?? null) : null,
            defaultTaxCodeId: input.defaultTaxCodeId ?? null,
          })
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'ledger',
          entityId: created!.id,
          action: 'create',
          actor: request.auth!.user,
          changes: ledgerChanges(null, await snapshot(tx, created!)),
        });
        return created!;
      });
      return reply.code(201).send(toLedger(row));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/c/:companyId/ledgers/:ledgerId', allowed('view'), async (request, reply) => {
    const params = ledgerParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    // Deliberately filtered by ID only: row-level security limits it to the current company.
    const ledger = await withCompany(db, request.company!.id, async (tx) => {
      const [row] = await tx.select().from(ledgers).where(eq(ledgers.id, params.data.ledgerId));
      return row ? toLedger(row, (await ledgerBalances(tx, [row.id])).get(row.id)) : null;
    });
    return ledger ?? reply.code(404).send(NOT_FOUND);
  });

  app.put('/c/:companyId/ledgers/:ledgerId', allowed('edit'), async (request, reply) => {
    const params = ledgerParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const input = parseLedger(request, reply);
    if (!input) return reply;
    const companyId = request.company!.id;
    try {
      const row = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(ledgers)
          .where(eq(ledgers.id, params.data.ledgerId))
          .for('update');
        if (!current) return null;
        const group = await resolveGroup(tx, input.groupId);
        const before = await snapshot(tx, current);
        const required = input.requiredDimensions ?? requiredKeys(current.requiredDimensions);
        const nextCostCategory =
          group.nature === 'expense'
            ? input.costCategory !== undefined
              ? input.costCategory
              : current.costCategory
            : null;
        const nextDefaultTaxCodeId =
          input.defaultTaxCodeId !== undefined ? input.defaultTaxCodeId : current.defaultTaxCodeId;
        const nextTaxCode = await resolveDefaultTaxCode(
          tx,
          nextDefaultTaxCodeId,
          current.defaultTaxCodeId,
        );
        const after = {
          name: input.name,
          group: group.name,
          nature: natureLabel(group.nature),
          required: requiredLabel(required),
          costCategory: nextCostCategory ? projectCostCategoryLabel(nextCostCategory) : '',
          defaultTaxCode: nextTaxCode ? taxCodeLabel(nextTaxCode) : '',
        };
        const changes = ledgerChanges(before, after);
        const balance = (await ledgerBalances(tx, [current.id])).get(current.id);
        if (changes.length === 0) return toLedger(current, balance);
        const [updated] = await tx
          .update(ledgers)
          .set({
            name: input.name,
            groupId: group.id,
            nature: group.nature,
            requiredDimensions: required,
            costCategory: nextCostCategory,
            defaultTaxCodeId: nextDefaultTaxCodeId,
            updatedAt: new Date(),
          })
          .where(eq(ledgers.id, current.id))
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'ledger',
          entityId: current.id,
          action: 'edit',
          actor: request.auth!.user,
          changes,
        });
        return toLedger(updated!, balance);
      });
      return row ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete('/c/:companyId/ledgers/:ledgerId', allowed('edit'), async (request, reply) => {
    const params = ledgerParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const result = await withCompany(db, companyId, async (tx) => {
      const [current] = await tx
        .select()
        .from(ledgers)
        .where(eq(ledgers.id, params.data.ledgerId))
        .for('update');
      if (!current) return 'not-found' as const;
      const [used] = await tx
        .select({ id: voucherLines.id })
        .from(voucherLines)
        .where(eq(voucherLines.ledgerId, current.id))
        .limit(1);
      if (used) return 'in-use' as const;
      const before = await snapshot(tx, current);
      await tx.delete(ledgers).where(eq(ledgers.id, current.id));
      await recordAudit(tx, {
        companyId,
        entityType: 'ledger',
        entityId: current.id,
        action: 'delete',
        actor: request.auth!.user,
        changes: diffRecords(
          before,
          {
            name: '',
            group: '',
            nature: '',
            required: '',
            costCategory: '',
            defaultTaxCode: '',
          },
          LEDGER_FIELDS,
        ),
      });
      return 'deleted' as const;
    }).catch((error: { cause?: { code?: string } }) => {
      // A voucher line written meanwhile still blocks the delete through the foreign key.
      if (error.cause?.code === '23503') return 'in-use' as const;
      throw error;
    });
    if (result === 'not-found') return reply.code(404).send(NOT_FOUND);
    if (result === 'in-use') return reply.code(409).send(IN_USE);
    return reply.code(204).send();
  });

  /** Posted entries in a date range, with opening, running and closing balances. */
  app.get('/c/:companyId/ledgers/:ledgerId/entries', allowed('view'), async (request, reply) => {
    const params = ledgerParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const range = statementQuery.safeParse(request.query);
    if (!range.success || (range.data.from && range.data.to && range.data.from > range.data.to)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a start date on or before the end date.',
      } satisfies ApiErrorBody);
    }
    const result = await withCompany(db, request.company!.id, (tx) =>
      loadLedgerStatementInTx(tx, {
        ledgerId: params.data.ledgerId,
        from: range.data.from,
        to: range.data.to,
        dimension: range.data.dimension,
        value: range.data.value,
      }),
    );
    return result ? result.statement : reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/ledgers/:ledgerId/history', allowed('view'), async (request, reply) => {
    const params = ledgerParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'ledger', params.data.ledgerId),
    );
  });
}

/** Loads a ledger's metadata and statement between two dates inside an RLS-scoped transaction. */
export async function loadLedgerStatementInTx(
  tx: Transaction,
  options: {
    ledgerId: string;
    from?: string;
    to?: string;
    dimension?: DimensionKey;
    value?: string;
  },
): Promise<{ ledger: Pick<Ledger, 'id' | 'name' | 'nature'>; statement: LedgerStatement } | null> {
  const { ledgerId } = options;
  const [ledger] = await tx
    .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
    .from(ledgers)
    .where(eq(ledgers.id, ledgerId));
  if (!ledger) return null;

  const years = await listFinancialYears(tx);
  const today = todayInIndia();
  const year = currentPeriod(years, today)?.year ?? years.at(-1);
  const from = options.from ?? year?.startDate ?? today;
  const to = options.to ?? year?.endDate ?? today;
  const { dimension, value } = options;
  const filter = dimension && value ? { dimension, valueId: value } : null;
  const tagged = filter
    ? eq(voucherLines[DIMENSION_COLUMNS[filter.dimension]], filter.valueId)
    : undefined;
  // Opening balances carry only a project, so other filters start from zero.
  const openingFilter = !filter
    ? undefined
    : filter.dimension === 'project'
      ? eq(openingBalances.projectId, filter.valueId)
      : sql`false`;

  const [openings] = await tx
    .select({
      amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
    })
    .from(openingBalances)
    .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
    .where(
      and(
        eq(openingBalances.ledgerId, ledgerId),
        lte(financialYears.startDate, from),
        openingFilter,
      ),
    );
  const [before] = await tx
    .select({
      amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(voucherLines.ledgerId, ledgerId),
        eq(vouchers.status, 'posted'),
        lt(vouchers.voucherDate, from),
        tagged,
      ),
    );
  const lines = await tx
    .select({
      voucherId: vouchers.id,
      lineNo: voucherLines.lineNo,
      voucherNumber: vouchers.number,
      voucherType: vouchers.type,
      voucherDate: vouchers.voucherDate,
      narration: vouchers.narration,
      debitPaise: voucherLines.debitPaise,
      creditPaise: voucherLines.creditPaise,
      projectId: voucherLines.projectId,
      siteId: voucherLines.siteId,
      departmentId: voucherLines.departmentId,
      costCodeId: voucherLines.costCodeId,
      costCentreId: voucherLines.costCentreId,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(voucherLines.ledgerId, ledgerId),
        eq(vouchers.status, 'posted'),
        between(vouchers.voucherDate, from, to),
        tagged,
      ),
    )
    .orderBy(asc(vouchers.voucherDate), asc(vouchers.postedAt), asc(voucherLines.lineNo));

  const openingPaise = Number(openings?.amount ?? 0) + Number(before?.amount ?? 0);
  let balance = openingPaise;
  const entries: LedgerEntry[] = await withTags(
    tx,
    lines.map(({ projectId, siteId, departmentId, costCodeId, costCentreId, ...line }) => {
      balance += line.debitPaise - line.creditPaise;
      return {
        ...line,
        balancePaise: balance,
        dimensions: rowDimensions({
          projectId,
          siteId,
          departmentId,
          costCodeId,
          costCentreId,
        }),
      };
    }),
  );

  return {
    ledger,
    statement: {
      from,
      to,
      filter,
      openingPaise,
      entries,
      closingPaise: balance,
    },
  };
}
