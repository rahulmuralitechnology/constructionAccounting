import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  attachments,
  creditNotes,
  customerReceipts,
  invoices,
  ledgers,
  parties,
  partyNettings,
  projects,
  receiptAllocations,
  retentionReleases,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  formatPaise,
  inactivePartyMessage,
  invoiceOutstanding,
  isInvoiceableParty,
  partyLabel,
  paymentModeLabel,
  receiptAllocatedTotal,
  receiptPostingLines,
  receiptUnallocated,
  validateReceipt,
  validateReceiptAllocation,
  type OpenInvoice,
  type PermissionAction,
  type Receipt,
  type ReceiptAllocationInput,
  type ReceiptInput,
  type ReceiptSummary,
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
import {
  assertReceiptNotPeriodLockedInTx,
  findReceiptPeriodLockInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
import { duplicateChequeWarningsInTx } from '../banking/cheques';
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
  isReversedVoucherExpr,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
export interface ReceiptRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const allocationItem = z.object({
  invoiceId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
});

const receiptBody = z.object({
  partyId: z.string().max(100).default(''),
  projectId: z.string().max(100).nullable().optional(),
  receiptDate: z.string().max(30).default(''),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  bankReference: z.string().max(200).default(''),
  chequeDate: z.string().max(30).nullable().optional(),
  receivedIntoLedgerId: z.string().max(100).default(''),
  receivableLedgerId: z.string().max(100).nullable().default(null),
  narration: z.string().max(2000).default(''),
  amountPaise: z.number().default(Number.NaN),
  allocations: z.array(allocationItem).max(200).default([]),
});

const allocateBody = z.object({
  allocations: z.array(allocationItem).max(200).default([]),
});

const receiptParams = z.object({ receiptId: z.uuid() });
const attachmentParams = receiptParams.extend({ attachmentId: z.uuid() });
const openInvoicesQuery = z.object({ partyId: z.uuid() });
const listReceiptsQuery = z.object({
  partyId: z.uuid().optional(),
  unallocatedOnly: z.enum(['true', 'false']).optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Receipt not found.' };

class ReceiptError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new ReceiptError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.allocations ?? errors.amountPaise ?? errors.partyId ?? 'Check the highlighted fields.',
    fieldErrors: errors,
  });

const conflict = (message: string) => new ReceiptError(409, { code: 'CONFLICT', message });

function parseReceipt(body: unknown): ReceiptInput {
  const parsed = receiptBody.safeParse(body);
  if (!parsed.success) {
    return {
      partyId: '',
      receiptDate: '',
      mode: '' as ReceiptInput['mode'],
      reference: '',
      bankReference: '',
      chequeDate: null,
      receivedIntoLedgerId: '',
      receivableLedgerId: null,
      narration: '',
      amountPaise: Number.NaN,
      allocations: [],
    };
  }
  const rawChequeDate = parsed.data.chequeDate?.trim() || null;
  const rawProjectId = parsed.data.projectId?.trim() || null;
  return {
    ...parsed.data,
    projectId: rawProjectId,
    mode: parsed.data.mode as ReceiptInput['mode'],
    reference: parsed.data.reference.trim(),
    bankReference: parsed.data.bankReference.trim(),
    chequeDate: parsed.data.mode === 'cheque' ? rawChequeDate : null,
    receivableLedgerId: parsed.data.receivableLedgerId || null,
    narration: parsed.data.narration.trim(),
  };
}

function parseAllocations(body: unknown): ReceiptAllocationInput[] {
  const parsed = allocateBody.safeParse(body);
  return parsed.success ? parsed.data.allocations : [];
}

/**
 * Posted invoices with what is still receivable on each, and the receivable ledger their posting
 * debited. Pass `lock` when recording or allocating a receipt so two requests cannot over-settle
 * the same invoice.
 */
async function openInvoices(tx: Transaction, where: SQL | undefined, lock = false) {
  const query = tx
    .select({
      invoiceId: invoices.id,
      partyId: invoices.partyId,
      invoiceNumber: invoices.invoiceNumber,
      invoiceDate: invoices.invoiceDate,
      dueDate: invoices.dueDate,
      totalPaise: invoices.totalPaise,
      retentionPaise: invoices.retentionPaise,
      voucherId: invoices.voucherId,
    })
    .from(invoices)
    .where(and(eq(invoices.status, 'posted'), where))
    .orderBy(asc(invoices.dueDate), asc(invoices.invoiceDate), asc(invoices.invoiceNumber));
  const rows = lock ? await query.for('update') : await query;
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.invoiceId);
  const [received, credited, released, netted, receivables] = await Promise.all([
    tx
      .select({
        invoiceId: receiptAllocations.invoiceId,
        receivedPaise: sql<number>`sum(${receiptAllocations.amountPaise})`.mapWith(Number),
      })
      .from(receiptAllocations)
      .where(inArray(receiptAllocations.invoiceId, ids))
      .groupBy(receiptAllocations.invoiceId),
    tx
      .select({
        invoiceId: creditNotes.invoiceId,
        creditNotePaise: sql<number>`sum(${creditNotes.totalPaise})`.mapWith(Number),
      })
      .from(creditNotes)
      .where(inArray(creditNotes.invoiceId, ids))
      .groupBy(creditNotes.invoiceId),
    tx
      .select({
        invoiceId: retentionReleases.invoiceId,
        retentionReleasedPaise: sql<number>`sum(${retentionReleases.amountPaise})`.mapWith(Number),
      })
      .from(retentionReleases)
      .where(inArray(retentionReleases.invoiceId, ids))
      .groupBy(retentionReleases.invoiceId),
    tx
      .select({
        invoiceId: partyNettings.invoiceId,
        nettedPaise: sql<number>`sum(${partyNettings.amountPaise})`.mapWith(Number),
      })
      .from(partyNettings)
      .where(and(inArray(partyNettings.invoiceId, ids), eq(partyNettings.status, 'posted')))
      .groupBy(partyNettings.invoiceId),
    tx
      .select({ voucherId: voucherLines.voucherId, ledgerId: voucherLines.ledgerId })
      .from(voucherLines)
      .innerJoin(invoices, eq(invoices.voucherId, voucherLines.voucherId))
      .where(
        and(
          inArray(invoices.id, ids),
          gt(voucherLines.debitPaise, 0),
          eq(voucherLines.partyId, invoices.partyId),
        ),
      ),
  ]);
  return rows.map((row): OpenInvoice => ({
    invoiceId: row.invoiceId,
    partyId: row.partyId,
    invoiceNumber: row.invoiceNumber,
    invoiceDate: row.invoiceDate,
    dueDate: row.dueDate,
    totalPaise: row.totalPaise,
    outstandingPaise: invoiceOutstanding({
      totalPaise: row.totalPaise,
      retentionPaise: row.retentionPaise,
      retentionReleasedPaise:
        released.find((entry) => entry.invoiceId === row.invoiceId)?.retentionReleasedPaise ?? 0,
      creditNotePaise:
        credited.find((entry) => entry.invoiceId === row.invoiceId)?.creditNotePaise ?? 0,
      receivedPaise:
        received.find((entry) => entry.invoiceId === row.invoiceId)?.receivedPaise ?? 0,
      nettedPaise: netted.find((entry) => entry.invoiceId === row.invoiceId)?.nettedPaise ?? 0,
    }),
    receivableLedgerId:
      receivables.find((line) => line.voucherId === row.voucherId)?.ledgerId ?? '',
  }));
}

