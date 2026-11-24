import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  accountingPeriods,
  dimensionValues,
  financialYears,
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
  closedPeriodMessage,
  describeDimensions,
  diffRecords,
  formatIsoDate,
  lockedPeriodMessage,
  formatPaise,
  inactivePartyMessage,
  isDimensionKey,
  partyLabel,
  missingDimensions,
  type LineDimensions,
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
  type VoucherSummary,
  voucherTypeLabel,
  type NumberingRuleInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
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
  const lines = await tx
    .select({ voucherId: voucherLines.voucherId, debit: voucherLines.debitPaise })
    .from(voucherLines)
    .where(inArray(voucherLines.voucherId, ids));
  const totals = new Map<string, number>();
  for (const line of lines)
    totals.set(line.voucherId, (totals.get(line.voucherId) ?? 0) + line.debit);
  return totals;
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

async function loadVoucher(tx: Transaction, voucherId: string): Promise<Voucher | null> {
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
  const [reversalOf] = row.reversalOfId
    ? await tx.select(link).from(vouchers).where(eq(vouchers.id, row.reversalOfId))
    : [];
  const [reversedBy] = await tx
    .select(link)
    .from(vouchers)
    .where(eq(vouchers.reversalOfId, row.id));
  return {
    ...toSummary(row, voucherTotals(lines).debit),
    lines,
    postedAt: row.postedAt?.toISOString() ?? null,
    reversalOf: reversalOf ?? null,
    reversedBy: reversedBy ?? null,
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

  app.get('/c/:companyId/vouchers', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const rows = await tx
        .select()
        .from(vouchers)
        .orderBy(desc(vouchers.voucherDate), desc(vouchers.createdAt))
        .limit(1000);
      const totals = await totalsByVoucher(
        tx,
        rows.map((row) => row.id),
      );
      return rows.map((row) => toSummary(row, totals.get(row.id) ?? 0));
    }),
  );

  /** Saves a draft; drafts may be unbalanced, posting checks the balance. */
  app.post('/c/:companyId/vouchers', allowed('create'), async (request, reply) => {
    const draft = parseDraft(request.body);
    if ('errors' in draft) return invalid(reply, draft.errors);
    const { input } = draft;
    const companyId = request.company!.id;
    const voucher = await withCompany(db, companyId, async (tx) => {
      if (!(await referencesExist(tx, input))) return null;
      await checkPartiesActive(tx, input);
      const id = uuidv7();
      await tx.insert(vouchers).values({
        id,
        companyId,
        type: input.type,
        status: 'draft',
        voucherDate: input.voucherDate,
        narration: input.narration,
        createdBy: request.auth!.user.id,
      });
      await insertLines(tx, companyId, id, input.lines);
      await recordAudit(tx, {
        companyId,
        entityType: 'voucher',
        entityId: id,
        action: 'create',
        actor: request.auth!.user,
        summary: `${voucherTypeLabel(input.type)} draft dated ${input.voucherDate}`,
      });
      return loadVoucher(tx, id);
    }).catch((error: unknown) => {
      if (error instanceof ValidationError) return error;
      throw error;
    });
    if (voucher instanceof ValidationError) return invalid(reply, voucher.fieldErrors);
    return voucher ? reply.code(201).send(voucher) : invalid(reply, FOREIGN_LEDGERS);
  });

  app.get('/c/:companyId/vouchers/:voucherId', allowed('view'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const voucher = await withCompany(db, request.company!.id, (tx) =>
      loadVoucher(tx, params.data.voucherId),
    );
    return voucher ?? send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
  });

  /** Only drafts can be edited; posted vouchers are corrected by reversing them. */
  app.put('/c/:companyId/vouchers/:voucherId', allowed('edit'), async (request, reply) => {
    const params = voucherParams.safeParse(request.params);
    if (!params.success) return send(reply, 404, 'NOT_FOUND', 'Voucher not found.');
    const draft = parseDraft(request.body);
    if ('errors' in draft) return invalid(reply, draft.errors);
    const { input } = draft;
    const companyId = request.company!.id;
    try {
      const voucher = await withCompany(db, companyId, async (tx) => {
        const before = await lockDraft(tx, params.data.voucherId, 'edited');
        if (!(await referencesExist(tx, input))) return null;
        await checkPartiesActive(tx, input);
        const previous = auditView((await loadVoucher(tx, before.id))!);
        await tx
          .update(vouchers)
          .set({ type: input.type, voucherDate: input.voucherDate, narration: input.narration })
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
          actor: request.auth!.user,
          changes,
        });
        return after;
      });
      return voucher ?? invalid(reply, FOREIGN_LEDGERS);
    } catch (error) {
      if (error instanceof ValidationError) return invalid(reply, error.fieldErrors);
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
      await withCompany(db, companyId, async (tx) => {
        const draft = await lockDraft(tx, params.data.voucherId, 'deleted');
        await tx.delete(vouchers).where(eq(vouchers.id, draft.id));
        await recordAudit(tx, {
          companyId,
          entityType: 'voucher',
          entityId: draft.id,
          action: 'delete',
          actor: request.auth!.user,
          summary: `${voucherTypeLabel(draft.type)} draft dated ${draft.voucherDate}`,
        });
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
        if (Object.keys(fieldErrors).length > 0) throw new ValidationError(fieldErrors);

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
        return (await loadVoucher(tx, id))!;
      });
      return reply.code(201).send(reversal);
    } catch (error) {
      if (error instanceof ValidationError) return invalid(reply, error.fieldErrors);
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
            .set({ lateEntryApprovedBy: actor.displayName, lateEntryApprovedAt: new Date() })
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

class ValidationError extends Error {
  constructor(readonly fieldErrors: Record<string, string>) {
    super('Validation failed');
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
  throw new ValidationError(errors);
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
  return voucher;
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
    .select({ id: ledgers.id, name: ledgers.name, required: ledgers.requiredDimensions })
    .from(ledgers)
    .where(inArray(ledgers.id, [...new Set(lines.map((line) => line.ledgerId))]));
  const ledgerById = new Map(ledgerRows.map((row) => [row.id, row]));
  for (const line of options.system ? [] : [...lines].sort((a, b) => a.lineNo - b.lineNo)) {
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
  const series = await lockSeries(tx, year, voucher.type);
  const number = formatVoucherNumber(series);
  attempt.number = number;
  await advanceSeries(tx, series);
  await tx
    .update(vouchers)
    .set({ status: 'posted', number, postedAt: new Date() })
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
