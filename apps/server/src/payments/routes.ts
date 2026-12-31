import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { billWithheldPaise } from '../bills/withheld';
import { and, asc, desc, eq, gt, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  attachments,
  billLines,
  bills,
  debitNotes,
  invoices,
  labourAttendance,
  ledgers,
  parties,
  partyNettings,
  paymentAllocations,
  projects,
  supplierPayments,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  formatPaise,
  inactivePartyMessage,
  partyLabel,
  paymentAdvanceAdjustmentPostingLines,
  paymentAdvanceRemaining,
  paymentGrandTotal,
  paymentModeLabel,
  paymentPostingLines,
  paymentTotal,
  supplierPaymentToBillableCostItem,
  validatePayment,
  validatePaymentAdvanceAdjustment,
  type BillableCostItem,
  type OpenBill,
  type PayableBill,
  type Payment,
  type PaymentAdvanceAdjustment,
  type PaymentAdvanceAdjustmentInput,
  type PaymentInput,
  type PaymentSummary,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import {
  decodeUpload,
  deleteAttachment,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { listAudit, recordAudit } from '../audit/audit';
import { duplicateChequeWarningsInTx } from '../banking/cheques';
import { ensureStarterLedgerInTx } from '../chart/chart';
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
  isNotReversedVoucher,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
import { findClosedCostBlockInTx } from '../projects/routes';
import {
  assertBilledInvoiceNotPeriodLockedInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
export interface PaymentRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const allocationItem = z.object({
  billId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
});

const paymentBody = z.object({
  partyId: z.string().max(100).default(''),
  paymentDate: z.string().max(30).default(''),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  bankReference: z.string().max(200).default(''),
  chequeDate: z.string().max(30).nullable().optional(),
  paidFromLedgerId: z.string().max(100).default(''),
  narration: z.string().max(2000).default(''),
  allocations: z.array(allocationItem).max(200).default([]),
  advancePaise: z.number().default(0),
  advanceLedgerId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  isBillable: z.boolean().optional(),
});
const adjustAdvanceBody = z.object({
  adjustmentDate: z.string().max(30).default(''),
  narration: z.string().max(2000).default(''),
  allocations: z.array(allocationItem).max(200).default([]),
});
const paymentParams = z.object({ paymentId: z.uuid() });
const attachmentParams = paymentParams.extend({ attachmentId: z.uuid() });
const openBillsQuery = z.object({ partyId: z.uuid() });
const listPaymentsQuery = z.object({
  partyId: z.uuid().optional(),
  unadjustedAdvanceOnly: z.enum(['true', 'false']).optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Payment not found.' };
const PAYABLE_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new PaymentError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.allocations ??
      errors.advancePaise ??
      errors.advanceLedgerId ??
      errors.partyId ??
      'Check the highlighted fields.',
    fieldErrors: errors,
  });

const conflict = (message: string) => new PaymentError(409, { code: 'CONFLICT', message });

function parsePayment(body: unknown): PaymentInput {
  const parsed = paymentBody.safeParse(body);
  if (!parsed.success) {
    return {
      partyId: '',
      paymentDate: '',
      mode: '' as PaymentInput['mode'],
      reference: '',
      bankReference: '',
      chequeDate: null,
      paidFromLedgerId: '',
      narration: '',
      allocations: [],
      advancePaise: 0,
      advanceLedgerId: null,
    };
  }
  const rawChequeDate = parsed.data.chequeDate?.trim() || null;
  const rawAdvanceLedgerId = parsed.data.advanceLedgerId?.trim() || null;
  const rawProjectId = parsed.data.projectId?.trim() || null;
  return {
    ...parsed.data,
    mode: parsed.data.mode as PaymentInput['mode'],
    reference: parsed.data.reference.trim(),
    bankReference: parsed.data.bankReference.trim(),
    chequeDate: parsed.data.mode === 'cheque' ? rawChequeDate : null,
    narration: parsed.data.narration.trim(),
    advancePaise: parsed.data.advancePaise,
    advanceLedgerId: rawAdvanceLedgerId,
    projectId: rawProjectId,
    isBillable: Boolean(parsed.data.isBillable),
  };
}

function parseAdvanceAdjustment(body: unknown): PaymentAdvanceAdjustmentInput {
  const parsed = adjustAdvanceBody.safeParse(body);
  if (!parsed.success) {
    return { adjustmentDate: '', narration: '', allocations: [] };
  }
  return {
    adjustmentDate: parsed.data.adjustmentDate.trim(),
    narration: parsed.data.narration.trim(),
    allocations: parsed.data.allocations,
  };
}

async function resolveSupplierAdvanceLedgerInTx(
  tx: Transaction,
  companyId: string,
  requestedLedgerId: string | null | undefined,
  paidFromLedgerId: string,
): Promise<string> {
  const uuid = z.uuid();
  if (requestedLedgerId) {
    const [row] = uuid.safeParse(requestedLedgerId).success
      ? await tx
          .select({ id: ledgers.id, nature: ledgers.nature })
          .from(ledgers)
          .where(eq(ledgers.id, requestedLedgerId))
      : [];
    if (row?.nature !== 'asset') {
      throw invalid({ advanceLedgerId: 'Choose an asset ledger for supplier advances.' });
    }
    if (row.id === paidFromLedgerId) {
      throw invalid({
        advanceLedgerId: 'Choose an advance ledger separate from the cash or bank ledger.',
      });
    }
    return row.id;
  }

  const assetLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name })
    .from(ledgers)
    .where(eq(ledgers.nature, 'asset'));
  const eligible = assetLedgers.filter((ledger) => ledger.id !== paidFromLedgerId);
  const picked =
    eligible.find((ledger) =>
      /supplier\s+advance|advance.*supplier|contractor\s+advance/i.test(ledger.name),
    ) ??
    eligible.find((ledger) => ledger.name.toLowerCase() === 'site advances') ??
    eligible.find((ledger) => /site\s+advance|mobilisation\s+advance/i.test(ledger.name));
  if (picked) return picked.id;

  const starter = await ensureStarterLedgerInTx(tx, companyId, 'Site Advances');
  if (starter.id === paidFromLedgerId) {
    throw invalid({
      advanceLedgerId: 'Choose an advance ledger separate from the cash or bank ledger.',
    });
  }
  return starter.id;
}

/**
 * Posted bills with what is still owed on each, and the payable ledger their posting credited.
 * Pass `lock` inside a payment so two payments cannot both settle the same balance.
 */
async function openBills(tx: Transaction, where: SQL | undefined, lock = false) {
  const query = tx
    .select({
      billId: bills.id,
      partyId: bills.partyId,
      supplierInvoiceNumber: bills.supplierInvoiceNumber,
      invoiceDate: bills.invoiceDate,
      dueDate: bills.dueDate,
      totalPaise: bills.totalPaise,
      tdsPaise: billWithheldPaise,
      voucherId: bills.voucherId,
    })
    .from(bills)
    .where(and(eq(bills.status, 'posted'), where))
    .orderBy(asc(bills.dueDate), asc(bills.invoiceDate));
  const rows = lock ? await query.for('update') : await query;
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.billId);
  const [paid, notes, netted, payables, lineProjects, attendanceRows] = await Promise.all([
    tx
      .select({
        billId: paymentAllocations.billId,
        paidPaise: sql<number>`sum(${paymentAllocations.amountPaise})`.mapWith(Number),
      })
      .from(paymentAllocations)
      .where(inArray(paymentAllocations.billId, ids))
      .groupBy(paymentAllocations.billId),
    tx
      .select({
        billId: debitNotes.billId,
        notePaise: sql<number>`sum(${debitNotes.totalPaise})`.mapWith(Number),
      })
      .from(debitNotes)
      .where(inArray(debitNotes.billId, ids))
      .groupBy(debitNotes.billId),
    tx
      .select({
        billId: partyNettings.billId,
        nettedPaise: sql<number>`sum(${partyNettings.amountPaise})`.mapWith(Number),
      })
      .from(partyNettings)
      .where(and(inArray(partyNettings.billId, ids), eq(partyNettings.status, 'posted')))
      .groupBy(partyNettings.billId),
    tx
      .select({ voucherId: voucherLines.voucherId, ledgerId: voucherLines.ledgerId })
      .from(voucherLines)
      .innerJoin(bills, eq(bills.voucherId, voucherLines.voucherId))
      .where(
        and(
          inArray(bills.id, ids),
          gt(voucherLines.creditPaise, 0),
          eq(voucherLines.partyId, bills.partyId),
        ),
      ),
    tx
      .select({ billId: billLines.billId, projectName: projects.name })
      .from(billLines)
      .innerJoin(projects, eq(projects.id, billLines.projectId))
      .where(inArray(billLines.billId, ids)),
    tx
      .select({
        billId: labourAttendance.billedBillId,
        projectName: projects.name,
        workers: labourAttendance.workers,
        hoursCenti: labourAttendance.hoursCenti,
      })
      .from(labourAttendance)
      .leftJoin(projects, eq(projects.id, labourAttendance.projectId))
      .where(inArray(labourAttendance.billedBillId, ids)),
  ]);
  const projectNamesByBill = new Map<string, Set<string>>();
  for (const line of lineProjects) {
    if (!line.projectName) continue;
    const set = projectNamesByBill.get(line.billId) ?? new Set<string>();
    set.add(line.projectName);
    projectNamesByBill.set(line.billId, set);
  }
  const labourByBill = new Map<string, { workers: number; hoursCenti: number }>();
  for (const entry of attendanceRows) {
    if (!entry.billId) continue;
    if (entry.projectName) {
      const set = projectNamesByBill.get(entry.billId) ?? new Set<string>();
      set.add(entry.projectName);
      projectNamesByBill.set(entry.billId, set);
    }
    const current = labourByBill.get(entry.billId) ?? { workers: 0, hoursCenti: 0 };
    current.workers += entry.workers;
    current.hoursCenti += entry.hoursCenti;
    labourByBill.set(entry.billId, current);
  }
  return rows.map((row): OpenBill => {
    const paidPaise = paid.find((entry) => entry.billId === row.billId)?.paidPaise ?? 0;
    const projectNames = projectNamesByBill.get(row.billId);
    const labour = labourByBill.get(row.billId);
    return {
      billId: row.billId,
      partyId: row.partyId,
      supplierInvoiceNumber: row.supplierInvoiceNumber,
      invoiceDate: row.invoiceDate,
      dueDate: row.dueDate,
      totalPaise: row.totalPaise,
      paidPaise,
      outstandingPaise:
        row.totalPaise -
        row.tdsPaise -
        (notes.find((entry) => entry.billId === row.billId)?.notePaise ?? 0) -
        paidPaise -
        (netted.find((entry) => entry.billId === row.billId)?.nettedPaise ?? 0),
      payableLedgerId: payables.find((line) => line.voucherId === row.voucherId)?.ledgerId ?? '',
      projectName: projectNames && projectNames.size > 0 ? [...projectNames].join(', ') : null,
      totalLabours: labour ? labour.workers : null,
      totalHoursCenti: labour ? labour.hoursCenti : null,
    };
  });
}

