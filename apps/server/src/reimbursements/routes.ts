import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  advanceSettlements,
  expenseClaimLines,
  expenseClaims,
  ledgers,
  parties,
  projects,
  reimbursementPaymentClaims,
  reimbursementPayments,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  CLAIM_STATUS_LABELS,
  claimSettlementPayablePaise,
  diffRecords,
  EMPLOYEE_REIMBURSEMENT_AUDIT_FIELDS,
  employeeReimbursementAuditView,
  evaluateClaimPolicy,
  expenseClaimPostingLines,
  expenseClaimVoucherNarration,
  formatPaise,
  inactivePartyMessage,
  isClaimInProjectScope,
  isClaimReimbursementPayable,
  isProjectScoped,
  isReimbursementInProjectScope,
  nextReimbursementNumber,
  normalizeEmployeeReimbursementInput,
  paymentModeLabel,
  reimbursementEmployeeLabel,
  reimbursementPaymentPostingLines,
  reimbursementVoucherNarration,
  validateEmployeeReimbursement,
  type EmployeeReimbursement,
  type EmployeeReimbursementInput,
  type EmployeeReimbursementSummary,
  type PayableClaim,
  type PaymentMode,
  type PermissionAction,
  type ReimbursementClaimLink,
  type ReimbursementPaymentPostingClaim,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listExpensePoliciesInTx } from '../expenses/policy-routes';
import { loadExpenseClaim } from '../claims/routes';
import { listAudit, recordAudit } from '../audit/audit';
import { assignedProjectSet } from '../projects/routes';
import {
  insertLines,
  postDraft,
  PostingError,
  validateLinesAndDimensionsForPosting,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';

import {
  assertLinkedVoucherDeletableInTx,
  assertLinkedVoucherEditableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
export interface ReimbursementRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const reimbursementParams = z.object({ reimbursementId: z.uuid() });
const listQuery = z.object({
  employeeId: z.uuid().optional(),
});

const reimbursementBody = z.object({
  employeeId: z.string().max(100).default(''),
  paymentDate: z.string().max(30).default(''),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  paidFromLedgerId: z.string().max(100).default(''),
  payableLedgerId: z.string().max(100).nullable().optional(),
  defaultExpenseLedgerId: z.string().max(100).nullable().optional(),
  narration: z.string().max(1000).default(''),
  claimIds: z.array(z.string().max(100)).max(200).default([]),
});

const NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Employee reimbursement not found.',
};

class ReimbursementError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new ReimbursementError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.employeeId ??
      errors.claimIds ??
      errors.paymentDate ??
      errors.paidFromLedgerId ??
      errors.payableLedgerId ??
      errors.defaultExpenseLedgerId ??
      errors.mode ??
      errors.reference ??
      errors.narration ??
      'Check the highlighted fields.',
    fieldErrors: errors,
  });

function parseReimbursementInput(body: unknown): EmployeeReimbursementInput {
  const parsed = reimbursementBody.safeParse(body);
  if (!parsed.success) {
    return {
      employeeId: '',
      paymentDate: '',
      mode: '' as EmployeeReimbursementInput['mode'],
      reference: '',
      paidFromLedgerId: '',
      payableLedgerId: null,
      defaultExpenseLedgerId: null,
      narration: '',
      claimIds: [],
    };
  }
  return normalizeEmployeeReimbursementInput({
    ...parsed.data,
    mode: parsed.data.mode as EmployeeReimbursementInput['mode'],
  });
}

const paidFromLedgerAlias = alias(ledgers, 'reimb_paid_from_ledger');
const claimPaidLedgerAlias = alias(ledgers, 'reimb_claim_paid_ledger');

const reimbursementColumns = {
  reimbursement: reimbursementPayments,
  employeeCode: parties.code,
  employeeName: parties.name,
  paidFromLedgerName: paidFromLedgerAlias.name,
  voucherNumber: vouchers.number,
};

type SelectedReimbursementRow = {
  reimbursement: typeof reimbursementPayments.$inferSelect;
  employeeCode: string;
  employeeName: string;
  paidFromLedgerName: string;
  voucherNumber: string | null;
};

