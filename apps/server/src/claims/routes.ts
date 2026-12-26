import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  advanceSettlements,
  attachments,
  dimensionValues,
  employeeAdvances,
  employeeGrades,
  expenseClaimLines,
  expenseClaims,
  invoices,
  ledgers,
  parties,
  partyCompanySettings,
  projects,
  reimbursementPaymentClaims,
  reimbursementPayments,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  advanceOutstanding,
  BILLABLE_STATUS_LABELS,
  buildFixedRateClaimLines,
  CLAIM_LINE_TYPE_LABELS,
  CLAIM_METHOD_LABELS,
  CLAIM_STATUSES,
  CLAIM_STATUS_LABELS,
  claimAdvanceSettlementNarration,
  claimAdvanceSettlementPostingLines,
  claimEmployeeLabel,
  claimRouteLabel,
  claimSettlementPayablePaise,
  claimTotals,
  computeAdvanceSettlement,
  diffRecords,
  effectiveFixedRatesForClaim,
  EMPLOYEE_ADVANCE_AUDIT_FIELDS,
  EMPLOYEE_GRADE_AUDIT_FIELDS,
  employeeAdvanceAuditView,
  employeeGradeAuditView,
  employeeGradeLabel,
  evaluateClaimPolicy,
  expenseClaimPostingLines,
  expenseClaimSettlementLines,
  expenseClaimSettlementNarration,
  expenseClaimVoucherNarration,
  expenseClaimVoucherType,
  fixedRateAllowanceAmounts,
  formatPaise,
  inactivePartyMessage,
  isAdvanceInProjectScope,
  isClaimEditable,
  isClaimInProjectScope,
  isInvoiceableParty,
  isLineMissingReceipt,
  isPaymentMode,
  isProjectScoped,
  missingReceiptSummaryLabel,
  nextClaimNumber,
  normalizeBillableStatus,
  normalizeEmployeeGradeInput,
  partyLabel,
  sortEmployeeGrades,
  validateClaimAdvanceSettlement,
  validateEmployeeGrade,
  validateEmployeeGradeUpdate,
  validateExpenseClaim,
  validateExpenseClaimPosting,
  validateExpenseClaimSettlement,
  type ActualExpenseLineType,
  type AdvanceSettlementLink,
  type BillableStatus,
  type ClaimLine,
  type ClaimLineType,
  type ClaimMethod,
  type ClaimReimbursementRef,
  type ClaimStatus,
  type EmployeeGrade,
  type EmployeeGradeInput,
  type EmployeeGradeUpdateInput,
  type ExpenseClaim,
  type ExpenseClaimInput,
  type ExpenseClaimSettlementInput,
  type ExpenseClaimSummary,
  type PaymentMode,
  type PermissionAction,
  type PolicyFlag,
  type StoredDocument,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { loadEmployeeAdvance } from '../advances/routes';
import { listExpensePoliciesInTx } from '../expenses/policy-routes';
import { insertReimbursementPaymentRecordInTx } from '../reimbursements/routes';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { listAudit, recordAudit } from '../audit/audit';
import {
  assertBilledInvoiceNotPeriodLockedInTx,
  findPeriodBillLockForInvoiceIdsInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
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

export interface ClaimRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const gradeBody = z.object({
  code: z.string().max(60).default(''),
  name: z.string().max(200).default(''),
  perKmRatePaise: z.number().default(Number.NaN),
  dailyAllowancePaise: z.number().default(Number.NaN),
  allowActual: z.boolean().default(true),
  allowRate: z.boolean().default(false),
});

const gradeUpdateBody = z.object({
  code: z.string().max(60).optional(),
  name: z.string().max(200).optional(),
  perKmRatePaise: z.number().optional(),
  dailyAllowancePaise: z.number().optional(),
  allowActual: z.boolean().optional(),
  allowRate: z.boolean().optional(),
  active: z.boolean().optional(),
});

const gradeParams = z.object({ gradeId: z.uuid() });

const claimLineBody = z.object({
  expenseDate: z.string().max(30).default(''),
  lineType: z.string().max(40).default(''),
  description: z.string().max(1000).default(''),
  amountPaise: z.number().default(Number.NaN),
  ledgerId: z.string().max(100).nullable().optional(),
  receiptAttachmentId: z.string().max(100).nullable().optional(),
});

const claimBody = z.object({
  employeeId: z.string().max(100).default(''),
  method: z.string().max(30).default('actual'),
  fromDate: z.string().max(30).default(''),
  toDate: z.string().max(30).default(''),
  purpose: z.string().max(1000).default(''),
  origin: z.string().max(300).default(''),
  destination: z.string().max(300).default(''),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  billableStatus: z.string().max(40).optional(),
  clientId: z.string().max(100).nullable().optional(),
  narration: z.string().max(2000).default(''),
  lines: z.array(claimLineBody).default([]),
  distanceKmMilli: z.number().optional(),
  daysMilli: z.number().optional(),
  rateExpenseLedgerId: z.string().max(100).nullable().optional(),
});

const postClaimBody = z.object({
  paidFromLedgerId: z.string().max(100).default(''),
  defaultExpenseLedgerId: z.string().max(100).nullable().optional(),
});

const settleClaimAdvanceBody = z.object({
  advanceId: z.string().max(100).default(''),
  defaultExpenseLedgerId: z.string().max(100).nullable().optional(),
  payableLedgerId: z.string().max(100).nullable().optional(),
});

const settleClaimBody = z.object({
  settlementDate: z.string().max(30).default(''),
  settledFromLedgerId: z.string().max(100).nullable().optional(),
  mode: z.string().max(30).nullable().optional(),
  reference: z.string().max(200).default(''),
  narration: z.string().max(2000).default(''),
});

const listQuery = z.object({
  employeeId: z.string().max(100).optional(),
  status: z.enum(CLAIM_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});

const claimParams = z.object({ claimId: z.uuid() });
const lineReceiptParams = z.object({
  claimId: z.uuid(),
  lineNo: z.coerce.number().int().min(1).max(100),
});
const attachmentParams = z.object({ claimId: z.uuid(), attachmentId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'TA/DA claim not found.' };
const GRADE_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'TA/DA grade not found.' };

export class ClaimError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function firstErrorMessage(errors: Record<string, string>, fallback: string): string {
  const priorityKeys = [
    'code',
    'name',
    'perKmRatePaise',
    'dailyAllowancePaise',
    'permittedMethods',
    'employeeId',
    'method',
    'fromDate',
    'toDate',
    'origin',
    'destination',
    'purpose',
    'distanceKmMilli',
    'daysMilli',
    'rateExpenseLedgerId',
    'departmentId',
    'projectId',
    'siteId',
    'billableStatus',
    'clientId',
    'lines',
    'settlementDate',
    'settledFromLedgerId',
    'mode',
    'reference',
    'narration',
  ];
  for (const key of priorityKeys) {
    if (errors[key]) return errors[key]!;
  }
  const firstVal = Object.values(errors)[0];
  return firstVal ?? fallback;
}

const invalid = (errors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new ClaimError(400, {
    code: 'VALIDATION_FAILED',
    message: firstErrorMessage(errors, fallback),
    fieldErrors: errors,
  });

export function toEmployeeGrade(row: typeof employeeGrades.$inferSelect): EmployeeGrade {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    perKmRatePaise: row.perKmRatePaise,
    dailyAllowancePaise: row.dailyAllowancePaise,
    allowActual: row.allowActual,
    allowRate: row.allowRate,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function loadEmployeeGrade(
  tx: Transaction,
  gradeId: string,
): Promise<EmployeeGrade | null> {
  const [row] = await tx.select().from(employeeGrades).where(eq(employeeGrades.id, gradeId));
  return row ? toEmployeeGrade(row) : null;
}

export async function listEmployeeGradesInTx(tx: Transaction): Promise<EmployeeGrade[]> {
  const rows = await tx.select().from(employeeGrades).orderBy(asc(employeeGrades.code));
  return sortEmployeeGrades(rows.map(toEmployeeGrade));
}

function parseGradeInput(body: unknown): EmployeeGradeInput {
  const parsed = gradeBody.safeParse(body);
  if (!parsed.success) {
    return {
      code: '',
      name: '',
      perKmRatePaise: Number.NaN,
      dailyAllowancePaise: Number.NaN,
      allowActual: false,
      allowRate: false,
    };
  }
  return normalizeEmployeeGradeInput(parsed.data);
}

function parseGradeUpdateInput(body: unknown): EmployeeGradeUpdateInput {
  const parsed = gradeUpdateBody.safeParse(body);
  if (!parsed.success) {
    throw invalid({ code: 'Check the grade fields.' });
  }
  return {
    ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim().toUpperCase() } : {}),
    ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
    ...(parsed.data.perKmRatePaise !== undefined
      ? { perKmRatePaise: Math.trunc(parsed.data.perKmRatePaise) }
      : {}),
    ...(parsed.data.dailyAllowancePaise !== undefined
      ? { dailyAllowancePaise: Math.trunc(parsed.data.dailyAllowancePaise) }
      : {}),
    ...(parsed.data.allowActual !== undefined ? { allowActual: parsed.data.allowActual } : {}),
    ...(parsed.data.allowRate !== undefined ? { allowRate: parsed.data.allowRate } : {}),
    ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
  };
}

export async function createEmployeeGradeInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  gradeId?: string,
): Promise<EmployeeGrade> {
  const input = parseGradeInput(body);
  const existingRows = await tx.select({ code: employeeGrades.code }).from(employeeGrades);
  const errors = validateEmployeeGrade(
    input,
    existingRows.map((row) => row.code),
  );
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const id = gradeId ?? uuidv7();
  try {
    const [row] = await tx
      .insert(employeeGrades)
      .values({
        id,
        companyId,
        code: input.code,
        name: input.name,
        perKmRatePaise: input.perKmRatePaise,
        dailyAllowancePaise: input.dailyAllowancePaise,
        allowActual: input.allowActual,
        allowRate: input.allowRate,
        active: true,
      })
      .returning();
    const created = toEmployeeGrade(row!);
    await recordAudit(tx, {
      companyId,
      entityType: 'employee_grade',
      entityId: created.id,
      action: 'create',
      actor,
      changes: diffRecords(null, employeeGradeAuditView(created), EMPLOYEE_GRADE_AUDIT_FIELDS),
      summary: `TA/DA grade ${employeeGradeLabel(created)} created`,
    });
    return created;
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg = 'A grade with this code already exists.';
      throw new ClaimError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { code: msg },
      });
    }
    throw error;
  }
}

