import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  accountingPeriods,
  dimensionValues,
  financialYears,
  ledgerGroups,
  ledgers,
  parties,
  projects,
  uuidv7,
  voucherLines,
  voucherNumberSeries,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode, AuthUser } from '@ledgerworks/core';
import {
  checkOfflineVoucherRolePermission,
  closedPeriodMessage,
  describeDimensions,
  diffRecords,
  formatIsoDate,
  hasDeviceNumberPrefix,
  lockedPeriodMessage,
  formatPaise,
  inactivePartyMessage,
  isDimensionKey,
  isProjectScoped,
  isVoucherDirectlyInProjectScope,
  partyLabel,
  missingDimensions,
  partySide,
  type CompanySummary,
  type LineDimensions,
  type PartyAccountSide,
  formatVoucherNumber,
  reversalLines,
  reversalNarration,
  validateReversal,
  type ReversalInput,
  type VoucherLineInput,
  isVoucherType,
  validateNumberingRule,
  validateVoucher,
  voucherTotals,
  type Voucher,
  type VoucherInput,
  type VoucherPartyBalance,
  type VoucherSummary,
  voucherTypeLabel,
  type NumberingRuleInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
import { listAudit, recordAudit } from '../audit/audit';
import {
  assertVoucherNotPeriodLockedInTx,
  findVoucherPeriodLockInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
import {
  deleteSourceDocumentForVoucherInTx,
  resolveVoucherSourceInTx,
} from './linked-documents';
import { dimensionColumns, rowDimensions, withTags } from '../dimensions/columns';
import { advanceSeries, findYear, findYearForDate, listRules, lockSeries } from './numbering';

export interface VoucherRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const yearParams = z.object({ financialYearId: z.uuid() });
const ruleParams = z.object({ financialYearId: z.uuid(), voucherType: z.string() });
const voucherParams = z.object({ voucherId: z.uuid() });
const ruleBody = z.object({
  prefix: z.string().max(100).default(''),
  padding: z.number().default(Number.NaN),
  nextNumber: z.number().default(Number.NaN),
});

const reversalBody = z.object({
  reversalDate: z.string().max(30).default(''),
  reason: z.string().max(1000).default(''),
});

const voucherBody = z.object({
  type: z.string().max(30).default(''),
  voucherDate: z.string().max(30).default(''),
  narration: z.string().max(2000).default(''),
  lines: z
    .array(
      z.object({
        ledgerId: z.string().max(100).default(''),
        debitPaise: z.number().default(0),
        creditPaise: z.number().default(0),
        dimensions: z.record(z.string().max(30), z.string().max(100)).optional(),
        partyId: z.string().max(100).nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
});

type VoucherRow = typeof vouchers.$inferSelect;

async function totalsByVoucher(tx: Transaction, ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await tx
    .select({
      voucherId: voucherLines.voucherId,
      total: sql<number>`coalesce(sum(${voucherLines.debitPaise}), 0)`.mapWith(Number),
    })
    .from(voucherLines)
    .where(inArray(voucherLines.voucherId, ids))
    .groupBy(voucherLines.voucherId);
  return new Map(rows.map((row) => [row.voucherId, row.total]));
}

const toSummary = (row: VoucherRow, totalPaise: number): VoucherSummary => ({
  id: row.id,
  type: row.type,
  status: row.status,
  number: row.number,
  voucherDate: row.voucherDate,
  narration: row.narration,
  totalPaise,
});

export async function loadVoucher(
  tx: Transaction,
  voucherId: string,
  options?: { newlyCreatedDraft?: boolean; includePartyBalances?: boolean },
): Promise<Voucher | null> {
  const [row] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
  if (!row) return null;
  const rows = await tx
    .select({
      line: voucherLines,
      ledgerName: ledgers.name,
      ledgerNature: ledgers.nature,
      partyCode: parties.code,
      partyName: parties.name,
    })
    .from(voucherLines)
    .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
    .leftJoin(parties, eq(parties.id, voucherLines.partyId))
    .where(eq(voucherLines.voucherId, row.id))
    .orderBy(asc(voucherLines.lineNo));
  const lines = await withTags(
    tx,
    rows.map(({ line, ledgerName, partyCode, partyName }) => ({
      lineNo: line.lineNo,
      ledgerId: line.ledgerId,
      ledgerName,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
      dimensions: rowDimensions(line),
      partyId: line.partyId,
      partyName: partyCode && partyName ? partyLabel({ code: partyCode, name: partyName }) : null,
    })),
  );

  let partyBalances: VoucherPartyBalance[] | undefined;
  if (
    options?.includePartyBalances !== false &&
    (row.type === 'receipt' || row.type === 'payment')
  ) {
    const grouped = new Map<
      string,
      {
        partyId: string;
        partyName: string;
        side: PartyAccountSide;
        voucherDebitPaise: number;
        voucherCreditPaise: number;
      }
    >();
    rows.forEach(({ line, ledgerNature }, index) => {
      if (!line.partyId) return;
      const side = partySide(ledgerNature);
      if (side !== 'receivable' && side !== 'payable') return;
      const key = `${line.partyId}:${side}`;
      const resolvedPartyName = lines[index]?.partyName ?? line.partyId;
      const existing = grouped.get(key);
      if (existing) {
        existing.voucherDebitPaise += line.debitPaise;
        existing.voucherCreditPaise += line.creditPaise;
      } else {
        grouped.set(key, {
          partyId: line.partyId,
          partyName: resolvedPartyName,
          side,
          voucherDebitPaise: line.debitPaise,
          voucherCreditPaise: line.creditPaise,
        });
      }
    });

    if (grouped.size > 0) {
      const partyIds = [...new Set([...grouped.values()].map((item) => item.partyId))];
      const cutoffCondition =
        row.status !== 'posted'
          ? undefined
          : and(
              ne(vouchers.id, row.id),
              sql`(
                coalesce(${vouchers.postedAt}, '1970-01-01T00:00:00Z'::timestamptz),
                ${vouchers.voucherDate},
                coalesce(${vouchers.number}, ''),
                ${vouchers.id}
              ) < (
                coalesce((select v2.posted_at from vouchers v2 where v2.id = ${row.id}::uuid), '1970-01-01T00:00:00Z'::timestamptz),
                ${row.voucherDate}::date,
                ${row.number ?? ''}::text,
                ${row.id}::uuid
              )`,
            );
      const priorRows = await tx
        .select({
          partyId: voucherLines.partyId,
          ledgerNature: ledgers.nature,
          netPaise: sql<number>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`.mapWith(
            Number,
          ),
        })
        .from(voucherLines)
        .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
        .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
        .where(
          and(
            inArray(voucherLines.partyId, partyIds),
            eq(vouchers.status, 'posted'),
            inArray(ledgers.nature, ['asset', 'liability']),
            cutoffCondition,
          ),
        )
        .groupBy(voucherLines.partyId, ledgers.nature);

      const oldBalanceByKey = new Map<string, number>();
      for (const prior of priorRows) {
        if (!prior.partyId) continue;
        const side = partySide(prior.ledgerNature);
        const key = `${prior.partyId}:${side}`;
        oldBalanceByKey.set(key, (oldBalanceByKey.get(key) ?? 0) + prior.netPaise);
      }

      partyBalances = [...grouped.entries()].map(([key, item]) => {
        const oldBalancePaise = oldBalanceByKey.get(key) ?? 0;
        return {
          partyId: item.partyId,
          partyName: item.partyName,
          side: item.side,
          oldBalancePaise,
          voucherDebitPaise: item.voucherDebitPaise,
          voucherCreditPaise: item.voucherCreditPaise,
          newBalancePaise: oldBalancePaise + item.voucherDebitPaise - item.voucherCreditPaise,
        };
      });
    }
  }

  const link = { id: vouchers.id, number: vouchers.number };
  const [[reversalOf, reversedBy], periodBillLock, sourceDocument] = await Promise.all([
    options?.newlyCreatedDraft
      ? Promise.resolve([null, null] as const)
      : Promise.all([
          row.reversalOfId
            ? tx
                .select(link)
                .from(vouchers)
                .where(eq(vouchers.id, row.reversalOfId))
                .then((r) => r[0] ?? null)
            : Promise.resolve(null),
          tx
            .select(link)
            .from(vouchers)
            .where(eq(vouchers.reversalOfId, row.id))
            .then((r) => r[0] ?? null),
        ]),
    options?.newlyCreatedDraft
      ? Promise.resolve(null)
      : findVoucherPeriodLockInTx(tx, row.id),
    options?.newlyCreatedDraft
      ? Promise.resolve(null)
      : resolveVoucherSourceInTx(tx, row.companyId, row.id),
  ]);
  return {
    ...toSummary(row, voucherTotals(lines).debit),
    lines,
    postedAt: row.postedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    reversalOf,
    reversedBy,
    ...(partyBalances ? { partyBalances } : {}),
    periodBillLock,
    sourceDocument,
  };
}

const RULE_FIELDS = { prefix: 'Prefix', padding: 'Digits', nextNumber: 'Next number' } as const;

export class PostingError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const send = (reply: FastifyReply, status: number, code: ApiErrorCode, message: string) =>
  reply.code(status).send({ code, message } satisfies ApiErrorBody);

export async function createDraftVoucherInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  voucherId?: string,
): Promise<Voucher> {
  const draft = parseDraft(body);
  if ('errors' in draft) throw new VoucherValidationError(draft.errors);
  const { input } = draft;
  if (!(await referencesExist(tx, input))) throw new VoucherValidationError(FOREIGN_LEDGERS);
  await checkPartiesActive(tx, input);
  await checkProjectsOpenForDraft(tx, input);
  const id = voucherId ?? uuidv7();
  await tx.insert(vouchers).values({
    id,
    companyId,
    type: input.type,
    status: 'draft',
    voucherDate: input.voucherDate,
    narration: input.narration,
    createdBy: actor.id,
  });
  await insertLines(tx, companyId, id, input.lines);
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: id,
    action: 'create',
    actor,
    summary: `${voucherTypeLabel(input.type)} draft dated ${input.voucherDate}`,
  });
  return (await loadVoucher(tx, id, { newlyCreatedDraft: true }))!;
}

const LINKED_TABLE_LABELS: Record<string, string> = {
  bills: 'a purchase bill',
  debit_notes: 'a debit note',
  invoices: 'a sales invoice',
  credit_notes: 'a credit note',
  supplier_payments: 'a supplier payment',
  payment_allocations: 'a payment allocation',
  customer_receipts: 'a customer receipt',
  office_expenses: 'an office expense',
  expense_claims: 'a TA/DA claim',
  employee_advances: 'an employee advance',
  advance_settlements: 'an advance settlement',
  advance_returns: 'an advance return',
  reimbursement_payments: 'an employee reimbursement',
  petty_cash_entries: 'a petty cash entry',
  petty_cash_reconciliations: 'a petty cash reconciliation',
  party_nettings: 'a party netting',
  account_transfers: 'an account transfer',
  intercompany_transactions: 'an inter-company entry',
  bank_statement_lines: 'a reconciled bank statement line',
  financial_years: 'a year-end closing entry',
  retention_releases: 'a retention release',
  payable_retention_releases: 'a retention release',
};

export async function findSubledgerLinkForVoucherInTx(
  tx: Transaction,
  voucherId: string,
): Promise<string | null> {
  const res = await tx.execute(sql`select voucher_linked_table(${voucherId}::uuid) as tbl`);
  const tbl = (res.rows?.[0] as { tbl?: string | null } | undefined)?.tbl ?? null;
  return tbl;
}

function linkedVoucherLabel(tableName: string): string {
  return LINKED_TABLE_LABELS[tableName] ?? `a linked ${tableName.replace(/_/g, ' ')} record`;
}

export async function updateDraftVoucherInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
  body: unknown,
): Promise<Voucher> {
  const draft = parseDraft(body);
  if ('errors' in draft) throw new VoucherValidationError(draft.errors);
  const { input } = draft;
  const [before] = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!before) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
  if (!(await referencesExist(tx, input))) throw new VoucherValidationError(FOREIGN_LEDGERS);
  await checkPartiesActive(tx, input);
  await checkProjectsOpenForDraft(tx, input);

  const previous = auditView((await loadVoucher(tx, before.id))!);

  if (before.status === 'posted') {
    const linked = await findSubledgerLinkForVoucherInTx(tx, before.id);
    if (linked) {
      throw new PostingError(
        409,
        'VOUCHER_POSTED',
        `This voucher belongs to ${linkedVoucherLabel(linked)} and cannot be edited directly. Use Cancel & Fix from that document instead.`,
      );
    }
    await validatePeriodAndYearForPosting(tx, before);
    await validatePeriodAndYearForPosting(tx, { ...before, voucherDate: input.voucherDate });
    await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
    await tx
      .update(vouchers)
      .set({
        type: input.type,
        voucherDate: input.voucherDate,
        narration: input.narration,
        updatedAt: new Date(),
      })
      .where(eq(vouchers.id, before.id));
    await tx.delete(voucherLines).where(eq(voucherLines.voucherId, before.id));
    await insertLines(tx, companyId, before.id, input.lines);
    await validateLinesAndDimensionsForPosting(tx, { ...before, voucherDate: input.voucherDate });
  } else if (before.status === 'draft') {
    await tx
      .update(vouchers)
      .set({
        type: input.type,
        status: 'draft',
        voucherDate: input.voucherDate,
        narration: input.narration,
        updatedAt: new Date(),
      })
      .where(eq(vouchers.id, before.id));
    await tx.delete(voucherLines).where(eq(voucherLines.voucherId, before.id));
    await insertLines(tx, companyId, before.id, input.lines);
  } else {
    throw new PostingError(409, 'CONFLICT', 'This voucher cannot be edited.');
  }

  const after = (await loadVoucher(tx, before.id))!;
  const changes = diffRecords(previous, auditView(after), DRAFT_FIELDS);
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: before.id,
    action: 'edit',
    actor,
    changes,
    summary:
      before.status === 'posted'
        ? `Edited posted voucher ${before.number ?? before.id}`
        : undefined,
  });
  return after;
}

export async function deleteDraftVoucherInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
): Promise<void> {
  const [target] = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!target) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');

  if (target.status === 'posted') {
    const linked = await findSubledgerLinkForVoucherInTx(tx, target.id);
    if (linked) {
      throw new PostingError(
        409,
        'VOUCHER_POSTED',
        `This voucher belongs to ${linkedVoucherLabel(linked)} and cannot be deleted directly. Reverse or cancel it from that document instead.`,
      );
    }
    if (target.reversalOfId) {
      const origLinked = await findSubledgerLinkForVoucherInTx(tx, target.reversalOfId);
      if (origLinked) {
        throw new PostingError(
          409,
          'VOUCHER_POSTED',
          `This is a reversal of ${linkedVoucherLabel(origLinked)}. Deleting only the reversal would reactivate the cancelled document; delete the document permanently instead.`,
        );
      }
    }
    await validatePeriodAndYearForPosting(tx, target);
    const reversals = await tx
      .select()
      .from(vouchers)
      .where(eq(vouchers.reversalOfId, target.id));
    for (const rev of reversals) {
      await validatePeriodAndYearForPosting(tx, rev);
    }
    await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
    if (reversals.length > 0) {
      await tx.delete(vouchers).where(eq(vouchers.reversalOfId, target.id));
    }
    await tx.delete(vouchers).where(eq(vouchers.id, target.id));
    await recordAudit(tx, {
      companyId,
      entityType: 'voucher',
      entityId: target.id,
      action: 'delete',
      actor,
      summary: `Deleted posted ${voucherTypeLabel(target.type).toLowerCase()} voucher ${target.number ?? target.id} dated ${target.voucherDate}${target.narration ? ` (${target.narration})` : ''}`,
    });
    return;
  }

  if (target.status !== 'draft') {
    throw new PostingError(409, 'CONFLICT', 'Only draft or standalone posted vouchers can be deleted.');
  }

  await tx.delete(vouchers).where(eq(vouchers.id, target.id));
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: target.id,
    action: 'delete',
    actor,
    summary: `${voucherTypeLabel(target.type)} draft dated ${target.voucherDate}`,
  });
}

export function registerVoucherRoutes(app: FastifyInstance, options: VoucherRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'create' | 'edit' | 'post' | 'admin') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get(
    '/c/:companyId/voucher-numbering/:financialYearId',
    allowed('view'),
    async (request, reply) => {
      const params = yearParams.safeParse(request.params);
      if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Financial year not found.');
      const rules = await withCompany(db, request.company!.id, async (tx) => {
        const year = await findYear(tx, params.data.financialYearId);
        return year ? listRules(tx, year) : null;
      });
      return rules ?? send(reply, 404, 'NOT_FOUND', 'Financial year not found.');
    },
  );

  app.put(
    '/c/:companyId/voucher-numbering/:financialYearId/:voucherType',
    allowed('admin'),
    async (request, reply) => {
      const params = ruleParams.safeParse(request.params);
      if (!params.success || !isVoucherType(params.data.voucherType)) {
        return send(reply, 404, 'NOT_FOUND', 'Numbering rule not found.');
      }
      const type = params.data.voucherType;
      const parsed = ruleBody.safeParse(request.body);
      const input: NumberingRuleInput = parsed.success
        ? { ...parsed.data, prefix: parsed.data.prefix.trim() }
        : { prefix: '', padding: Number.NaN, nextNumber: Number.NaN };
      const fieldErrors = validateNumberingRule(input);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the highlighted fields.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const rule = await withCompany(db, companyId, async (tx) => {
        const year = await findYear(tx, params.data.financialYearId);
        if (!year) return null;
        const series = await lockSeries(tx, year, type);
        const changes = diffRecords(series, input, RULE_FIELDS);
        if (changes.length > 0) {
          await tx
            .update(voucherNumberSeries)
            .set({ ...input, updatedAt: new Date() })
            .where(eq(voucherNumberSeries.id, series.id));
          await recordAudit(tx, {
            companyId,
            entityType: 'voucher_series',
            entityId: series.id,
            action: 'edit',
            actor: request.auth!.user,
            changes,
            summary: `${voucherTypeLabel(type)} numbering for ${year.label}`,
          });
        }
        return (await listRules(tx, year)).find((candidate) => candidate.voucherType === type)!;
      });
      return rule ?? send(reply, 404, 'NOT_FOUND', 'Financial year not found.');
    },
  );

  const listQuery = z.object({
    limit: z.coerce.number().int().min(1).max(2000).optional(),
  });

  app.get('/c/:companyId/vouchers', allowed('view'), async (request) => {
    const parsedQuery = listQuery.safeParse(request.query);
    const limit = parsedQuery.success && parsedQuery.data.limit ? parsedQuery.data.limit : 1000;
    return withCompany(db, request.company!.id, async (tx) => {
      let scopeWhere;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (assigned.size === 0) return [];
        const assignedSql = sql.join(
          [...assigned].map((id) => sql`${id}::uuid`),
          sql`, `,
        );
        scopeWhere = sql`exists (
          select 1 from voucher_lines vl
          where vl.voucher_id = ${vouchers.id} and vl.project_id in (${assignedSql})
        ) and not exists (
          select 1 from voucher_lines vl
          where vl.voucher_id = ${vouchers.id}
            and vl.project_id is not null
            and vl.project_id not in (${assignedSql})
        )`;
      }
      const rows = await tx
        .select()
        .from(vouchers)
        .where(scopeWhere)
        .orderBy(desc(vouchers.voucherDate), desc(vouchers.createdAt))
        .limit(limit);
      const totals = await totalsByVoucher(
        tx,
        rows.map((row) => row.id),
      );
      return rows.map((row) => toSummary(row, totals.get(row.id) ?? 0));
    });
  });

  /** Saves a draft; drafts may be unbalanced, posting checks the balance. */
  app.post('/c/:companyId/vouchers', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const voucher = await withCompany(db, companyId, (tx) =>
        createDraftVoucherInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(voucher);
    } catch (error) {
      if (error instanceof VoucherValidationError) return invalid(reply, error.fieldErrors);
      if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
      throw error;
    }
  });

  app.get('/c/:companyId/vouchers/:voucherId', allowed('view'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const voucher = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadVoucher(tx, params.data.voucherId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isVoucherDirectlyInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return voucher ?? send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
  });

  /** Only drafts can be edited; posted vouchers are corrected by reversing them. */
  app.put('/c/:companyId/vouchers/:voucherId', allowed('edit'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateDraftVoucherInTx(
          tx,
          companyId,
          params.data.voucherId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      if (error instanceof VoucherValidationError) return invalid(reply, error.fieldErrors);
      if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
      if (error instanceof PostingError) {
        return send(reply, error.status, error.code, error.message);
      }
      throw error;
    }
  });

  app.delete('/c/:companyId/vouchers/:voucherId', allowed('edit'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const cascade = (request.query as { cascade?: string } | undefined)?.cascade === 'true';
    const companyId = request.company!.id;
    try {
      await withCompany(db, companyId, async (tx) => {
        if (cascade) {
          await deleteSourceDocumentForVoucherInTx(
            tx,
            companyId,
            params.data.voucherId,
            request.auth!.user,
          );
          return;
        }
        await deleteDraftVoucherInTx(tx, companyId, params.data.voucherId, request.auth!.user);
      });
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof PostingError) {
        return send(reply, error.status, error.code, error.message);
      }
      throw error;
    }
  });

  /** Posting checks the voucher and gives it the next number of its series. */
  app.post('/c/:companyId/vouchers/:voucherId/post', allowed('post'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const companyId = request.company!.id;
    const attempt = { number: '' };
    try {
      return await withCompany(db, companyId, async (tx) => {
        const [voucher] = await tx
          .select()
          .from(vouchers)
          .where(eq(vouchers.id, params.data.voucherId))
          .for('update');
        if (!voucher) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
        if (voucher.status === 'posted') {
          throw new PostingError(409, 'VOUCHER_ALREADY_POSTED', 'This voucher is already posted.');
        }
        if (!voucher.reversalOfId) {
          const draftLines = await tx
            .select({ projectId: voucherLines.projectId, siteId: voucherLines.siteId })
            .from(voucherLines)
            .where(eq(voucherLines.voucherId, voucher.id));
          const closedBlock = await findClosedCostBlockInTx(tx, { pairs: draftLines });
          if (closedBlock) {
            throw new PostingError(409, closedBlock.code, closedBlock.message);
          }
        }
        await postDraft(tx, voucher, request.auth!.user, attempt);
        return (await loadVoucher(tx, voucher.id))!;
      });
    } catch (error) {
      return postingFailure(reply, error, attempt.number);
    }
  });

  /** Posts a linked voucher with the debits and credits swapped; the original stays as it was. */
  app.post('/c/:companyId/vouchers/:voucherId/reverse', allowed('post'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const body = reversalBody.safeParse(request.body);
    const input: ReversalInput = body.success
      ? { reversalDate: body.data.reversalDate, reason: body.data.reason.trim() }
      : { reversalDate: '', reason: '' };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };
    try {
      const reversal = await withCompany(db, companyId, async (tx) => {
        const [original] = await tx
          .select()
          .from(vouchers)
          .where(eq(vouchers.id, params.data.voucherId))
          .for('update');
        if (!original) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
        if (original.status !== 'posted') {
          throw new PostingError(
            409,
            'VOUCHER_NOT_POSTED',
            'Only posted vouchers can be reversed. Edit or delete the draft instead.',
          );
        }
        await assertVoucherNotPeriodLockedInTx(tx, actor, original.id, 'reverse this voucher');
        if (original.reversalOfId) {
          throw new PostingError(
            409,
            'VOUCHER_ALREADY_REVERSED',
            'This voucher is a reversal and cannot itself be reversed.',
          );
        }
        const [closes] = await tx
          .select({ label: financialYears.label })
          .from(financialYears)
          .where(eq(financialYears.closingVoucherId, original.id));
        if (closes) {
          throw new PostingError(
            409,
            'YEAR_CLOSED',
            `This journal closed ${closes.label}. The owner can reopen the year instead.`,
          );
        }
        const [existing] = await tx
          .select({ number: vouchers.number })
          .from(vouchers)
          .where(eq(vouchers.reversalOfId, original.id));
        if (existing) {
          throw new PostingError(
            409,
            'VOUCHER_ALREADY_REVERSED',
            `This voucher is already reversed by ${existing.number ?? 'a draft'}.`,
          );
        }
        const fieldErrors = validateReversal(input, original);
        if (Object.keys(fieldErrors).length > 0) throw new VoucherValidationError(fieldErrors);

        const lines = await tx
          .select()
          .from(voucherLines)
          .where(eq(voucherLines.voucherId, original.id))
          .orderBy(asc(voucherLines.lineNo));
        const id = uuidv7();
        await tx.insert(vouchers).values({
          id,
          companyId,
          type: original.type,
          status: 'draft',
          voucherDate: input.reversalDate,
          narration: reversalNarration(original.number, input.reason),
          createdBy: actor.id,
          reversalOfId: original.id,
        });
        await insertLines(
          tx,
          companyId,
          id,
          reversalLines(lines.map((line) => ({ ...line, dimensions: rowDimensions(line) }))),
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'voucher',
          entityId: id,
          action: 'create',
          actor,
          summary: `Reversal of ${original.number}`,
        });
        const [reversal] = await tx.select().from(vouchers).where(eq(vouchers.id, id));
        const number = await postDraft(tx, reversal!, actor, attempt);
        // Release allocations / unbilled links if the reversed voucher belonged to a receipt, payment, or bill
        await tx.execute(sql`
          delete from receipt_allocations
          where receipt_id in (select id from customer_receipts where voucher_id = ${original.id}::uuid)
        `);
        await tx.execute(sql`
          delete from payment_allocations
          where payment_id in (select id from supplier_payments where voucher_id = ${original.id}::uuid)
        `);
        await tx.execute(sql`
          update labour_attendance
          set billed_bill_id = null, billed_bill_line_id = null, billed_ot_bill_line_id = null
          where billed_bill_id in (select id from bills where voucher_id = ${original.id}::uuid)
        `);
        // Release allocations / unbilled links if the reversed voucher belonged to a receipt, payment, or bill
        await tx.execute(sql`
          delete from receipt_allocations
          where receipt_id in (select id from customer_receipts where voucher_id = ${original.id}::uuid)
        `);
        await tx.execute(sql`
          delete from payment_allocations
          where payment_id in (select id from supplier_payments where voucher_id = ${original.id}::uuid)
        `);
        await tx.execute(sql`
          update labour_attendance
          set billed_bill_id = null, billed_bill_line_id = null, billed_ot_bill_line_id = null
          where billed_bill_id in (select id from bills where voucher_id = ${original.id}::uuid)
        `);
        await recordAudit(tx, {
          companyId,
          entityType: 'voucher',
          entityId: original.id,
          action: 'reverse',
          actor,
          summary: `Reversed by ${number}`,
          changes: [{ field: 'reversedBy', label: 'Reversed by', before: null, after: number }],
        });
        return (await loadVoucher(tx, id))!;
      });
      return reply.code(201).send(reversal);
    } catch (error) {
      if (error instanceof VoucherValidationError) return invalid(reply, error.fieldErrors);
      if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
      if (constraintOf(error) === 'vouchers_reversal_of_key') {
        return send(
          reply,
          409,
          'VOUCHER_ALREADY_REVERSED',
          'This voucher has just been reversed by someone else.',
        );
      }
      return postingFailure(reply, error, attempt.number);
    }
  });

  app.get('/c/:companyId/vouchers/:voucherId/history', allowed('view'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'voucher', params.data.voucherId),
    );
  });
}

const FOREIGN_LEDGERS = { lines: 'Choose ledgers, dimensions and parties from this company.' };

const DRAFT_FIELDS = {
  type: 'Type',
  voucherDate: 'Date',
  narration: 'Narration',
  amount: 'Amount',
} as const;

const auditView = (voucher: Voucher) => ({
  type: voucherTypeLabel(voucher.type),
  voucherDate: voucher.voucherDate,
  narration: voucher.narration,
  amount: formatPaise(voucherTotals(voucher.lines).debit),
});

export class VoucherValidationError extends Error {
  constructor(readonly fieldErrors: Record<string, string>) {
    super(fieldErrors.lines ?? 'Check the highlighted fields.');
  }
}

const invalid = (reply: FastifyReply, errors: Record<string, string>) =>
  reply.code(400).send({
    code: 'VALIDATION_FAILED',
    message: errors.lines ?? 'Check the highlighted fields.',
    fieldErrors: errors,
  } satisfies ApiErrorBody);

function parseDraft(body: unknown): { input: VoucherInput } | { errors: Record<string, string> } {
  const parsed = voucherBody.safeParse(body);
  const input = (
    parsed.success
      ? {
          ...parsed.data,
          narration: parsed.data.narration.trim(),
          lines: parsed.data.lines.map((line) => ({
            ...line,
            dimensions: knownDimensions(line.dimensions),
            partyId: line.partyId || null,
          })),
        }
      : { type: '', voucherDate: '', narration: '', lines: [] }
  ) as VoucherInput;
  const errors = validateVoucher(input);
  if (Object.keys(errors).length > 0) return { errors };
  const uuid = z.uuid();
  if (
    input.lines.some(
      (line) =>
        !uuid.safeParse(line.ledgerId).success ||
        (line.partyId && !uuid.safeParse(line.partyId).success) ||
        Object.values(line.dimensions ?? {}).some((id) => !uuid.safeParse(id).success),
    )
  ) {
    return { errors: FOREIGN_LEDGERS };
  }
  return { input };
}

/** Foreign keys ignore row-level security, so check the references belong to this company. */
async function referencesExist(tx: Transaction, input: VoucherInput) {
  const ids = [...new Set(input.lines.map((line) => line.ledgerId))];
  const found = await tx.select({ id: ledgers.id }).from(ledgers).where(inArray(ledgers.id, ids));
  if (found.length !== ids.length) return false;
  const chosen = input.lines.flatMap((line) => Object.entries(line.dimensions ?? {}));
  const projectIds = [...new Set(chosen.filter(([key]) => key === 'project').map(([, id]) => id))];
  const valueIds = [...new Set(chosen.filter(([key]) => key !== 'project').map(([, id]) => id))];
  const foundProjects = projectIds.length
    ? await tx.select({ id: projects.id }).from(projects).where(inArray(projects.id, projectIds))
    : [];
  const foundValues = valueIds.length
    ? await tx
        .select({ id: dimensionValues.id, kind: dimensionValues.kind })
        .from(dimensionValues)
        .where(inArray(dimensionValues.id, valueIds))
    : [];
  const kinds = new Map(foundValues.map((value) => [value.id, value.kind]));
  const partyIds = partyIdsOf(input);
  const foundParties = partyIds.length
    ? await tx.select({ id: parties.id }).from(parties).where(inArray(parties.id, partyIds))
    : [];
  return (
    foundProjects.length === projectIds.length &&
    foundParties.length === partyIds.length &&
    chosen.every(([key, id]) => key === 'project' || kinds.get(id) === key)
  );
}

const partyIdsOf = (input: VoucherInput) => [
  ...new Set(input.lines.flatMap((line) => (line.partyId ? [line.partyId] : []))),
];

/** Deactivated parties stay on existing records but cannot be chosen on new or edited drafts. */
async function checkPartiesActive(tx: Transaction, input: VoucherInput) {
  const partyIds = partyIdsOf(input);
  if (partyIds.length === 0) return;
  const inactive = await tx
    .select({ id: parties.id, code: parties.code, name: parties.name })
    .from(parties)
    .where(and(inArray(parties.id, partyIds), eq(parties.active, false)));
  if (inactive.length === 0) return;
  const errors: Record<string, string> = { lines: inactivePartyMessage(inactive[0]!) };
  input.lines.forEach((line, index) => {
    const party = inactive.find((candidate) => candidate.id === line.partyId);
    if (party) errors[`lines.${index}.partyId`] = inactivePartyMessage(party);
  });
  throw new VoucherValidationError(errors);
}

async function checkProjectsOpenForDraft(tx: Transaction, input: VoucherInput) {
  const block = await findClosedCostBlockInTx(tx, {
    pairs: input.lines.map((line, index) => ({
      projectId: line.dimensions?.project ?? null,
      siteId: line.dimensions?.site ?? null,
      projectField: `lines.${index}.dimensions.project`,
      siteField: `lines.${index}.dimensions.site`,
    })),
  });
  if (!block) return;
  throw new VoucherValidationError({
    lines: block.message,
    ...(block.field ? { [block.field]: block.message } : {}),
  });
}

function knownDimensions(raw: Record<string, string> | undefined): LineDimensions {
  const dimensions: LineDimensions = {};
  for (const [key, id] of Object.entries(raw ?? {})) {
    if (isDimensionKey(key) && id) dimensions[key] = id;
  }
  return dimensions;
}

export async function insertLines(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  lines: VoucherLineInput[],
) {
  await tx.insert(voucherLines).values(
    lines.map((line, index) => ({
      id: uuidv7(),
      companyId,
      voucherId,
      ledgerId: line.ledgerId,
      lineNo: index + 1,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
      ...dimensionColumns(line.dimensions),
      partyId: line.partyId ?? null,
    })),
  );
}

export async function validateLinesAndDimensionsForPosting(
  tx: Transaction,
  voucher: VoucherRow,
  options: { system?: boolean } = {},
) {
  const lines = await tx.select().from(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
  const debit = lines.reduce((sum, line) => sum + line.debitPaise, 0);
  const credit = lines.reduce((sum, line) => sum + line.creditPaise, 0);
  if (lines.length < 2 || debit === 0 || debit !== credit) {
    throw new PostingError(
      422,
      'VOUCHER_UNBALANCED',
      'Total debits must equal total credits before the voucher can be posted.',
    );
  }
  const ledgerRows = await tx
    .select({
      id: ledgers.id,
      name: ledgers.name,
      groupId: ledgers.groupId,
      required: ledgers.requiredDimensions,
    })
    .from(ledgers)
    .where(inArray(ledgers.id, [...new Set(lines.map((line) => line.ledgerId))]));
  const ledgerById = new Map(ledgerRows.map((row) => [row.id, row]));
  const orderedLines = [...lines].sort((a, b) => a.lineNo - b.lineNo);
  for (const line of options.system ? [] : orderedLines) {
    const ledger = ledgerById.get(line.ledgerId);
    const missing = missingDimensions(
      (ledger?.required ?? []).filter(isDimensionKey),
      rowDimensions(line),
    );
    if (ledger && missing.length > 0) {
      throw new PostingError(
        422,
        'DIMENSION_REQUIRED',
        `Line ${line.lineNo} (${ledger.name}) needs ${describeDimensions(missing)} before the voucher can be posted.`,
      );
    }
  }
  const linePartyIds = [
    ...new Set(orderedLines.flatMap((line) => (line.partyId ? [line.partyId] : []))),
  ];
  if (linePartyIds.length > 0 && !options.system) {
    const inactive = await tx
      .select({ id: parties.id, code: parties.code, name: parties.name })
      .from(parties)
      .where(and(inArray(parties.id, linePartyIds), eq(parties.active, false)));
    if (inactive.length > 0) {
      throw new PostingError(422, 'VALIDATION_FAILED', inactivePartyMessage(inactive[0]!));
    }
  }
  return { lines: orderedLines, debitTotalPaise: debit, ledgerById };
}

export async function validatePeriodAndYearForPosting(
  tx: Transaction,
  voucher: VoucherRow,
  options: { system?: boolean } = {},
) {
  const [period] = await tx
    .select({ label: accountingPeriods.label, status: accountingPeriods.status })
    .from(accountingPeriods)
    .where(
      and(
        lte(accountingPeriods.startDate, voucher.voucherDate),
        gte(accountingPeriods.endDate, voucher.voucherDate),
      ),
    );
  if (period?.status === 'closed') {
    throw new PostingError(
      422,
      'YEAR_CLOSED',
      lockedPeriodMessage(period.label, formatIsoDate(voucher.voucherDate)),
    );
  }
  if (period && period.status !== 'open' && !options.system) {
    throw new PostingError(
      422,
      'PERIOD_CLOSED',
      closedPeriodMessage(period.label, formatIsoDate(voucher.voucherDate)),
    );
  }
  const year = await findYearForDate(tx, voucher.voucherDate);
  if (!year) {
    throw new PostingError(
      422,
      'OUTSIDE_FINANCIAL_YEAR',
      `The posting date ${voucher.voucherDate} is not in any financial year of this company.`,
    );
  }
  return year;
}

const devicePostPayloadSchema = z.object({
  number: z.string().trim().min(1).max(64),
  postedAt: z.string().datetime().optional(),
});

/**
 * Replays an offline `voucher.post` command from an approved desktop device, validating role,
 * cashier petty-cash rules, balanced lines, dimensions, and open periods while
 * keeping the device-assigned voucher number without advancing the server's central series.
 */
export async function postVoucherFromDeviceInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
  membership: CompanySummary,
  device: { id: string; numberPrefix: string | null },
  payload: unknown,
): Promise<Voucher> {
  const parsed = devicePostPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PostingError(422, 'VALIDATION_FAILED', 'Check the offline voucher posting payload.');
  }
  if (!device.numberPrefix || !hasDeviceNumberPrefix(parsed.data.number, device.numberPrefix)) {
    throw new PostingError(
      422,
      'VALIDATION_FAILED',
      `Offline voucher number must start with this device's prefix (${device.numberPrefix ?? 'UNKNOWN'}-).`,
    );
  }

  const [voucher] = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!voucher) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
  if (voucher.status === 'posted') {
    if (voucher.number === parsed.data.number) {
      return (await loadVoucher(tx, voucher.id))!;
    }
    throw new PostingError(409, 'VOUCHER_ALREADY_POSTED', 'This voucher is already posted.');
  }
  if (voucher.status !== 'draft') {
    throw new PostingError(
      409,
      'CONFLICT',
      'Only draft vouchers can be posted from an offline device.',
    );
  }

  const { lines, ledgerById } = await validateLinesAndDimensionsForPosting(
    tx,
    voucher,
  );
  if (!voucher.reversalOfId) {
    const closedBlock = await findClosedCostBlockInTx(tx, { pairs: lines });
    if (closedBlock) {
      throw new PostingError(409, closedBlock.code, closedBlock.message);
    }
  }
  const groupRows = await tx
    .select({
      id: ledgerGroups.id,
      name: ledgerGroups.name,
      parentId: ledgerGroups.parentId,
    })
    .from(ledgerGroups);

  const roleError = checkOfflineVoucherRolePermission(
    membership.role,
    voucher.type,
    lines.map((line) => ({
      ledgerId: line.ledgerId,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
    })),
    ledgerById,
    groupRows,
  );
  if (roleError) {
    throw new PostingError(403, 'FORBIDDEN', roleError);
  }

  await validatePeriodAndYearForPosting(tx, voucher);

  const [collision] = await tx
    .select({ id: vouchers.id })
    .from(vouchers)
    .where(and(eq(vouchers.number, parsed.data.number)));
  if (collision && collision.id !== voucher.id) {
    throw new PostingError(
      409,
      'DUPLICATE_VOUCHER_NUMBER',
      `Voucher number ${parsed.data.number} is already used in this company.`,
    );
  }

  const postedAt = parsed.data.postedAt ? new Date(parsed.data.postedAt) : new Date();
  await tx
    .update(vouchers)
    .set({
      status: 'posted',
      number: parsed.data.number,
      deviceId: device.id,
      postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
      updatedAt: new Date(),
    })
    .where(eq(vouchers.id, voucher.id));
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: voucher.id,
    action: 'post',
    actor,
    summary: `Posted offline on device ${device.numberPrefix}`,
    changes: [
      { field: 'number', label: 'Voucher number', before: null, after: parsed.data.number },
    ],
  });
  return (await loadVoucher(tx, voucher.id))!;
}

/**
 * Checks a locked draft and posts it with the next number; returns that number. System journals
 * (the year-end close) skip the required-dimension check.
 */
export async function postDraft(
  tx: Transaction,
  voucher: VoucherRow,
  actor: AuthUser,
  attempt: { number: string },
  options: { system?: boolean } = {},
) {
  await validateLinesAndDimensionsForPosting(tx, voucher, options);
  const year = await validatePeriodAndYearForPosting(tx, voucher, options);
  const series = await lockSeries(tx, year, voucher.type);
  const number = formatVoucherNumber(series);
  attempt.number = number;
  await advanceSeries(tx, series);
  if (options.system) {
    await tx.execute(sql`select set_config('app.system_posting', 'true', true)`);
  }
  await tx
    .update(vouchers)
    .set({ status: 'posted', number, postedAt: new Date(), updatedAt: new Date() })
    .where(eq(vouchers.id, voucher.id));
  await recordAudit(tx, {
    companyId: voucher.companyId,
    entityType: 'voucher',
    entityId: voucher.id,
    action: 'post',
    actor,
    changes: [{ field: 'number', label: 'Voucher number', before: null, after: number }],
  });
  return number;
}

const constraintOf = (error: unknown) =>
  (error as { cause?: { constraint_name?: string; constraint?: string } }).cause?.constraint_name ??
  (error as { cause?: { constraint?: string } }).cause?.constraint;

function postingFailure(reply: FastifyReply, error: unknown, number: string) {
  if (error instanceof PostingError) return send(reply, error.status, error.code, error.message);
  if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
    return send(
      reply,
      409,
      'DUPLICATE_VOUCHER_NUMBER',
      `Voucher number ${number} is already used. Change the next number in Voucher numbering, then post again.`,
    );
  }
  throw error;
}
