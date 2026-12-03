import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  accountingPeriods,
  approvalWorkflows,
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
  exceedsOfflineApprovalLimit,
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
  type CompanySummary,
  type LineDimensions,
  formatVoucherNumber,
  reversalLines,
  reversalNarration,
  validateReversal,
  voucherApprovalTitle,
  type ReversalInput,
  type VoucherLineInput,
  isVoucherType,
  validateNumberingRule,
  validateVoucher,
  voucherTotals,
  type Voucher,
  type VoucherInput,
  type VoucherSummary,
  voucherTypeLabel,
  type NumberingRuleInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { latestRequest, submitForApproval, type ApprovalEffect } from '../approvals/engine';
import {
  completeApprovedEditRequestInTx,
  completeEditRequestByIdInTx,
  findApprovedEditRequestForVoucherInTx,
} from '../approvals/edit-request-store';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
import { listAudit, recordAudit } from '../audit/audit';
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

const lateEntryBody = z.object({ reason: z.string().max(2000).default('') });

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
  options?: { newlyCreatedDraft?: boolean },
): Promise<Voucher | null> {
  const [row] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
  if (!row) return null;
  const rows = await tx
    .select({
      line: voucherLines,
      ledgerName: ledgers.name,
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
  const link = { id: vouchers.id, number: vouchers.number };
  const [reversalOf, reversedBy, approval] = options?.newlyCreatedDraft
    ? [null, null, null]
    : await Promise.all([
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
        latestRequest(tx, 'journal', row.id),
      ]);
  return {
    ...toSummary(row, voucherTotals(lines).debit),
    lines,
    postedAt: row.postedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    reversalOf,
    reversedBy,
    lateEntry:
      row.lateEntryReason && row.lateEntryRequestedBy && row.lateEntryRequestedAt
        ? {
            reason: row.lateEntryReason,
            requestedBy: row.lateEntryRequestedBy,
            requestedAt: row.lateEntryRequestedAt.toISOString(),
            approvedBy: row.lateEntryApprovedBy,
            approvedAt: row.lateEntryApprovedAt?.toISOString() ?? null,
          }
        : null,
    approval,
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
  const before = await lockDraft(tx, voucherId, 'edited');
  if (!(await referencesExist(tx, input))) throw new VoucherValidationError(FOREIGN_LEDGERS);
  await checkPartiesActive(tx, input);
  await checkProjectsOpenForDraft(tx, input);
  const previous = auditView((await loadVoucher(tx, before.id))!);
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
  const after = (await loadVoucher(tx, before.id))!;
  const changes = diffRecords(previous, auditView(after), DRAFT_FIELDS);
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: before.id,
    action: 'edit',
    actor,
    changes,
  });
  return after;
}

export async function deleteDraftVoucherInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
): Promise<void> {
  const draft = await lockDraft(tx, voucherId, 'deleted');
  await tx.delete(vouchers).where(eq(vouchers.id, draft.id));
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: draft.id,
    action: 'delete',
    actor,
    summary: `${voucherTypeLabel(draft.type)} draft dated ${draft.voucherDate}`,
  });
}