async function loadClaimLinksByReimbursementIds(
  tx: Transaction,
  reimbursementIds: readonly string[],
): Promise<Map<string, (ReimbursementClaimLink & { projectId: string | null })[]>> {
  const result = new Map<string, (ReimbursementClaimLink & { projectId: string | null })[]>();
  if (reimbursementIds.length === 0) return result;

  const rows = await tx
    .select({
      link: reimbursementPaymentClaims,
      claimNumber: expenseClaims.claimNumber,
      fromDate: expenseClaims.fromDate,
      toDate: expenseClaims.toDate,
      purpose: expenseClaims.purpose,
      claimTotalPaise: expenseClaims.totalPaise,
      projectId: expenseClaims.projectId,
      advanceAppliedPaise: advanceSettlements.appliedPaise,
    })
    .from(reimbursementPaymentClaims)
    .innerJoin(expenseClaims, eq(expenseClaims.id, reimbursementPaymentClaims.claimId))
    .leftJoin(advanceSettlements, eq(advanceSettlements.claimId, expenseClaims.id))
    .where(inArray(reimbursementPaymentClaims.reimbursementId, [...reimbursementIds]))
    .orderBy(asc(expenseClaims.fromDate), asc(expenseClaims.claimNumber));

  for (const row of rows) {
    const mapped = {
      id: row.link.id,
      claimId: row.link.claimId,
      claimNumber: row.claimNumber,
      fromDate: row.fromDate,
      toDate: row.toDate,
      purpose: row.purpose,
      claimTotalPaise: row.claimTotalPaise,
      advanceAppliedPaise: row.advanceAppliedPaise ?? 0,
      amountPaise: row.link.amountPaise,
      projectId: row.projectId,
    };
    const list = result.get(row.link.reimbursementId);
    if (list) list.push(mapped);
    else result.set(row.link.reimbursementId, [mapped]);
  }
  return result;
}

function toSummary(
  row: SelectedReimbursementRow,
  links: readonly ReimbursementClaimLink[],
): EmployeeReimbursementSummary {
  const { reimbursement } = row;
  return {
    id: reimbursement.id,
    reimbursementNumber: reimbursement.reimbursementNumber,
    employeeId: reimbursement.employeeId,
    employeeCode: row.employeeCode,
    employeeName: row.employeeName,
    paymentDate: reimbursement.paymentDate,
    mode: reimbursement.mode,
    reference: reimbursement.reference,
    paidFromLedgerId: reimbursement.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName,
    amountPaise: reimbursement.amountPaise,
    claimCount: links.length,
    claimNumbers: links.map((item) => item.claimNumber),
    voucher: { id: reimbursement.voucherId, number: row.voucherNumber },
    createdAt: reimbursement.createdAt.toISOString(),
  };
}

export async function loadEmployeeReimbursement(
  tx: Transaction,
  reimbursementId: string,
): Promise<EmployeeReimbursement | null> {
  const [row] = await tx
    .select(reimbursementColumns)
    .from(reimbursementPayments)
    .innerJoin(parties, eq(parties.id, reimbursementPayments.employeeId))
    .innerJoin(
      paidFromLedgerAlias,
      eq(paidFromLedgerAlias.id, reimbursementPayments.paidFromLedgerId),
    )
    .innerJoin(vouchers, eq(vouchers.id, reimbursementPayments.voucherId))
    .where(eq(reimbursementPayments.id, reimbursementId));
  if (!row) return null;

  const linksMap = await loadClaimLinksByReimbursementIds(tx, [reimbursementId]);
  const rawLinks = linksMap.get(reimbursementId) ?? [];
  const claims: ReimbursementClaimLink[] = rawLinks.map((link) => ({
    id: link.id,
    claimId: link.claimId,
    claimNumber: link.claimNumber,
    fromDate: link.fromDate,
    toDate: link.toDate,
    purpose: link.purpose,
    claimTotalPaise: link.claimTotalPaise,
    advanceAppliedPaise: link.advanceAppliedPaise,
    amountPaise: link.amountPaise,
  }));

  return {
    ...toSummary(row, claims),
    companyId: row.reimbursement.companyId,
    narration: row.reimbursement.narration,
    claims,
  };
}

