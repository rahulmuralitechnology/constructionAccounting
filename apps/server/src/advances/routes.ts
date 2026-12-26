import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  advanceReturns,
  advanceSettlements,
  dimensionValues,
  employeeAdvances,
  expenseClaims,
  ledgers,
  parties,
  projects,
  uuidv7,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  advanceEmployeeLabel,
  advanceOutstanding,
  advancePostingLines,
  advanceReturnPostingLines,
  advanceReturnVoucherNarration,
  advanceStatus,
  advanceVoucherNarration,
  diffRecords,
  EMPLOYEE_ADVANCE_AUDIT_FIELDS,
  employeeAdvanceAuditView,
  formatPaise,
  inactivePartyMessage,
  isAdvanceInProjectScope,
  isAdvanceStatus,
  isProjectScoped,
  nextAdvanceNumber,
  normalizeAdvanceReturnInput,
  normalizeEmployeeAdvanceInput,
  paymentModeLabel,
  validateAdvanceReturn,
  validateEmployeeAdvance,
  type AdvanceReturn,
  type AdvanceReturnInput,
  type AdvanceSettlementLink,
  type AdvanceStatus,
  type EmployeeAdvance,
  type EmployeeAdvanceInput,
  type EmployeeAdvanceSummary,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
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
export interface AdvanceRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const advanceParams = z.object({ advanceId: z.uuid() });
const listQuery = z.object({
  employeeId: z.uuid().optional(),
  status: z.string().max(30).optional(),
});

const advanceBody = z.object({
  employeeId: z.string().max(100).default(''),
  advanceDate: z.string().max(30).default(''),
  purpose: z.string().max(400).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  paidFromLedgerId: z.string().max(100).default(''),
  advanceLedgerId: z.string().max(100).default(''),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  narration: z.string().max(1000).default(''),
});

const advanceReturnBody = z.object({
  returnDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  depositedToLedgerId: z.string().max(100).default(''),
  narration: z.string().max(1000).default(''),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Employee advance not found.' };

class AdvanceError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new AdvanceError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.employeeId ??
      errors.purpose ??
      errors.returnDate ??
      errors.amountPaise ??
      errors.advanceLedgerId ??
      errors.paidFromLedgerId ??
      errors.depositedToLedgerId ??
      errors.mode ??
      errors.reference ??
      'Check the highlighted fields.',
    fieldErrors: errors,
  });

function parseAdvanceInput(body: unknown): EmployeeAdvanceInput {
  const parsed = advanceBody.safeParse(body);
  if (!parsed.success) {
    return {
      employeeId: '',
      advanceDate: '',
      purpose: '',
      amountPaise: Number.NaN,
      mode: '' as EmployeeAdvanceInput['mode'],
      reference: '',
      paidFromLedgerId: '',
      advanceLedgerId: '',
      departmentId: null,
      projectId: null,
      siteId: null,
      narration: '',
    };
  }
  return normalizeEmployeeAdvanceInput({
    ...parsed.data,
    mode: parsed.data.mode as EmployeeAdvanceInput['mode'],
  });
}

function parseAdvanceReturnInput(body: unknown): AdvanceReturnInput {
  const parsed = advanceReturnBody.safeParse(body);
  if (!parsed.success) {
    return {
      returnDate: '',
      amountPaise: Number.NaN,
      mode: '' as AdvanceReturnInput['mode'],
      reference: '',
      depositedToLedgerId: '',
      narration: '',
    };
  }
  return normalizeAdvanceReturnInput({
    ...parsed.data,
    mode: parsed.data.mode as AdvanceReturnInput['mode'],
  });
}

const paidFromLedgerAlias = alias(ledgers, 'advance_paid_from_ledger');
const advanceLedgerAlias = alias(ledgers, 'advance_receivable_ledger');
const returnLedgerAlias = alias(ledgers, 'advance_return_ledger');
const deptDimAlias = alias(dimensionValues, 'advance_dept_dim');
const siteDimAlias = alias(dimensionValues, 'advance_site_dim');
const settlementVoucherAlias = alias(vouchers, 'advance_settlement_voucher');
const returnVoucherAlias = alias(vouchers, 'advance_return_voucher');