export async function updateEmployeeGradeInTx(
  tx: Transaction,
  companyId: string,
  gradeId: string,
  actor: AuthUser,
  body: unknown,
): Promise<EmployeeGrade> {
  const input = parseGradeUpdateInput(body);
  const [currentRow] = await tx
    .select()
    .from(employeeGrades)
    .where(eq(employeeGrades.id, gradeId))
    .for('update');
  if (!currentRow) throw new ClaimError(404, GRADE_NOT_FOUND);

  const current = toEmployeeGrade(currentRow);
  const otherRows = await tx
    .select({ code: employeeGrades.code })
    .from(employeeGrades)
    .where(ne(employeeGrades.id, current.id));
  const errors = validateEmployeeGradeUpdate(
    current,
    input,
    otherRows.map((row) => row.code),
  );
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const nextCode = input.code !== undefined ? input.code : current.code;
  const nextName = input.name !== undefined ? input.name : current.name;
  const nextPerKm =
    input.perKmRatePaise !== undefined ? input.perKmRatePaise : current.perKmRatePaise;
  const nextDa =
    input.dailyAllowancePaise !== undefined
      ? input.dailyAllowancePaise
      : current.dailyAllowancePaise;
  const nextAllowActual = input.allowActual !== undefined ? input.allowActual : current.allowActual;
  const nextAllowRate = input.allowRate !== undefined ? input.allowRate : current.allowRate;
  const nextActive = input.active !== undefined ? input.active : current.active;

  try {
    const [updatedRow] = await tx
      .update(employeeGrades)
      .set({
        code: nextCode,
        name: nextName,
        perKmRatePaise: nextPerKm,
        dailyAllowancePaise: nextDa,
        allowActual: nextAllowActual,
        allowRate: nextAllowRate,
        active: nextActive,
        updatedAt: new Date(),
      })
      .where(eq(employeeGrades.id, current.id))
      .returning();
    const updated = toEmployeeGrade(updatedRow!);
    const changes = diffRecords(
      employeeGradeAuditView(current),
      employeeGradeAuditView(updated),
      EMPLOYEE_GRADE_AUDIT_FIELDS,
    );
    if (changes.length > 0) {
      const action =
        current.active !== updated.active ? (updated.active ? 'reactivate' : 'deactivate') : 'edit';
      await recordAudit(tx, {
        companyId,
        entityType: 'employee_grade',
        entityId: updated.id,
        action,
        actor,
        changes,
      });
    }
    return updated;
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg = 'A grade with this code already exists.';
      throw new ClaimError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { code: msg },
      });
    }
    throw error;
  }
}

const CLAIM_AUDIT_FIELDS: Record<string, string> = {
  employee: 'Employee',
  grade: 'TA/DA grade',
  method: 'Method',
  travelDates: 'Travel dates',
  route: 'Route',
  purpose: 'Purpose',
  projectName: 'Project',
  siteName: 'Site',
  departmentName: 'Department',
  billableStatus: 'Billable status',
  clientName: 'Client',
  total: 'Total',
  receipts: 'Receipts',
  linesSummary: 'Expense lines',
  narration: 'Notes',
};

function auditView(claim: ExpenseClaim): Record<string, unknown> {
  return {
    employee: claimEmployeeLabel(claim),
    grade:
      claim.employeeGradeCode && claim.employeeGradeName
        ? `${claim.employeeGradeCode} · ${claim.employeeGradeName}`
        : null,
    method: CLAIM_METHOD_LABELS[claim.method],
    travelDates: `${claim.fromDate} to ${claim.toDate}`,
    route: claimRouteLabel(claim),
    purpose: claim.purpose,
    projectName: claim.projectName,
    siteName: claim.siteName,
    departmentName: claim.departmentName,
    billableStatus: BILLABLE_STATUS_LABELS[claim.billableStatus],
    clientName: claim.clientName,
    total: formatPaise(claim.totalPaise),
    receipts: missingReceiptSummaryLabel(claim.missingReceiptCount, claim.method),
    linesSummary: claim.lines
      .map(
        (line) =>
          `${line.lineNo}. ${CLAIM_LINE_TYPE_LABELS[line.lineType]} — ${line.description} (${formatPaise(line.amountPaise)})`,
      )
      .join('; '),
    narration: claim.narration || null,
  };
}

const paidLedgerAlias = alias(ledgers, 'claim_paid_ledger');
const settledLedgerAlias = alias(ledgers, 'claim_settled_ledger');
const settlementVoucherAlias = alias(vouchers, 'claim_settlement_voucher');
const advanceSettlementVoucherAlias = alias(vouchers, 'claim_advance_settlement_voucher');
const reimbursementVoucherAlias = alias(vouchers, 'claim_reimbursement_voucher');
const lineLedgerAlias = alias(ledgers, 'claim_line_ledger');
const deptDimAlias = alias(dimensionValues, 'claim_dept_dim');
const siteDimAlias = alias(dimensionValues, 'claim_site_dim');
const clientPartyAlias = alias(parties, 'claim_client_party');
const billedInvoiceAlias = alias(invoices, 'claim_billed_invoice');

const effectiveEmployeeGradeId = sql<string | null>`case when ${partyCompanySettings.partyId} is not null then ${partyCompanySettings.gradeId} when ${parties.companyId} = ${expenseClaims.companyId} then ${parties.gradeId} else null end`;

const headerColumns = {
  claim: expenseClaims,
  employeeCode: parties.code,
  employeeName: parties.name,
  employeeGradeId: effectiveEmployeeGradeId,
  employeeGradeCode: employeeGrades.code,
  employeeGradeName: employeeGrades.name,
  departmentCode: deptDimAlias.code,
  departmentName: deptDimAlias.name,
  projectCode: projects.code,
  projectName: projects.name,
  siteCode: siteDimAlias.code,
  siteName: siteDimAlias.name,
  clientCode: clientPartyAlias.code,
  clientName: clientPartyAlias.name,
  billedInvoiceNumber: billedInvoiceAlias.invoiceNumber,
  voucherNumber: vouchers.number,
  voucherType: vouchers.type,
  voucherDate: vouchers.voucherDate,
  paidFromLedgerName: paidLedgerAlias.name,
  paidFromLedgerNature: paidLedgerAlias.nature,
  settledFromLedgerName: settledLedgerAlias.name,
  settlementVoucherNumber: settlementVoucherAlias.number,
  settlementVoucherType: settlementVoucherAlias.type,
  settlementVoucherDate: settlementVoucherAlias.voucherDate,
};

async function loadLinesByClaimIds(
  tx: Transaction,
  claimIds: readonly string[],
  methodsByClaimId: ReadonlyMap<string, ClaimMethod>,
): Promise<Map<string, ClaimLine[]>> {
  const result = new Map<string, ClaimLine[]>();
  if (claimIds.length === 0) return result;

  const rows = await tx
    .select({
      line: expenseClaimLines,
      ledgerName: lineLedgerAlias.name,
      attachmentId: attachments.id,
      attachmentFileName: attachments.fileName,
      attachmentContentType: attachments.contentType,
      attachmentSizeBytes: attachments.sizeBytes,
    })
    .from(expenseClaimLines)
    .leftJoin(lineLedgerAlias, eq(lineLedgerAlias.id, expenseClaimLines.ledgerId))
    .leftJoin(
      attachments,
      and(
        eq(attachments.id, expenseClaimLines.receiptAttachmentId),
        eq(attachments.entityType, 'claim'),
        eq(attachments.entityId, expenseClaimLines.claimId),
      ),
    )
    .where(inArray(expenseClaimLines.claimId, [...claimIds]))
    .orderBy(asc(expenseClaimLines.claimId), asc(expenseClaimLines.lineNo));

  for (const row of rows) {
    const method = methodsByClaimId.get(row.line.claimId) ?? 'actual';
    const resolvedReceiptId = row.attachmentId ?? null;
    const mapped: ClaimLine = {
      id: row.line.id,
      lineNo: row.line.lineNo,
      expenseDate: row.line.expenseDate,
      lineType: row.line.lineType,
      description: row.line.description,
      amountPaise: row.line.amountPaise,
      ledgerId: row.line.ledgerId,
      ledgerName: row.ledgerName ?? null,
      receiptAttachmentId: resolvedReceiptId,
      receiptFileName: row.attachmentFileName ?? null,
      receiptContentType: row.attachmentContentType ?? null,
      receiptSizeBytes: row.attachmentSizeBytes ?? null,
      missingReceipt: isLineMissingReceipt({ receiptAttachmentId: resolvedReceiptId }, method),
    };
    const list = result.get(row.line.claimId);
    if (list) list.push(mapped);
    else result.set(row.line.claimId, [mapped]);
  }
  return result;
}