const receiptAllocatedPaise =
  sql<number>`coalesce((select sum(ra.amount_paise) from receipt_allocations ra where ra.receipt_id = "customer_receipts"."id"), 0)`.mapWith(
    Number,
  );

const summaryColumns = {
  receipt: customerReceipts,
  partyCode: parties.code,
  partyName: parties.name,
  voucherNumber: vouchers.number,
  allocatedPaise: receiptAllocatedPaise,
  reversed: isReversedVoucherExpr(customerReceipts.voucherId),
};

async function loadReceiptAttachmentCounts(
  tx: Transaction,
  receiptIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (receiptIds.length === 0) return counts;
  const rows = await tx
    .select({ entityId: attachments.entityId })
    .from(attachments)
    .where(
      and(eq(attachments.entityType, 'receipt'), inArray(attachments.entityId, [...receiptIds])),
    );
  for (const row of rows) {
    counts.set(row.entityId, (counts.get(row.entityId) ?? 0) + 1);
  }
  return counts;
}

const toSummary = ({
  receipt,
  partyCode,
  partyName,
  voucherNumber,
  allocatedPaise,
  reversed,
  attachmentCount = 0,
}: {
  receipt: typeof customerReceipts.$inferSelect;
  partyCode: string;
  partyName: string;
  voucherNumber: string | null;
  allocatedPaise: number;
  reversed?: boolean;
  attachmentCount?: number;
}): ReceiptSummary => ({
  id: receipt.id,
  partyId: receipt.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  projectId: receipt.projectId ?? null,
  receiptDate: receipt.receiptDate,
  mode: receipt.mode,
  reference: receipt.reference,
  bankReference: receipt.bankReference,
  chequeDate: receipt.chequeDate,
  attachmentCount,
  amountPaise: receipt.amountPaise,
  allocatedPaise,
  unallocatedPaise: receiptUnallocated(receipt.amountPaise, allocatedPaise),
  reversed: Boolean(reversed),
  voucher: { id: receipt.voucherId, number: voucherNumber },
});