const advanceColumns = {
  advance: employeeAdvances,
  employeeCode: parties.code,
  employeeName: parties.name,
  paidFromLedgerName: paidFromLedgerAlias.name,
  advanceLedgerName: advanceLedgerAlias.name,
  departmentCode: deptDimAlias.code,
  departmentName: deptDimAlias.name,
  projectCode: projects.code,
  projectName: projects.name,
  siteCode: siteDimAlias.code,
  siteName: siteDimAlias.name,
  voucherNumber: vouchers.number,
};

type SelectedAdvanceRow = {
  advance: typeof employeeAdvances.$inferSelect;
  employeeCode: string;
  employeeName: string;
  paidFromLedgerName: string;
  advanceLedgerName: string;
  departmentCode: string | null;
  departmentName: string | null;
  projectCode: string | null;
  projectName: string | null;
  siteCode: string | null;
  siteName: string | null;
  voucherNumber: string | null;
};

function toSummary(row: SelectedAdvanceRow): EmployeeAdvanceSummary {
  const { advance } = row;
  return {
    id: advance.id,
    advanceNumber: advance.advanceNumber,
    employeeId: advance.employeeId,
    employeeCode: row.employeeCode,
    employeeName: row.employeeName,
    advanceDate: advance.advanceDate,
    purpose: advance.purpose,
    amountPaise: advance.amountPaise,
    settledPaise: advance.settledPaise,
    outstandingPaise: advanceOutstanding(advance.amountPaise, advance.settledPaise),
    status: advanceStatus(advance.amountPaise, advance.settledPaise),
    mode: advance.mode,
    reference: advance.reference,
    paidFromLedgerId: advance.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName,
    advanceLedgerId: advance.advanceLedgerId,
    advanceLedgerName: row.advanceLedgerName,
    departmentId: advance.departmentId,
    departmentName:
      row.departmentCode && row.departmentName
        ? `${row.departmentCode} · ${row.departmentName}`
        : null,
    projectId: advance.projectId,
    projectName: row.projectName ?? null,
    siteId: advance.siteId,
    siteName: row.siteCode && row.siteName ? `${row.siteCode} · ${row.siteName}` : null,
    voucher: { id: advance.voucherId, number: row.voucherNumber },
    createdAt: advance.createdAt.toISOString(),
  };
}

function toDetail(
  row: SelectedAdvanceRow,
  settlements: AdvanceSettlementLink[],
  returns: AdvanceReturn[],
): EmployeeAdvance {
  return {
    ...toSummary(row),
    companyId: row.advance.companyId,
    narration: row.advance.narration,
    settlements,
    returns,
  };
}