async function loadAdvanceSettlementsByClaimIds(
  tx: Transaction,
  claimIds: readonly string[],
): Promise<Map<string, AdvanceSettlementLink>> {
  const result = new Map<string, AdvanceSettlementLink>();
  if (claimIds.length === 0) return result;

  const rows = await tx
    .select({
      settlement: advanceSettlements,
      advanceNumber: employeeAdvances.advanceNumber,
      claimNumber: expenseClaims.claimNumber,
      claimPurpose: expenseClaims.purpose,
      claimTotalPaise: expenseClaims.totalPaise,
      voucherNumber: advanceSettlementVoucherAlias.number,
    })
    .from(advanceSettlements)
    .innerJoin(employeeAdvances, eq(employeeAdvances.id, advanceSettlements.advanceId))
    .innerJoin(expenseClaims, eq(expenseClaims.id, advanceSettlements.claimId))
    .innerJoin(
      advanceSettlementVoucherAlias,
      eq(advanceSettlementVoucherAlias.id, advanceSettlements.voucherId),
    )
    .where(inArray(advanceSettlements.claimId, [...claimIds]));

  for (const row of rows) {
    result.set(row.settlement.claimId, {
      id: row.settlement.id,
      advanceId: row.settlement.advanceId,
      advanceNumber: row.advanceNumber,
      claimId: row.settlement.claimId,
      claimNumber: row.claimNumber,
      claimPurpose: row.claimPurpose,
      advanceAvailablePaise: row.settlement.appliedPaise + row.settlement.returnDuePaise,
      claimTotalPaise: row.claimTotalPaise,
      appliedPaise: row.settlement.appliedPaise,
      returnDuePaise: row.settlement.returnDuePaise,
      reimbursementPayablePaise: row.settlement.reimbursementPayablePaise,
      voucher: { id: row.settlement.voucherId, number: row.voucherNumber },
      settledAt: row.settlement.settledAt.toISOString(),
    });
  }
  return result;
}

async function loadReimbursementPaymentsByClaimIds(
  tx: Transaction,
  claimIds: readonly string[],
): Promise<Map<string, ClaimReimbursementRef>> {
  const result = new Map<string, ClaimReimbursementRef>();
  if (claimIds.length === 0) return result;

  const rows = await tx
    .select({
      claimId: reimbursementPaymentClaims.claimId,
      reimbursement: reimbursementPayments,
      voucherNumber: reimbursementVoucherAlias.number,
    })
    .from(reimbursementPaymentClaims)
    .innerJoin(
      reimbursementPayments,
      eq(reimbursementPayments.id, reimbursementPaymentClaims.reimbursementId),
    )
    .innerJoin(
      reimbursementVoucherAlias,
      eq(reimbursementVoucherAlias.id, reimbursementPayments.voucherId),
    )
    .where(inArray(reimbursementPaymentClaims.claimId, [...claimIds]));

  for (const row of rows) {
    result.set(row.claimId, {
      id: row.reimbursement.id,
      reimbursementNumber: row.reimbursement.reimbursementNumber,
      paymentDate: row.reimbursement.paymentDate,
      mode: row.reimbursement.mode,
      reference: row.reimbursement.reference,
      amountPaise: row.reimbursement.amountPaise,
      voucher: { id: row.reimbursement.voucherId, number: row.voucherNumber },
    });
  }
  return result;
}

function buildSummary(
  row: {
    claim: typeof expenseClaims.$inferSelect;
    employeeCode: string;
    employeeName: string;
    employeeGradeId: string | null;
    employeeGradeCode: string | null;
    employeeGradeName: string | null;
    departmentCode: string | null;
    departmentName: string | null;
    projectCode: string | null;
    projectName: string | null;
    siteCode: string | null;
    siteName: string | null;
    clientCode: string | null;
    clientName: string | null;
    billedInvoiceNumber: string | null;
    voucherNumber: string | null;
    voucherType: (typeof vouchers.$inferSelect)['type'] | null;
    voucherDate: string | null;
    settlementVoucherNumber: string | null;
    settlementVoucherType: (typeof vouchers.$inferSelect)['type'] | null;
    settlementVoucherDate: string | null;
  },
  lines: readonly ClaimLine[],
  advanceAppliedPaise = 0,
  policyFlags: PolicyFlag[] = [],
): ExpenseClaimSummary {
  const { claim } = row;
  const totals = claimTotals(lines, claim.method);
  return {
    id: claim.id,
    claimNumber: claim.claimNumber,
    employeeId: claim.employeeId,
    employeeCode: row.employeeCode,
    employeeName: row.employeeName,
    employeeGradeId: row.employeeGradeId,
    employeeGradeCode: row.employeeGradeCode ?? null,
    employeeGradeName: row.employeeGradeName ?? null,
    method: claim.method,
    fromDate: claim.fromDate,
    toDate: claim.toDate,
    purpose: claim.purpose,
    origin: claim.origin,
    destination: claim.destination,
    departmentId: claim.departmentId,
    departmentName:
      row.departmentCode && row.departmentName
        ? `${row.departmentCode} · ${row.departmentName}`
        : null,
    projectId: claim.projectId,
    projectName: row.projectName ?? null,
    siteId: claim.siteId,
    siteName: row.siteCode && row.siteName ? `${row.siteCode} · ${row.siteName}` : null,
    billableStatus: claim.billableStatus,
    clientId: claim.clientId,
    clientName:
      row.clientCode && row.clientName
        ? partyLabel({ code: row.clientCode, name: row.clientName })
        : null,
    billedInvoiceId: claim.billedInvoiceId,
    billedInvoiceNumber: row.billedInvoiceNumber ?? null,
    totalPaise: claim.totalPaise,
    advanceAppliedPaise,
    lineCount: totals.lineCount,
    missingReceiptCount: totals.missingReceiptCount,
    policyFlags,
    status: claim.status,
    voucher:
      claim.voucherId && row.voucherType && row.voucherDate
        ? {
            id: claim.voucherId,
            number: row.voucherNumber,
            type: row.voucherType,
            voucherDate: row.voucherDate,
          }
        : null,
    settlementVoucher:
      claim.settlementVoucherId && row.settlementVoucherType && row.settlementVoucherDate
        ? {
            id: claim.settlementVoucherId,
            number: row.settlementVoucherNumber,
            type: row.settlementVoucherType,
            voucherDate: row.settlementVoucherDate,
          }
        : null,
  };
}

export async function loadExpenseClaim(
  tx: Transaction,
  claimId: string,
): Promise<ExpenseClaim | null> {
  const [row] = await tx
    .select(headerColumns)
    .from(expenseClaims)
    .innerJoin(parties, eq(parties.id, expenseClaims.employeeId))
    .leftJoin(partyCompanySettings, eq(partyCompanySettings.partyId, parties.id))
    .leftJoin(employeeGrades, eq(employeeGrades.id, effectiveEmployeeGradeId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, expenseClaims.departmentId))
    .leftJoin(projects, eq(projects.id, expenseClaims.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, expenseClaims.siteId))
    .leftJoin(clientPartyAlias, eq(clientPartyAlias.id, expenseClaims.clientId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, expenseClaims.billedInvoiceId))
    .leftJoin(vouchers, eq(vouchers.id, expenseClaims.voucherId))
    .leftJoin(paidLedgerAlias, eq(paidLedgerAlias.id, expenseClaims.paidFromLedgerId))
    .leftJoin(settledLedgerAlias, eq(settledLedgerAlias.id, expenseClaims.settledFromLedgerId))
    .leftJoin(
      settlementVoucherAlias,
      eq(settlementVoucherAlias.id, expenseClaims.settlementVoucherId),
    )
    .where(eq(expenseClaims.id, claimId));
  if (!row) return null;

  const [linesMap, settlementsMap, reimbursementsMap, policyRules] = await Promise.all([
    loadLinesByClaimIds(tx, [row.claim.id], new Map([[row.claim.id, row.claim.method]])),
    loadAdvanceSettlementsByClaimIds(tx, [row.claim.id]),
    loadReimbursementPaymentsByClaimIds(tx, [row.claim.id]),
    listExpensePoliciesInTx(tx),
  ]);
  const lines = linesMap.get(row.claim.id) ?? [];
  const advanceSettlement = settlementsMap.get(row.claim.id) ?? null;
  const reimbursementPayment = reimbursementsMap.get(row.claim.id) ?? null;
  const totals = claimTotals(lines, row.claim.method);
  const policyFlags = evaluateClaimPolicy(
    { method: row.claim.method, lines },
    row.employeeGradeId,
    policyRules,
  ).flags;
  const summary = buildSummary(row, lines, advanceSettlement?.appliedPaise ?? 0, policyFlags);
  const rateAmounts =
    row.claim.method === 'rate'
      ? fixedRateAllowanceAmounts({
          distanceKmMilli: row.claim.distanceKmMilli,
          daysMilli: row.claim.daysMilli,
          perKmRatePaise: row.claim.perKmRatePaise,
          dailyAllowancePaise: row.claim.dailyAllowancePaise,
        })
      : { kmAllowancePaise: 0, dailyAllowanceTotalPaise: 0, totalPaise: 0 };

  return {
    ...summary,
    companyId: row.claim.companyId,
    narration: row.claim.narration,
    distanceKmMilli: row.claim.distanceKmMilli,
    daysMilli: row.claim.daysMilli,
    perKmRatePaise: row.claim.perKmRatePaise,
    dailyAllowancePaise: row.claim.dailyAllowancePaise,
    kmAllowancePaise: rateAmounts.kmAllowancePaise,
    dailyAllowanceTotalPaise: rateAmounts.dailyAllowanceTotalPaise,
    lines,
    missingReceiptLineNos: totals.missingReceiptLineNos,
    paidFromLedgerId: row.claim.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName ?? null,
    paidFromLedgerNature: row.paidFromLedgerNature ?? null,
    settledFromLedgerId: row.claim.settledFromLedgerId,
    settledFromLedgerName: row.settledFromLedgerName ?? null,
    settlementDate: row.claim.settlementDate ?? null,
    settlementMode: row.claim.settlementMode ?? null,
    settlementReference: row.claim.settlementReference,
    settledAt: row.claim.settledAt ? row.claim.settledAt.toISOString() : null,
    advanceSettlement,
    reimbursementPayment,
    createdAt: row.claim.createdAt.toISOString(),
    updatedAt: row.claim.updatedAt.toISOString(),
    periodBillLock: await findPeriodBillLockForInvoiceIdsInTx(tx, [row.claim.billedInvoiceId]),
  };
}