export async function loadReceipt(tx: Transaction, receiptId: string): Promise<Receipt | null> {
  const [row] = await tx
    .select({ ...summaryColumns, receivedIntoLedgerName: ledgers.name })
    .from(customerReceipts)
    .innerJoin(parties, eq(parties.id, customerReceipts.partyId))
    .innerJoin(vouchers, eq(vouchers.id, customerReceipts.voucherId))
    .innerJoin(ledgers, eq(ledgers.id, customerReceipts.receivedIntoLedgerId))
    .where(eq(customerReceipts.id, receiptId));
  if (!row) return null;
  const [[receivableLedger], allocations, attachmentCounts, periodBillLock] = await Promise.all([
    row.receipt.receivableLedgerId
      ? tx
          .select({ name: ledgers.name })
          .from(ledgers)
          .where(eq(ledgers.id, row.receipt.receivableLedgerId))
      : Promise.resolve([]),
    tx
      .select({
        invoiceId: receiptAllocations.invoiceId,
        amountPaise: receiptAllocations.amountPaise,
        invoiceNumber: invoices.invoiceNumber,
        invoiceDate: invoices.invoiceDate,
        invoiceTotalPaise: invoices.totalPaise,
      })
      .from(receiptAllocations)
      .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
      .where(eq(receiptAllocations.receiptId, receiptId))
      .orderBy(asc(invoices.dueDate), asc(invoices.invoiceDate), asc(invoices.invoiceNumber)),
    loadReceiptAttachmentCounts(tx, [receiptId]),
    findReceiptPeriodLockInTx(tx, receiptId),
  ]);
  return {
    ...toSummary({ ...row, attachmentCount: attachmentCounts.get(receiptId) ?? 0 }),
    receivedIntoLedgerId: row.receipt.receivedIntoLedgerId,
    receivedIntoLedgerName: row.receivedIntoLedgerName,
    receivableLedgerId: row.receipt.receivableLedgerId,
    receivableLedgerName: receivableLedger?.name ?? null,
    narration: row.receipt.narration,
    createdAt: row.receipt.createdAt.toISOString(),
    allocations,
    periodBillLock,
  };
}

function defaultNarration(
  partyName: string,
  settledNumbers: string[],
  unallocatedPaise: number,
): string {
  if (settledNumbers.length === 0) return `On-account receipt from ${partyName}`;
  const against = `Received from ${partyName} against ${settledNumbers.join(', ')}`;
  return unallocatedPaise > 0
    ? `${against} (${formatPaise(unallocatedPaise)} unallocated)`
    : against;
}