export function registerVoucherRoutes(app: FastifyInstance, options: VoucherRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'create' | 'edit' | 'post' | 'approve' | 'admin') => ({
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
      if (error instanceof PostingError) {
        return send(reply, error.status, error.code, error.message);
      }
      throw error;
    }
  });

  app.delete('/c/:companyId/vouchers/:voucherId', allowed('edit'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const companyId = request.company!.id;
    try {
      await withCompany(db, companyId, (tx) =>
        deleteDraftVoucherInTx(tx, companyId, params.data.voucherId, request.auth!.user),
      );
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof PostingError) {
        return send(reply, error.status, error.code, error.message);
      }
      throw error;
    }
  });

  /** Submits a draft voucher into the journal approval workflow (e.g. when over an approval limit). */
  app.post(
    '/c/:companyId/vouchers/:voucherId/submit',
    allowed('create'),
    async (request, reply) => {
      const params = voucherParams.safeParse(request.params);
      if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
      const companyId = request.company!.id;
      try {
        return await withCompany(db, companyId, (tx) =>
          submitDraftVoucherInTx(tx, companyId, params.data.voucherId, request.auth!.user),
        );
      } catch (error) {
        if (error instanceof VoucherValidationError) return invalid(reply, error.fieldErrors);
        if (error instanceof PostingError) {
          return send(reply, error.status, error.code, error.message);
        }
        throw error;
      }
    },
  );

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
        if (voucher.status === 'submitted') {
          throw new PostingError(
            409,
            'CONFLICT',
            'This voucher is waiting for approval before it can be posted.',
          );
        }
        if (voucher.status === 'rejected') {
          throw new PostingError(409, 'CONFLICT', 'Rejected vouchers cannot be posted.');
        }
        if (voucher.status === 'draft' && request.company!.role !== null) {
          throw new PostingError(
            403,
            'FORBIDDEN',
            'Draft vouchers must be submitted for Owner approval before posting.',
          );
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
        let approvedEditRequestId: string | null = null;
        if (request.company!.role !== null) {
          const approvedEdit = await findApprovedEditRequestForVoucherInTx(tx, original.id);
          if (!approvedEdit) {
            throw new PostingError(
              403,
              'FORBIDDEN',
              'An Owner-approved edit request is required before reversing a posted voucher.',
            );
          }
          approvedEditRequestId = approvedEdit.id;
        }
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
        await recordAudit(tx, {
          companyId,
          entityType: 'voucher',
          entityId: original.id,
          action: 'reverse',
          actor,
          summary: `Reversed by ${number}`,
          changes: [{ field: 'reversedBy', label: 'Reversed by', before: null, after: number }],
        });
        if (approvedEditRequestId) {
          await completeEditRequestByIdInTx(tx, approvedEditRequestId);
        }
        return (await loadVoucher(tx, id))!;
      });
      return reply.code(201).send(reversal);
    } catch (error) {
      if (error instanceof VoucherValidationError) return invalid(reply, error.fieldErrors);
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

  /** Asks to post a draft into a closed month; someone else must approve it. */
  app.post(
    '/c/:companyId/vouchers/:voucherId/late-entry',
    allowed('post'),
    async (request, reply) => {
      const params = voucherParams.safeParse(request.params);
      if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
      const reason = (lateEntryBody.safeParse(request.body).data?.reason ?? '').trim();
      if (reason.length < 10) {
        const message = 'Say why this entry is late (at least 10 characters).';
        return invalid(reply, { reason: message, form: message });
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          const voucher = await lockDraft(tx, params.data.voucherId, 'edited');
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
              409,
              'YEAR_CLOSED',
              lockedPeriodMessage(period.label, formatIsoDate(voucher.voucherDate)),
            );
          }
          if (!period || period.status === 'open') {
            throw new PostingError(
              409,
              'PERIOD_NOT_CLOSED',
              'The month is open, so the voucher can be posted without a late entry.',
            );
          }
          await tx
            .update(vouchers)
            .set({
              lateEntryReason: reason,
              lateEntryRequestedBy: actor.displayName,
              lateEntryRequestedById: actor.id,
              lateEntryRequestedAt: new Date(),
              lateEntryApprovedBy: null,
              lateEntryApprovedAt: null,
              updatedAt: new Date(),
            })
            .where(eq(vouchers.id, voucher.id));
          await recordAudit(tx, {
            companyId,
            entityType: 'voucher',
            entityId: voucher.id,
            action: 'edit',
            actor,
            summary: `Late entry requested: ${reason}`,
          });
          return (await loadVoucher(tx, voucher.id))!;
        });
      } catch (error) {
        if (error instanceof PostingError) {
          return send(reply, error.status, error.code, error.message);
        }
        throw error;
      }
    },
  );

  app.post(
    '/c/:companyId/vouchers/:voucherId/late-entry/approve',
    allowed('approve'),
    async (request, reply) => {
      const params = voucherParams.safeParse(request.params);
      if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          const voucher = await lockDraft(tx, params.data.voucherId, 'edited');
          if (!voucher.lateEntryRequestedBy) {
            throw new PostingError(409, 'NOT_FOUND', 'No late entry has been requested.');
          }
          if (voucher.lateEntryApprovedAt) {
            throw new PostingError(409, 'CONFLICT', 'This late entry is already approved.');
          }
          if (voucher.lateEntryRequestedById === actor.id) {
            throw new PostingError(
              403,
              'FORBIDDEN',
              'You requested this late entry, so someone else must approve it.',
            );
          }
          await tx
            .update(vouchers)
            .set({
              lateEntryApprovedBy: actor.displayName,
              lateEntryApprovedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(vouchers.id, voucher.id));
          await recordAudit(tx, {
            companyId,
            entityType: 'voucher',
            entityId: voucher.id,
            action: 'approve',
            actor,
            summary: 'Late entry approved',
          });
          return (await loadVoucher(tx, voucher.id))!;
        });
      } catch (error) {
        if (error instanceof PostingError) {
          return send(reply, error.status, error.code, error.message);
        }
        throw error;
      }
    },
  );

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