const paymentAdvanceAdjustedPaise =
  sql<number>`coalesce((select sum(pa.amount_paise) from payment_allocations pa where pa.payment_id = "supplier_payments"."id" and pa.is_advance_adjustment = true), 0)`.mapWith(
    Number,
  );

const adjVoucherAlias = alias(vouchers, 'payment_advance_adj_voucher');
const billedInvoiceAlias = alias(invoices, 'payment_billed_invoice');
const clientPartyAlias = alias(parties, 'payment_project_client');

const summaryColumns = {
  payment: supplierPayments,
  partyCode: parties.code,
  partyName: parties.name,
  voucherNumber: vouchers.number,
  advanceAdjustedPaise: paymentAdvanceAdjustedPaise,
  projectName: projects.name,
  billedInvoiceNumber: billedInvoiceAlias.invoiceNumber,
};

async function loadPaymentAttachmentCounts(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (paymentIds.length === 0) return counts;
  const rows = await tx
    .select({ entityId: attachments.entityId })
    .from(attachments)
    .where(
      and(eq(attachments.entityType, 'payment'), inArray(attachments.entityId, [...paymentIds])),
    );
  for (const row of rows) {
    counts.set(row.entityId, (counts.get(row.entityId) ?? 0) + 1);
  }
  return counts;
}