export async function listExpenseClaimsInTx(
  tx: Transaction,
  filter?: { employeeId?: string; status?: ClaimStatus; limit?: number },
): Promise<ExpenseClaimSummary[]> {
  const conditions: SQL[] = [];
  if (filter?.employeeId) {
    if (!z.uuid().safeParse(filter.employeeId).success) return [];
    conditions.push(eq(expenseClaims.employeeId, filter.employeeId));
  }
  if (filter?.status) {
    conditions.push(eq(expenseClaims.status, filter.status));
  }

  const baseQuery = tx
    .select(headerColumns)
    .from(expenseClaims)
    .innerJoin(parties, eq(parties.id, expenseClaims.employeeId))
    .leftJoin(partyCompanySettings, eq(partyCompanySettings.partyId, parties.id))
    .leftJoin(employeeGrades, eq(employeeGrades.id, effectiveEmployeeGradeId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, expenseClaims.departmentId))
    .leftJoin(projects, eq(projects.id, expenseClaims.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, expenseClaims.siteId))
    .leftJoin(clientPartyAlias, eq(clientPartyAlias.id, expenseClaims.clientId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, expenseClaims.billedInvoiceId))
    .leftJoin(vouchers, eq(vouchers.id, expenseClaims.voucherId))
    .leftJoin(paidLedgerAlias, eq(paidLedgerAlias.id, expenseClaims.paidFromLedgerId))
    .leftJoin(settledLedgerAlias, eq(settledLedgerAlias.id, expenseClaims.settledFromLedgerId))
    .leftJoin(
      settlementVoucherAlias,
      eq(settlementVoucherAlias.id, expenseClaims.settlementVoucherId),
    )
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(expenseClaims.fromDate), desc(expenseClaims.claimNumber));

  const rows = filter?.limit ? await baseQuery.limit(filter.limit) : await baseQuery;

  if (rows.length === 0) return [];
  const claimIds = rows.map((r) => r.claim.id);
  const methodsByClaimId = new Map(rows.map((r) => [r.claim.id, r.claim.method]));
  const [linesByClaimId, settlementsByClaimId, policyRules] = await Promise.all([
    loadLinesByClaimIds(tx, claimIds, methodsByClaimId),
    loadAdvanceSettlementsByClaimIds(tx, claimIds),
    listExpensePoliciesInTx(tx),
  ]);
  return rows.map((row) => {
    const lines = linesByClaimId.get(row.claim.id) ?? [];
    const policyFlags = evaluateClaimPolicy(
      { method: row.claim.method, lines },
      row.employeeGradeId,
      policyRules,
    ).flags;
    return buildSummary(
      row,
      lines,
      settlementsByClaimId.get(row.claim.id)?.appliedPaise ?? 0,
      policyFlags,
    );
  });
}

function parseClaimInput(body: unknown): ExpenseClaimInput {
  const parsed = claimBody.safeParse(body);
  if (!parsed.success) {
    return {
      employeeId: '',
      method: 'actual',
      fromDate: '',
      toDate: '',
      purpose: '',
      origin: '',
      destination: '',
      departmentId: null,
      projectId: null,
      siteId: null,
      narration: '',
      lines: [],
    };
  }
  return {
    employeeId: parsed.data.employeeId.trim(),
    method: parsed.data.method.trim() as ClaimMethod,
    fromDate: parsed.data.fromDate.trim(),
    toDate: parsed.data.toDate.trim(),
    purpose: parsed.data.purpose.trim(),
    origin: parsed.data.origin.trim(),
    destination: parsed.data.destination.trim(),
    departmentId: parsed.data.departmentId?.trim() || null,
    projectId: parsed.data.projectId?.trim() || null,
    siteId: parsed.data.siteId?.trim() || null,
    ...(parsed.data.billableStatus !== undefined
      ? { billableStatus: parsed.data.billableStatus.trim() as BillableStatus }
      : {}),
    clientId: parsed.data.clientId?.trim() || null,
    narration: parsed.data.narration.trim(),
    lines: parsed.data.lines.map((line) => ({
      expenseDate: line.expenseDate.trim(),
      lineType: line.lineType.trim() as ActualExpenseLineType,
      description: line.description.trim(),
      amountPaise: line.amountPaise,
      ledgerId: line.ledgerId?.trim() || null,
      receiptAttachmentId: line.receiptAttachmentId?.trim() || null,
    })),
    ...(parsed.data.distanceKmMilli !== undefined
      ? { distanceKmMilli: Math.trunc(parsed.data.distanceKmMilli) }
      : {}),
    ...(parsed.data.daysMilli !== undefined
      ? { daysMilli: Math.trunc(parsed.data.daysMilli) }
      : {}),
    rateExpenseLedgerId: parsed.data.rateExpenseLedgerId?.trim() || null,
  };
}

interface ValidatedClaimPersistence {
  distanceKmMilli: number;
  daysMilli: number;
  perKmRatePaise: number;
  dailyAllowancePaise: number;
  totalPaise: number;
  linesToStore: {
    expenseDate: string;
    lineType: ClaimLineType;
    description: string;
    amountPaise: number;
    ledgerId: string | null;
    receiptAttachmentId: string | null;
  }[];
}