export async function loadEmployeeAdvance(
  tx: Transaction,
  advanceId: string,
): Promise<EmployeeAdvance | null> {
  const [row] = await tx
    .select(advanceColumns)
    .from(employeeAdvances)
    .innerJoin(parties, eq(parties.id, employeeAdvances.employeeId))
    .innerJoin(paidFromLedgerAlias, eq(paidFromLedgerAlias.id, employeeAdvances.paidFromLedgerId))
    .innerJoin(advanceLedgerAlias, eq(advanceLedgerAlias.id, employeeAdvances.advanceLedgerId))
    .innerJoin(vouchers, eq(vouchers.id, employeeAdvances.voucherId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, employeeAdvances.departmentId))
    .leftJoin(projects, eq(projects.id, employeeAdvances.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, employeeAdvances.siteId))
    .where(eq(employeeAdvances.id, advanceId));
  if (!row) return null;

  const [settlementRows, returnRows] = await Promise.all([
    tx
      .select({
        settlement: advanceSettlements,
        claimNumber: expenseClaims.claimNumber,
        claimPurpose: expenseClaims.purpose,
        claimTotalPaise: expenseClaims.totalPaise,
        voucherNumber: settlementVoucherAlias.number,
      })
      .from(advanceSettlements)
      .innerJoin(expenseClaims, eq(expenseClaims.id, advanceSettlements.claimId))
      .innerJoin(
        settlementVoucherAlias,
        eq(settlementVoucherAlias.id, advanceSettlements.voucherId),
      )
      .where(eq(advanceSettlements.advanceId, advanceId))
      .orderBy(asc(advanceSettlements.settledAt), asc(advanceSettlements.id)),
    tx
      .select({
        ret: advanceReturns,
        depositedToLedgerName: returnLedgerAlias.name,
        voucherNumber: returnVoucherAlias.number,
      })
      .from(advanceReturns)
      .innerJoin(returnLedgerAlias, eq(returnLedgerAlias.id, advanceReturns.depositedToLedgerId))
      .innerJoin(returnVoucherAlias, eq(returnVoucherAlias.id, advanceReturns.voucherId))
      .where(eq(advanceReturns.advanceId, advanceId))
      .orderBy(
        asc(advanceReturns.returnDate),
        asc(advanceReturns.createdAt),
        asc(advanceReturns.id),
      ),
  ]);

  const settlements: AdvanceSettlementLink[] = settlementRows.map((item) => ({
    id: item.settlement.id,
    advanceId: item.settlement.advanceId,
    advanceNumber: row.advance.advanceNumber,
    claimId: item.settlement.claimId,
    claimNumber: item.claimNumber,
    claimPurpose: item.claimPurpose,
    advanceAvailablePaise: item.settlement.appliedPaise + item.settlement.returnDuePaise,
    claimTotalPaise: item.claimTotalPaise,
    appliedPaise: item.settlement.appliedPaise,
    returnDuePaise: item.settlement.returnDuePaise,
    reimbursementPayablePaise: item.settlement.reimbursementPayablePaise,
    voucher: { id: item.settlement.voucherId, number: item.voucherNumber },
    settledAt: item.settlement.settledAt.toISOString(),
  }));

  const returns: AdvanceReturn[] = returnRows.map((item) => ({
    id: item.ret.id,
    returnDate: item.ret.returnDate,
    amountPaise: item.ret.amountPaise,
    mode: item.ret.mode,
    reference: item.ret.reference,
    depositedToLedgerId: item.ret.depositedToLedgerId,
    depositedToLedgerName: item.depositedToLedgerName,
    narration: item.ret.narration,
    voucher: { id: item.ret.voucherId, number: item.voucherNumber },
    createdAt: item.ret.createdAt.toISOString(),
  }));

  return toDetail(row, settlements, returns);
}