const toSummary = ({
  payment,
  partyCode,
  partyName,
  voucherNumber,
  advanceAdjustedPaise = 0,
  attachmentCount = 0,
  projectName = null,
  billedInvoiceNumber = null,
}: {
  payment: typeof supplierPayments.$inferSelect;
  partyCode: string;
  partyName: string;
  voucherNumber: string | null;
  advanceAdjustedPaise?: number;
  attachmentCount?: number;
  projectName?: string | null;
  billedInvoiceNumber?: string | null;
}): PaymentSummary => ({
  id: payment.id,
  partyId: payment.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  paymentDate: payment.paymentDate,
  mode: payment.mode,
  reference: payment.reference,
  bankReference: payment.bankReference,
  chequeDate: payment.chequeDate,
  attachmentCount,
  amountPaise: payment.amountPaise,
  billPaymentPaise: payment.amountPaise - payment.advancePaise,
  advancePaise: payment.advancePaise,
  advanceAdjustedPaise,
  advanceRemainingPaise: paymentAdvanceRemaining(payment.advancePaise, advanceAdjustedPaise),
  projectId: payment.projectId ?? null,
  projectName,
  isBillable: Boolean(payment.isBillable),
  billedInvoiceId: payment.billedInvoiceId ?? null,
  billedInvoiceNumber,
  voucher: { id: payment.voucherId, number: voucherNumber },
});

export async function listBillableSupplierPaymentItemsInTx(
  tx: Transaction,
  options?: { assignedProjects?: ReadonlySet<string> | null; paymentIds?: readonly string[] },
): Promise<BillableCostItem[]> {
  const conditions = [isNotNull(supplierPayments.projectId), isNotReversedVoucher(supplierPayments.voucherId)];
  if (options?.paymentIds) {
    if (options.paymentIds.length === 0) return [];
    conditions.push(inArray(supplierPayments.id, [...options.paymentIds]));
  } else {
    conditions.push(eq(supplierPayments.isBillable, true));
  }
  const rows = await tx
    .select({
      payment: supplierPayments,
      partyCode: parties.code,
      partyName: parties.name,
      voucherNumber: vouchers.number,
      projectName: projects.name,
      clientId: projects.clientId,
      clientCode: clientPartyAlias.code,
      clientName: clientPartyAlias.name,
      billedInvoiceNumber: billedInvoiceAlias.invoiceNumber,
    })
    .from(supplierPayments)
    .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
    .innerJoin(projects, eq(projects.id, supplierPayments.projectId))
    .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
    .leftJoin(clientPartyAlias, eq(clientPartyAlias.id, projects.clientId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, supplierPayments.billedInvoiceId))
    .where(and(...conditions))
    .orderBy(desc(supplierPayments.paymentDate), desc(supplierPayments.createdAt));

  const items: BillableCostItem[] = [];
  for (const row of rows) {
    if (options?.assignedProjects && row.payment.projectId && !options.assignedProjects.has(row.payment.projectId)) {
      continue;
    }
    const item = supplierPaymentToBillableCostItem(
      {
        id: row.payment.id,
        partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
        paymentDate: row.payment.paymentDate,
        reference: row.payment.reference,
        narration: row.payment.narration,
        amountPaise: row.payment.amountPaise,
        advancePaise: row.payment.advancePaise,
        projectId: row.payment.projectId,
        isBillable: row.payment.isBillable,
        billedInvoiceId: row.payment.billedInvoiceId,
        billedInvoiceNumber: row.billedInvoiceNumber ?? null,
        voucher: { id: row.payment.voucherId, number: row.voucherNumber },
      },
      {
        name: row.projectName,
        clientId: row.clientId ?? null,
        clientName: row.clientCode && row.clientName ? partyLabel({ code: row.clientCode, name: row.clientName }) : (row.clientName ?? null),
      },
    );
    if (item) items.push(item);
  }
  return items;
}