async function lockDraft(tx: Transaction, voucherId: string, verb: 'edited' | 'deleted') {
  const [voucher] = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!voucher) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
  if (voucher.status === 'posted') {
    throw new PostingError(
      409,
      'VOUCHER_POSTED',
      `Posted vouchers cannot be ${verb}. Reverse the voucher instead.`,
    );
  }
  if (voucher.status !== 'draft' && voucher.status !== 'rejected') {
    throw new PostingError(409, 'CONFLICT', `Only draft or rejected vouchers can be ${verb}.`);
  }
  return voucher;
}

const VOUCHER_APPROVAL_OUTCOMES = {
  advanced: { status: null, action: 'approve' },
  approved: { status: 'approved', action: 'approve' },
  returned: { status: 'draft', action: 'return' },
  rejected: { status: 'rejected', action: 'reject' },
} as const;

/** Moves a submitted voucher along with its approval decision: approved, back to draft, or rejected. */
export const journalApprovalEffect: ApprovalEffect = async (tx, context) => {
  const { status, action } = VOUCHER_APPROVAL_OUTCOMES[context.outcome];
  if (status) {
    await tx
      .update(vouchers)
      .set({ status, updatedAt: new Date() })
      .where(eq(vouchers.id, context.request.documentId));
  }
  const comment = context.comment ? `: ${context.comment}` : '';
  await recordAudit(tx, {
    companyId: context.companyId,
    entityType: 'voucher',
    entityId: context.request.documentId,
    action,
    actor: context.actor,
    summary: `${context.stepName} step${comment}`,
  });
};

async function validateLinesAndDimensionsForPosting(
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

async function validatePeriodAndYearForPosting(tx: Transaction, voucher: VoucherRow) {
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
  if (period && period.status !== 'open' && !voucher.lateEntryApprovedAt) {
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

export async function submitDraftVoucherInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
): Promise<Voucher> {
  const [voucher] = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!voucher) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');
  if (voucher.status === 'submitted') {
    return (await loadVoucher(tx, voucher.id))!;
  }
  if (voucher.status !== 'draft' && voucher.status !== 'rejected') {
    throw new PostingError(
      409,
      'CONFLICT',
      'Only draft or rejected vouchers can be submitted for approval.',
    );
  }
  const { lines, debitTotalPaise } = await validateLinesAndDimensionsForPosting(tx, voucher);
  if (!voucher.reversalOfId) {
    const closedBlock = await findClosedCostBlockInTx(tx, { pairs: lines });
    if (closedBlock) {
      throw new PostingError(409, closedBlock.code, closedBlock.message);
    }
  }
  await validatePeriodAndYearForPosting(tx, voucher);
  const projectIds = [
    ...new Set(lines.flatMap((line) => (line.projectId ? [line.projectId] : []))),
  ];
  await tx
    .update(vouchers)
    .set({ status: 'submitted', updatedAt: new Date() })
    .where(eq(vouchers.id, voucher.id));
  await completeApprovedEditRequestInTx(tx, 'journal', voucher.id);
  await submitForApproval(tx, {
    companyId,
    documentType: 'journal',
    documentId: voucher.id,
    title: voucherApprovalTitle({
      type: voucher.type,
      voucherDate: voucher.voucherDate,
      narration: voucher.narration,
    }),
    amountPaise: debitTotalPaise,
    projectIds,
    actor,
  });
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: voucher.id,
    action: 'submit',
    actor,
    summary: 'Submitted for approval',
    changes: [{ field: 'status', label: 'Status', before: 'Draft', after: 'Submitted' }],
  });
  return (await loadVoucher(tx, voucher.id))!;
}

const devicePostPayloadSchema = z.object({
  number: z.string().trim().min(1).max(64),
  postedAt: z.string().datetime().optional(),
});

/**
 * Replays an offline `voucher.post` command from an approved desktop device, validating role,
 * cashier petty-cash rules, approval limits, balanced lines, dimensions, and open periods while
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

  const { lines, debitTotalPaise, ledgerById } = await validateLinesAndDimensionsForPosting(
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

  const workflowRows = await tx
    .select({
      documentType: approvalWorkflows.documentType,
      steps: approvalWorkflows.steps,
    })
    .from(approvalWorkflows);
  const workflows = workflowRows.map((row) => ({
    documentType: row.documentType,
    configured: true,
    steps: row.steps,
  }));

  if (
    exceedsOfflineApprovalLimit({
      role: membership.role,
      memberApprovalLimitPaise: membership.approvalLimitPaise ?? null,
      workflows,
      voucherType: voucher.type,
      amountPaise: debitTotalPaise,
    })
  ) {
    throw new PostingError(
      422,
      'CONFLICT',
      'This voucher exceeds your offline approval limit and must be queued for approval.',
    );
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
  const year = await validatePeriodAndYearForPosting(tx, voucher);
  const series = await lockSeries(tx, year, voucher.type);
  const number = formatVoucherNumber(series);
  attempt.number = number;
  await advanceSeries(tx, series);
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
