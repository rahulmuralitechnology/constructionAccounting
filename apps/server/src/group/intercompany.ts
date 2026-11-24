import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  accountingPeriods,
  intercompanyTransactions,
  ledgers,
  users,
  uuidv7,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  buildIntercompanyPostingPair,
  canCreateIntercompany,
  canEditIntercompany,
  canSubmitIntercompany,
  canViewIntercompany,
  closedPeriodMessage,
  formatIsoDate,
  formatPaise,
  intercompanyApprovalBlocker,
  intercompanyTypeLabel,
  lockedPeriodMessage,
  nextIntercompanyNumber,
  normalizeIntercompanyInput,
  validateIntercompanyInput,
  validateIntercompanyLedgerNatures,
  validateRejectionReason,
  type CompanySummary,
  type IntercompanyInput,
  type IntercompanyLedgerDetail,
  type IntercompanyLedgerRef,
  type IntercompanyStatus,
  type IntercompanyTransaction,
  type IntercompanyTransactionSummary,
  type IntercompanyType,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { accessibleCompanies, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { ledgerBalances } from '../ledgers/routes';
import { findYearForDate } from '../vouchers/numbering';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';

export interface IntercompanyRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

class IntercompanyError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({
  companyId: z.string().optional(),
  status: z.enum(['draft', 'submitted', 'approved', 'rejected', 'posted']).optional(),
});
const upsertBody = z.object({
  txnDate: z.string().max(30).default(''),
  txnType: z.string().max(30).default(''),
  sourceCompanyId: z.string().max(100).default(''),
  targetCompanyId: z.string().max(100).default(''),
  totalAmountPaise: z.number().default(Number.NaN),
  allocatedAmountPaise: z.number().default(Number.NaN),
  sourcePrimaryLedgerId: z.string().max(100).nullable().optional().default(null),
  sourceSettlementLedgerId: z.string().max(100).nullable().optional().default(null),
  sourceIntercompanyLedgerId: z.string().max(100).default(''),
  targetPrimaryLedgerId: z.string().max(100).default(''),
  targetIntercompanyLedgerId: z.string().max(100).default(''),
  narration: z.string().max(1000).default(''),
});
const rejectBody = z.object({
  reason: z.string().max(1000).default(''),
});

const uuidSchema = z.uuid();

const NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Inter-company transaction not found.',
};

const NO_DUAL_VIEW_ACCESS: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You need accounting access in both companies for this inter-company transaction.',
};

async function setCompanyScope(tx: Transaction, companyId: string | null) {
  await tx.execute(sql`select set_config('app.company_id', ${companyId ?? ''}, true)`);
}

async function loadCompanyAccessMap(db: Database, user: AuthUser) {
  const companies = await accessibleCompanies(db, user);
  return {
    companies,
    byId: new Map(companies.map((company) => [company.id, company])),
  };
}

type IntercompanyRow = typeof intercompanyTransactions.$inferSelect;
type LedgerMeta = IntercompanyLedgerRef & { requiredDimensions: string[] };