async function resolveAndValidateClaim(
  tx: Transaction,
  companyId: string,
  input: ExpenseClaimInput,
  targetClaimId: string,
  existing?: {
    employeeId: string;
    method: ClaimMethod;
    perKmRatePaise: number;
    dailyAllowancePaise: number;
  } | null,
): Promise<ValidatedClaimPersistence> {
  const uuid = z.uuid();

  // If employeeId is missing or malformed, run domain validation first so standard fieldErrors return cleanly.
  if (!input.employeeId || !uuid.safeParse(input.employeeId).success) {
    const baseErrors = validateExpenseClaim(input);
    if (!baseErrors.employeeId) {
      baseErrors.employeeId = 'Select an employee from this company.';
    }
    throw invalid(baseErrors);
  }

  const [employee] = await tx
    .select({
      id: parties.id,
      companyId: parties.companyId,
      code: parties.code,
      name: parties.name,
      type: parties.type,
      gradeId: parties.gradeId,
      hasSettings: partyCompanySettings.partyId,
      settingsGradeId: partyCompanySettings.gradeId,
      active: parties.active,
    })
    .from(parties)
    .leftJoin(partyCompanySettings, eq(partyCompanySettings.partyId, parties.id))
    .where(eq(parties.id, input.employeeId));
  if (!employee) {
    throw invalid({ employeeId: 'Select an employee from this company.' });
  }
  if (!employee.active) {
    const msg = inactivePartyMessage(employee);
    throw invalid({ employeeId: msg }, msg);
  }
  if (employee.type !== 'employee') {
    const msg = 'TA/DA claims can only be recorded for an employee party.';
    throw invalid({ employeeId: msg }, msg);
  }

  const effectiveGradeId =
    employee.hasSettings !== null
      ? employee.settingsGradeId
      : employee.companyId === companyId
        ? employee.gradeId
        : null;
  const grade = effectiveGradeId ? await loadEmployeeGrade(tx, effectiveGradeId) : null;
  if (
    grade &&
    !grade.active &&
    input.method === 'rate' &&
    (!existing || existing.employeeId !== employee.id || existing.method !== 'rate')
  ) {
    const msg = `${employeeGradeLabel(grade)} is inactive, so new fixed-rate claims cannot use it.`;
    throw invalid({ method: msg }, msg);
  }

  const effectiveRates = effectiveFixedRatesForClaim(grade, existing ?? null, employee.id);
  const errors = validateExpenseClaim(input, {
    grade,
    enforceGradeRules: true,
    effectiveRates,
  });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  if (input.departmentId) {
    if (!uuid.safeParse(input.departmentId).success) {
      throw invalid({ departmentId: 'Choose a department from this company.' });
    }
    const [dept] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(
        and(eq(dimensionValues.id, input.departmentId), eq(dimensionValues.kind, 'department')),
      );
    if (!dept) throw invalid({ departmentId: 'Choose a department from this company.' });
  }

  if (input.projectId) {
    if (!uuid.safeParse(input.projectId).success) {
      throw invalid({ projectId: 'Choose a project from this company.' });
    }
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId));
    if (!project) throw invalid({ projectId: 'Choose a project from this company.' });
  }

  if (input.siteId) {
    if (!uuid.safeParse(input.siteId).success) {
      throw invalid({ siteId: 'Choose a site from this company.' });
    }
    const [site] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(and(eq(dimensionValues.id, input.siteId), eq(dimensionValues.kind, 'site')));
    if (!site) throw invalid({ siteId: 'Choose a site from this company.' });
  }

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
    const field = closedBlock.field ?? (closedBlock.target === 'site' ? 'siteId' : 'projectId');
    throw new ClaimError(closedBlock.code === 'PROJECT_CLOSED' ? 409 : 400, {
      code: closedBlock.code,
      message: closedBlock.message,
      fieldErrors: { [field]: closedBlock.message },
    });
  }

  if (input.clientId) {
    if (!uuid.safeParse(input.clientId).success) {
      throw invalid({ clientId: 'Choose a client from this company.' });
    }
    const [client] = await tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
        active: parties.active,
      })
      .from(parties)
      .where(eq(parties.id, input.clientId));
    if (!client) {
      throw invalid({ clientId: 'Choose a client from this company.' });
    }
    if (!client.active) {
      const msg = inactivePartyMessage(client);
      throw invalid({ clientId: msg }, msg);
    }
    if (!isInvoiceableParty(client.type)) {
      throw invalid({ clientId: 'Choose a customer party as the client.' });
    }
  }

  if (input.method === 'rate') {
    const rateLedgerId = input.rateExpenseLedgerId?.trim() || null;
    if (rateLedgerId) {
      if (!uuid.safeParse(rateLedgerId).success) {
        throw invalid({ rateExpenseLedgerId: 'Choose an expense ledger from this company.' });
      }
      const [foundLedger] = await tx
        .select({ id: ledgers.id, nature: ledgers.nature })
        .from(ledgers)
        .where(eq(ledgers.id, rateLedgerId));
      if (!foundLedger) {
        throw invalid({ rateExpenseLedgerId: 'Choose an expense ledger from this company.' });
      }
      if (foundLedger.nature !== 'expense') {
        throw invalid({
          rateExpenseLedgerId: 'Claim expense lines must map to an expense ledger.',
        });
      }
    }

    const distanceKmMilli = input.distanceKmMilli ?? 0;
    const daysMilli = input.daysMilli ?? 0;
    const amounts = fixedRateAllowanceAmounts({
      distanceKmMilli,
      daysMilli,
      perKmRatePaise: effectiveRates.perKmRatePaise,
      dailyAllowancePaise: effectiveRates.dailyAllowancePaise,
    });
    const generatedLines = buildFixedRateClaimLines({
      expenseDate: input.toDate,
      distanceKmMilli,
      daysMilli,
      perKmRatePaise: effectiveRates.perKmRatePaise,
      dailyAllowancePaise: effectiveRates.dailyAllowancePaise,
      ledgerId: rateLedgerId,
    });

    return {
      distanceKmMilli,
      daysMilli,
      perKmRatePaise: effectiveRates.perKmRatePaise,
      dailyAllowancePaise: effectiveRates.dailyAllowancePaise,
      totalPaise: amounts.totalPaise,
      linesToStore: generatedLines.map((line) => ({
        expenseDate: line.expenseDate,
        lineType: line.lineType,
        description: line.description,
        amountPaise: line.amountPaise,
        ledgerId: line.ledgerId,
        receiptAttachmentId: null,
      })),
    };
  }

  const ledgerIds: string[] = [];
  const receiptIds: string[] = [];
  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i]!;
    if (line.ledgerId) {
      if (!uuid.safeParse(line.ledgerId).success) {
        throw invalid({ [`lines.${i}.ledgerId`]: 'Choose an expense ledger from this company.' });
      }
      ledgerIds.push(line.ledgerId);
    }
    if (line.receiptAttachmentId) {
      if (!uuid.safeParse(line.receiptAttachmentId).success) {
        throw invalid({ [`lines.${i}.receiptAttachmentId`]: 'Invalid receipt attachment ID.' });
      }
      receiptIds.push(line.receiptAttachmentId);
    }
  }

  if (ledgerIds.length > 0) {
    const foundLedgers = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(inArray(ledgers.id, ledgerIds));
    const ledgerById = new Map(foundLedgers.map((l) => [l.id, l]));
    for (let i = 0; i < input.lines.length; i += 1) {
      const lid = input.lines[i]!.ledgerId;
      if (!lid) continue;
      const found = ledgerById.get(lid);
      if (!found) {
        throw invalid({ [`lines.${i}.ledgerId`]: 'Choose an expense ledger from this company.' });
      }
      if (found.nature !== 'expense') {
        throw invalid({
          [`lines.${i}.ledgerId`]: 'Claim expense lines must map to an expense ledger.',
        });
      }
    }
  }

  if (receiptIds.length > 0) {
    const foundAttachments = await tx
      .select({
        id: attachments.id,
        entityType: attachments.entityType,
        entityId: attachments.entityId,
      })
      .from(attachments)
      .where(inArray(attachments.id, receiptIds));
    const attachmentById = new Map(foundAttachments.map((a) => [a.id, a]));
    for (let i = 0; i < input.lines.length; i += 1) {
      const rid = input.lines[i]!.receiptAttachmentId;
      if (!rid) continue;
      const existingAtt = attachmentById.get(rid);
      if (
        existingAtt &&
        (existingAtt.entityType !== 'claim' || existingAtt.entityId !== targetClaimId)
      ) {
        throw invalid({
          [`lines.${i}.receiptAttachmentId`]: 'Receipt attachment belongs to a different record.',
        });
      }
    }
  }

  const totals = claimTotals(input.lines, 'actual');
  return {
    distanceKmMilli: 0,
    daysMilli: 0,
    perKmRatePaise: 0,
    dailyAllowancePaise: 0,
    totalPaise: totals.totalPaise,
    linesToStore: input.lines.map((line) => ({
      expenseDate: line.expenseDate,
      lineType: line.lineType,
      description: line.description,
      amountPaise: line.amountPaise,
      ledgerId: line.ledgerId ?? null,
      receiptAttachmentId: line.receiptAttachmentId ?? null,
    })),
  };
}

async function replaceClaimLines(
  tx: Transaction,
  companyId: string,
  claimId: string,
  lines: ValidatedClaimPersistence['linesToStore'],
): Promise<void> {
  await tx.delete(expenseClaimLines).where(eq(expenseClaimLines.claimId, claimId));
  if (lines.length === 0) return;
  await tx.insert(expenseClaimLines).values(
    lines.map((line, index) => ({
      id: uuidv7(),
      companyId,
      claimId,
      lineNo: index + 1,
      expenseDate: line.expenseDate,
      lineType: line.lineType,
      description: line.description,
      amountPaise: line.amountPaise,
      ledgerId: line.ledgerId ?? null,
      receiptAttachmentId: line.receiptAttachmentId ?? null,
    })),
  );
}

export async function createDraftClaimInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  claimId?: string,
): Promise<ExpenseClaim> {
  const input = parseClaimInput(body);
  const id = claimId ?? uuidv7();
  const resolved = await resolveAndValidateClaim(tx, companyId, input, id, null);

  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`expense-claim-seq:${companyId}`}))`,
  );
  const existingNumbers = await tx
    .select({ claimNumber: expenseClaims.claimNumber })
    .from(expenseClaims);
  const claimNumber = nextClaimNumber(existingNumbers.map((row) => row.claimNumber));

  await tx.insert(expenseClaims).values({
    id,
    companyId,
    claimNumber,
    employeeId: input.employeeId,
    method: input.method,
    fromDate: input.fromDate,
    toDate: input.toDate,
    purpose: input.purpose,
    origin: input.origin,
    destination: input.destination,
    departmentId: input.departmentId,
    projectId: input.projectId,
    siteId: input.siteId,
    billableStatus: normalizeBillableStatus(input.billableStatus),
    clientId: input.clientId ?? null,
    narration: input.narration ?? '',
    distanceKmMilli: resolved.distanceKmMilli,
    daysMilli: resolved.daysMilli,
    perKmRatePaise: resolved.perKmRatePaise,
    dailyAllowancePaise: resolved.dailyAllowancePaise,
    totalPaise: resolved.totalPaise,
    status: 'draft',
    createdBy: actor.id,
  });
  await replaceClaimLines(tx, companyId, id, resolved.linesToStore);

  const created = (await loadExpenseClaim(tx, id))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'claim',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, auditView(created), CLAIM_AUDIT_FIELDS),
    summary: `TA/DA claim ${created.claimNumber} (${created.employeeName}) recorded`,
  });
  return created;
}

async function assertClaimNotSettledInTx(
  tx: Transaction,
  current: typeof expenseClaims.$inferSelect,
  action: 'edit' | 'delete',
): Promise<void> {
  if (current.settlementVoucherId) {
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: `This TA/DA claim is already settled. Remove the settlement before trying to ${action} it.`,
    });
  }
  const [reimb] = await tx
    .select({ id: reimbursementPaymentClaims.reimbursementId })
    .from(reimbursementPaymentClaims)
    .where(eq(reimbursementPaymentClaims.claimId, current.id))
    .limit(1);
  if (reimb) {
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: `This TA/DA claim is linked to a reimbursement payment. Delete the reimbursement before trying to ${action} it.`,
    });
  }
}

export async function deleteClaimInTx(
  tx: Transaction,
  companyId: string,
  claimId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string }> {
  const [current] = await tx
    .select()
    .from(expenseClaims)
    .where(eq(expenseClaims.id, claimId))
    .for('update');
  if (!current) throw new ClaimError(404, NOT_FOUND);
  if (!isClaimEditable(current.status) && current.status !== 'posted') {
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: 'This TA/DA claim cannot be deleted.',
    });
  }
  if (current.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [current.billedInvoiceId],
      'delete this TA/DA claim',
    );
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: 'This claim is linked to a client invoice and cannot be deleted.',
    });
  }
  if (current.status === 'posted') {
    await assertClaimNotSettledInTx(tx, current, 'delete');
    if (current.voucherId) {
      await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
    }
  }
  await recordAudit(tx, {
    companyId,
    entityType: 'claim',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted ${current.status} TA/DA claim ${current.claimNumber} (${formatPaise(current.totalPaise)})`,
  });
  await tx.delete(expenseClaims).where(eq(expenseClaims.id, current.id));
  if (current.voucherId) {
    await deleteLinkedVoucherInTx(tx, current.voucherId);
  }
  return { deleted: true, id: current.id };
}