export async function loadPayment(tx: Transaction, paymentId: string): Promise<Payment | null> {
  const [row] = await tx
    .select({ ...summaryColumns, paidFromLedgerName: ledgers.name })
    .from(supplierPayments)
    .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
    .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
    .innerJoin(ledgers, eq(ledgers.id, supplierPayments.paidFromLedgerId))
    .leftJoin(projects, eq(projects.id, supplierPayments.projectId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, supplierPayments.billedInvoiceId))
    .where(eq(supplierPayments.id, paymentId));
  if (!row) return null;
  const [[advanceLedger], allocations, adjustmentRows, attachmentCounts] = await Promise.all([
    row.payment.advanceLedgerId
      ? tx
          .select({ name: ledgers.name })
          .from(ledgers)
          .where(eq(ledgers.id, row.payment.advanceLedgerId))
      : Promise.resolve([]),
    tx
      .select({
        billId: paymentAllocations.billId,
        amountPaise: paymentAllocations.amountPaise,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        invoiceDate: bills.invoiceDate,
        billTotalPaise: bills.totalPaise,
      })
      .from(paymentAllocations)
      .innerJoin(bills, eq(bills.id, paymentAllocations.billId))
      .where(
        and(
          eq(paymentAllocations.paymentId, paymentId),
          eq(paymentAllocations.isAdvanceAdjustment, false),
        ),
      )
      .orderBy(asc(bills.dueDate), asc(bills.invoiceDate)),
    tx
      .select({
        id: paymentAllocations.id,
        billId: paymentAllocations.billId,
        amountPaise: paymentAllocations.amountPaise,
        adjustmentDate: paymentAllocations.adjustmentDate,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        invoiceDate: bills.invoiceDate,
        billTotalPaise: bills.totalPaise,
        voucherId: paymentAllocations.voucherId,
        voucherNumber: adjVoucherAlias.number,
      })
      .from(paymentAllocations)
      .innerJoin(bills, eq(bills.id, paymentAllocations.billId))
      .leftJoin(adjVoucherAlias, eq(adjVoucherAlias.id, paymentAllocations.voucherId))
      .where(
        and(
          eq(paymentAllocations.paymentId, paymentId),
          eq(paymentAllocations.isAdvanceAdjustment, true),
        ),
      )
      .orderBy(asc(paymentAllocations.adjustmentDate), asc(paymentAllocations.allocatedAt)),
    loadPaymentAttachmentCounts(tx, [paymentId]),
  ]);
  const advanceAdjustments: PaymentAdvanceAdjustment[] = adjustmentRows.map((adj) => ({
    id: adj.id,
    billId: adj.billId,
    amountPaise: adj.amountPaise,
    adjustmentDate: adj.adjustmentDate ?? row.payment.paymentDate,
    supplierInvoiceNumber: adj.supplierInvoiceNumber,
    invoiceDate: adj.invoiceDate,
    billTotalPaise: adj.billTotalPaise,
    voucher: { id: adj.voucherId ?? row.payment.voucherId, number: adj.voucherNumber ?? null },
  }));
  return {
    ...toSummary({ ...row, attachmentCount: attachmentCounts.get(paymentId) ?? 0 }),
    paidFromLedgerId: row.payment.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName,
    advanceLedgerId: row.payment.advanceLedgerId,
    advanceLedgerName: advanceLedger?.name ?? null,
    narration: row.payment.narration,
    createdAt: row.payment.createdAt.toISOString(),
    allocations,
    advanceAdjustments,
  };
}

function defaultPaymentNarration(
  partyName: string,
  settledNumbers: string[],
  advancePaise: number,
): string {
  if (settledNumbers.length === 0) {
    return `Advance payment to ${partyName} (${formatPaise(advancePaise)})`;
  }
  const against = `Paid ${partyName} against ${settledNumbers.join(', ')}`;
  return advancePaise > 0 ? `${against} + ${formatPaise(advancePaise)} advance` : against;
}