export async function listEmployeeAdvancesInTx(
  tx: Transaction,
  filter: { employeeId?: string; status?: AdvanceStatus } = {},
): Promise<EmployeeAdvanceSummary[]> {
  const conditions: SQL[] = [];
  if (filter.employeeId) {
    conditions.push(eq(employeeAdvances.employeeId, filter.employeeId));
  }
  const rows = await tx
    .select(advanceColumns)
    .from(employeeAdvances)
    .innerJoin(parties, eq(parties.id, employeeAdvances.employeeId))
    .innerJoin(paidFromLedgerAlias, eq(paidFromLedgerAlias.id, employeeAdvances.paidFromLedgerId))
    .innerJoin(advanceLedgerAlias, eq(advanceLedgerAlias.id, employeeAdvances.advanceLedgerId))
    .innerJoin(vouchers, eq(vouchers.id, employeeAdvances.voucherId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, employeeAdvances.departmentId))
    .leftJoin(projects, eq(projects.id, employeeAdvances.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, employeeAdvances.siteId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(employeeAdvances.advanceDate), desc(employeeAdvances.advanceNumber));

  const summaries = rows.map(toSummary);
  return filter.status ? summaries.filter((item) => item.status === filter.status) : summaries;
}

export async function deleteEmployeeAdvanceInTx(
  tx: Transaction,
  companyId: string,
  advanceId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(employeeAdvances)
    .where(eq(employeeAdvances.id, advanceId))
    .for('update');
  if (!current) return null;
  const loaded = await loadEmployeeAdvance(tx, current.id);
  if (loaded && (loaded.settledPaise > 0 || loaded.returns.length > 0)) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      'This advance already has settlements or returns recorded. Delete those settlements/returns first.',
    );
  }
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  await tx.delete(employeeAdvances).where(eq(employeeAdvances.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'employee_advance',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted employee advance ${current.advanceNumber} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

export async function deleteAdvanceSettlementInTx(
  tx: Transaction,
  companyId: string,
  settlementId: string,
  actor: AuthUser,
  expectedAdvanceId?: string,
): Promise<{ deleted: true; id: string; advanceId: string } | null> {
  const [row] = await tx
    .select()
    .from(advanceSettlements)
    .where(
      expectedAdvanceId
        ? and(
            eq(advanceSettlements.id, settlementId),
            eq(advanceSettlements.advanceId, expectedAdvanceId),
          )
        : eq(advanceSettlements.id, settlementId),
    )
    .for('update');
  if (!row) return null;
  await assertLinkedVoucherDeletableInTx(tx, row.voucherId);
  await tx.delete(advanceSettlements).where(eq(advanceSettlements.id, row.id));
  if (row.claimId) {
    await tx
      .update(expenseClaims)
      .set({ status: 'posted', settlementVoucherId: null, updatedAt: new Date() })
      .where(eq(expenseClaims.id, row.claimId));
  }
  await deleteLinkedVoucherInTx(tx, row.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'employee_advance',
    entityId: row.advanceId,
    action: 'adjust',
    actor,
    summary: `Deleted advance settlement (${formatPaise(row.appliedPaise)})`,
  });
  return { deleted: true as const, id: row.id, advanceId: row.advanceId };
}

export async function deleteAdvanceReturnInTx(
  tx: Transaction,
  companyId: string,
  returnId: string,
  actor: AuthUser,
  expectedAdvanceId?: string,
): Promise<{ deleted: true; id: string; advanceId: string } | null> {
  const [row] = await tx
    .select()
    .from(advanceReturns)
    .where(
      expectedAdvanceId
        ? and(eq(advanceReturns.id, returnId), eq(advanceReturns.advanceId, expectedAdvanceId))
        : eq(advanceReturns.id, returnId),
    )
    .for('update');
  if (!row) return null;
  await assertLinkedVoucherDeletableInTx(tx, row.voucherId);
  await tx.delete(advanceReturns).where(eq(advanceReturns.id, row.id));
  await deleteLinkedVoucherInTx(tx, row.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'employee_advance',
    entityId: row.advanceId,
    action: 'adjust',
    actor,
    summary: `Deleted advance return dated ${row.returnDate} (${formatPaise(row.amountPaise)})`,
  });
  return { deleted: true as const, id: row.id, advanceId: row.advanceId };
}

const editAdvanceBody = z.object({
  advanceDate: z.string().max(30).optional(),
  purpose: z.string().max(400).optional(),
  amountPaise: z.number().int().positive().optional(),
  mode: z.string().max(30).optional(),
  reference: z.string().max(200).optional(),
  paidFromLedgerId: z.string().max(100).optional(),
  narration: z.string().max(1000).optional(),
});