export const deleteDraftClaimInTx = deleteClaimInTx;

export async function updateClaimInTx(
  tx: Transaction,
  companyId: string,
  claimId: string,
  actor: AuthUser,
  body: unknown,
): Promise<ExpenseClaim> {
  const input = parseClaimInput(body);
  const [current] = await tx
    .select()
    .from(expenseClaims)
    .where(eq(expenseClaims.id, claimId))
    .for('update');
  if (!current) throw new ClaimError(404, NOT_FOUND);
  if (!isClaimEditable(current.status) && current.status !== 'posted') {
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: 'This TA/DA claim cannot be edited.',
    });
  }
  if (current.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [current.billedInvoiceId],
      'edit this TA/DA claim',
    );
    throw new ClaimError(409, {
      code: 'CONFLICT',
      message: 'This TA/DA claim has already been billed on a client invoice and cannot be edited.',
    });
  }
  if (current.status === 'posted') {
    await assertClaimNotSettledInTx(tx, current, 'edit');
    if (current.voucherId) {
      await assertLinkedVoucherEditableInTx(tx, current.voucherId, input.toDate);
    }
  }

  const resolved = await resolveAndValidateClaim(tx, companyId, input, current.id, {
    employeeId: current.employeeId,
    method: current.method,
    perKmRatePaise: current.perKmRatePaise,
    dailyAllowancePaise: current.dailyAllowancePaise,
  });
  const before = auditView((await loadExpenseClaim(tx, current.id))!);

  await tx
    .update(expenseClaims)
    .set({
      employeeId: input.employeeId,
      method: input.method,
      fromDate: input.fromDate,
      toDate: input.toDate,
      purpose: input.purpose,
      origin: input.origin,
      destination: input.destination,
      departmentId: input.departmentId,
      projectId: input.projectId,
      siteId: input.siteId,
      billableStatus: normalizeBillableStatus(input.billableStatus),
      clientId: input.clientId ?? null,
      narration: input.narration ?? '',
      distanceKmMilli: resolved.distanceKmMilli,
      daysMilli: resolved.daysMilli,
      perKmRatePaise: resolved.perKmRatePaise,
      dailyAllowancePaise: resolved.dailyAllowancePaise,
      totalPaise: resolved.totalPaise,
      updatedAt: new Date(),
    })
    .where(eq(expenseClaims.id, current.id));
  await replaceClaimLines(tx, companyId, current.id, resolved.linesToStore);

  let updated = (await loadExpenseClaim(tx, current.id))!;

  if (current.status === 'posted' && current.voucherId && current.paidFromLedgerId) {
    const [voucher] = await tx
      .select()
      .from(vouchers)
      .where(eq(vouchers.id, current.voucherId));
    const [settlement] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, current.paidFromLedgerId));
    const existingDebit = await tx
      .select({ ledgerId: voucherLines.ledgerId })
      .from(voucherLines)
      .where(and(eq(voucherLines.voucherId, current.voucherId), sql`${voucherLines.debitPaise} > 0`))
      .limit(1);
    const defaultExpenseLedgerId =
      existingDebit[0]?.ledgerId ??
      updated.lines.find((l) => Boolean(l.ledgerId))?.ledgerId ??
      null;
    if (voucher && settlement && defaultExpenseLedgerId) {
      await validatePeriodAndYearForPosting(
        tx,
        { ...voucher, voucherDate: updated.toDate },
        { system: true },
      );
      const lines = expenseClaimPostingLines(updated, {
        paidFromLedgerId: current.paidFromLedgerId,
        paidFromNature: settlement.nature,
        defaultExpenseLedgerId,
      });
      await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
      await tx
        .update(vouchers)
        .set({
          type: expenseClaimVoucherType(settlement.nature),
          voucherDate: updated.toDate,
          narration: expenseClaimVoucherNarration(updated),
          updatedAt: new Date(),
        })
        .where(eq(vouchers.id, voucher.id));
      await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
      await insertLines(tx, companyId, voucher.id, lines);
      await validateLinesAndDimensionsForPosting(tx, {
        ...voucher,
        voucherDate: updated.toDate,
      });
      updated = (await loadExpenseClaim(tx, current.id))!;
    }
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'claim',
    entityId: current.id,
    action: 'edit',
    actor,
    changes: diffRecords(before, auditView(updated), CLAIM_AUDIT_FIELDS),
    summary:
      current.status === 'posted' ? `Edited posted TA/DA claim ${updated.claimNumber}` : undefined,
  });
  return updated;
}

export const updateDraftClaimInTx = updateClaimInTx;