async function fetchCompanyLedgersMap(
  tx: Transaction,
  companyId: string,
  ledgerIds: readonly string[],
): Promise<Map<string, LedgerMeta>> {
  const uniqueIds = [...new Set(ledgerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();
  await setCompanyScope(tx, companyId);
  const rows = await tx
    .select({
      id: ledgers.id,
      name: ledgers.name,
      nature: ledgers.nature,
      requiredDimensions: ledgers.requiredDimensions,
    })
    .from(ledgers)
    .where(inArray(ledgers.id, uniqueIds));
  return new Map(rows.map((row) => [row.id, row]));
}

async function checkCompanyDateOpenInTx(tx: Transaction, txnDate: string, companyName: string) {
  const [period] = await tx
    .select({ label: accountingPeriods.label, status: accountingPeriods.status })
    .from(accountingPeriods)
    .where(and(lte(accountingPeriods.startDate, txnDate), gte(accountingPeriods.endDate, txnDate)));
  if (period?.status === 'closed') {
    throw new IntercompanyError(422, {
      code: 'YEAR_CLOSED',
      message: `${companyName}: ${lockedPeriodMessage(period.label, formatIsoDate(txnDate))}`,
    });
  }
  if (period && period.status !== 'open') {
    throw new IntercompanyError(422, {
      code: 'PERIOD_CLOSED',
      message: `${companyName}: ${closedPeriodMessage(period.label, formatIsoDate(txnDate))}`,
    });
  }
  const year = await findYearForDate(tx, txnDate);
  if (!year) {
    throw new IntercompanyError(422, {
      code: 'OUTSIDE_FINANCIAL_YEAR',
      message: `${companyName}: The posting date ${txnDate} is not in any financial year.`,
    });
  }
}

async function hydrateSummariesInTx(
  tx: Transaction,
  rows: readonly IntercompanyRow[],
  companyById: ReadonlyMap<string, CompanySummary>,
): Promise<IntercompanyTransactionSummary[]> {
  if (rows.length === 0) return [];

  const ledgerIdsByCompany = new Map<string, Set<string>>();
  const voucherIdsByCompany = new Map<string, Set<string>>();

  const addLedger = (companyId: string, ledgerId: string) => {
    let set = ledgerIdsByCompany.get(companyId);
    if (!set) {
      set = new Set();
      ledgerIdsByCompany.set(companyId, set);
    }
    set.add(ledgerId);
  };
  const addVoucher = (companyId: string, voucherId: string | null) => {
    if (!voucherId) return;
    let set = voucherIdsByCompany.get(companyId);
    if (!set) {
      set = new Set();
      voucherIdsByCompany.set(companyId, set);
    }
    set.add(voucherId);
  };

  for (const row of rows) {
    addLedger(row.sourceCompanyId, row.sourceIntercompanyLedgerId);
    addLedger(row.targetCompanyId, row.targetIntercompanyLedgerId);
    addVoucher(row.sourceCompanyId, row.sourceVoucherId);
    addVoucher(row.targetCompanyId, row.targetVoucherId);
  }

  const companyIds = new Set([...ledgerIdsByCompany.keys(), ...voucherIdsByCompany.keys()]);
  const ledgerMap = new Map<string, IntercompanyLedgerRef>();
  const voucherMap = new Map<string, string | null>();

  for (const companyId of companyIds) {
    await setCompanyScope(tx, companyId);
    const lIds = [...(ledgerIdsByCompany.get(companyId) ?? [])];
    if (lIds.length > 0) {
      const lRows = await tx
        .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
        .from(ledgers)
        .where(inArray(ledgers.id, lIds));
      for (const lRow of lRows) ledgerMap.set(lRow.id, lRow);
    }
    const vIds = [...(voucherIdsByCompany.get(companyId) ?? [])];
    if (vIds.length > 0) {
      const vRows = await tx
        .select({ id: vouchers.id, number: vouchers.number })
        .from(vouchers)
        .where(inArray(vouchers.id, vIds));
      for (const vRow of vRows) voucherMap.set(vRow.id, vRow.number);
    }
  }

  return rows.map((row) => {
    const srcComp = companyById.get(row.sourceCompanyId)!;
    const tgtComp = companyById.get(row.targetCompanyId)!;
    return {
      id: row.id,
      documentNumber: row.documentNumber,
      txnDate: row.txnDate,
      txnType: row.txnType,
      status: row.status,
      sourceCompany: { id: srcComp.id, code: srcComp.code, legalName: srcComp.legalName },
      targetCompany: { id: tgtComp.id, code: tgtComp.code, legalName: tgtComp.legalName },
      totalAmountPaise: row.totalAmountPaise,
      allocatedAmountPaise: row.allocatedAmountPaise,
      sourceIntercompanyLedger: ledgerMap.get(row.sourceIntercompanyLedgerId) ?? {
        id: row.sourceIntercompanyLedgerId,
        name: 'Unknown ledger',
        nature: 'asset',
      },
      targetIntercompanyLedger: ledgerMap.get(row.targetIntercompanyLedgerId) ?? {
        id: row.targetIntercompanyLedgerId,
        name: 'Unknown ledger',
        nature: 'liability',
      },
      sourceVoucher: row.sourceVoucherId
        ? { id: row.sourceVoucherId, number: voucherMap.get(row.sourceVoucherId) ?? null }
        : null,
      targetVoucher: row.targetVoucherId
        ? { id: row.targetVoucherId, number: voucherMap.get(row.targetVoucherId) ?? null }
        : null,
      narration: row.narration,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

async function loadDetailInTx(
  tx: Transaction,
  row: IntercompanyRow,
  companyById: ReadonlyMap<string, CompanySummary>,
): Promise<IntercompanyTransaction> {
  const sourceCompany = companyById.get(row.sourceCompanyId)!;
  const targetCompany = companyById.get(row.targetCompanyId)!;

  await setCompanyScope(tx, row.sourceCompanyId);
  const sourceLedgerIds = [
    ...new Set(
      [
        row.sourcePrimaryLedgerId,
        row.sourceSettlementLedgerId ?? '',
        row.sourceIntercompanyLedgerId,
      ].filter(Boolean),
    ),
  ];
  const [sourceLedgerRows, sourceBalances, sourceVoucherRows, history] = await Promise.all([
    tx
      .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
      .from(ledgers)
      .where(inArray(ledgers.id, sourceLedgerIds)),
    ledgerBalances(tx, sourceLedgerIds),
    row.sourceVoucherId
      ? tx
          .select({ id: vouchers.id, number: vouchers.number })
          .from(vouchers)
          .where(eq(vouchers.id, row.sourceVoucherId))
      : Promise.resolve([]),
    listAudit(tx, 'intercompany', row.id),
  ]);

  await setCompanyScope(tx, row.targetCompanyId);
  const targetLedgerIds = [...new Set([row.targetPrimaryLedgerId, row.targetIntercompanyLedgerId])];
  const [targetLedgerRows, targetBalances, targetVoucherRows] = await Promise.all([
    tx
      .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
      .from(ledgers)
      .where(inArray(ledgers.id, targetLedgerIds)),
    ledgerBalances(tx, targetLedgerIds),
    row.targetVoucherId
      ? tx
          .select({ id: vouchers.id, number: vouchers.number })
          .from(vouchers)
          .where(eq(vouchers.id, row.targetVoucherId))
      : Promise.resolve([]),
  ]);

  const userIds = [
    ...new Set([row.createdBy, row.submittedBy ?? '', row.approvedBy ?? ''].filter(Boolean)),
  ];
  const userRows =
    userIds.length > 0
      ? await tx
          .select({ id: users.id, displayName: users.displayName })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const userNameById = new Map(userRows.map((u) => [u.id, u.displayName]));

  const sourceMap = new Map(sourceLedgerRows.map((l) => [l.id, l]));
  const targetMap = new Map(targetLedgerRows.map((l) => [l.id, l]));

  const toDetail = (
    map: ReadonlyMap<string, IntercompanyLedgerRef>,
    balances: ReadonlyMap<string, number>,
    ledgerId: string,
    fallbackNature: IntercompanyLedgerRef['nature'],
  ): IntercompanyLedgerDetail => {
    const found = map.get(ledgerId);
    return {
      id: ledgerId,
      name: found?.name ?? 'Unknown ledger',
      nature: found?.nature ?? fallbackNature,
      balancePaise: balances.get(ledgerId) ?? 0,
    };
  };

  return {
    id: row.id,
    documentNumber: row.documentNumber,
    txnDate: row.txnDate,
    txnType: row.txnType,
    status: row.status,
    sourceCompany: {
      id: sourceCompany.id,
      code: sourceCompany.code,
      legalName: sourceCompany.legalName,
    },
    targetCompany: {
      id: targetCompany.id,
      code: targetCompany.code,
      legalName: targetCompany.legalName,
    },
    totalAmountPaise: row.totalAmountPaise,
    allocatedAmountPaise: row.allocatedAmountPaise,
    sourcePrimaryLedger: toDetail(sourceMap, sourceBalances, row.sourcePrimaryLedgerId, 'expense'),
    sourceSettlementLedger: row.sourceSettlementLedgerId
      ? toDetail(sourceMap, sourceBalances, row.sourceSettlementLedgerId, 'asset')
      : null,
    sourceIntercompanyLedger: toDetail(
      sourceMap,
      sourceBalances,
      row.sourceIntercompanyLedgerId,
      'asset',
    ),
    targetPrimaryLedger: toDetail(targetMap, targetBalances, row.targetPrimaryLedgerId, 'expense'),
    targetIntercompanyLedger: toDetail(
      targetMap,
      targetBalances,
      row.targetIntercompanyLedgerId,
      'liability',
    ),
    sourceVoucher: row.sourceVoucherId
      ? { id: row.sourceVoucherId, number: sourceVoucherRows[0]?.number ?? null }
      : null,
    targetVoucher: row.targetVoucherId
      ? { id: row.targetVoucherId, number: targetVoucherRows[0]?.number ?? null }
      : null,
    narration: row.narration,
    rejectionReason: row.rejectionReason,
    submittedBy: row.submittedBy,
    submittedByName: row.submittedBy ? (userNameById.get(row.submittedBy) ?? null) : null,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    approvedByName: row.approvedBy ? (userNameById.get(row.approvedBy) ?? null) : null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    postedAt: row.postedAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    createdByName: userNameById.get(row.createdBy) ?? 'Unknown user',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    history,
  };
}

function parseAndValidateBody(rawBody: unknown): IntercompanyInput {
  const parsed = upsertBody.safeParse(rawBody);
  const input = normalizeIntercompanyInput(
    parsed.success
      ? {
          txnDate: parsed.data.txnDate,
          txnType: parsed.data.txnType as IntercompanyType,
          sourceCompanyId: parsed.data.sourceCompanyId,
          targetCompanyId: parsed.data.targetCompanyId,
          totalAmountPaise: Number.isFinite(parsed.data.totalAmountPaise)
            ? Math.trunc(parsed.data.totalAmountPaise)
            : Number.NaN,
          allocatedAmountPaise: Number.isFinite(parsed.data.allocatedAmountPaise)
            ? Math.trunc(parsed.data.allocatedAmountPaise)
            : Number.NaN,
          sourcePrimaryLedgerId: parsed.data.sourcePrimaryLedgerId ?? null,
          sourceSettlementLedgerId: parsed.data.sourceSettlementLedgerId ?? null,
          sourceIntercompanyLedgerId: parsed.data.sourceIntercompanyLedgerId,
          targetPrimaryLedgerId: parsed.data.targetPrimaryLedgerId,
          targetIntercompanyLedgerId: parsed.data.targetIntercompanyLedgerId,
          narration: parsed.data.narration,
        }
      : {
          txnDate: '',
          txnType: '' as IntercompanyType,
          sourceCompanyId: '',
          targetCompanyId: '',
          totalAmountPaise: Number.NaN,
          allocatedAmountPaise: Number.NaN,
          sourcePrimaryLedgerId: null,
          sourceSettlementLedgerId: null,
          sourceIntercompanyLedgerId: '',
          targetPrimaryLedgerId: '',
          targetIntercompanyLedgerId: '',
          narration: '',
        },
  );

  const fieldErrors = validateIntercompanyInput(input);
  const uuidChecks: [keyof IntercompanyInput, string, string][] = [
    ['sourceCompanyId', input.sourceCompanyId, 'Choose Company A.'],
    ['targetCompanyId', input.targetCompanyId, 'Choose Company B.'],
    [
      'sourceIntercompanyLedgerId',
      input.sourceIntercompanyLedgerId,
      'Choose Company A’s inter-company receivable ledger.',
    ],
    ['targetPrimaryLedgerId', input.targetPrimaryLedgerId, 'Choose Company B’s primary ledger.'],
    [
      'targetIntercompanyLedgerId',
      input.targetIntercompanyLedgerId,
      'Choose Company B’s inter-company payable ledger.',
    ],
  ];
  if (input.sourcePrimaryLedgerId) {
    uuidChecks.push([
      'sourcePrimaryLedgerId',
      input.sourcePrimaryLedgerId,
      'Choose a valid ledger in Company A.',
    ]);
  }
  if (input.sourceSettlementLedgerId) {
    uuidChecks.push([
      'sourceSettlementLedgerId',
      input.sourceSettlementLedgerId,
      'Choose a valid settlement ledger in Company A.',
    ]);
  }

  for (const [key, value, message] of uuidChecks) {
    if (!fieldErrors[key] && !uuidSchema.safeParse(value).success) {
      fieldErrors[key] = message;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    const first = Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.';
    throw new IntercompanyError(400, {
      code: 'VALIDATION_FAILED',
      message: first,
      fieldErrors,
    });
  }

  return input;
}

async function resolveAndValidateLedgersInTx(
  tx: Transaction,
  input: IntercompanyInput,
  sourceCompanyName: string,
  targetCompanyName: string,
) {
  const resolvedSourcePrimaryId = input.sourcePrimaryLedgerId || input.sourceSettlementLedgerId!;
  const sourceIds = [
    resolvedSourcePrimaryId,
    input.sourceSettlementLedgerId ?? '',
    input.sourceIntercompanyLedgerId,
  ].filter(Boolean);
  const targetIds = [input.targetPrimaryLedgerId, input.targetIntercompanyLedgerId];

  // Run sequentially: both calls switch `app.company_id` on the same transaction connection.
  const sourceLedgers = await fetchCompanyLedgersMap(tx, input.sourceCompanyId, sourceIds);
  const targetLedgers = await fetchCompanyLedgersMap(tx, input.targetCompanyId, targetIds);

  const fieldErrors: Record<string, string> = {};
  if (input.sourcePrimaryLedgerId && !sourceLedgers.has(input.sourcePrimaryLedgerId)) {
    fieldErrors.sourcePrimaryLedgerId = `Choose a ledger from ${sourceCompanyName}.`;
  }
  if (input.sourceSettlementLedgerId && !sourceLedgers.has(input.sourceSettlementLedgerId)) {
    fieldErrors.sourceSettlementLedgerId = `Choose a ledger from ${sourceCompanyName}.`;
  }
  if (!sourceLedgers.has(input.sourceIntercompanyLedgerId)) {
    fieldErrors.sourceIntercompanyLedgerId = `Choose a ledger from ${sourceCompanyName}.`;
  }
  if (!targetLedgers.has(input.targetPrimaryLedgerId)) {
    fieldErrors.targetPrimaryLedgerId = `Choose a ledger from ${targetCompanyName}.`;
  }
  if (!targetLedgers.has(input.targetIntercompanyLedgerId)) {
    fieldErrors.targetIntercompanyLedgerId = `Choose a ledger from ${targetCompanyName}.`;
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new IntercompanyError(400, {
      code: 'VALIDATION_FAILED',
      message: Object.values(fieldErrors)[0]!,
      fieldErrors,
    });
  }

  const sourcePrimaryLedger = sourceLedgers.get(resolvedSourcePrimaryId)!;
  const sourceSettlementLedger = input.sourceSettlementLedgerId
    ? sourceLedgers.get(input.sourceSettlementLedgerId)!
    : null;
  const sourceIntercompanyLedger = sourceLedgers.get(input.sourceIntercompanyLedgerId)!;
  const targetPrimaryLedger = targetLedgers.get(input.targetPrimaryLedgerId)!;
  const targetIntercompanyLedger = targetLedgers.get(input.targetIntercompanyLedgerId)!;

  const natureErrors = validateIntercompanyLedgerNatures({
    txnType: input.txnType,
    totalAmountPaise: input.totalAmountPaise,
    allocatedAmountPaise: input.allocatedAmountPaise,
    sourcePrimaryLedger,
    sourceSettlementLedger,
    sourceIntercompanyLedger,
    targetPrimaryLedger,
    targetIntercompanyLedger,
  });

  if (Object.keys(natureErrors).length > 0) {
    throw new IntercompanyError(400, {
      code: 'VALIDATION_FAILED',
      message: Object.values(natureErrors)[0]!,
      fieldErrors: natureErrors,
    });
  }

  return {
    resolvedSourcePrimaryId,
    sourceLedgers,
    targetLedgers,
  };
}

export function registerIntercompanyRoutes(
  app: FastifyInstance,
  options: IntercompanyRouteOptions,
) {
  const { db, requireSession } = options;

  const fail = (reply: FastifyReply, error: unknown, attemptedNumber = '') => {
    if (error instanceof IntercompanyError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    const pgError = error as { cause?: { code?: string; constraint?: string } };
    if (pgError.cause?.code === '23505') {
      if (pgError.cause.constraint === 'intercompany_transactions_doc_number_key') {
        return reply.code(409).send({
          code: 'CONFLICT',
          message: 'Inter-company document number collision. Please try again.',
        } satisfies ApiErrorBody);
      }
      if (attemptedNumber) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attemptedNumber} is already used. Change the next number in Voucher numbering, then try again.`,
        } satisfies ApiErrorBody);
      }
    }
    throw error;
  };

  app.get('/inter-company', { preHandler: [requireSession] }, async (request, reply) => {
    const parsed = listQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the filter parameters.',
      } satisfies ApiErrorBody);
    }

    const { companies, byId } = await loadCompanyAccessMap(db, request.auth!.user);
    const viewable = companies.filter((company) => {
      const role = company.role;
      return canViewIntercompany(role, role);
    });
    const viewableIds = viewable.map((c) => c.id);

    const filterCompanyId = parsed.data.companyId?.trim();
    if (filterCompanyId) {
      if (!uuidSchema.safeParse(filterCompanyId).success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose a valid company.',
        } satisfies ApiErrorBody);
      }
      if (!viewableIds.includes(filterCompanyId)) {
        return reply.code(403).send(NO_DUAL_VIEW_ACCESS);
      }
    }

    if (viewableIds.length < 2) return [];

    const conditions = [
      inArray(intercompanyTransactions.sourceCompanyId, viewableIds),
      inArray(intercompanyTransactions.targetCompanyId, viewableIds),
    ];
    if (filterCompanyId) {
      conditions.push(
        or(
          eq(intercompanyTransactions.sourceCompanyId, filterCompanyId),
          eq(intercompanyTransactions.targetCompanyId, filterCompanyId),
        )!,
      );
    }
    if (parsed.data.status) {
      conditions.push(
        eq(intercompanyTransactions.status, parsed.data.status as IntercompanyStatus),
      );
    }

    return db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(intercompanyTransactions)
        .where(and(...conditions))
        .orderBy(
          desc(intercompanyTransactions.txnDate),
          desc(intercompanyTransactions.createdAt),
          desc(intercompanyTransactions.documentNumber),
        );
      return hydrateSummariesInTx(tx, rows, byId);
    });
  });

  app.get('/inter-company/:id', { preHandler: [requireSession] }, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const { byId } = await loadCompanyAccessMap(db, request.auth!.user);

    try {
      const detail = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(intercompanyTransactions)
          .where(eq(intercompanyTransactions.id, params.data.id));
        if (!row) return null;

        const src = byId.get(row.sourceCompanyId);
        const tgt = byId.get(row.targetCompanyId);
        if (!src || !tgt || !canViewIntercompany(src.role, tgt.role)) {
          throw new IntercompanyError(403, NO_DUAL_VIEW_ACCESS);
        }
        return loadDetailInTx(tx, row, byId);
      });
      return detail ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post('/inter-company', { preHandler: [requireSession] }, async (request, reply) => {
    const actor = request.auth!.user;
    const { byId } = await loadCompanyAccessMap(db, actor);

    try {
      const input = parseAndValidateBody(request.body);
      const src = byId.get(input.sourceCompanyId);
      const tgt = byId.get(input.targetCompanyId);
      if (!src || !tgt || (!actor.isOwner && !canCreateIntercompany(src.role, tgt.role))) {
        throw new IntercompanyError(403, {
          code: 'FORBIDDEN',
          message:
            'You need accounting create permission in both companies (or be the group owner) to create an inter-company transaction.',
        });
      }
      if (src.status !== 'active' || tgt.status !== 'active') {
        throw new IntercompanyError(409, {
          code: 'CONFLICT',
          message: 'Both companies must be active to record an inter-company transaction.',
        });
      }

      const created = await db.transaction(async (tx) => {
        const { resolvedSourcePrimaryId } = await resolveAndValidateLedgersInTx(
          tx,
          input,
          src.legalName,
          tgt.legalName,
        );

        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('intercompany-seq'))`);
        const existingNumbers = await tx
          .select({ documentNumber: intercompanyTransactions.documentNumber })
          .from(intercompanyTransactions);
        const documentNumber = nextIntercompanyNumber(
          existingNumbers.map((row) => row.documentNumber),
        );

        const id = uuidv7();
        const [inserted] = await tx
          .insert(intercompanyTransactions)
          .values({
            id,
            documentNumber,
            txnDate: input.txnDate,
            txnType: input.txnType,
            status: 'draft',
            sourceCompanyId: input.sourceCompanyId,
            targetCompanyId: input.targetCompanyId,
            totalAmountPaise: input.totalAmountPaise,
            allocatedAmountPaise: input.allocatedAmountPaise,
            sourcePrimaryLedgerId: resolvedSourcePrimaryId,
            sourceSettlementLedgerId: input.sourceSettlementLedgerId,
            sourceIntercompanyLedgerId: input.sourceIntercompanyLedgerId,
            targetPrimaryLedgerId: input.targetPrimaryLedgerId,
            targetIntercompanyLedgerId: input.targetIntercompanyLedgerId,
            narration: input.narration,
            createdBy: actor.id,
          })
          .returning();

        const auditSummary = `Created ${intercompanyTypeLabel(input.txnType).toLowerCase()} ${documentNumber} (${src.code} → ${tgt.code}) for ${formatPaise(input.allocatedAmountPaise)}`;
        await setCompanyScope(tx, input.sourceCompanyId);
        await recordAudit(tx, {
          companyId: input.sourceCompanyId,
          entityType: 'intercompany',
          entityId: id,
          action: 'create',
          actor,
          summary: auditSummary,
        });
        await setCompanyScope(tx, input.targetCompanyId);
        await recordAudit(tx, {
          companyId: input.targetCompanyId,
          entityType: 'intercompany',
          entityId: id,
          action: 'create',
          actor,
          summary: auditSummary,
        });

        return loadDetailInTx(tx, inserted!, byId);
      });

      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put('/inter-company/:id', { preHandler: [requireSession] }, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const actor = request.auth!.user;
    const { byId } = await loadCompanyAccessMap(db, actor);

    try {
      const input = parseAndValidateBody(request.body);
      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(intercompanyTransactions)
          .where(eq(intercompanyTransactions.id, params.data.id))
          .for('update');
        if (!existing) return null;

        const oldSrc = byId.get(existing.sourceCompanyId);
        const oldTgt = byId.get(existing.targetCompanyId);
        const newSrc = byId.get(input.sourceCompanyId);
        const newTgt = byId.get(input.targetCompanyId);

        if (
          !oldSrc ||
          !oldTgt ||
          !newSrc ||
          !newTgt ||
          (!actor.isOwner &&
            (!canEditIntercompany(oldSrc.role, oldTgt.role) ||
              !canEditIntercompany(newSrc.role, newTgt.role)))
        ) {
          throw new IntercompanyError(403, {
            code: 'FORBIDDEN',
            message:
              'You need accounting edit permission in both companies (or be the group owner) to edit this inter-company transaction.',
          });
        }
        if (existing.status !== 'draft') {
          throw new IntercompanyError(409, {
            code: 'CONFLICT',
            message: 'Only draft inter-company transactions can be edited.',
          });
        }
        if (newSrc.status !== 'active' || newTgt.status !== 'active') {
          throw new IntercompanyError(409, {
            code: 'CONFLICT',
            message: 'Both companies must be active to edit an inter-company transaction.',
          });
        }

        const { resolvedSourcePrimaryId } = await resolveAndValidateLedgersInTx(
          tx,
          input,
          newSrc.legalName,
          newTgt.legalName,
        );

        const [saved] = await tx
          .update(intercompanyTransactions)
          .set({
            txnDate: input.txnDate,
            txnType: input.txnType,
            sourceCompanyId: input.sourceCompanyId,
            targetCompanyId: input.targetCompanyId,
            totalAmountPaise: input.totalAmountPaise,
            allocatedAmountPaise: input.allocatedAmountPaise,
            sourcePrimaryLedgerId: resolvedSourcePrimaryId,
            sourceSettlementLedgerId: input.sourceSettlementLedgerId,
            sourceIntercompanyLedgerId: input.sourceIntercompanyLedgerId,
            targetPrimaryLedgerId: input.targetPrimaryLedgerId,
            targetIntercompanyLedgerId: input.targetIntercompanyLedgerId,
            narration: input.narration,
            updatedAt: new Date(),
          })
          .where(eq(intercompanyTransactions.id, existing.id))
          .returning();

        const summary = `Updated draft ${existing.documentNumber} (${newSrc.code} → ${newTgt.code}, allocated ${formatPaise(input.allocatedAmountPaise)})`;
        await setCompanyScope(tx, input.sourceCompanyId);
        await recordAudit(tx, {
          companyId: input.sourceCompanyId,
          entityType: 'intercompany',
          entityId: existing.id,
          action: 'edit',
          actor,
          summary,
        });
        await setCompanyScope(tx, input.targetCompanyId);
        await recordAudit(tx, {
          companyId: input.targetCompanyId,
          entityType: 'intercompany',
          entityId: existing.id,
          action: 'edit',
          actor,
          summary,
        });

        return loadDetailInTx(tx, saved!, byId);
      });

      return updated ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(
    '/inter-company/:id/submit',
    { preHandler: [requireSession] },
    async (request, reply) => {
      const params = idParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const actor = request.auth!.user;
      const { byId } = await loadCompanyAccessMap(db, actor);

      try {
        const submitted = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(intercompanyTransactions)
            .where(eq(intercompanyTransactions.id, params.data.id))
            .for('update');
          if (!existing) return null;

          const src = byId.get(existing.sourceCompanyId);
          const tgt = byId.get(existing.targetCompanyId);
          if (!src || !tgt || (!actor.isOwner && !canSubmitIntercompany(src.role, tgt.role))) {
            throw new IntercompanyError(403, {
              code: 'FORBIDDEN',
              message:
                'You need accounting create or edit permission in both companies to submit inter-company transactions.',
            });
          }
          if (existing.status !== 'draft') {
            throw new IntercompanyError(409, {
              code: 'CONFLICT',
              message: 'Only draft inter-company transactions can be submitted for approval.',
            });
          }
          if (src.status !== 'active' || tgt.status !== 'active') {
            throw new IntercompanyError(409, {
              code: 'CONFLICT',
              message: 'Both companies must be active to submit an inter-company transaction.',
            });
          }

          const { sourceLedgers, targetLedgers } = await resolveAndValidateLedgersInTx(
            tx,
            {
              txnDate: existing.txnDate,
              txnType: existing.txnType,
              sourceCompanyId: existing.sourceCompanyId,
              targetCompanyId: existing.targetCompanyId,
              totalAmountPaise: existing.totalAmountPaise,
              allocatedAmountPaise: existing.allocatedAmountPaise,
              sourcePrimaryLedgerId: existing.sourcePrimaryLedgerId,
              sourceSettlementLedgerId: existing.sourceSettlementLedgerId,
              sourceIntercompanyLedgerId: existing.sourceIntercompanyLedgerId,
              targetPrimaryLedgerId: existing.targetPrimaryLedgerId,
              targetIntercompanyLedgerId: existing.targetIntercompanyLedgerId,
              narration: existing.narration,
            },
            src.legalName,
            tgt.legalName,
          );

          const postingPair = buildIntercompanyPostingPair({
            documentNumber: existing.documentNumber,
            txnDate: existing.txnDate,
            txnType: existing.txnType,
            totalAmountPaise: existing.totalAmountPaise,
            allocatedAmountPaise: existing.allocatedAmountPaise,
            sourceCompanyCode: src.code,
            sourceCompanyName: src.legalName,
            targetCompanyCode: tgt.code,
            targetCompanyName: tgt.legalName,
            sourcePrimaryLedgerId: existing.sourcePrimaryLedgerId,
            sourceSettlementLedgerId: existing.sourceSettlementLedgerId,
            sourceIntercompanyLedgerId: existing.sourceIntercompanyLedgerId,
            targetPrimaryLedgerId: existing.targetPrimaryLedgerId,
            targetIntercompanyLedgerId: existing.targetIntercompanyLedgerId,
            narration: existing.narration,
          });

          for (const line of postingPair.sourceLines) {
            const meta = sourceLedgers.get(line.ledgerId);
            if (meta && meta.requiredDimensions.length > 0) {
              throw new IntercompanyError(422, {
                code: 'DIMENSION_REQUIRED',
                message: `${src.legalName}: ${meta.name} requires cost dimensions and cannot be posted automatically from inter-company transactions.`,
              });
            }
          }
          for (const line of postingPair.targetLines) {
            const meta = targetLedgers.get(line.ledgerId);
            if (meta && meta.requiredDimensions.length > 0) {
              throw new IntercompanyError(422, {
                code: 'DIMENSION_REQUIRED',
                message: `${tgt.legalName}: ${meta.name} requires cost dimensions and cannot be posted automatically from inter-company transactions.`,
              });
            }
          }

          await setCompanyScope(tx, existing.sourceCompanyId);
          await checkCompanyDateOpenInTx(tx, existing.txnDate, src.legalName);

          await setCompanyScope(tx, existing.targetCompanyId);
          await checkCompanyDateOpenInTx(tx, existing.txnDate, tgt.legalName);

          const now = new Date();
          const [saved] = await tx
            .update(intercompanyTransactions)
            .set({
              status: 'submitted',
              submittedBy: actor.id,
              submittedAt: now,
              updatedAt: now,
            })
            .where(eq(intercompanyTransactions.id, existing.id))
            .returning();

          await setCompanyScope(tx, existing.sourceCompanyId);
          await recordAudit(tx, {
            companyId: existing.sourceCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'submit',
            actor,
            summary: `Submitted ${existing.documentNumber} for dual-company approval`,
          });
          await setCompanyScope(tx, existing.targetCompanyId);
          await recordAudit(tx, {
            companyId: existing.targetCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'submit',
            actor,
            summary: `Submitted ${existing.documentNumber} for dual-company approval`,
          });

          return loadDetailInTx(tx, saved!, byId);
        });

        return submitted ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    '/inter-company/:id/approve',
    { preHandler: [requireSession] },
    async (request, reply) => {
      const params = idParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const actor = request.auth!.user;
      const { byId } = await loadCompanyAccessMap(db, actor);
      const attempt = { number: '' };

      try {
        const posted = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(intercompanyTransactions)
            .where(eq(intercompanyTransactions.id, params.data.id))
            .for('update');
          if (!existing) return null;

          const src = byId.get(existing.sourceCompanyId);
          const tgt = byId.get(existing.targetCompanyId);
          const blocker = intercompanyApprovalBlocker({
            status: existing.status,
            sourceRole: src?.role,
            targetRole: tgt?.role,
            submittedById: existing.submittedBy,
            actorId: actor.id,
            isOwner: actor.isOwner,
          });
          if (blocker) {
            throw new IntercompanyError(blocker.code === 'FORBIDDEN' ? 403 : 409, blocker);
          }

          if (src!.status !== 'active' || tgt!.status !== 'active') {
            throw new IntercompanyError(409, {
              code: 'CONFLICT',
              message: 'Both companies must be active to approve and post this transaction.',
            });
          }

          await resolveAndValidateLedgersInTx(
            tx,
            {
              txnDate: existing.txnDate,
              txnType: existing.txnType,
              sourceCompanyId: existing.sourceCompanyId,
              targetCompanyId: existing.targetCompanyId,
              totalAmountPaise: existing.totalAmountPaise,
              allocatedAmountPaise: existing.allocatedAmountPaise,
              sourcePrimaryLedgerId: existing.sourcePrimaryLedgerId,
              sourceSettlementLedgerId: existing.sourceSettlementLedgerId,
              sourceIntercompanyLedgerId: existing.sourceIntercompanyLedgerId,
              targetPrimaryLedgerId: existing.targetPrimaryLedgerId,
              targetIntercompanyLedgerId: existing.targetIntercompanyLedgerId,
              narration: existing.narration,
            },
            src!.legalName,
            tgt!.legalName,
          );

          const postingPair = buildIntercompanyPostingPair({
            documentNumber: existing.documentNumber,
            txnDate: existing.txnDate,
            txnType: existing.txnType,
            totalAmountPaise: existing.totalAmountPaise,
            allocatedAmountPaise: existing.allocatedAmountPaise,
            sourceCompanyCode: src!.code,
            sourceCompanyName: src!.legalName,
            targetCompanyCode: tgt!.code,
            targetCompanyName: tgt!.legalName,
            sourcePrimaryLedgerId: existing.sourcePrimaryLedgerId,
            sourceSettlementLedgerId: existing.sourceSettlementLedgerId,
            sourceIntercompanyLedgerId: existing.sourceIntercompanyLedgerId,
            targetPrimaryLedgerId: existing.targetPrimaryLedgerId,
            targetIntercompanyLedgerId: existing.targetIntercompanyLedgerId,
            narration: existing.narration,
          });

          // 1. Create and post Company A voucher under Company A's RLS scope.
          await setCompanyScope(tx, existing.sourceCompanyId);
          const sourceVoucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: sourceVoucherId,
            companyId: existing.sourceCompanyId,
            type: postingPair.sourceVoucherType,
            status: 'draft',
            voucherDate: existing.txnDate,
            narration: postingPair.sourceNarration,
            createdBy: actor.id,
          });
          await insertLines(tx, existing.sourceCompanyId, sourceVoucherId, postingPair.sourceLines);
          const [draftA] = await tx.select().from(vouchers).where(eq(vouchers.id, sourceVoucherId));
          const sourceVoucherNo = await postDraft(tx, draftA!, actor, attempt);
          await recordAudit(tx, {
            companyId: existing.sourceCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'approve',
            actor,
            summary: `Approved and posted ${existing.documentNumber} (voucher ${sourceVoucherNo})`,
          });

          // 2. Create and post Company B voucher under Company B's RLS scope.
          await setCompanyScope(tx, existing.targetCompanyId);
          const targetVoucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: targetVoucherId,
            companyId: existing.targetCompanyId,
            type: postingPair.targetVoucherType,
            status: 'draft',
            voucherDate: existing.txnDate,
            narration: postingPair.targetNarration,
            createdBy: actor.id,
          });
          await insertLines(tx, existing.targetCompanyId, targetVoucherId, postingPair.targetLines);
          const [draftB] = await tx.select().from(vouchers).where(eq(vouchers.id, targetVoucherId));
          const targetVoucherNo = await postDraft(tx, draftB!, actor, attempt);
          await recordAudit(tx, {
            companyId: existing.targetCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'approve',
            actor,
            summary: `Approved and posted ${existing.documentNumber} (voucher ${targetVoucherNo})`,
          });

          // 3. Mark inter-company transaction posted with both linked voucher IDs.
          const now = new Date();
          const [saved] = await tx
            .update(intercompanyTransactions)
            .set({
              status: 'posted',
              sourceVoucherId,
              targetVoucherId,
              approvedBy: actor.id,
              approvedAt: now,
              postedAt: now,
              updatedAt: now,
            })
            .where(eq(intercompanyTransactions.id, existing.id))
            .returning();

          return loadDetailInTx(tx, saved!, byId);
        });

        return posted ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        return fail(reply, error, attempt.number);
      }
    },
  );

  app.post(
    '/inter-company/:id/reject',
    { preHandler: [requireSession] },
    async (request, reply) => {
      const params = idParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const parsed = rejectBody.safeParse(request.body);
      const reason = parsed.success ? parsed.data.reason.trim() : '';
      const reasonError = validateRejectionReason(reason);
      if (reasonError) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: reasonError,
          fieldErrors: { reason: reasonError },
        } satisfies ApiErrorBody);
      }

      const actor = request.auth!.user;
      const { byId } = await loadCompanyAccessMap(db, actor);

      try {
        const rejected = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(intercompanyTransactions)
            .where(eq(intercompanyTransactions.id, params.data.id))
            .for('update');
          if (!existing) return null;

          const src = byId.get(existing.sourceCompanyId);
          const tgt = byId.get(existing.targetCompanyId);
          const blocker = intercompanyApprovalBlocker({
            status: existing.status,
            sourceRole: src?.role,
            targetRole: tgt?.role,
            submittedById: existing.submittedBy,
            actorId: actor.id,
            isOwner: actor.isOwner,
          });
          if (blocker) {
            throw new IntercompanyError(blocker.code === 'FORBIDDEN' ? 403 : 409, blocker);
          }

          const [saved] = await tx
            .update(intercompanyTransactions)
            .set({
              status: 'rejected',
              rejectionReason: reason,
              updatedAt: new Date(),
            })
            .where(eq(intercompanyTransactions.id, existing.id))
            .returning();

          await setCompanyScope(tx, existing.sourceCompanyId);
          await recordAudit(tx, {
            companyId: existing.sourceCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'reject',
            actor,
            summary: `Rejected ${existing.documentNumber}: ${reason}`,
          });
          await setCompanyScope(tx, existing.targetCompanyId);
          await recordAudit(tx, {
            companyId: existing.targetCompanyId,
            entityType: 'intercompany',
            entityId: existing.id,
            action: 'reject',
            actor,
            summary: `Rejected ${existing.documentNumber}: ${reason}`,
          });

          return loadDetailInTx(tx, saved!, byId);
        });

        return rejected ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );
}
