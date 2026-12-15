import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { billWithheldPaise } from '../bills/withheld';
import { and, asc, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  attachments,
  billLines,
  bills,
  debitNotes,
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
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  formatPaise,
  inactivePartyMessage,
  partyLabel,
  paymentModeLabel,
  paymentPostingLines,
  paymentTotal,
  validatePayment,
  type OpenBill,
  type PayableBill,
  type Payment,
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
import { insertLines, postDraft, PostingError } from '../vouchers/routes';

export interface PaymentRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const paymentBody = z.object({
  partyId: z.string().max(100).default(''),
  paymentDate: z.string().max(30).default(''),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  bankReference: z.string().max(200).default(''),
  chequeDate: z.string().max(30).nullable().optional(),
  paidFromLedgerId: z.string().max(100).default(''),
  narration: z.string().max(2000).default(''),
  allocations: z
    .array(
      z.object({
        billId: z.string().max(100).default(''),
        amountPaise: z.number().default(Number.NaN),
      }),
    )
    .max(200)
    .default([]),
});
const paymentParams = z.object({ paymentId: z.uuid() });
const attachmentParams = paymentParams.extend({ attachmentId: z.uuid() });
const openBillsQuery = z.object({ partyId: z.uuid() });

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
    message: errors.allocations ?? errors.partyId ?? 'Check the highlighted fields.',
    fieldErrors: errors,
  });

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
    };
  }
  const rawChequeDate = parsed.data.chequeDate?.trim() || null;
  return {
    ...parsed.data,
    mode: parsed.data.mode as PaymentInput['mode'],
    reference: parsed.data.reference.trim(),
    bankReference: parsed.data.bankReference.trim(),
    chequeDate: parsed.data.mode === 'cheque' ? rawChequeDate : null,
    narration: parsed.data.narration.trim(),
  };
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

const summaryColumns = {
  payment: supplierPayments,
  partyCode: parties.code,
  partyName: parties.name,
  voucherNumber: vouchers.number,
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
  attachmentCount = 0,
}: {
  payment: typeof supplierPayments.$inferSelect;
  partyCode: string;
  partyName: string;
  voucherNumber: string | null;
  attachmentCount?: number;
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
  voucher: { id: payment.voucherId, number: voucherNumber },
});

export async function loadPayment(tx: Transaction, paymentId: string): Promise<Payment | null> {
  const [row] = await tx
    .select({ ...summaryColumns, paidFromLedgerName: ledgers.name })
    .from(supplierPayments)
    .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
    .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
    .innerJoin(ledgers, eq(ledgers.id, supplierPayments.paidFromLedgerId))
    .where(eq(supplierPayments.id, paymentId));
  if (!row) return null;
  const [allocations, attachmentCounts] = await Promise.all([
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
      .where(eq(paymentAllocations.paymentId, paymentId))
      .orderBy(asc(bills.dueDate), asc(bills.invoiceDate)),
    loadPaymentAttachmentCounts(tx, [paymentId]),
  ]);
  return {
    ...toSummary({ ...row, attachmentCount: attachmentCounts.get(paymentId) ?? 0 }),
    paidFromLedgerId: row.payment.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName,
    narration: row.payment.narration,
    createdAt: row.payment.createdAt.toISOString(),
    allocations,
  };
}

export function registerPaymentRoutes(app: FastifyInstance, options: PaymentRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof PaymentError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get('/c/:companyId/payments', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const rows = await tx
        .select(summaryColumns)
        .from(supplierPayments)
        .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
        .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
        .orderBy(desc(supplierPayments.paymentDate), desc(supplierPayments.createdAt));
      const attachmentCounts = await loadPaymentAttachmentCounts(
        tx,
        rows.map((row) => row.payment.id),
      );
      return rows.map((row) =>
        toSummary({ ...row, attachmentCount: attachmentCounts.get(row.payment.id) ?? 0 }),
      );
    }),
  );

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
        .where(eq(bills.status, 'posted'));
      if (rows.length === 0) return [];
      const paid = await tx
        .select({
          billId: paymentAllocations.billId,
          paidPaise: sql<number>`sum(${paymentAllocations.amountPaise})`.mapWith(Number),
        })
        .from(paymentAllocations)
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

        const allocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
        const amountPaise = paymentTotal(allocations);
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
            `Paid ${partyLabel(party!)} against ${settled.map((bill) => bill.supplierInvoiceNumber).join(', ')}`,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          paymentPostingLines({ ...input, allocations }, open),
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
          voucherId,
          createdBy: actor.id,
        });
        await tx.insert(paymentAllocations).values(
          allocations.map((allocation) => ({
            id: uuidv7(),
            companyId,
            paymentId: id,
            billId: allocation.billId,
            amountPaise: allocation.amountPaise,
          })),
        );
        const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}${input.bankReference ? ` (bank ref ${input.bankReference})` : ''}`;
        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: id,
          action: 'create',
          actor,
          summary: `Paid ${formatPaise(amountPaise)} by ${how} as voucher ${number}`,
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
}