export function registerClaimRoutes(app: FastifyInstance, options: ClaimRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ClaimError) return reply.code(error.status).send(error.body);
    if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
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
    throw error;
  };

  app.get('/c/:companyId/tada-grades', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) => listEmployeeGradesInTx(tx)),
  );

  app.post('/c/:companyId/tada-grades', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const created = await withCompany(db, companyId, (tx) =>
        createEmployeeGradeInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put('/c/:companyId/tada-grades/:gradeId', allowed('edit'), async (request, reply) => {
    const params = gradeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(GRADE_NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateEmployeeGradeInTx(
          tx,
          companyId,
          params.data.gradeId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/tada-grades/:gradeId/history', allowed('view'), async (request, reply) => {
    const params = gradeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(GRADE_NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'employee_grade', params.data.gradeId),
    );
  });

  app.delete('/c/:companyId/tada-grades/:gradeId', allowed('edit'), async (request, reply) => {
    const params = gradeParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(GRADE_NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(employeeGrades)
          .where(eq(employeeGrades.id, params.data.gradeId))
          .for('update');
        if (!current) return null;
        try {
          await tx.delete(employeeGrades).where(eq(employeeGrades.id, current.id));
        } catch (err) {
          const pgCode =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          if (pgCode === '23503') {
            throw new ClaimError(409, {
              code: 'CONFLICT',
              message: 'This TA/DA grade is assigned to employees or claims and cannot be deleted.',
            });
          }
          throw err;
        }
        await recordAudit(tx, {
          companyId,
          entityType: 'employee_grade',
          entityId: current.id,
          action: 'delete',
          actor,
          summary: `Deleted TA/DA grade ${current.name}`,
        });
        return { deleted: true as const, id: current.id };
      });
      return deleted ?? reply.code(404).send(GRADE_NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/claims', allowed('view'), async (request, reply) => {
    const parsedQuery = listQuery.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the claim filter parameters.',
      } satisfies ApiErrorBody);
    }

    const { employeeId, status, limit } = parsedQuery.data;
    const effectiveLimit = limit ?? 1000;
    const scoped = isProjectScoped(request.company!.role);

    return withCompany(db, request.company!.id, async (tx) => {
      const rows = await listExpenseClaimsInTx(tx, {
        employeeId,
        status,
        limit: scoped ? undefined : effectiveLimit,
      });
      if (!scoped || rows.length === 0) return rows;
      const assigned = await assignedProjectSet(tx, request.auth!.user.id);
      return rows.filter((row) => isClaimInProjectScope(row, assigned)).slice(0, effectiveLimit);
    });
  });

  app.post('/c/:companyId/claims', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const claim = await withCompany(db, companyId, (tx) =>
        createDraftClaimInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(claim);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/claims/:claimId', allowed('view'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const claim = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadExpenseClaim(tx, params.data.claimId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isClaimInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return claim ?? reply.code(404).send(NOT_FOUND);
  });

  app.put('/c/:companyId/claims/:claimId', allowed('edit'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateDraftClaimInTx(tx, companyId, params.data.claimId, request.auth!.user, request.body),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/c/:companyId/claims/:claimId', allowed('edit'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        deleteDraftClaimInTx(tx, companyId, params.data.claimId, request.auth!.user),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/claims/:claimId/history', allowed('view'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, async (tx) => {
      if (isProjectScoped(request.company!.role)) {
        const loaded = await loadExpenseClaim(tx, params.data.claimId);
        if (!loaded) return [];
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isClaimInProjectScope(loaded, assigned)) return [];
      }
      return listAudit(tx, 'claim', params.data.claimId);
    });
  });

  app.post('/c/:companyId/claims/:claimId/post', allowed('post'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const parsed = postClaimBody.safeParse(request.body);
    const paidFromLedgerId = parsed.success ? parsed.data.paidFromLedgerId.trim() : '';
    const defaultExpenseLedgerId = parsed.success
      ? parsed.data.defaultExpenseLedgerId?.trim() || null
      : null;

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };

    try {
      return await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(expenseClaims)
          .where(eq(expenseClaims.id, params.data.claimId))
          .for('update');
        if (!current) throw new ClaimError(404, NOT_FOUND);
        if (current.status !== 'draft') {
          throw new ClaimError(409, {
            code: 'CONFLICT',
            message: 'This TA/DA claim is already posted.',
          });
        }

        const claim = (await loadExpenseClaim(tx, current.id))!;
        const closedBlock = await findClosedCostBlockInTx(tx, {
          pairs: [{ projectId: claim.projectId, siteId: claim.siteId }],
        });
        if (closedBlock) {
          throw new ClaimError(409, { code: closedBlock.code, message: closedBlock.message });
        }
        const policyRules = await listExpensePoliciesInTx(tx);
        const policyEval = evaluateClaimPolicy(claim, claim.employeeGradeId, policyRules);
        if (!policyEval.canPost) {
          throw new ClaimError(400, {
            code: 'POLICY_VIOLATION',
            message: policyEval.blockingReasons[0]!,
            fieldErrors: {
              policy: policyEval.blockingReasons.join(' '),
            },
          });
        }
        const uuid = z.uuid();
        const candidateIds = [paidFromLedgerId, defaultExpenseLedgerId].filter(
          (id): id is string => Boolean(id) && uuid.safeParse(id).success,
        );
        const foundRows = candidateIds.length
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, candidateIds))
          : [];
        const ledgersById = new Map(foundRows.map((row) => [row.id, row]));

        const settlement = ledgersById.get(paidFromLedgerId);
        const defaultExp = defaultExpenseLedgerId
          ? ledgersById.get(defaultExpenseLedgerId)
          : undefined;
        const fieldErrors = validateExpenseClaimPosting(claim, {
          paidFromLedgerId: settlement ? paidFromLedgerId : '',
          paidFromNature: settlement?.nature ?? 'expense',
          defaultExpenseLedgerId: defaultExp ? defaultExpenseLedgerId : null,
          defaultExpenseNature: defaultExp?.nature ?? null,
        });
        if (Object.keys(fieldErrors).length > 0) {
          throw new ClaimError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose the ledgers to post the TA/DA claim to.',
            fieldErrors,
          });
        }

        const voucherType = expenseClaimVoucherType(settlement!.nature);
        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: voucherType,
          status: 'draft',
          voucherDate: claim.toDate,
          narration: expenseClaimVoucherNarration(claim),
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          expenseClaimPostingLines(claim, {
            paidFromLedgerId,
            paidFromNature: settlement!.nature,
            defaultExpenseLedgerId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, attempt);

        await tx
          .update(expenseClaims)
          .set({
            status: 'posted',
            paidFromLedgerId,
            voucherId,
            updatedAt: new Date(),
          })
          .where(eq(expenseClaims.id, claim.id));

        await recordAudit(tx, {
          companyId,
          entityType: 'claim',
          entityId: claim.id,
          action: 'post',
          actor,
          summary: `Posted as voucher ${number}`,
          changes: [
            {
              field: 'status',
              label: 'Status',
              before: CLAIM_STATUS_LABELS.draft,
              after: CLAIM_STATUS_LABELS.posted,
            },
          ],
        });

        return (await loadExpenseClaim(tx, claim.id))!;
      });
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then post again.`,
        } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  app.post(
    '/c/:companyId/claims/:claimId/settle-advance',
    allowed('post'),
    async (request, reply) => {
      const params = claimParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const parsed = settleClaimAdvanceBody.safeParse(request.body);
      const advanceId = parsed.success ? parsed.data.advanceId.trim() : '';
      const defaultExpenseLedgerId = parsed.success
        ? parsed.data.defaultExpenseLedgerId?.trim() || null
        : null;
      const payableLedgerId = parsed.success ? parsed.data.payableLedgerId?.trim() || null : null;

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const attempt = { number: '' };

      try {
        return await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(expenseClaims)
            .where(eq(expenseClaims.id, params.data.claimId))
            .for('update');
          if (!current) throw new ClaimError(404, NOT_FOUND);

          const assigned = isProjectScoped(request.company!.role)
            ? await assignedProjectSet(tx, actor.id)
            : null;
          if (assigned && !isClaimInProjectScope(current, assigned)) {
            throw new ClaimError(404, NOT_FOUND);
          }

          if (current.status !== 'draft') {
            throw new ClaimError(409, {
              code: 'CONFLICT',
              message: 'This TA/DA claim is already posted.',
            });
          }

          const claim = (await loadExpenseClaim(tx, current.id))!;
          const policyRules = await listExpensePoliciesInTx(tx);
          const policyEval = evaluateClaimPolicy(claim, claim.employeeGradeId, policyRules);
          if (!policyEval.canPost) {
            throw new ClaimError(400, {
              code: 'POLICY_VIOLATION',
              message: policyEval.blockingReasons[0]!,
              fieldErrors: {
                policy: policyEval.blockingReasons.join(' '),
              },
            });
          }
          const uuid = z.uuid();

          const [advanceRow] =
            advanceId && uuid.safeParse(advanceId).success
              ? await tx
                  .select()
                  .from(employeeAdvances)
                  .where(eq(employeeAdvances.id, advanceId))
                  .for('update')
              : [];

          let advanceFieldError: string | null = null;
          if (!advanceId) {
            advanceFieldError = 'Select an open employee advance to apply.';
          } else if (
            !advanceRow ||
            (assigned && !isAdvanceInProjectScope({ projectId: advanceRow.projectId }, assigned))
          ) {
            advanceFieldError = 'Choose an employee advance from this company.';
          } else if (advanceRow.employeeId !== current.employeeId) {
            advanceFieldError = 'Selected advance belongs to a different employee.';
          } else if (advanceOutstanding(advanceRow.amountPaise, advanceRow.settledPaise) <= 0) {
            advanceFieldError = 'Selected advance is already fully settled.';
          }

          const availablePaise =
            advanceRow && !advanceFieldError
              ? advanceOutstanding(advanceRow.amountPaise, advanceRow.settledPaise)
              : 0;
          const calc = computeAdvanceSettlement(availablePaise, claim.totalPaise);

          const candidateLedgerIds = [defaultExpenseLedgerId, payableLedgerId].filter(
            (id): id is string => Boolean(id) && uuid.safeParse(id).success,
          );
          const foundLedgers = candidateLedgerIds.length
            ? await tx
                .select({ id: ledgers.id, nature: ledgers.nature })
                .from(ledgers)
                .where(inArray(ledgers.id, candidateLedgerIds))
            : [];
          const ledgersById = new Map(foundLedgers.map((row) => [row.id, row]));

          const defaultExp = defaultExpenseLedgerId
            ? ledgersById.get(defaultExpenseLedgerId)
            : undefined;
          const payableLed = payableLedgerId ? ledgersById.get(payableLedgerId) : undefined;

          const fieldErrors = validateClaimAdvanceSettlement(claim, calc, {
            advanceId: advanceRow && !advanceFieldError ? advanceRow.id : '',
            defaultExpenseLedgerId: defaultExp ? defaultExpenseLedgerId : null,
            defaultExpenseNature: defaultExp?.nature ?? null,
            payableLedgerId: payableLed ? payableLedgerId : null,
            payableNature: payableLed?.nature ?? null,
          });
          if (advanceFieldError) {
            fieldErrors.advanceId = advanceFieldError;
          }
          if (Object.keys(fieldErrors).length > 0) {
            throw new ClaimError(400, {
              code: 'VALIDATION_FAILED',
              message: firstErrorMessage(fieldErrors, 'Check the advance settlement details.'),
              fieldErrors,
            });
          }

          const beforeAdvance = (await loadEmployeeAdvance(tx, advanceRow!.id))!;
          const voucherDate =
            claim.toDate >= advanceRow!.advanceDate ? claim.toDate : advanceRow!.advanceDate;
          const voucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'journal',
            status: 'draft',
            voucherDate,
            narration: claimAdvanceSettlementNarration(claim, advanceRow!.advanceNumber, calc),
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            claimAdvanceSettlementPostingLines(claim, advanceRow!, calc, {
              defaultExpenseLedgerId,
              payableLedgerId,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const voucherNumber = await postDraft(tx, draft!, actor, attempt);

          const settledAt = new Date();
          await tx.insert(advanceSettlements).values({
            id: uuidv7(),
            companyId,
            advanceId: advanceRow!.id,
            claimId: claim.id,
            employeeId: claim.employeeId,
            appliedPaise: calc.appliedPaise,
            returnDuePaise: calc.returnDuePaise,
            reimbursementPayablePaise: calc.reimbursementPayablePaise,
            voucherId,
            settledAt,
            createdBy: actor.id,
          });

          await tx
            .update(employeeAdvances)
            .set({
              settledPaise: advanceRow!.settledPaise + calc.appliedPaise,
            })
            .where(eq(employeeAdvances.id, advanceRow!.id));

          const nextStatus: ClaimStatus =
            calc.reimbursementPayablePaise === 0 ? 'settled' : 'posted';

          if (calc.reimbursementPayablePaise === 0) {
            await tx
              .update(expenseClaims)
              .set({
                status: 'settled',
                paidFromLedgerId: advanceRow!.advanceLedgerId,
                voucherId,
                settledFromLedgerId: advanceRow!.advanceLedgerId,
                settlementVoucherId: voucherId,
                settlementDate: voucherDate,
                settlementMode: null,
                settlementReference: '',
                settledAt,
                updatedAt: settledAt,
              })
              .where(eq(expenseClaims.id, claim.id));
          } else {
            await tx
              .update(expenseClaims)
              .set({
                status: 'posted',
                paidFromLedgerId: payableLedgerId!,
                voucherId,
                updatedAt: settledAt,
              })
              .where(eq(expenseClaims.id, claim.id));
          }

          const afterAdvance = (await loadEmployeeAdvance(tx, advanceRow!.id))!;
          const outcomeSummary =
            calc.returnDuePaise > 0
              ? `${formatPaise(calc.appliedPaise)} applied from ${advanceRow!.advanceNumber}, ${formatPaise(calc.returnDuePaise)} to return`
              : calc.reimbursementPayablePaise > 0
                ? `${formatPaise(calc.appliedPaise)} applied from ${advanceRow!.advanceNumber}, ${formatPaise(calc.reimbursementPayablePaise)} reimbursement payable`
                : `${formatPaise(calc.appliedPaise)} applied from ${advanceRow!.advanceNumber}`;

          await recordAudit(tx, {
            companyId,
            entityType: 'claim',
            entityId: claim.id,
            action: 'post',
            actor,
            summary: `Settled against ${advanceRow!.advanceNumber} as voucher ${voucherNumber} (${outcomeSummary})`,
            changes: [
              {
                field: 'status',
                label: 'Status',
                before: CLAIM_STATUS_LABELS.draft,
                after: CLAIM_STATUS_LABELS[nextStatus],
              },
            ],
          });

          await recordAudit(tx, {
            companyId,
            entityType: 'employee_advance',
            entityId: advanceRow!.id,
            action: 'edit',
            actor,
            changes: diffRecords(
              employeeAdvanceAuditView(beforeAdvance),
              employeeAdvanceAuditView(afterAdvance),
              EMPLOYEE_ADVANCE_AUDIT_FIELDS,
            ),
            summary: `Applied ${formatPaise(calc.appliedPaise)} against TA/DA claim ${claim.claimNumber} (voucher ${voucherNumber})`,
          });

          return (await loadExpenseClaim(tx, claim.id))!;
        });
      } catch (error) {
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
          return reply.code(409).send({
            code: 'DUPLICATE_VOUCHER_NUMBER',
            message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then post again.`,
          } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.post('/c/:companyId/claims/:claimId/settle', allowed('post'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const parsed = settleClaimBody.safeParse(request.body);
    const settlementDate = parsed.success ? parsed.data.settlementDate.trim() : '';
    const settledFromLedgerId = parsed.success
      ? parsed.data.settledFromLedgerId?.trim() || null
      : null;
    const rawMode = parsed.success ? parsed.data.mode?.trim() || null : null;
    const reference = parsed.success ? parsed.data.reference.trim() : '';
    const narration = parsed.success ? parsed.data.narration.trim() : '';

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };

    try {
      return await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(expenseClaims)
          .where(eq(expenseClaims.id, params.data.claimId))
          .for('update');
        if (!current) throw new ClaimError(404, NOT_FOUND);
        if (current.status !== 'posted') {
          throw new ClaimError(409, {
            code: 'CONFLICT',
            message:
              current.status === 'settled'
                ? 'This TA/DA claim is already settled.'
                : 'Post the TA/DA claim before settling it.',
          });
        }

        const claim = (await loadExpenseClaim(tx, current.id))!;
        const paidFromNature = claim.paidFromLedgerNature ?? 'liability';
        const uuid = z.uuid();

        let settledFromRow: { id: string; nature: (typeof ledgers.$inferSelect)['nature'] } | null =
          null;
        if (settledFromLedgerId && uuid.safeParse(settledFromLedgerId).success) {
          const [found] = await tx
            .select({ id: ledgers.id, nature: ledgers.nature })
            .from(ledgers)
            .where(eq(ledgers.id, settledFromLedgerId));
          settledFromRow = found ?? null;
        }

        const settlementInput: ExpenseClaimSettlementInput = {
          settlementDate,
          settledFromLedgerId,
          mode: (rawMode as PaymentMode | null) ?? null,
          reference,
          narration,
        };

        const fieldErrors = validateExpenseClaimSettlement(settlementInput, {
          claimFromDate: claim.fromDate,
          paidFromNature,
          settledFromLedgerId: settledFromRow ? settledFromRow.id : null,
          settledFromNature: settledFromRow?.nature ?? null,
        });
        if (Object.keys(fieldErrors).length > 0) {
          throw new ClaimError(400, {
            code: 'VALIDATION_FAILED',
            message: firstErrorMessage(fieldErrors, 'Check the settlement details.'),
            fieldErrors,
          });
        }

        const resolvedMode: PaymentMode | null = rawMode && isPaymentMode(rawMode) ? rawMode : null;
        let settlementVoucherId: string | null = current.voucherId;
        let auditSummary = claim.voucher?.number
          ? `Marked settled against voucher ${claim.voucher.number}`
          : 'Marked settled';

        const remainingPayablePaise = claimSettlementPayablePaise(claim);
        let paymentVoucherNumber: string | null = null;
        if (paidFromNature === 'liability' && remainingPayablePaise > 0) {
          const voucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'payment',
            status: 'draft',
            voucherDate: settlementDate,
            narration: expenseClaimSettlementNarration(claim, {
              mode: resolvedMode,
              reference,
              narration,
            }),
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            expenseClaimSettlementLines({
              employeeId: claim.employeeId,
              payableLedgerId: claim.paidFromLedgerId!,
              settledFromLedgerId: settledFromRow!.id,
              amountPaise: remainingPayablePaise,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const number = await postDraft(tx, draft!, actor, attempt);
          settlementVoucherId = voucherId;
          paymentVoucherNumber = number;
          auditSummary = `Settled via payment voucher ${number}`;
        }

        await tx
          .update(expenseClaims)
          .set({
            status: 'settled',
            settledFromLedgerId:
              paidFromNature === 'liability' ? settledFromRow!.id : claim.paidFromLedgerId,
            settlementVoucherId,
            settlementDate,
            settlementMode: resolvedMode,
            settlementReference: reference,
            settledAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(expenseClaims.id, claim.id));

        if (
          paidFromNature === 'liability' &&
          remainingPayablePaise > 0 &&
          resolvedMode &&
          settlementVoucherId &&
          paymentVoucherNumber
        ) {
          await insertReimbursementPaymentRecordInTx(tx, {
            companyId,
            employeeId: claim.employeeId,
            paymentDate: settlementDate,
            mode: resolvedMode,
            reference,
            paidFromLedgerId: settledFromRow!.id,
            narration,
            voucherId: settlementVoucherId,
            voucherNumber: paymentVoucherNumber,
            actor,
            claims: [{ claimId: claim.id, amountPaise: remainingPayablePaise }],
          });
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'claim',
          entityId: claim.id,
          action: 'pay',
          actor,
          summary: auditSummary,
          changes: [
            {
              field: 'status',
              label: 'Status',
              before: CLAIM_STATUS_LABELS.posted,
              after: CLAIM_STATUS_LABELS.settled,
            },
          ],
        });

        return (await loadExpenseClaim(tx, claim.id))!;
      });
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then settle again.`,
        } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  if (!files) return;

  const claimExists = async (tx: Transaction, claimId: string) =>
    (
      await tx
        .select({ id: expenseClaims.id })
        .from(expenseClaims)
        .where(eq(expenseClaims.id, claimId))
    ).length > 0;

  app.get('/c/:companyId/claims/:claimId/attachments', allowed('view'), async (request, reply) => {
    const params = claimParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const list = await withCompany(db, request.company!.id, async (tx) =>
      (await claimExists(tx, params.data.claimId))
        ? listAttachments(tx, 'claim', params.data.claimId)
        : null,
    );
    return list ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(
    '/c/:companyId/claims/:claimId/attachments',
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = claimParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const claimId = params.data.claimId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await claimExists(tx, claimId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'claim', entityId: claimId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'claim',
          entityId: claimId,
          action: 'upload',
          actor,
          summary: `Attached ${upload.fileName}`,
        });
        return attachment;
      });
      return stored ? reply.code(201).send(stored) : reply.code(404).send(NOT_FOUND);
    },
  );

  /**
   * Uploads a receipt attachment and links it directly to the given expense line (`lineNo`) on a
   * draft or returned TA/DA claim, clearing the line's missing-receipt flag immediately.
   */
  app.post(
    '/c/:companyId/claims/:claimId/lines/:lineNo/receipt',
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = lineReceiptParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const { claimId, lineNo } = params.data;

      try {
        const result = await withCompany(
          db,
          companyId,
          async (tx): Promise<{ claim: ExpenseClaim; attachment: StoredDocument } | null> => {
            const [current] = await tx
              .select()
              .from(expenseClaims)
              .where(eq(expenseClaims.id, claimId))
              .for('update');
            if (!current) return null;
            if (!isClaimEditable(current.status)) {
              throw new ClaimError(409, {
                code: 'CONFLICT',
                message:
                  'Receipts on lines can only be changed while the claim is in draft or returned for correction.',
              });
            }
            if (current.method !== 'actual') {
              throw new ClaimError(409, {
                code: 'CONFLICT',
                message: 'Receipts are only attached to lines on actual-bill TA/DA claims.',
              });
            }

            const [line] = await tx
              .select({ id: expenseClaimLines.id })
              .from(expenseClaimLines)
              .where(
                and(eq(expenseClaimLines.claimId, claimId), eq(expenseClaimLines.lineNo, lineNo)),
              );
            if (!line) {
              throw new ClaimError(404, {
                code: 'NOT_FOUND',
                message: `Expense line ${lineNo} was not found on this claim.`,
              });
            }

            const attachment = await storeAttachment(
              tx,
              files,
              { companyId, entityType: 'claim', entityId: claimId, actor },
              upload,
            );

            await tx
              .update(expenseClaimLines)
              .set({ receiptAttachmentId: attachment.id })
              .where(eq(expenseClaimLines.id, line.id));
            await tx
              .update(expenseClaims)
              .set({ updatedAt: new Date() })
              .where(eq(expenseClaims.id, claimId));

            await recordAudit(tx, {
              companyId,
              entityType: 'claim',
              entityId: claimId,
              action: 'upload',
              actor,
              summary: `Attached receipt ${upload.fileName} to line ${lineNo}`,
            });

            return {
              claim: (await loadExpenseClaim(tx, claimId))!,
              attachment,
            };
          },
        );
        return result ? reply.code(201).send(result) : reply.code(404).send(NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.get(
    '/c/:companyId/claims/:claimId/attachments/:attachmentId/content',
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'claim', params.data.claimId, params.data.attachmentId),
      );
      if (!content) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return reply.header('cache-control', 'no-store').send(content);
    },
  );
}