export async function deleteReceiptInTx(
  tx: Transaction,
  companyId: string,
  receiptId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(customerReceipts)
    .where(eq(customerReceipts.id, receiptId))
    .for('update');
  if (!current) return null;
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  await tx.delete(receiptAllocations).where(eq(receiptAllocations.receiptId, current.id));
  await tx.delete(customerReceipts).where(eq(customerReceipts.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'receipt',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted customer receipt dated ${current.receiptDate} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

const editReceiptBody = z.object({
  receiptDate: z.string().max(30).optional(),
  mode: z.string().max(30).optional(),
  reference: z.string().max(200).optional(),
  bankReference: z.string().max(200).optional(),
  chequeDate: z.string().max(30).nullable().optional(),
  receivedIntoLedgerId: z.string().max(100).optional(),
  projectId: z.string().max(100).nullable().optional(),
  narration: z.string().max(2000).optional(),
  amountPaise: z.number().int().positive().optional(),
});

export function registerReceiptRoutes(app: FastifyInstance, options: ReceiptRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/receipts';

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ReceiptError) return reply.code(error.status).send(error.body);
    if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get(base, allowed('view'), async (request) => {
    const query = listReceiptsQuery.safeParse(request.query);
    const partyId = query.success ? query.data.partyId : undefined;
    const unallocatedOnly = query.success && query.data.unallocatedOnly === 'true';
    return withCompany(db, request.company!.id, async (tx) => {
      const rows = await tx
        .select(summaryColumns)
        .from(customerReceipts)
        .innerJoin(parties, eq(parties.id, customerReceipts.partyId))
        .innerJoin(vouchers, eq(vouchers.id, customerReceipts.voucherId))
        .where(partyId ? eq(customerReceipts.partyId, partyId) : undefined)
        .orderBy(desc(customerReceipts.receiptDate), desc(customerReceipts.createdAt));
      const attachmentCounts = await loadReceiptAttachmentCounts(
        tx,
        rows.map((row) => row.receipt.id),
      );
      const summaries = rows.map((row) =>
        toSummary({ ...row, attachmentCount: attachmentCounts.get(row.receipt.id) ?? 0 }),
      );
      return unallocatedOnly
        ? summaries.filter((receipt) => receipt.unallocatedPaise > 0)
        : summaries;
    });
  });

  app.get(`${base}/open-invoices`, allowed('view'), async (request, reply) => {
    const query = openInvoicesQuery.safeParse(request.query);
    if (!query.success) return reply.code(200).send([]);
    const open = await withCompany(db, request.company!.id, (tx) =>
      openInvoices(tx, eq(invoices.partyId, query.data.partyId)),
    );
    return open.filter((invoice) => invoice.outstandingPaise > 0);
  });

  app.get(`${base}/:receiptId`, allowed('view'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const receipt = await withCompany(db, request.company!.id, (tx) =>
      loadReceipt(tx, params.data.receiptId),
    );
    return receipt ?? reply.code(404).send(NOT_FOUND);
  });

  app.get(`${base}/:receiptId/history`, allowed('view'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'receipt', params.data.receiptId),
    );
  });

  /** Records a customer receipt and posts it straight away as a receipt voucher. */
  app.post(base, allowed('post'), async (request, reply) => {
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const input = parseReceipt(request.body);
    const uuid = z.uuid();
    try {
      const receipt = await withCompany(db, companyId, async (tx) => {
        const [party] = uuid.safeParse(input.partyId).success
          ? await tx.select().from(parties).where(eq(parties.id, input.partyId))
          : [];
        if (input.partyId && !party) throw invalid({ partyId: 'Choose the customer.' });
        if (party && !party.active) throw invalid({ partyId: inactivePartyMessage(party) });
        if (party && !isInvoiceableParty(party.type)) {
          throw invalid({ partyId: 'Receipts are recorded from customers.' });
        }
        const open = party ? await openInvoices(tx, eq(invoices.partyId, party.id), true) : [];
        const errors = validateReceipt(
          input,
          open.filter((invoice) => invoice.outstandingPaise > 0),
        );
        if (!errors.receivedIntoLedgerId) {
          const [into] = uuid.safeParse(input.receivedIntoLedgerId).success
            ? await tx
                .select({ nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.receivedIntoLedgerId))
            : [];
          if (into?.nature !== 'asset') {
            errors.receivedIntoLedgerId = 'Choose a cash or bank ledger to receive into.';
          }
        }
        if (input.receivableLedgerId && !errors.receivableLedgerId) {
          const [receivable] = uuid.safeParse(input.receivableLedgerId).success
            ? await tx
                .select({ nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.receivableLedgerId))
            : [];
          if (receivable?.nature !== 'asset') {
            errors.receivableLedgerId = 'Choose an asset ledger for the customer receivable.';
          }
        }
        if (input.projectId) {
          const [proj] = uuid.safeParse(input.projectId).success
            ? await tx
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.id, input.projectId))
            : [];
          if (!proj) {
            errors.projectId = 'Choose a valid project from this company.';
          }
        }
        if (Object.keys(errors).length > 0) throw invalid(errors);

        const allocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
        const allocatedPaise = receiptAllocatedTotal(allocations);
        const unallocatedPaise = receiptUnallocated(input.amountPaise, allocatedPaise);
        const settled = allocations.map((allocation) =>
          open.find((invoice) => invoice.invoiceId === allocation.invoiceId)!,
        );
        const customerName = partyLabel(party!);

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'receipt',
          status: 'draft',
          voucherDate: input.receiptDate,
          narration:
            input.narration ||
            defaultNarration(
              customerName,
              settled.map((invoice) => invoice.invoiceNumber),
              unallocatedPaise,
            ),
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          receiptPostingLines({ ...input, allocations }, open),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });

        const id = uuidv7();
        await tx.insert(customerReceipts).values({
          id,
          companyId,
          partyId: party!.id,
          projectId: input.projectId ?? null,
          receiptDate: input.receiptDate,
          mode: input.mode,
          reference: input.reference,
          bankReference: input.bankReference ?? '',
          chequeDate: input.mode === 'cheque' ? (input.chequeDate ?? null) : null,
          receivedIntoLedgerId: input.receivedIntoLedgerId,
          receivableLedgerId: input.receivableLedgerId ?? settled[0]?.receivableLedgerId ?? null,
          narration: input.narration,
          amountPaise: input.amountPaise,
          voucherId,
          createdBy: actor.id,
        });
        if (allocations.length > 0) {
          await tx.insert(receiptAllocations).values(
            allocations.map((allocation) => ({
              id: uuidv7(),
              companyId,
              receiptId: id,
              invoiceId: allocation.invoiceId,
              amountPaise: allocation.amountPaise,
            })),
          );
        }

        const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}${input.bankReference ? ` (bank ref ${input.bankReference})` : ''}`;
        const unallocatedNote =
          unallocatedPaise > 0 ? `; ${formatPaise(unallocatedPaise)} unallocated` : '';
        await recordAudit(tx, {
          companyId,
          entityType: 'receipt',
          entityId: id,
          action: 'create',
          actor,
          summary: `Received ${formatPaise(input.amountPaise)} by ${how} as voucher ${number}${unallocatedNote}`,
        });
        for (const [index, invoice] of settled.entries()) {
          const received = allocations[index]!.amountPaise;
          const remaining = invoice.outstandingPaise - received;
          await recordAudit(tx, {
            companyId,
            entityType: 'invoice',
            entityId: invoice.invoiceId,
            action: 'receive',
            actor,
            summary: `${formatPaise(received)} received by ${how} (voucher ${number}); ${
              remaining > 0 ? `${formatPaise(remaining)} still receivable` : 'fully received'
            }`,
          });
        }
        const loaded = (await loadReceipt(tx, id))!;
        const warnings =
          input.mode === 'cheque'
            ? await duplicateChequeWarningsInTx(tx, companyId, {
                ledgerId: input.receivedIntoLedgerId,
                chequeNumber: input.reference,
                direction: 'received',
                excludeId: id,
              })
            : [];
        return warnings.length > 0 ? { ...loaded, warnings } : loaded;
      });
      return reply.code(201).send(receipt);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /**
   * Allocates an existing receipt's unallocated balance to open invoices of the same customer.
   * The receipt voucher already credited the customer's receivable when the money arrived, so
   * allocating later updates invoice balances without posting another voucher.
   */
  app.put(`${base}/:receiptId`, allowed('edit'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = editReceiptBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the receipt fields.',
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(customerReceipts)
          .where(eq(customerReceipts.id, params.data.receiptId))
          .for('update');
        if (!current) return null;

        const nextDate = parsed.data.receiptDate?.trim() || current.receiptDate;
        const nextMode = parsed.data.mode?.trim() || current.mode;
        const nextReference =
          parsed.data.reference !== undefined ? parsed.data.reference.trim() : current.reference;
        const nextBankReference =
          parsed.data.bankReference !== undefined
            ? parsed.data.bankReference.trim()
            : current.bankReference;
        const nextChequeDate =
          parsed.data.chequeDate !== undefined ? parsed.data.chequeDate : current.chequeDate;
        const nextReceivedInto =
          parsed.data.receivedIntoLedgerId?.trim() || current.receivedIntoLedgerId;
        const nextProjectId =
          parsed.data.projectId !== undefined ? parsed.data.projectId || null : current.projectId;
        const nextNarration =
          parsed.data.narration !== undefined ? parsed.data.narration.trim() : current.narration;
        const nextAmount = parsed.data.amountPaise ?? current.amountPaise;

        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
          throw new ReceiptError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Enter a valid receipt date.',
            fieldErrors: { receiptDate: 'Enter a valid receipt date.' },
          });
        }
        const allocRows = await tx
          .select({ amountPaise: receiptAllocations.amountPaise })
          .from(receiptAllocations)
          .where(eq(receiptAllocations.receiptId, current.id));
        const allocatedTotal = allocRows.reduce((s, r) => s + r.amountPaise, 0);
        if (nextAmount < allocatedTotal) {
          throw new ReceiptError(409, {
            code: 'CONFLICT',
            message: `Receipt amount cannot be less than allocated invoice total (${formatPaise(allocatedTotal)}).`,
          });
        }
        await assertLinkedVoucherEditableInTx(tx, current.voucherId, nextDate);

        const [bankLedger] = await tx
          .select({ id: ledgers.id, nature: ledgers.nature })
          .from(ledgers)
          .where(eq(ledgers.id, nextReceivedInto));
        if (!bankLedger || bankLedger.nature !== 'asset') {
          throw new ReceiptError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose an asset (cash/bank) ledger for Received into.',
            fieldErrors: { receivedIntoLedgerId: 'Choose an asset ledger.' },
          });
        }

        const [party] = await tx
          .select({ id: parties.id, code: parties.code, name: parties.name })
          .from(parties)
          .where(eq(parties.id, current.partyId));

        await tx
          .update(customerReceipts)
          .set({
            receiptDate: nextDate,
            mode: nextMode as typeof current.mode,
            reference: nextReference,
            bankReference: nextBankReference,
            chequeDate: nextChequeDate,
            receivedIntoLedgerId: nextReceivedInto,
            projectId: nextProjectId,
            narration: nextNarration,
            amountPaise: nextAmount,
          })
          .where(eq(customerReceipts.id, current.id));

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
          const creditLine = existingLines.find((l) => l.creditPaise > 0);
          const receivableLedgerId = creditLine?.ledgerId ?? '';
          const narration = nextNarration
            ? `${nextNarration} (${paymentModeLabel(nextMode as typeof current.mode)}${nextReference ? ` ${nextReference}` : ''})`
            : `Receipt from ${party ? partyLabel(party) : 'customer'} via ${paymentModeLabel(nextMode as typeof current.mode)}${nextReference ? ` ${nextReference}` : ''}`;
          await tx.execute(
            sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
          );
          await tx
            .update(vouchers)
            .set({ voucherDate: nextDate, narration, updatedAt: new Date() })
            .where(eq(vouchers.id, voucher.id));
          await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
          await insertLines(
            tx,
            companyId,
            voucher.id,
            receiptPostingLines(
              {
                partyId: current.partyId,
                receivedIntoLedgerId: nextReceivedInto,
                receivableLedgerId,
                amountPaise: nextAmount,
                allocations: [],
              },
              [],
            ),
          );
          await validateLinesAndDimensionsForPosting(tx, { ...voucher, voucherDate: nextDate });
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'receipt',
          entityId: current.id,
          action: 'edit',
          actor,
          summary: `Edited customer receipt dated ${nextDate} (${formatPaise(nextAmount)})`,
        });
        return await loadReceipt(tx, current.id);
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

  app.delete(`${base}/:receiptId`, allowed('edit'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, (tx) =>
        deleteReceiptInTx(tx, companyId, params.data.receiptId, actor),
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

  app.post(`${base}/:receiptId/allocations`, allowed('post'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const rawAllocations = parseAllocations(request.body);
    try {
      const receipt = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(customerReceipts)
          .where(eq(customerReceipts.id, params.data.receiptId))
          .for('update');
        if (!current) throw new ReceiptError(404, NOT_FOUND);
        await assertReceiptNotPeriodLockedInTx(tx, actor, current.id, 'allocate this receipt');

        const [existingSum] = await tx
          .select({
            allocatedPaise:
              sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(Number),
          })
          .from(receiptAllocations)
          .where(eq(receiptAllocations.receiptId, current.id));
        const unallocatedPaise = receiptUnallocated(
          current.amountPaise,
          existingSum?.allocatedPaise ?? 0,
        );
        if (unallocatedPaise <= 0) {
          throw conflict('This receipt is already fully allocated.');
        }

        const open = await openInvoices(tx, eq(invoices.partyId, current.partyId), true);
        const errors = validateReceiptAllocation(
          rawAllocations,
          unallocatedPaise,
          open.filter((invoice) => invoice.outstandingPaise > 0),
        );
        if (Object.keys(errors).length > 0) throw invalid(errors);

        const allocations = rawAllocations.filter((allocation) => allocation.amountPaise > 0);
        const settled = allocations.map((allocation) =>
          open.find((invoice) => invoice.invoiceId === allocation.invoiceId)!,
        );

        for (const allocation of allocations) {
          await tx
            .insert(receiptAllocations)
            .values({
              id: uuidv7(),
              companyId,
              receiptId: current.id,
              invoiceId: allocation.invoiceId,
              amountPaise: allocation.amountPaise,
            })
            .onConflictDoUpdate({
              target: [receiptAllocations.receiptId, receiptAllocations.invoiceId],
              set: {
                amountPaise: sql`${receiptAllocations.amountPaise} + ${allocation.amountPaise}`,
                allocatedAt: new Date(),
              },
            });
        }

        const [voucher] = await tx
          .select({ number: vouchers.number })
          .from(vouchers)
          .where(eq(vouchers.id, current.voucherId));
        const voucherNumber = voucher?.number ?? current.id;
        const newlyAllocated = receiptAllocatedTotal(allocations);
        const remainingUnallocated = unallocatedPaise - newlyAllocated;

        await recordAudit(tx, {
          companyId,
          entityType: 'receipt',
          entityId: current.id,
          action: 'allocate',
          actor,
          summary: `Allocated ${formatPaise(newlyAllocated)} to ${settled.map((invoice) => invoice.invoiceNumber).join(', ')}; ${
            remainingUnallocated > 0
              ? `${formatPaise(remainingUnallocated)} unallocated`
              : 'fully allocated'
          }`,
        });
        for (const [index, invoice] of settled.entries()) {
          const received = allocations[index]!.amountPaise;
          const remaining = invoice.outstandingPaise - received;
          await recordAudit(tx, {
            companyId,
            entityType: 'invoice',
            entityId: invoice.invoiceId,
            action: 'receive',
            actor,
            summary: `${formatPaise(received)} allocated from receipt ${voucherNumber}; ${
              remaining > 0 ? `${formatPaise(remaining)} still receivable` : 'fully received'
            }`,
          });
        }
        return (await loadReceipt(tx, current.id))!;
      });
      return reply.code(200).send(receipt);
    } catch (error) {
      return fail(reply, error);
    }
  });

  if (!files) return;

  const receiptExists = async (tx: Transaction, receiptId: string) =>
    (
      await tx
        .select({ id: customerReceipts.id })
        .from(customerReceipts)
        .where(eq(customerReceipts.id, receiptId))
    ).length > 0;

  app.get(`${base}/:receiptId/attachments`, allowed('view'), async (request, reply) => {
    const params = receiptParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const list = await withCompany(db, request.company!.id, async (tx) =>
      (await receiptExists(tx, params.data.receiptId))
        ? listAttachments(tx, 'receipt', params.data.receiptId)
        : null,
    );
    return list ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(
    `${base}/:receiptId/attachments`,
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = receiptParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const receiptId = params.data.receiptId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await receiptExists(tx, receiptId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'receipt', entityId: receiptId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'receipt',
          entityId: receiptId,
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
    `${base}/:receiptId/attachments/:attachmentId`,
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'receipt', params.data.receiptId, params.data.attachmentId),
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
    `${base}/:receiptId/attachments/:attachmentId/content`,
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'receipt', params.data.receiptId, params.data.attachmentId),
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
    `${base}/:receiptId/attachments/:attachmentId`,
    allowed('edit'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, async (tx) => {
          if (!(await receiptExists(tx, params.data.receiptId))) return null;
          await assertReceiptNotPeriodLockedInTx(
            tx,
            actor,
            params.data.receiptId,
            'remove attachments from this receipt',
          );
          const removed = await deleteAttachment(
            tx,
            files,
            'receipt',
            params.data.receiptId,
            params.data.attachmentId,
          );
          if (!removed) return null;
          await recordAudit(tx, {
            companyId,
            entityType: 'receipt',
            entityId: params.data.receiptId,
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
      } catch (error) {
        return fail(reply, error);
      }
    },
  );
}