export async function deletePaymentInTx(
  tx: Transaction,
  companyId: string,
  paymentId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(supplierPayments)
    .where(eq(supplierPayments.id, paymentId))
    .for('update');
  if (!current) return null;
  await assertBilledInvoiceNotPeriodLockedInTx(
    tx,
    actor,
    [current.billedInvoiceId],
    'delete this payment',
  );
  if (current.billedInvoiceId) {
    throw conflict(
      'This payment has already been included in a client invoice. Remove or delete that draft invoice first.',
    );
  }
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  await tx.delete(paymentAllocations).where(eq(paymentAllocations.paymentId, current.id));
  await tx.delete(supplierPayments).where(eq(supplierPayments.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'payment',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted supplier payment dated ${current.paymentDate} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

const editPaymentBody = z.object({
  paymentDate: z.string().max(30).optional(),
  mode: z.string().max(30).optional(),
  reference: z.string().max(200).optional(),
  bankReference: z.string().max(200).optional(),
  chequeDate: z.string().max(30).nullable().optional(),
  paidFromLedgerId: z.string().max(100).optional(),
  narration: z.string().max(2000).optional(),
  amountPaise: z.number().int().positive().optional(),
  projectId: z.string().max(100).nullable().optional(),
  isBillable: z.boolean().optional(),
});

export function registerPaymentRoutes(app: FastifyInstance, options: PaymentRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof PaymentError) return reply.code(error.status).send(error.body);
    if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get('/c/:companyId/payments', allowed('view'), async (request) => {
    const query = listPaymentsQuery.safeParse(request.query);
    const partyId = query.success ? query.data.partyId : undefined;
    const unadjustedAdvanceOnly = query.success && query.data.unadjustedAdvanceOnly === 'true';
    return withCompany(db, request.company!.id, async (tx) => {
      const rows = await tx
        .select(summaryColumns)
        .from(supplierPayments)
        .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
        .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
        .leftJoin(projects, eq(projects.id, supplierPayments.projectId))
        .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, supplierPayments.billedInvoiceId))
        .where(partyId ? eq(supplierPayments.partyId, partyId) : undefined)
        .orderBy(desc(supplierPayments.paymentDate), desc(supplierPayments.createdAt));
      const attachmentCounts = await loadPaymentAttachmentCounts(
        tx,
        rows.map((row) => row.payment.id),
      );
      const summaries = rows.map((row) =>
        toSummary({ ...row, attachmentCount: attachmentCounts.get(row.payment.id) ?? 0 }),
      );
      return unadjustedAdvanceOnly
        ? summaries.filter((payment) => (payment.advanceRemainingPaise ?? 0) > 0)
        : summaries;
    });
  });

  /** Every posted bill with something still to pay, for the payables view. */
  app.get('/c/:companyId/payables', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const rows = await tx
        .select({
          billId: bills.id,
          partyId: bills.partyId,
          partyCode: parties.code,
          partyName: parties.name,
          partyType: parties.type,
          supplierInvoiceNumber: bills.supplierInvoiceNumber,
          invoiceDate: bills.invoiceDate,
          dueDate: bills.dueDate,
          totalPaise: bills.totalPaise,
          tdsPaise: billWithheldPaise,
        })
        .from(bills)
        .innerJoin(parties, eq(parties.id, bills.partyId))
        .where(and(eq(bills.status, 'posted'), isNotReversedVoucher(bills.voucherId)));
      if (rows.length === 0) return [];
      const paid = await tx
        .select({
          billId: paymentAllocations.billId,
          paidPaise: sql<number>`sum(${paymentAllocations.amountPaise})`.mapWith(Number),
        })
        .from(paymentAllocations)
        .innerJoin(supplierPayments, eq(supplierPayments.id, paymentAllocations.paymentId))
        .where(isNotReversedVoucher(supplierPayments.voucherId))
        .groupBy(paymentAllocations.billId);
      const paidByBill = new Map(paid.map((entry) => [entry.billId, entry.paidPaise]));
      const notes = await tx
        .select({
          billId: debitNotes.billId,
          notePaise: sql<number>`sum(${debitNotes.totalPaise})`.mapWith(Number),
        })
        .from(debitNotes)
        .groupBy(debitNotes.billId);
      const notesByBill = new Map(notes.map((entry) => [entry.billId, entry.notePaise]));
      const netted = await tx
        .select({
          billId: partyNettings.billId,
          nettedPaise: sql<number>`sum(${partyNettings.amountPaise})`.mapWith(Number),
        })
        .from(partyNettings)
        .where(and(eq(partyNettings.status, 'posted'), sql`${partyNettings.billId} is not null`))
        .groupBy(partyNettings.billId);
      const nettedByBill = new Map(
        netted
          .filter((entry): entry is { billId: string; nettedPaise: number } =>
            Boolean(entry.billId),
          )
          .map((entry) => [entry.billId, entry.nettedPaise]),
      );
      return rows
        .map(({ partyCode, partyName, ...row }): PayableBill => {
          const paidPaise = paidByBill.get(row.billId) ?? 0;
          return {
            ...row,
            partyName: partyLabel({ code: partyCode, name: partyName }),
            paidPaise,
            outstandingPaise:
              row.totalPaise -
              row.tdsPaise -
              (notesByBill.get(row.billId) ?? 0) -
              paidPaise -
              (nettedByBill.get(row.billId) ?? 0),
          };
        })
        .filter((bill) => bill.outstandingPaise > 0);
    }),
  );

  app.get('/c/:companyId/payments/open-bills', allowed('view'), async (request, reply) => {
    const query = openBillsQuery.safeParse(request.query);
    if (!query.success) return reply.code(200).send([]);
    const open = await withCompany(db, request.company!.id, (tx) =>
      openBills(tx, eq(bills.partyId, query.data.partyId)),
    );
    return open.filter((bill) => bill.outstandingPaise > 0);
  });

  app.get('/c/:companyId/payments/:paymentId', allowed('view'), async (request, reply) => {
    const params = paymentParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const payment = await withCompany(db, request.company!.id, (tx) =>
      loadPayment(tx, params.data.paymentId),
    );
    return payment ?? reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/payments/:paymentId/history', allowed('view'), async (request, reply) => {
    const params = paymentParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'payment', params.data.paymentId),
    );
  });

  /** Records a payment and posts it straight away as a payment voucher. */
  app.post('/c/:companyId/payments', allowed('post'), async (request, reply) => {
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const input = parsePayment(request.body);
    const uuid = z.uuid();
    try {
      const payment = await withCompany(db, companyId, async (tx) => {
        const [party] = uuid.safeParse(input.partyId).success
          ? await tx.select().from(parties).where(eq(parties.id, input.partyId))
          : [];
        if (input.partyId && !party) throw invalid({ partyId: 'Choose the supplier.' });
        if (party && !party.active) throw invalid({ partyId: inactivePartyMessage(party) });
        if (party && !PAYABLE_TYPES.has(party.type)) {
          throw invalid({
            partyId: 'Payments are made to suppliers, subcontractors and contractors.',
          });
        }
        const open = party ? await openBills(tx, eq(bills.partyId, party.id), true) : [];
        const errors = validatePayment(
          input,
          open.filter((bill) => bill.outstandingPaise > 0),
        );
        if (!errors.paidFromLedgerId) {
          const [from] = uuid.safeParse(input.paidFromLedgerId).success
            ? await tx
                .select({ nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.paidFromLedgerId))
            : [];
          if (from?.nature !== 'asset') {
            errors.paidFromLedgerId = 'Choose a cash or bank ledger to pay from.';
          }
        }
        if (Object.keys(errors).length > 0) throw invalid(errors);

        const normalizedProjectId = input.projectId?.trim() || null;
        if (normalizedProjectId) {
          const [proj] = uuid.safeParse(normalizedProjectId).success
            ? await tx
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.id, normalizedProjectId))
            : [];
          if (!proj) throw invalid({ projectId: 'Choose a project from this company.' });
          const closedBlock = await findClosedCostBlockInTx(tx, {
            projectIds: [normalizedProjectId],
          });
          if (closedBlock) {
            throw new PaymentError(409, {
              code: closedBlock.code,
              message: closedBlock.message,
              fieldErrors: { projectId: closedBlock.message },
            });
          }
        }
        const normalizedIsBillable = Boolean(normalizedProjectId && input.isBillable);

        const advancePaise = input.advancePaise ?? 0;
        const advanceLedgerId =
          advancePaise > 0
            ? await resolveSupplierAdvanceLedgerInTx(
                tx,
                companyId,
                input.advanceLedgerId,
                input.paidFromLedgerId,
              )
            : null;

        const allocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
        const billPaymentPaise = paymentTotal(allocations);
        const amountPaise = paymentGrandTotal(allocations, advancePaise);
        const settled = allocations.map((allocation) =>
          open.find((bill) => bill.billId === allocation.billId)!,
        );
        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'payment',
          status: 'draft',
          voucherDate: input.paymentDate,
          narration:
            input.narration ||
            defaultPaymentNarration(
              partyLabel(party!),
              settled.map((bill) => bill.supplierInvoiceNumber),
              advancePaise,
            ),
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          paymentPostingLines({ ...input, allocations, advancePaise, advanceLedgerId }, open),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });

        const id = uuidv7();
        await tx.insert(supplierPayments).values({
          id,
          companyId,
          partyId: party!.id,
          paymentDate: input.paymentDate,
          mode: input.mode,
          reference: input.reference,
          bankReference: input.bankReference ?? '',
          chequeDate: input.mode === 'cheque' ? (input.chequeDate ?? null) : null,
          paidFromLedgerId: input.paidFromLedgerId,
          narration: input.narration,
          amountPaise,
          advancePaise,
          advanceLedgerId,
          projectId: normalizedProjectId,
          isBillable: normalizedIsBillable,
          voucherId,
          createdBy: actor.id,
        });
        if (allocations.length > 0) {
          await tx.insert(paymentAllocations).values(
            allocations.map((allocation) => ({
              id: uuidv7(),
              companyId,
              paymentId: id,
              billId: allocation.billId,
              amountPaise: allocation.amountPaise,
            })),
          );
        }
        const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}${input.bankReference ? ` (bank ref ${input.bankReference})` : ''}`;
        const advanceNote =
          advancePaise > 0
            ? billPaymentPaise > 0
              ? ` (${formatPaise(billPaymentPaise)} bills + ${formatPaise(advancePaise)} advance)`
              : ` (advance payment)`
            : '';
        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: id,
          action: 'create',
          actor,
          summary: `Paid ${formatPaise(amountPaise)} by ${how} as voucher ${number}${advanceNote}`,
        });
        for (const [index, bill] of settled.entries()) {
          const paid = allocations[index]!.amountPaise;
          const remaining = bill.outstandingPaise - paid;
          await recordAudit(tx, {
            companyId,
            entityType: 'bill',
            entityId: bill.billId,
            action: 'pay',
            actor,
            summary: `${formatPaise(paid)} paid by ${how} (voucher ${number}); ${
              remaining > 0 ? `${formatPaise(remaining)} still payable` : 'fully paid'
            }`,
          });
        }
        const loaded = (await loadPayment(tx, id))!;
        const warnings =
          input.mode === 'cheque'
            ? await duplicateChequeWarningsInTx(tx, companyId, {
                ledgerId: input.paidFromLedgerId,
                chequeNumber: input.reference,
                direction: 'issued',
                excludeId: id,
              })
            : [];
        return warnings.length > 0 ? { ...loaded, warnings } : loaded;
      });
      return reply.code(201).send(payment);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /**
   * Adjusts an existing supplier payment's remaining advance balance against future open bills,
   * posting a journal voucher that debits the bill payable ledger(s) and credits the supplier's
   * advance asset ledger.
   */
  app.post(
    '/c/:companyId/payments/:paymentId/adjust-advance',
    allowed('post'),
    async (request, reply) => {
      const params = paymentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const adjInput = parseAdvanceAdjustment(request.body);
      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(supplierPayments)
            .where(eq(supplierPayments.id, params.data.paymentId))
            .for('update');
          if (!current) throw new PaymentError(404, NOT_FOUND);
          if (current.advancePaise <= 0) {
            throw conflict('This payment does not have an advance balance.');
          }

          const [existingSum] = await tx
            .select({
              adjustedPaise:
                sql<number>`coalesce(sum(${paymentAllocations.amountPaise}), 0)`.mapWith(Number),
            })
            .from(paymentAllocations)
            .where(
              and(
                eq(paymentAllocations.paymentId, current.id),
                eq(paymentAllocations.isAdvanceAdjustment, true),
              ),
            );
          const remainingAdvancePaise = paymentAdvanceRemaining(
            current.advancePaise,
            existingSum?.adjustedPaise ?? 0,
          );
          if (remainingAdvancePaise <= 0) {
            throw conflict('The advance balance on this payment is already fully adjusted.');
          }

          const open = await openBills(tx, eq(bills.partyId, current.partyId), true);
          const errors = validatePaymentAdvanceAdjustment(
            adjInput,
            remainingAdvancePaise,
            open.filter((bill) => bill.outstandingPaise > 0),
          );
          if (Object.keys(errors).length > 0) throw invalid(errors);

          const allocations = adjInput.allocations.filter(
            (allocation) => allocation.amountPaise > 0,
          );
          const settled = allocations.map((allocation) =>
            open.find((bill) => bill.billId === allocation.billId)!,
          );
          const adjustedTotalPaise = paymentTotal(allocations);

          const [partyRow, paymentVoucherRow] = await Promise.all([
            tx
              .select({ code: parties.code, name: parties.name })
              .from(parties)
              .where(eq(parties.id, current.partyId)),
            tx
              .select({ number: vouchers.number })
              .from(vouchers)
              .where(eq(vouchers.id, current.voucherId)),
          ]);
          const partyName = partyRow[0]
            ? partyLabel({ code: partyRow[0].code, name: partyRow[0].name })
            : 'supplier';
          const paymentVoucherNumber = paymentVoucherRow[0]?.number ?? '';

          const advanceLedgerId =
            current.advanceLedgerId ??
            (await resolveSupplierAdvanceLedgerInTx(tx, companyId, null, current.paidFromLedgerId));

          const journalVoucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: journalVoucherId,
            companyId,
            type: 'journal',
            status: 'draft',
            voucherDate: adjInput.adjustmentDate,
            narration:
              adjInput.narration ||
              `Adjusted ${formatPaise(adjustedTotalPaise)} advance from ${paymentVoucherNumber || 'payment'} for ${partyName} against ${settled.map((bill) => bill.supplierInvoiceNumber).join(', ')}`,
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            journalVoucherId,
            paymentAdvanceAdjustmentPostingLines(
              {
                partyId: current.partyId,
                advanceLedgerId,
                allocations,
              },
              open,
            ),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, journalVoucherId));
          const journalNumber = await postDraft(tx, draft!, actor, { number: '' });

          await tx.insert(paymentAllocations).values(
            allocations.map((allocation) => ({
              id: uuidv7(),
              companyId,
              paymentId: current.id,
              billId: allocation.billId,
              amountPaise: allocation.amountPaise,
              isAdvanceAdjustment: true,
              adjustmentDate: adjInput.adjustmentDate,
              voucherId: journalVoucherId,
            })),
          );

          const newRemaining = paymentAdvanceRemaining(
            current.advancePaise,
            (existingSum?.adjustedPaise ?? 0) + adjustedTotalPaise,
          );
          await recordAudit(tx, {
            companyId,
            entityType: 'payment',
            entityId: current.id,
            action: 'edit',
            actor,
            summary: `Adjusted ${formatPaise(adjustedTotalPaise)} advance against ${settled.map((bill) => bill.supplierInvoiceNumber).join(', ')} (voucher ${journalNumber}); ${
              newRemaining > 0
                ? `${formatPaise(newRemaining)} advance remaining`
                : 'advance fully adjusted'
            }`,
          });
          for (const [index, bill] of settled.entries()) {
            const applied = allocations[index]!.amountPaise;
            const billRemaining = bill.outstandingPaise - applied;
            await recordAudit(tx, {
              companyId,
              entityType: 'bill',
              entityId: bill.billId,
              action: 'pay',
              actor,
              summary: `${formatPaise(applied)} adjusted from advance ${paymentVoucherNumber || current.id} (voucher ${journalNumber}); ${
                billRemaining > 0 ? `${formatPaise(billRemaining)} still payable` : 'fully paid'
              }`,
            });
          }

          return (await loadPayment(tx, current.id))!;
        });
        return reply.code(200).send(updated);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  if (!files) return;

  const paymentExists = async (tx: Transaction, paymentId: string) =>
    (
      await tx
        .select({ id: supplierPayments.id })
        .from(supplierPayments)
        .where(eq(supplierPayments.id, paymentId))
    ).length > 0;

  app.get(
    '/c/:companyId/payments/:paymentId/attachments',
    allowed('view'),
    async (request, reply) => {
      const params = paymentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const list = await withCompany(db, request.company!.id, async (tx) =>
        (await paymentExists(tx, params.data.paymentId))
          ? listAttachments(tx, 'payment', params.data.paymentId)
          : null,
      );
      return list ?? reply.code(404).send(NOT_FOUND);
    },
  );

  app.post(
    '/c/:companyId/payments/:paymentId/attachments',
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = paymentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const paymentId = params.data.paymentId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await paymentExists(tx, paymentId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'payment', entityId: paymentId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: paymentId,
          action: 'upload',
          actor,
          summary: `Attached ${upload.fileName}`,
        });
        return attachment;
      });
      return stored ? reply.code(201).send(stored) : reply.code(404).send(NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/payments/:paymentId/attachments/:attachmentId',
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'payment', params.data.paymentId, params.data.attachmentId),
      );
      if (!content) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return reply.header('cache-control', 'no-store').send(content);
    },
  );

  app.get(
    '/c/:companyId/payments/:paymentId/attachments/:attachmentId/content',
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'payment', params.data.paymentId, params.data.attachmentId),
      );
      if (!content) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return reply.header('cache-control', 'no-store').send(content);
    },
  );

  app.delete(
    '/c/:companyId/payments/:paymentId/attachments/:attachmentId',
    allowed('edit'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const deleted = await withCompany(db, companyId, async (tx) => {
        if (!(await paymentExists(tx, params.data.paymentId))) return null;
        const removed = await deleteAttachment(
          tx,
          files,
          'payment',
          params.data.paymentId,
          params.data.attachmentId,
        );
        if (!removed) return null;
        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: params.data.paymentId,
          action: 'delete',
          actor,
          summary: `Removed attachment ${removed.fileName}`,
        });
        return removed;
      });
      if (!deleted) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return { deleted: true, id: deleted.id };
    },
  );

  app.put('/c/:companyId/payments/:paymentId', allowed('edit'), async (request, reply) => {
    const params = paymentParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = editPaymentBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the payment fields.',
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(supplierPayments)
          .where(eq(supplierPayments.id, params.data.paymentId))
          .for('update');
        if (!current) return null;

        await assertBilledInvoiceNotPeriodLockedInTx(
          tx,
          actor,
          [current.billedInvoiceId],
          'edit this payment',
        );

        const nextDate = parsed.data.paymentDate?.trim() || current.paymentDate;
        const nextMode = parsed.data.mode?.trim() || current.mode;
        const nextReference =
          parsed.data.reference !== undefined ? parsed.data.reference.trim() : current.reference;
        const nextBankReference =
          parsed.data.bankReference !== undefined
            ? parsed.data.bankReference.trim()
            : current.bankReference;
        const nextChequeDate =
          parsed.data.chequeDate !== undefined ? parsed.data.chequeDate : current.chequeDate;
        const nextPaidFrom = parsed.data.paidFromLedgerId?.trim() || current.paidFromLedgerId;
        const nextNarration =
          parsed.data.narration !== undefined ? parsed.data.narration.trim() : current.narration;
        const nextAmount = parsed.data.amountPaise ?? current.amountPaise;
        const nextProjectId =
          parsed.data.projectId !== undefined
            ? parsed.data.projectId?.trim() || null
            : current.projectId;
        const nextIsBillable =
          parsed.data.isBillable !== undefined
            ? Boolean(parsed.data.isBillable)
            : nextProjectId
              ? current.isBillable
              : false;

        if (nextIsBillable && !nextProjectId) {
          throw invalid({ projectId: 'Select a project to mark this payment as billable.' });
        }
        if (
          current.billedInvoiceId &&
          (nextProjectId !== current.projectId ||
            nextIsBillable !== current.isBillable ||
            nextAmount !== current.amountPaise)
        ) {
          throw conflict(
            'This payment has already been included in a client invoice. Remove or delete that draft invoice first.',
          );
        }
        if (nextProjectId && nextProjectId !== current.projectId) {
          const [proj] = z.uuid().safeParse(nextProjectId).success
            ? await tx
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.id, nextProjectId))
            : [];
          if (!proj) throw invalid({ projectId: 'Choose a project from this company.' });
          const closedBlock = await findClosedCostBlockInTx(tx, { projectIds: [nextProjectId] });
          if (closedBlock) {
            throw new PaymentError(409, {
              code: closedBlock.code,
              message: closedBlock.message,
              fieldErrors: { projectId: closedBlock.message },
            });
          }
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
          throw new PaymentError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Enter a valid payment date.',
            fieldErrors: { paymentDate: 'Enter a valid payment date.' },
          });
        }
        const allocRows = await tx
          .select({ amountPaise: paymentAllocations.amountPaise })
          .from(paymentAllocations)
          .where(eq(paymentAllocations.paymentId, current.id));
        const allocatedTotal = allocRows.reduce((s, r) => s + r.amountPaise, 0);
        if (nextAmount < allocatedTotal) {
          throw new PaymentError(409, {
            code: 'CONFLICT',
            message: `Payment amount cannot be less than allocated bill total (${formatPaise(allocatedTotal)}).`,
          });
        }
        const nextAdvancePaise =
          current.advancePaise > 0 ? Math.max(0, nextAmount - allocatedTotal) : 0;
        await assertLinkedVoucherEditableInTx(tx, current.voucherId, nextDate);

        const [bankLedger] = await tx
          .select({ id: ledgers.id, nature: ledgers.nature })
          .from(ledgers)
          .where(eq(ledgers.id, nextPaidFrom));
        if (!bankLedger || bankLedger.nature !== 'asset') {
          throw new PaymentError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose an asset (cash/bank) ledger for Paid from.',
            fieldErrors: { paidFromLedgerId: 'Choose an asset ledger.' },
          });
        }

        const [party] = await tx
          .select({ id: parties.id, code: parties.code, name: parties.name })
          .from(parties)
          .where(eq(parties.id, current.partyId));

        await tx
          .update(supplierPayments)
          .set({
            paymentDate: nextDate,
            mode: nextMode as typeof current.mode,
            reference: nextReference,
            bankReference: nextBankReference,
            chequeDate: nextChequeDate,
            paidFromLedgerId: nextPaidFrom,
            narration: nextNarration,
            amountPaise: nextAmount,
            advancePaise: nextAdvancePaise,
            projectId: nextProjectId,
            isBillable: nextIsBillable,
          })
          .where(eq(supplierPayments.id, current.id));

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
          const debitTotal = existingLines.reduce((s, l) => s + l.debitPaise, 0);
          const delta = nextAmount - debitTotal;
          const newLines = existingLines.map((l) => {
            if (l.creditPaise > 0 && l.ledgerId === current.paidFromLedgerId) {
              return {
                ledgerId: nextPaidFrom,
                debitPaise: 0,
                creditPaise: nextAmount,
                partyId: l.partyId,
              };
            }
            return {
              ledgerId: l.ledgerId,
              debitPaise: l.debitPaise,
              creditPaise: l.creditPaise,
              partyId: l.partyId,
            };
          });
          if (delta !== 0) {
            const targetDebitIdx = newLines.findIndex((l) => l.debitPaise > 0);
            if (targetDebitIdx >= 0) {
              newLines[targetDebitIdx]!.debitPaise = Math.max(
                0,
                newLines[targetDebitIdx]!.debitPaise + delta,
              );
            }
          }
          const narration = nextNarration
            ? `${nextNarration} (${paymentModeLabel(nextMode as typeof current.mode)}${nextReference ? ` ${nextReference}` : ''})`
            : `Payment to ${party ? partyLabel(party) : 'supplier'} via ${paymentModeLabel(nextMode as typeof current.mode)}${nextReference ? ` ${nextReference}` : ''}`;
          await tx.execute(
            sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
          );
          await tx
            .update(vouchers)
            .set({ voucherDate: nextDate, narration, updatedAt: new Date() })
            .where(eq(vouchers.id, voucher.id));
          await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
          await insertLines(tx, companyId, voucher.id, newLines);
          await validateLinesAndDimensionsForPosting(tx, { ...voucher, voucherDate: nextDate });
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: current.id,
          action: 'edit',
          actor,
          summary: `Edited supplier payment dated ${nextDate} (${formatPaise(nextAmount)})`,
        });
        return await loadPayment(tx, current.id);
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
  });

  app.delete('/c/:companyId/payments/:paymentId', allowed('edit'), async (request, reply) => {
    const params = paymentParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, (tx) =>
        deletePaymentInTx(tx, companyId, params.data.paymentId, actor),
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
  });
}