export async function listEmployeeReimbursementsInTx(
  tx: Transaction,
  filter?: { employeeId?: string; assignedProjectIds?: ReadonlySet<string> | null },
): Promise<EmployeeReimbursementSummary[]> {
  const conditions: SQL[] = [];
  if (filter?.employeeId) {
    conditions.push(eq(reimbursementPayments.employeeId, filter.employeeId));
  }

  const rows = await tx
    .select(reimbursementColumns)
    .from(reimbursementPayments)
    .innerJoin(parties, eq(parties.id, reimbursementPayments.employeeId))
    .innerJoin(
      paidFromLedgerAlias,
      eq(paidFromLedgerAlias.id, reimbursementPayments.paidFromLedgerId),
    )
    .innerJoin(vouchers, eq(vouchers.id, reimbursementPayments.voucherId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(reimbursementPayments.paymentDate),
      desc(reimbursementPayments.reimbursementNumber),
    );

  if (rows.length === 0) return [];
  const linksMap = await loadClaimLinksByReimbursementIds(
    tx,
    rows.map((r) => r.reimbursement.id),
  );

  const assigned = filter?.assignedProjectIds ?? null;
  const summaries: EmployeeReimbursementSummary[] = [];
  for (const row of rows) {
    const rawLinks = linksMap.get(row.reimbursement.id) ?? [];
    if (assigned) {
      const inScope =
        rawLinks.length > 0 &&
        rawLinks.every((link) => link.projectId !== null && assigned.has(link.projectId));
      if (!inScope) continue;
    }
    const claims: ReimbursementClaimLink[] = rawLinks.map((link) => ({
      id: link.id,
      claimId: link.claimId,
      claimNumber: link.claimNumber,
      fromDate: link.fromDate,
      toDate: link.toDate,
      purpose: link.purpose,
      claimTotalPaise: link.claimTotalPaise,
      advanceAppliedPaise: link.advanceAppliedPaise,
      amountPaise: link.amountPaise,
    }));
    summaries.push(toSummary(row, claims));
  }
  return summaries;
}

export async function listEmployeeReimbursementsWithClaimsInTx(
  tx: Transaction,
): Promise<EmployeeReimbursement[]> {
  const rows = await tx
    .select(reimbursementColumns)
    .from(reimbursementPayments)
    .innerJoin(parties, eq(parties.id, reimbursementPayments.employeeId))
    .innerJoin(
      paidFromLedgerAlias,
      eq(paidFromLedgerAlias.id, reimbursementPayments.paidFromLedgerId),
    )
    .innerJoin(vouchers, eq(vouchers.id, reimbursementPayments.voucherId))
    .orderBy(
      desc(reimbursementPayments.paymentDate),
      desc(reimbursementPayments.reimbursementNumber),
    );

  if (rows.length === 0) return [];
  const linksMap = await loadClaimLinksByReimbursementIds(
    tx,
    rows.map((r) => r.reimbursement.id),
  );

  return rows.map((row) => {
    const rawLinks = linksMap.get(row.reimbursement.id) ?? [];
    const claims: ReimbursementClaimLink[] = rawLinks.map((link) => ({
      id: link.id,
      claimId: link.claimId,
      claimNumber: link.claimNumber,
      fromDate: link.fromDate,
      toDate: link.toDate,
      purpose: link.purpose,
      claimTotalPaise: link.claimTotalPaise,
      advanceAppliedPaise: link.advanceAppliedPaise,
      amountPaise: link.amountPaise,
    }));
    return {
      ...toSummary(row, claims),
      companyId: row.reimbursement.companyId,
      narration: row.reimbursement.narration,
      claims,
    };
  });
}

export async function listPayableClaimsInTx(
  tx: Transaction,
  filter?: { employeeId?: string; assignedProjectIds?: ReadonlySet<string> | null },
): Promise<PayableClaim[]> {
  const conditions: SQL[] = [inArray(expenseClaims.status, ['draft', 'posted'])];
  if (filter?.employeeId) {
    conditions.push(eq(expenseClaims.employeeId, filter.employeeId));
  }

  const rows = await tx
    .select({
      claim: expenseClaims,
      employeeCode: parties.code,
      employeeName: parties.name,
      paidFromLedgerName: claimPaidLedgerAlias.name,
      paidFromLedgerNature: claimPaidLedgerAlias.nature,
      projectCode: projects.code,
      projectName: projects.name,
      advanceAppliedPaise: advanceSettlements.appliedPaise,
    })
    .from(expenseClaims)
    .innerJoin(parties, eq(parties.id, expenseClaims.employeeId))
    .leftJoin(claimPaidLedgerAlias, eq(claimPaidLedgerAlias.id, expenseClaims.paidFromLedgerId))
    .leftJoin(projects, eq(projects.id, expenseClaims.projectId))
    .leftJoin(advanceSettlements, eq(advanceSettlements.claimId, expenseClaims.id))
    .where(and(...conditions))
    .orderBy(asc(expenseClaims.toDate), asc(expenseClaims.claimNumber));

  if (rows.length === 0) return [];

  const assigned = filter?.assignedProjectIds ?? null;
  const eligibleRows = rows.filter((row) => {
    if (assigned && !isClaimInProjectScope(row.claim, assigned)) return false;
    return isClaimReimbursementPayable({
      status: row.claim.status,
      totalPaise: row.claim.totalPaise,
      advanceAppliedPaise: row.advanceAppliedPaise ?? 0,
      paidFromLedgerNature: row.paidFromLedgerNature ?? null,
    });
  });

  if (eligibleRows.length === 0) return [];

  const lineRows = await tx
    .select({
      claimId: expenseClaimLines.claimId,
      ledgerId: expenseClaimLines.ledgerId,
    })
    .from(expenseClaimLines)
    .where(
      inArray(
        expenseClaimLines.claimId,
        eligibleRows.map((row) => row.claim.id),
      ),
    );

  const missingLedgerByClaimId = new Map<string, boolean>();
  for (const line of lineRows) {
    if (!line.ledgerId) {
      missingLedgerByClaimId.set(line.claimId, true);
    }
  }

  return eligibleRows.map((row): PayableClaim => {
    const advanceAppliedPaise = row.advanceAppliedPaise ?? 0;
    const payablePaise = claimSettlementPayablePaise({
      totalPaise: row.claim.totalPaise,
      advanceAppliedPaise,
    });
    return {
      claimId: row.claim.id,
      claimNumber: row.claim.claimNumber,
      employeeId: row.claim.employeeId,
      employeeCode: row.employeeCode,
      employeeName: row.employeeName,
      fromDate: row.claim.fromDate,
      toDate: row.claim.toDate,
      purpose: row.claim.purpose,
      origin: row.claim.origin,
      destination: row.claim.destination,
      status: row.claim.status as 'draft' | 'posted',
      totalPaise: row.claim.totalPaise,
      advanceAppliedPaise,
      payablePaise,
      paidFromLedgerId: row.claim.paidFromLedgerId,
      paidFromLedgerName: row.paidFromLedgerName ?? null,
      anyLineMissingLedger: missingLedgerByClaimId.get(row.claim.id) ?? false,
      projectId: row.claim.projectId,
      projectName: row.projectName ?? null,
    };
  });
}

export async function allocateNextReimbursementNumberInTx(
  tx: Transaction,
  companyId: string,
): Promise<string> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`reimbursement-payment-seq:${companyId}`}))`,
  );
  const existing = await tx
    .select({ reimbursementNumber: reimbursementPayments.reimbursementNumber })
    .from(reimbursementPayments);
  return nextReimbursementNumber(existing.map((row) => row.reimbursementNumber));
}

export async function insertReimbursementPaymentRecordInTx(
  tx: Transaction,
  params: {
    companyId: string;
    reimbursementNumber?: string;
    employeeId: string;
    paymentDate: string;
    mode: PaymentMode;
    reference: string;
    paidFromLedgerId: string;
    narration: string;
    voucherId: string;
    voucherNumber: string;
    actor: AuthUser;
    claims: readonly { claimId: string; amountPaise: number }[];
  },
): Promise<EmployeeReimbursement> {
  const reimbursementNumber =
    params.reimbursementNumber ?? (await allocateNextReimbursementNumberInTx(tx, params.companyId));
  const amountPaise = params.claims.reduce((sum, item) => sum + item.amountPaise, 0);
  const id = uuidv7();

  await tx.insert(reimbursementPayments).values({
    id,
    companyId: params.companyId,
    reimbursementNumber,
    employeeId: params.employeeId,
    paymentDate: params.paymentDate,
    mode: params.mode,
    reference: params.reference,
    paidFromLedgerId: params.paidFromLedgerId,
    amountPaise,
    narration: params.narration,
    voucherId: params.voucherId,
    createdBy: params.actor.id,
  });

  await tx.insert(reimbursementPaymentClaims).values(
    params.claims.map((item) => ({
      id: uuidv7(),
      companyId: params.companyId,
      reimbursementId: id,
      claimId: item.claimId,
      amountPaise: item.amountPaise,
    })),
  );

  const loaded = (await loadEmployeeReimbursement(tx, id))!;
  const how = `${paymentModeLabel(params.mode)}${params.reference ? ` ${params.reference}` : ''}`;
  await recordAudit(tx, {
    companyId: params.companyId,
    entityType: 'reimbursement_payment',
    entityId: id,
    action: 'create',
    actor: params.actor,
    changes: diffRecords(
      null,
      employeeReimbursementAuditView(loaded),
      EMPLOYEE_REIMBURSEMENT_AUDIT_FIELDS,
    ),
    summary: `Paid ${formatPaise(amountPaise)} reimbursement ${reimbursementNumber} to ${reimbursementEmployeeLabel(loaded)} by ${how} (voucher ${params.voucherNumber})`,
  });

  return loaded;
}

export async function deleteReimbursementInTx(
  tx: Transaction,
  companyId: string,
  reimbursementId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(reimbursementPayments)
    .where(eq(reimbursementPayments.id, reimbursementId))
    .for('update');
  if (!current) return null;
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  const allocs = await tx
    .select({ claimId: reimbursementPaymentClaims.claimId })
    .from(reimbursementPaymentClaims)
    .where(eq(reimbursementPaymentClaims.reimbursementId, current.id));
  if (allocs.length > 0) {
    await tx
      .update(expenseClaims)
      .set({ status: 'posted', settlementVoucherId: null, updatedAt: new Date() })
      .where(
        inArray(
          expenseClaims.id,
          allocs.map((a) => a.claimId),
        ),
      );
  }
  await tx.delete(reimbursementPayments).where(eq(reimbursementPayments.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'reimbursement_payment',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted reimbursement ${current.reimbursementNumber} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

const editReimbursementBody = z.object({
  paymentDate: z.string().max(30).optional(),
  mode: z.string().max(30).optional(),
  reference: z.string().max(200).optional(),
  paidFromLedgerId: z.string().max(100).optional(),
  narration: z.string().max(1000).optional(),
});

export function registerReimbursementRoutes(
  app: FastifyInstance,
  options: ReimbursementRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ReimbursementError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get('/c/:companyId/reimbursements', allowed('view'), async (request) => {
    const parsedQuery = listQuery.safeParse(request.query);
    const employeeId = parsedQuery.success ? parsedQuery.data.employeeId : undefined;
    return withCompany(db, request.company!.id, async (tx) => {
      const assigned = isProjectScoped(request.company!.role)
        ? await assignedProjectSet(tx, request.auth!.user.id)
        : null;
      return listEmployeeReimbursementsInTx(tx, { employeeId, assignedProjectIds: assigned });
    });
  });

  app.get('/c/:companyId/reimbursements/payable-claims', allowed('view'), async (request) => {
    const parsedQuery = listQuery.safeParse(request.query);
    const employeeId = parsedQuery.success ? parsedQuery.data.employeeId : undefined;
    return withCompany(db, request.company!.id, async (tx) => {
      const assigned = isProjectScoped(request.company!.role)
        ? await assignedProjectSet(tx, request.auth!.user.id)
        : null;
      return listPayableClaimsInTx(tx, { employeeId, assignedProjectIds: assigned });
    });
  });

  app.get(
    '/c/:companyId/reimbursements/:reimbursementId',
    allowed('view'),
    async (request, reply) => {
      const params = reimbursementParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const reimbursement = await withCompany(db, request.company!.id, async (tx) => {
        const loaded = await loadEmployeeReimbursement(tx, params.data.reimbursementId);
        if (!loaded) return null;
        if (isProjectScoped(request.company!.role)) {
          const assigned = await assignedProjectSet(tx, request.auth!.user.id);
          const claimRows = await tx
            .select({ id: expenseClaims.id, projectId: expenseClaims.projectId })
            .from(expenseClaims)
            .where(
              inArray(
                expenseClaims.id,
                loaded.claims.map((c) => c.claimId),
              ),
            );
          const inScopeClaimIds = new Set(
            claimRows.filter((c) => isClaimInProjectScope(c, assigned)).map((c) => c.id),
          );
          if (!isReimbursementInProjectScope(loaded, inScopeClaimIds)) return null;
        }
        return loaded;
      });
      return reimbursement ?? reply.code(404).send(NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/reimbursements/:reimbursementId/history',
    allowed('view'),
    async (request, reply) => {
      const params = reimbursementParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const entries = await withCompany(db, request.company!.id, async (tx) => {
        const loaded = await loadEmployeeReimbursement(tx, params.data.reimbursementId);
        if (!loaded) return null;
        if (isProjectScoped(request.company!.role)) {
          const assigned = await assignedProjectSet(tx, request.auth!.user.id);
          const claimRows = await tx
            .select({ id: expenseClaims.id, projectId: expenseClaims.projectId })
            .from(expenseClaims)
            .where(
              inArray(
                expenseClaims.id,
                loaded.claims.map((c) => c.claimId),
              ),
            );
          const inScopeClaimIds = new Set(
            claimRows.filter((c) => isClaimInProjectScope(c, assigned)).map((c) => c.id),
          );
          if (!isReimbursementInProjectScope(loaded, inScopeClaimIds)) return null;
        }
        return listAudit(tx, 'reimbursement_payment', params.data.reimbursementId);
      });
      return entries ?? reply.code(404).send(NOT_FOUND);
    },
  );

  /** Pays one or more draft/posted out-of-pocket TA/DA claims to an employee and settles them. */
  app.post('/c/:companyId/reimbursements', allowed('post'), async (request, reply) => {
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const input = parseReimbursementInput(request.body);
    const uuid = z.uuid();
    const attempt = { number: '' };

    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const assigned = isProjectScoped(request.company!.role)
          ? await assignedProjectSet(tx, actor.id)
          : null;

        const [employee] = uuid.safeParse(input.employeeId).success
          ? await tx.select().from(parties).where(eq(parties.id, input.employeeId))
          : [];

        const ledgerCandidateIds = [
          input.paidFromLedgerId,
          input.payableLedgerId,
          input.defaultExpenseLedgerId,
        ].filter((id): id is string => Boolean(id) && uuid.safeParse(id).success);

        const foundLedgers = ledgerCandidateIds.length
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, ledgerCandidateIds))
          : [];
        const ledgerById = new Map(foundLedgers.map((row) => [row.id, row]));

        const paidFromLedger = input.paidFromLedgerId
          ? ledgerById.get(input.paidFromLedgerId)
          : undefined;
        const payableLedger = input.payableLedgerId
          ? ledgerById.get(input.payableLedgerId)
          : undefined;
        const defaultExpenseLedger = input.defaultExpenseLedgerId
          ? ledgerById.get(input.defaultExpenseLedgerId)
          : undefined;

        const validClaimUuids = input.claimIds.filter((id) => uuid.safeParse(id).success);
        const sortedLockIds = [...validClaimUuids].sort();
        const lockedClaims = sortedLockIds.length
          ? await tx
              .select()
              .from(expenseClaims)
              .where(inArray(expenseClaims.id, sortedLockIds))
              .orderBy(asc(expenseClaims.id))
              .for('update')
          : [];

        const openClaimsForEmployee = employee
          ? await listPayableClaimsInTx(tx, {
              employeeId: employee.id,
              assignedProjectIds: assigned,
            })
          : [];

        const errors = validateEmployeeReimbursement(input, {
          openClaims: openClaimsForEmployee,
          paidFromNature: input.paidFromLedgerId ? (paidFromLedger?.nature ?? null) : undefined,
          payableNature: input.payableLedgerId ? (payableLedger?.nature ?? null) : undefined,
          defaultExpenseNature: input.defaultExpenseLedgerId
            ? (defaultExpenseLedger?.nature ?? null)
            : undefined,
        });

        if (input.employeeId && !employee) {
          errors.employeeId = 'Choose an employee from this company.';
        } else if (employee && !employee.active) {
          errors.employeeId = inactivePartyMessage(employee);
        } else if (employee && employee.type !== 'employee') {
          errors.employeeId = 'Employee reimbursements can only be paid to an employee party.';
        }

        if (Object.keys(errors).length > 0) {
          const alreadySettled = lockedClaims.find(
            (c) =>
              input.claimIds.includes(c.id) &&
              c.employeeId === input.employeeId &&
              c.status === 'settled',
          );
          if (alreadySettled && Object.keys(errors).length === 1 && errors.claimIds !== undefined) {
            throw new ReimbursementError(409, {
              code: 'CONFLICT',
              message: `TA/DA claim ${alreadySettled.claimNumber} is already settled.`,
            });
          }
          throw invalid(errors);
        }

        const openById = new Map(openClaimsForEmployee.map((c) => [c.claimId, c]));
        const claimRowById = new Map(lockedClaims.map((c) => [c.id, c]));
        const selectedPayableClaims = input.claimIds
          .map((id) => openById.get(id)!)
          .sort(
            (a, b) =>
              a.fromDate.localeCompare(b.fromDate) || a.claimNumber.localeCompare(b.claimNumber),
          );

        const lineRows = await tx
          .select({
            claimId: expenseClaimLines.claimId,
            lineNo: expenseClaimLines.lineNo,
            amountPaise: expenseClaimLines.amountPaise,
            ledgerId: expenseClaimLines.ledgerId,
          })
          .from(expenseClaimLines)
          .where(
            inArray(
              expenseClaimLines.claimId,
              selectedPayableClaims.map((c) => c.claimId),
            ),
          )
          .orderBy(asc(expenseClaimLines.lineNo));

        const linesByClaimId = new Map<
          string,
          { amountPaise: number; ledgerId: string | null }[]
        >();
        for (const row of lineRows) {
          const list = linesByClaimId.get(row.claimId);
          const item = { amountPaise: row.amountPaise, ledgerId: row.ledgerId };
          if (list) list.push(item);
          else linesByClaimId.set(row.claimId, [item]);
        }

        const postingClaims: ReimbursementPaymentPostingClaim[] = [];
        const accrualInfoByClaimId = new Map<
          string,
          { voucherId: string; paidFromLedgerId: string }
        >();

        const policyRules = await listExpensePoliciesInTx(tx);
        for (const payable of selectedPayableClaims) {
          const claimRow = claimRowById.get(payable.claimId)!;
          const claimLines = linesByClaimId.get(payable.claimId) ?? [];

          if (payable.status === 'draft') {
            const fullClaim = (await loadExpenseClaim(tx, payable.claimId))!;
            const policyEval = evaluateClaimPolicy(
              fullClaim,
              fullClaim.employeeGradeId,
              policyRules,
            );
            if (!policyEval.canPost) {
              throw new ReimbursementError(400, {
                code: 'POLICY_VIOLATION',
                message: policyEval.blockingReasons[0]!,
                fieldErrors: {
                  policy: policyEval.blockingReasons.join(' '),
                },
              });
            }
            if (input.payableLedgerId) {
              const accrualVoucherId = uuidv7();
              const accrualDate =
                claimRow.toDate <= input.paymentDate ? claimRow.toDate : input.paymentDate;
              await tx.insert(vouchers).values({
                id: accrualVoucherId,
                companyId,
                type: 'journal',
                status: 'draft',
                voucherDate: accrualDate,
                narration: expenseClaimVoucherNarration({
                  claimNumber: claimRow.claimNumber,
                  employeeName: employee!.name,
                  purpose: claimRow.purpose,
                  origin: claimRow.origin,
                  destination: claimRow.destination,
                  narration: claimRow.narration,
                }),
                createdBy: actor.id,
              });
              await insertLines(
                tx,
                companyId,
                accrualVoucherId,
                expenseClaimPostingLines(
                  {
                    employeeId: employee!.id,
                    departmentId: claimRow.departmentId,
                    projectId: claimRow.projectId,
                    siteId: claimRow.siteId,
                    totalPaise: claimRow.totalPaise,
                    lines: claimLines,
                  },
                  {
                    paidFromLedgerId: input.payableLedgerId,
                    paidFromNature: 'liability',
                    defaultExpenseLedgerId: input.defaultExpenseLedgerId,
                  },
                ),
              );
              const [accrualDraft] = await tx
                .select()
                .from(vouchers)
                .where(eq(vouchers.id, accrualVoucherId));
              const accrualNumber = await postDraft(tx, accrualDraft!, actor, attempt);
              accrualInfoByClaimId.set(payable.claimId, {
                voucherId: accrualVoucherId,
                paidFromLedgerId: input.payableLedgerId,
              });
              await recordAudit(tx, {
                companyId,
                entityType: 'claim',
                entityId: payable.claimId,
                action: 'post',
                actor,
                summary: `Posted as voucher ${accrualNumber}`,
                changes: [
                  {
                    field: 'status',
                    label: 'Status',
                    before: CLAIM_STATUS_LABELS.draft,
                    after: CLAIM_STATUS_LABELS.posted,
                  },
                ],
              });
              postingClaims.push({
                payablePaise: payable.payablePaise,
                payableLedgerId: input.payableLedgerId,
              });
            } else {
              postingClaims.push({
                payablePaise: payable.payablePaise,
                payableLedgerId: null,
                directExpenseLines: {
                  departmentId: claimRow.departmentId,
                  projectId: claimRow.projectId,
                  siteId: claimRow.siteId,
                  lines: claimLines,
                },
              });
            }
          } else {
            postingClaims.push({
              payablePaise: payable.payablePaise,
              payableLedgerId: payable.paidFromLedgerId!,
            });
          }
        }

        const reimbursementNumber = await allocateNextReimbursementNumberInTx(tx, companyId);
        const paymentVoucherId = uuidv7();
        const paymentNarration = reimbursementVoucherNarration({
          reimbursementNumber,
          employeeCode: employee!.code,
          employeeName: employee!.name,
          claimNumbers: selectedPayableClaims.map((c) => c.claimNumber),
          mode: input.mode,
          reference: input.reference,
          narration: input.narration,
        });

        await tx.insert(vouchers).values({
          id: paymentVoucherId,
          companyId,
          type: 'payment',
          status: 'draft',
          voucherDate: input.paymentDate,
          narration: paymentNarration,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          paymentVoucherId,
          reimbursementPaymentPostingLines({
            employeeId: employee!.id,
            paidFromLedgerId: input.paidFromLedgerId,
            defaultExpenseLedgerId: input.defaultExpenseLedgerId,
            claims: postingClaims,
          }),
        );
        const [paymentDraft] = await tx
          .select()
          .from(vouchers)
          .where(eq(vouchers.id, paymentVoucherId));
        const paymentVoucherNumber = await postDraft(tx, paymentDraft!, actor, attempt);

        const now = new Date();
        for (const payable of selectedPayableClaims) {
          const claimRow = claimRowById.get(payable.claimId)!;
          const accrualInfo = accrualInfoByClaimId.get(payable.claimId);
          const beforeStatus = accrualInfo ? 'posted' : payable.status;

          await tx
            .update(expenseClaims)
            .set({
              status: 'settled',
              paidFromLedgerId:
                payable.status === 'posted'
                  ? claimRow.paidFromLedgerId
                  : (accrualInfo?.paidFromLedgerId ?? input.paidFromLedgerId),
              voucherId:
                payable.status === 'posted'
                  ? claimRow.voucherId
                  : (accrualInfo?.voucherId ?? paymentVoucherId),
              settledFromLedgerId: input.paidFromLedgerId,
              settlementVoucherId: paymentVoucherId,
              settlementDate: input.paymentDate,
              settlementMode: input.mode,
              settlementReference: input.reference,
              settledAt: now,
              updatedAt: now,
            })
            .where(eq(expenseClaims.id, payable.claimId));

          await recordAudit(tx, {
            companyId,
            entityType: 'claim',
            entityId: payable.claimId,
            action: 'pay',
            actor,
            summary: `Paid via employee reimbursement ${reimbursementNumber} (voucher ${paymentVoucherNumber})`,
            changes: [
              {
                field: 'status',
                label: 'Status',
                before: CLAIM_STATUS_LABELS[beforeStatus],
                after: CLAIM_STATUS_LABELS.settled,
              },
            ],
          });
        }

        return insertReimbursementPaymentRecordInTx(tx, {
          companyId,
          reimbursementNumber,
          employeeId: employee!.id,
          paymentDate: input.paymentDate,
          mode: input.mode,
          reference: input.reference,
          paidFromLedgerId: input.paidFromLedgerId,
          narration: input.narration ?? '',
          voucherId: paymentVoucherId,
          voucherNumber: paymentVoucherNumber,
          actor,
          claims: selectedPayableClaims.map((c) => ({
            claimId: c.claimId,
            amountPaise: c.payablePaise,
          })),
        });
      });

      return reply.code(201).send(created);
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then try again.`,
        } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  app.put(
    '/c/:companyId/reimbursements/:reimbursementId',
    allowed('edit'),
    async (request, reply) => {
      const params = reimbursementParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const parsed = editReimbursementBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the reimbursement fields.',
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(reimbursementPayments)
            .where(eq(reimbursementPayments.id, params.data.reimbursementId))
            .for('update');
          if (!current) return null;
          const nextDate = parsed.data.paymentDate?.trim() || current.paymentDate;
          const nextMode = parsed.data.mode?.trim() || current.mode;
          const nextRef =
            parsed.data.reference !== undefined ? parsed.data.reference.trim() : current.reference;
          const nextPaidFrom = parsed.data.paidFromLedgerId?.trim() || current.paidFromLedgerId;
          const nextNarration =
            parsed.data.narration !== undefined ? parsed.data.narration.trim() : current.narration;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
            throw new ReimbursementError(400, {
              code: 'VALIDATION_FAILED',
              message: 'Enter a valid payment date.',
              fieldErrors: { paymentDate: 'Enter a valid payment date.' },
            });
          }
          await assertLinkedVoucherEditableInTx(tx, current.voucherId, nextDate);
          const [paidFromLedger] = await tx
            .select({ id: ledgers.id, nature: ledgers.nature })
            .from(ledgers)
            .where(eq(ledgers.id, nextPaidFrom));
          if (!paidFromLedger || paidFromLedger.nature !== 'asset') {
            throw new ReimbursementError(400, {
              code: 'VALIDATION_FAILED',
              message: 'Choose an asset (cash/bank) ledger for Paid from.',
              fieldErrors: { paidFromLedgerId: 'Choose an asset ledger.' },
            });
          }
          await tx
            .update(reimbursementPayments)
            .set({
              paymentDate: nextDate,
              mode: nextMode as typeof current.mode,
              reference: nextRef,
              paidFromLedgerId: nextPaidFrom,
              narration: nextNarration,
            })
            .where(eq(reimbursementPayments.id, current.id));
          const refreshed = (await loadEmployeeReimbursement(tx, current.id))!;
          const [voucher] = await tx
            .select()
            .from(vouchers)
            .where(eq(vouchers.id, current.voucherId));
          if (voucher) {
            await validatePeriodAndYearForPosting(
              tx,
              { ...voucher, voucherDate: nextDate },
              { system: true },
            );
            const existingLines = await tx
              .select()
              .from(voucherLines)
              .where(eq(voucherLines.voucherId, voucher.id))
              .orderBy(asc(voucherLines.lineNo));
            const newLines = existingLines.map((l) =>
              l.creditPaise > 0 && l.ledgerId === current.paidFromLedgerId
                ? {
                    ledgerId: nextPaidFrom,
                    debitPaise: 0,
                    creditPaise: l.creditPaise,
                    partyId: l.partyId,
                  }
                : {
                    ledgerId: l.ledgerId,
                    debitPaise: l.debitPaise,
                    creditPaise: l.creditPaise,
                    partyId: l.partyId,
                  },
            );
            await tx.execute(
              sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
            );
            await tx
              .update(vouchers)
              .set({
                voucherDate: nextDate,
                narration: reimbursementVoucherNarration({
                  employeeCode: refreshed.employeeCode,
                  employeeName: refreshed.employeeName,
                  reimbursementNumber: refreshed.reimbursementNumber,
                  mode: nextMode as PaymentMode,
                  reference: nextRef,
                  narration: nextNarration,
                  claimNumbers: refreshed.claims.map((c) => c.claimNumber),
                }),
                updatedAt: new Date(),
              })
              .where(eq(vouchers.id, voucher.id));
            await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
            await insertLines(tx, companyId, voucher.id, newLines);
            await validateLinesAndDimensionsForPosting(tx, { ...voucher, voucherDate: nextDate });
          }
          await recordAudit(tx, {
            companyId,
            entityType: 'reimbursement_payment',
            entityId: current.id,
            action: 'edit',
            actor,
            summary: `Edited reimbursement ${current.reimbursementNumber} dated ${nextDate}`,
          });
          return refreshed;
        });
        return updated ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/reimbursements/:reimbursementId',
    allowed('edit'),
    async (request, reply) => {
      const params = reimbursementParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, (tx) =>
          deleteReimbursementInTx(tx, companyId, params.data.reimbursementId, actor),
        );
        return deleted ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply.code(error.status).send({
            code: error.code,
            message: error.message,
          } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );
}