export function registerAdvanceRoutes(app: FastifyInstance, options: AdvanceRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof AdvanceError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get('/c/:companyId/employee-advances', allowed('view'), async (request) => {
    const parsedQuery = listQuery.safeParse(request.query);
    const filter = {
      employeeId: parsedQuery.success ? parsedQuery.data.employeeId : undefined,
      status:
        parsedQuery.success && isAdvanceStatus(parsedQuery.data.status)
          ? parsedQuery.data.status
          : undefined,
    };
    return withCompany(db, request.company!.id, async (tx) => {
      const summaries = await listEmployeeAdvancesInTx(tx, filter);
      if (!isProjectScoped(request.company!.role)) return summaries;
      const assigned = await assignedProjectSet(tx, request.auth!.user.id);
      return summaries.filter((advance) => isAdvanceInProjectScope(advance, assigned));
    });
  });

  app.get('/c/:companyId/employee-advances/:advanceId', allowed('view'), async (request, reply) => {
    const params = advanceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const advance = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadEmployeeAdvance(tx, params.data.advanceId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isAdvanceInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return advance ?? reply.code(404).send(NOT_FOUND);
  });

  app.get(
    '/c/:companyId/employee-advances/:advanceId/history',
    allowed('view'),
    async (request, reply) => {
      const params = advanceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const entries = await withCompany(db, request.company!.id, async (tx) => {
        const loaded = await loadEmployeeAdvance(tx, params.data.advanceId);
        if (!loaded) return null;
        if (isProjectScoped(request.company!.role)) {
          const assigned = await assignedProjectSet(tx, request.auth!.user.id);
          if (!isAdvanceInProjectScope(loaded, assigned)) return null;
        }
        return listAudit(tx, 'employee_advance', params.data.advanceId);
      });
      return entries ?? reply.code(404).send(NOT_FOUND);
    },
  );

  /** Issues a cash or bank advance to an employee and immediately posts its payment voucher. */
  app.post('/c/:companyId/employee-advances', allowed('post'), async (request, reply) => {
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const input = parseAdvanceInput(request.body);
    const uuid = z.uuid();

    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const errors = validateEmployeeAdvance(input);

        const [employee] = uuid.safeParse(input.employeeId).success
          ? await tx.select().from(parties).where(eq(parties.id, input.employeeId))
          : [];
        if (input.employeeId && !employee) {
          errors.employeeId = 'Choose an employee from this company.';
        } else if (employee && !employee.active) {
          errors.employeeId = inactivePartyMessage(employee);
        } else if (employee && employee.type !== 'employee') {
          errors.employeeId = 'Employee advances can only be issued to an employee party.';
        }

        if (!errors.paidFromLedgerId) {
          const [paidFrom] = uuid.safeParse(input.paidFromLedgerId).success
            ? await tx
                .select({ nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.paidFromLedgerId))
            : [];
          if (paidFrom?.nature !== 'asset') {
            errors.paidFromLedgerId = 'Choose a cash or bank asset ledger to pay from.';
          }
        }

        if (!errors.advanceLedgerId) {
          const [advanceLedger] = uuid.safeParse(input.advanceLedgerId).success
            ? await tx
                .select({ nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.advanceLedgerId))
            : [];
          if (advanceLedger?.nature !== 'asset') {
            errors.advanceLedgerId = 'Choose an asset ledger for employee advances.';
          }
        }

        if (input.departmentId) {
          const [dept] = uuid.safeParse(input.departmentId).success
            ? await tx
                .select({ id: dimensionValues.id })
                .from(dimensionValues)
                .where(
                  and(
                    eq(dimensionValues.id, input.departmentId),
                    eq(dimensionValues.kind, 'department'),
                  ),
                )
            : [];
          if (!dept) errors.departmentId = 'Choose a department from this company.';
        }

        if (input.projectId) {
          const [project] = uuid.safeParse(input.projectId).success
            ? await tx
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.id, input.projectId))
            : [];
          if (!project) errors.projectId = 'Choose a project from this company.';
        }

        if (input.siteId) {
          const [site] = uuid.safeParse(input.siteId).success
            ? await tx
                .select({ id: dimensionValues.id })
                .from(dimensionValues)
                .where(and(eq(dimensionValues.id, input.siteId), eq(dimensionValues.kind, 'site')))
            : [];
          if (!site) errors.siteId = 'Choose a site from this company.';
        }

        if (Object.keys(errors).length > 0) throw invalid(errors);

        const closedBlock = await findClosedCostBlockInTx(tx, {
          pairs: [
            {
              projectId: input.projectId ?? null,
              siteId: input.siteId ?? null,
              projectField: 'projectId',
              siteField: 'siteId',
            },
          ],
        });
        if (closedBlock) {
          const field =
            closedBlock.field ?? (closedBlock.target === 'site' ? 'siteId' : 'projectId');
          throw new AdvanceError(closedBlock.code === 'PROJECT_CLOSED' ? 409 : 400, {
            code: closedBlock.code,
            message: closedBlock.message,
            fieldErrors: { [field]: closedBlock.message },
          });
        }

        const existingNumbers = await tx
          .select({ advanceNumber: employeeAdvances.advanceNumber })
          .from(employeeAdvances);
        const advanceNumber = nextAdvanceNumber(existingNumbers.map((row) => row.advanceNumber));

        const voucherId = uuidv7();
        const voucherNarration = advanceVoucherNarration({
          advanceNumber,
          employeeCode: employee!.code,
          employeeName: employee!.name,
          purpose: input.purpose,
          narration: input.narration,
        });

        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'payment',
          status: 'draft',
          voucherDate: input.advanceDate,
          narration: voucherNarration,
          createdBy: actor.id,
        });
        await insertLines(tx, companyId, voucherId, advancePostingLines(input));
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const voucherNumber = await postDraft(tx, draft!, actor, { number: '' });

        const id = uuidv7();
        await tx.insert(employeeAdvances).values({
          id,
          companyId,
          advanceNumber,
          employeeId: employee!.id,
          advanceDate: input.advanceDate,
          purpose: input.purpose,
          amountPaise: input.amountPaise,
          settledPaise: 0,
          mode: input.mode,
          reference: input.reference,
          paidFromLedgerId: input.paidFromLedgerId,
          advanceLedgerId: input.advanceLedgerId,
          departmentId: input.departmentId ?? null,
          projectId: input.projectId ?? null,
          siteId: input.siteId ?? null,
          narration: input.narration ?? '',
          voucherId,
          createdBy: actor.id,
        });

        const loaded = (await loadEmployeeAdvance(tx, id))!;
        const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}`;
        await recordAudit(tx, {
          companyId,
          entityType: 'employee_advance',
          entityId: id,
          action: 'create',
          actor,
          changes: diffRecords(
            null,
            employeeAdvanceAuditView(loaded),
            EMPLOYEE_ADVANCE_AUDIT_FIELDS,
          ),
          summary: `Issued ${formatPaise(input.amountPaise)} advance ${advanceNumber} to ${advanceEmployeeLabel(loaded)} by ${how} (voucher ${voucherNumber})`,
        });

        return loaded;
      });
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Records an employee returning unused advance cash/bank and posts its receipt voucher. */
  app.post(
    '/c/:companyId/employee-advances/:advanceId/return',
    allowed('post'),
    async (request, reply) => {
      const params = advanceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const input = parseAdvanceReturnInput(request.body);
      const uuid = z.uuid();
      const attempt = { number: '' };

      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(employeeAdvances)
            .where(eq(employeeAdvances.id, params.data.advanceId))
            .for('update');
          if (!current) throw new AdvanceError(404, NOT_FOUND);

          if (isProjectScoped(request.company!.role)) {
            const assigned = await assignedProjectSet(tx, actor.id);
            if (!isAdvanceInProjectScope({ projectId: current.projectId }, assigned)) {
              throw new AdvanceError(404, NOT_FOUND);
            }
          }

          const outstandingPaise = advanceOutstanding(current.amountPaise, current.settledPaise);
          if (outstandingPaise <= 0) {
            throw new AdvanceError(409, {
              code: 'CONFLICT',
              message: 'This employee advance is already fully settled.',
            });
          }

          const [depositedLedger] = uuid.safeParse(input.depositedToLedgerId).success
            ? await tx
                .select({ id: ledgers.id, nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.depositedToLedgerId))
            : [];

          const errors = validateAdvanceReturn(input, {
            maxReturnPaise: outstandingPaise,
            advanceDate: current.advanceDate,
            advanceLedgerId: current.advanceLedgerId,
            depositedToNature: depositedLedger?.nature ?? undefined,
          });
          if (input.depositedToLedgerId && !depositedLedger && !errors.depositedToLedgerId) {
            errors.depositedToLedgerId = 'Choose a cash or bank asset ledger from this company.';
          }
          if (Object.keys(errors).length > 0) throw invalid(errors);

          const before = (await loadEmployeeAdvance(tx, current.id))!;

          const voucherId = uuidv7();
          const voucherNarration = advanceReturnVoucherNarration({
            advanceNumber: before.advanceNumber,
            employeeCode: before.employeeCode,
            employeeName: before.employeeName,
            mode: input.mode,
            reference: input.reference,
            narration: input.narration,
          });

          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'receipt',
            status: 'draft',
            voucherDate: input.returnDate,
            narration: voucherNarration,
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            advanceReturnPostingLines({
              employeeId: before.employeeId,
              advanceLedgerId: before.advanceLedgerId,
              depositedToLedgerId: input.depositedToLedgerId,
              amountPaise: input.amountPaise,
              departmentId: before.departmentId,
              projectId: before.projectId,
              siteId: before.siteId,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const voucherNumber = await postDraft(tx, draft!, actor, attempt);

          await tx.insert(advanceReturns).values({
            id: uuidv7(),
            companyId,
            advanceId: current.id,
            employeeId: current.employeeId,
            returnDate: input.returnDate,
            amountPaise: input.amountPaise,
            mode: input.mode,
            reference: input.reference,
            depositedToLedgerId: input.depositedToLedgerId,
            narration: input.narration ?? '',
            voucherId,
            createdBy: actor.id,
          });

          await tx
            .update(employeeAdvances)
            .set({
              settledPaise: current.settledPaise + input.amountPaise,
            })
            .where(eq(employeeAdvances.id, current.id));

          const after = (await loadEmployeeAdvance(tx, current.id))!;
          const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}`;
          await recordAudit(tx, {
            companyId,
            entityType: 'employee_advance',
            entityId: current.id,
            action: 'receive',
            actor,
            changes: diffRecords(
              employeeAdvanceAuditView(before),
              employeeAdvanceAuditView(after),
              EMPLOYEE_ADVANCE_AUDIT_FIELDS,
            ),
            summary: `Recorded ${formatPaise(input.amountPaise)} advance return on ${after.advanceNumber} by ${how} (voucher ${voucherNumber})`,
          });

          return after;
        });
        return reply.code(200).send(updated);
      } catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
          return reply.code(409).send({
            code: 'DUPLICATE_VOUCHER_NUMBER',
            message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then record the return again.`,
          } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.put(
    '/c/:companyId/employee-advances/:advanceId',
    allowed('edit'),
    async (request, reply) => {
      const params = advanceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const parsed = editAdvanceBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the advance fields.',
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(employeeAdvances)
            .where(eq(employeeAdvances.id, params.data.advanceId))
            .for('update');
          if (!current) return null;
          const loaded = await loadEmployeeAdvance(tx, current.id);
          const nextDate = parsed.data.advanceDate?.trim() || current.advanceDate;
          const nextPurpose =
            parsed.data.purpose !== undefined ? parsed.data.purpose.trim() : current.purpose;
          const nextMode = parsed.data.mode?.trim() || current.mode;
          const nextRef =
            parsed.data.reference !== undefined ? parsed.data.reference.trim() : current.reference;
          const nextPaidFrom = parsed.data.paidFromLedgerId?.trim() || current.paidFromLedgerId;
          const nextNarration =
            parsed.data.narration !== undefined ? parsed.data.narration.trim() : current.narration;
          const nextAmount = parsed.data.amountPaise ?? current.amountPaise;

          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
            throw new AdvanceError(400, {
              code: 'VALIDATION_FAILED',
              message: 'Enter a valid advance date.',
              fieldErrors: { advanceDate: 'Enter a valid advance date.' },
            });
          }
          if (
            loaded &&
            nextAmount !== current.amountPaise &&
            (loaded.settledPaise > 0 || loaded.returns.length > 0)
          ) {
            throw new AdvanceError(409, {
              code: 'CONFLICT',
              message:
                'Cannot change the amount of an advance that already has settlements or returns.',
            });
          }
          await assertLinkedVoucherEditableInTx(tx, current.voucherId, nextDate);

          const [paidFromLedger] = await tx
            .select({ id: ledgers.id, nature: ledgers.nature })
            .from(ledgers)
            .where(eq(ledgers.id, nextPaidFrom));
          if (!paidFromLedger || paidFromLedger.nature !== 'asset') {
            throw new AdvanceError(400, {
              code: 'VALIDATION_FAILED',
              message: 'Choose an asset (cash/bank) ledger for Paid from.',
              fieldErrors: { paidFromLedgerId: 'Choose an asset ledger.' },
            });
          }

          await tx
            .update(employeeAdvances)
            .set({
              advanceDate: nextDate,
              purpose: nextPurpose,
              amountPaise: nextAmount,
              mode: nextMode as typeof current.mode,
              reference: nextRef,
              paidFromLedgerId: nextPaidFrom,
              narration: nextNarration,
            })
            .where(eq(employeeAdvances.id, current.id));

          const refreshed = (await loadEmployeeAdvance(tx, current.id))!;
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
            const lines = advancePostingLines({
              employeeId: refreshed.employeeId,
              advanceDate: refreshed.advanceDate,
              purpose: refreshed.purpose,
              amountPaise: refreshed.amountPaise,
              mode: refreshed.mode,
              reference: refreshed.reference,
              advanceLedgerId: refreshed.advanceLedgerId,
              paidFromLedgerId: refreshed.paidFromLedgerId,
              departmentId: refreshed.departmentId,
              projectId: refreshed.projectId,
              siteId: refreshed.siteId,
            });
            await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
            await tx
              .update(vouchers)
              .set({
                voucherDate: nextDate,
                narration: advanceVoucherNarration(refreshed),
                updatedAt: new Date(),
              })
              .where(eq(vouchers.id, voucher.id));
            const { voucherLines: vlTable } = await import('@ledgerworks/db');
            await tx.delete(vlTable).where(eq(vlTable.voucherId, voucher.id));
            await insertLines(tx, companyId, voucher.id, lines);
            await validateLinesAndDimensionsForPosting(tx, { ...voucher, voucherDate: nextDate });
          }
          await recordAudit(tx, {
            companyId,
            entityType: 'employee_advance',
            entityId: current.id,
            action: 'edit',
            actor,
            summary: `Edited employee advance ${current.advanceNumber} (${formatPaise(nextAmount)})`,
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
    '/c/:companyId/employee-advances/:advanceId/settlements/:settlementId',
    allowed('edit'),
    async (request, reply) => {
      const { advanceId, settlementId } = request.params as {
        advanceId: string;
        settlementId: string;
      };
      if (!z.uuid().safeParse(advanceId).success || !z.uuid().safeParse(settlementId).success) {
        return reply.code(404).send(NOT_FOUND);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, (tx) =>
          deleteAdvanceSettlementInTx(tx, companyId, settlementId, actor, advanceId),
        );
        return deleted ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/employee-advances/:advanceId/returns/:returnId',
    allowed('edit'),
    async (request, reply) => {
      const { advanceId, returnId } = request.params as { advanceId: string; returnId: string };
      if (!z.uuid().safeParse(advanceId).success || !z.uuid().safeParse(returnId).success) {
        return reply.code(404).send(NOT_FOUND);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, (tx) =>
          deleteAdvanceReturnInTx(tx, companyId, returnId, actor, advanceId),
        );
        return deleted ?? reply.code(404).send(NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/employee-advances/:advanceId',
    allowed('edit'),
    async (request, reply) => {
      const params = advanceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, (tx) =>
          deleteEmployeeAdvanceInTx(tx, companyId, params.data.advanceId, actor),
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
