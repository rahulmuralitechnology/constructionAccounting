import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  dimensionValues,
  ledgers,
  parties,
  paymentAllocations,
  projects,
  supplierPayments,
  uuidv7,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  billPostingLines,
  billTotals,
  describeBillDuplicate,
  diffRecords,
  duplicateBillMessage,
  findBillDuplicates,
  formatPaise,
  formatTdsRate,
  inactivePartyMessage,
  lineAmount,
  lineTax,
  partyLabel,
  validateBill,
  validateBillPosting,
  type Bill,
  type BillInput,
  type BillSummary,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { latestRequest, submitForApproval, type ApprovalEffect } from '../approvals/engine';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';

export interface BillRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const billBody = z.object({
  partyId: z.string().max(100).default(''),
  supplierInvoiceNumber: z.string().max(200).default(''),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  narration: z.string().max(2000).default(''),
  lines: z
    .array(
      z.object({
        description: z.string().max(1000).default(''),
        ledgerId: z.string().max(100).default(''),
        quantityMilli: z.number().default(Number.NaN),
        ratePaise: z.number().default(Number.NaN),
        taxRate: z.number().default(Number.NaN),
        projectId: z.string().max(100).nullable().optional(),
        siteId: z.string().max(100).nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
  tdsSection: z.string().max(20).nullable().default(null),
  tdsRateBp: z.number().default(0),
  /** Set once the user has reviewed a possible duplicate and wants to save anyway. */
  allowDuplicate: z.boolean().default(false),
});
const billParams = z.object({ billId: z.uuid() });
const postBody = z.object({
  payableLedgerId: z.string().max(100).default(''),
  taxLedgerId: z.string().max(100).nullable().default(null),
  tdsLedgerId: z.string().max(100).nullable().default(null),
});
const attachmentParams = billParams.extend({ attachmentId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Bill not found.' };
const BILLABLE_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

const BILL_FIELDS = {
  supplierInvoiceNumber: 'Invoice number',
  invoiceDate: 'Invoice date',
  dueDate: 'Due date',
  narration: 'Narration',
  total: 'Total',
  tds: 'TDS',
} as const;

class BillError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new BillError(400, {
    code: 'VALIDATION_FAILED',
    message: errors.lines ?? errors.partyId ?? 'Check the highlighted fields.',
    fieldErrors: errors,
  });

function parseBill(body: unknown): { input: BillInput; allowDuplicate: boolean } {
  const parsed = billBody.safeParse(body);
  if (!parsed.success) {
    return {
      input: {
        partyId: '',
        supplierInvoiceNumber: '',
        invoiceDate: '',
        dueDate: '',
        narration: '',
        lines: [],
        tdsSection: null,
        tdsRateBp: 0,
      },
      allowDuplicate: false,
    };
  }
  const { allowDuplicate, ...data } = parsed.data;
  const input: BillInput = {
    ...data,
    supplierInvoiceNumber: data.supplierInvoiceNumber.trim(),
    narration: data.narration.trim(),
    tdsSection: (data.tdsSection || null) as BillInput['tdsSection'],
    tdsRateBp: data.tdsRateBp,
    lines: data.lines.map((line) => ({
      ...line,
      description: line.description.trim(),
      projectId: line.projectId || null,
      siteId: line.siteId || null,
    })),
  };
  return { input, allowDuplicate };
}

/** Throws unless reviewed; once reviewed, returns the note kept in the bill's history. */
async function checkDuplicates(
  tx: Transaction,
  input: BillInput,
  allowDuplicate: boolean,
  excludeId?: string,
) {
  const sameSupplier = await tx
    .select({
      id: bills.id,
      partyId: bills.partyId,
      supplierInvoiceNumber: bills.supplierInvoiceNumber,
      invoiceDate: bills.invoiceDate,
      totalPaise: bills.totalPaise,
      status: bills.status,
    })
    .from(bills)
    .where(eq(bills.partyId, input.partyId));
  const duplicates = findBillDuplicates(
    { ...input, totalPaise: billTotals(input.lines).totalPaise },
    sameSupplier,
    excludeId,
  );
  if (duplicates.length === 0) return undefined;
  if (!allowDuplicate) {
    throw new BillError(409, {
      code: 'POSSIBLE_DUPLICATE',
      message: duplicateBillMessage(duplicates),
    });
  }
  return `Saved after reviewing a possible duplicate: ${duplicates.map(describeBillDuplicate).join('; ')}`;
}

/** Foreign keys ignore row-level security, so references are checked against this company. */
async function checkReferences(tx: Transaction, input: BillInput) {
  const uuid = z.uuid();
  const ids = [
    input.partyId,
    ...input.lines.flatMap((line) => [line.ledgerId, line.projectId, line.siteId]),
  ].filter((id): id is string => Boolean(id));
  if (ids.some((id) => !uuid.safeParse(id).success)) {
    throw invalid({ lines: 'Choose the supplier, ledgers, projects and sites from this company.' });
  }
  const [party] = await tx.select().from(parties).where(eq(parties.id, input.partyId));
  if (!party) throw invalid({ partyId: 'Choose the supplier.' });
  if (!party.active) throw invalid({ partyId: inactivePartyMessage(party) });
  if (!BILLABLE_TYPES.has(party.type)) {
    throw invalid({ partyId: 'Bills are entered for suppliers, subcontractors and contractors.' });
  }
  const unique = (values: (string | null | undefined)[]) => [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
  const ledgerIds = unique(input.lines.map((line) => line.ledgerId));
  const projectIds = unique(input.lines.map((line) => line.projectId));
  const siteIds = unique(input.lines.map((line) => line.siteId));
  const [foundLedgers, foundProjects, foundSites] = await Promise.all([
    ledgerIds.length
      ? tx.select({ id: ledgers.id }).from(ledgers).where(inArray(ledgers.id, ledgerIds))
      : [],
    projectIds.length
      ? tx.select({ id: projects.id }).from(projects).where(inArray(projects.id, projectIds))
      : [],
    siteIds.length
      ? tx
          .select({ id: dimensionValues.id })
          .from(dimensionValues)
          .where(and(inArray(dimensionValues.id, siteIds), eq(dimensionValues.kind, 'site')))
      : [],
  ]);
  if (
    foundLedgers.length !== ledgerIds.length ||
    foundProjects.length !== projectIds.length ||
    foundSites.length !== siteIds.length
  ) {
    throw invalid({ lines: 'Choose the supplier, ledgers, projects and sites from this company.' });
  }
}

async function writeLines(tx: Transaction, companyId: string, billId: string, input: BillInput) {
  await tx.insert(billLines).values(
    input.lines.map((line, index) => {
      const amountPaise = lineAmount(line);
      return {
        id: uuidv7(),
        companyId,
        billId,
        lineNo: index + 1,
        description: line.description,
        ledgerId: line.ledgerId,
        quantityMilli: line.quantityMilli,
        ratePaise: line.ratePaise,
        taxRate: line.taxRate,
        amountPaise,
        taxPaise: lineTax(amountPaise, line.taxRate),
        projectId: line.projectId ?? null,
        siteId: line.siteId ?? null,
      };
    }),
  );
}

/**
 * What has been paid against a bill through supplier payments. Written with explicit table names
 * because drizzle leaves columns unqualified in single-table selects, which would bind `id` to the
 * allocation inside the subquery.
 */
const billPaidPaise =
  sql<number>`coalesce((select sum(pa.amount_paise) from payment_allocations pa where pa.bill_id = "bills"."id"), 0)`.mapWith(
    Number,
  );

const summaryColumns = {
  bill: bills,
  partyCode: parties.code,
  partyName: parties.name,
  paidPaise: billPaidPaise,
};

const toSummary = ({
  bill,
  partyCode,
  partyName,
  paidPaise,
}: {
  bill: typeof bills.$inferSelect;
  partyCode: string;
  partyName: string;
  paidPaise: number;
}): BillSummary => ({
  id: bill.id,
  partyId: bill.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  supplierInvoiceNumber: bill.supplierInvoiceNumber,
  invoiceDate: bill.invoiceDate,
  dueDate: bill.dueDate,
  status: bill.status,
  subtotalPaise: bill.subtotalPaise,
  taxPaise: bill.taxPaise,
  totalPaise: bill.totalPaise,
  tdsPaise: bill.tdsPaise,
  paidPaise,
});

async function loadBill(tx: Transaction, billId: string): Promise<Bill | null> {
  const [row] = await tx
    .select(summaryColumns)
    .from(bills)
    .innerJoin(parties, eq(parties.id, bills.partyId))
    .where(eq(bills.id, billId));
  if (!row) return null;
  const lines = await tx
    .select({ line: billLines, ledgerName: ledgers.name })
    .from(billLines)
    .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
    .where(eq(billLines.billId, billId))
    .orderBy(asc(billLines.lineNo));
  const payments = await tx
    .select({
      paymentId: supplierPayments.id,
      paymentDate: supplierPayments.paymentDate,
      mode: supplierPayments.mode,
      reference: supplierPayments.reference,
      voucherNumber: vouchers.number,
      amountPaise: paymentAllocations.amountPaise,
    })
    .from(paymentAllocations)
    .innerJoin(supplierPayments, eq(supplierPayments.id, paymentAllocations.paymentId))
    .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
    .where(eq(paymentAllocations.billId, billId))
    .orderBy(asc(supplierPayments.paymentDate), asc(supplierPayments.createdAt));
  return {
    ...toSummary(row),
    narration: row.bill.narration,
    tdsSection: row.bill.tdsSection as Bill['tdsSection'],
    tdsRateBp: row.bill.tdsRateBp,
    createdAt: row.bill.createdAt.toISOString(),
    approval: await latestRequest(tx, 'bill', billId),
    voucher: row.bill.voucherId
      ? {
          id: row.bill.voucherId,
          number:
            (
              await tx
                .select({ number: vouchers.number })
                .from(vouchers)
                .where(eq(vouchers.id, row.bill.voucherId))
            )[0]?.number ?? null,
        }
      : null,
    payments,
    lines: lines.map(({ line, ledgerName }) => ({
      lineNo: line.lineNo,
      description: line.description,
      ledgerId: line.ledgerId,
      ledgerName,
      quantityMilli: line.quantityMilli,
      ratePaise: line.ratePaise,
      taxRate: line.taxRate,
      amountPaise: line.amountPaise,
      taxPaise: line.taxPaise,
      projectId: line.projectId,
      siteId: line.siteId,
    })),
  };
}

const auditView = (
  bill: Pick<
    Bill,
    | 'supplierInvoiceNumber'
    | 'invoiceDate'
    | 'dueDate'
    | 'narration'
    | 'totalPaise'
    | 'tdsSection'
    | 'tdsRateBp'
    | 'tdsPaise'
  >,
) => ({
  supplierInvoiceNumber: bill.supplierInvoiceNumber,
  invoiceDate: bill.invoiceDate,
  dueDate: bill.dueDate,
  narration: bill.narration,
  total: formatPaise(bill.totalPaise),
  tds: bill.tdsSection
    ? `${bill.tdsSection} at ${formatTdsRate(bill.tdsRateBp)}: ${formatPaise(bill.tdsPaise)}`
    : null,
});

const BILL_OUTCOMES = {
  advanced: { status: null, action: 'approve' },
  approved: { status: 'approved', action: 'approve' },
  returned: { status: 'draft', action: 'return' },
  rejected: { status: 'rejected', action: 'reject' },
} as const;

/** Moves the bill along with its approval: approved, back to draft, or rejected. */
export const billApprovalEffect: ApprovalEffect = async (tx, context) => {
  const { status, action } = BILL_OUTCOMES[context.outcome];
  if (status) {
    await tx
      .update(bills)
      .set({ status, updatedAt: new Date() })
      .where(eq(bills.id, context.request.documentId));
  }
  const comment = context.comment ? `: ${context.comment}` : '';
  await recordAudit(tx, {
    companyId: context.companyId,
    entityType: 'bill',
    entityId: context.request.documentId,
    action,
    actor: context.actor,
    summary: `${context.stepName} step${comment}`,
  });
};

export function registerBillRoutes(app: FastifyInstance, options: BillRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof BillError) return reply.code(error.status).send(error.body);
    throw error;
  };

  function validated(body: unknown) {
    const parsed = parseBill(body);
    const errors = validateBill(parsed.input);
    if (Object.keys(errors).length > 0) throw invalid(errors);
    return parsed;
  }

  app.get('/c/:companyId/bills', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) =>
      (
        await tx
          .select(summaryColumns)
          .from(bills)
          .innerJoin(parties, eq(parties.id, bills.partyId))
          .orderBy(desc(bills.invoiceDate), desc(bills.createdAt))
      ).map(toSummary),
    ),
  );

  app.post('/c/:companyId/bills', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const { input, allowDuplicate } = validated(request.body);
      const bill = await withCompany(db, companyId, async (tx) => {
        await checkReferences(tx, input);
        const note = await checkDuplicates(tx, input, allowDuplicate);
        const id = uuidv7();
        await tx.insert(bills).values({
          id,
          companyId,
          partyId: input.partyId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: input.invoiceDate,
          dueDate: input.dueDate,
          narration: input.narration,
          ...billTotals(input.lines, input.tdsRateBp),
          tdsSection: input.tdsSection,
          tdsRateBp: input.tdsRateBp,
          createdBy: request.auth!.user.id,
        });
        await writeLines(tx, companyId, id, input);
        const created = (await loadBill(tx, id))!;
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: id,
          action: 'create',
          actor: request.auth!.user,
          changes: diffRecords(null, auditView(created), BILL_FIELDS),
          summary: note,
        });
        return created;
      });
      return reply.code(201).send(bill);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/bills/:billId', allowed('view'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const bill = await withCompany(db, request.company!.id, (tx) =>
      loadBill(tx, params.data.billId),
    );
    return bill ?? reply.code(404).send(NOT_FOUND);
  });

  app.put('/c/:companyId/bills/:billId', allowed('edit'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      const { input, allowDuplicate } = validated(request.body);
      const bill = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bills)
          .where(eq(bills.id, params.data.billId))
          .for('update');
        if (!current) throw new BillError(404, NOT_FOUND);
        if (current.status !== 'draft') {
          throw new BillError(409, {
            code: 'CONFLICT',
            message: 'Only draft bills can be edited.',
          });
        }
        await checkReferences(tx, input);
        const note = await checkDuplicates(tx, input, allowDuplicate, current.id);
        const before = auditView((await loadBill(tx, current.id))!);
        await tx
          .update(bills)
          .set({
            partyId: input.partyId,
            supplierInvoiceNumber: input.supplierInvoiceNumber,
            invoiceDate: input.invoiceDate,
            dueDate: input.dueDate,
            narration: input.narration,
            ...billTotals(input.lines, input.tdsRateBp),
            tdsSection: input.tdsSection,
            tdsRateBp: input.tdsRateBp,
            updatedAt: new Date(),
          })
          .where(eq(bills.id, current.id));
        await tx.delete(billLines).where(eq(billLines.billId, current.id));
        await writeLines(tx, companyId, current.id, input);
        const updated = (await loadBill(tx, current.id))!;
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: current.id,
          action: 'edit',
          actor: request.auth!.user,
          changes: diffRecords(before, auditView(updated), BILL_FIELDS),
          summary: note,
        });
        return updated;
      });
      return bill;
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/bills/:billId/history', allowed('view'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) => listAudit(tx, 'bill', params.data.billId));
  });

  app.post('/c/:companyId/bills/:billId/submit', allowed('create'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bills)
          .where(eq(bills.id, params.data.billId))
          .for('update');
        if (!current) throw new BillError(404, NOT_FOUND);
        if (current.status !== 'draft') {
          throw new BillError(409, {
            code: 'CONFLICT',
            message: 'Only draft bills can be submitted for approval.',
          });
        }
        const bill = (await loadBill(tx, current.id))!;
        await submitForApproval(tx, {
          companyId,
          documentType: 'bill',
          documentId: bill.id,
          title: `${bill.partyName} — ${bill.supplierInvoiceNumber}`,
          amountPaise: bill.totalPaise,
          projectIds: [
            ...new Set(bill.lines.flatMap((line) => (line.projectId ? [line.projectId] : []))),
          ],
          actor,
        });
        await tx
          .update(bills)
          .set({ status: 'submitted', updatedAt: new Date() })
          .where(eq(bills.id, bill.id));
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: bill.id,
          action: 'submit',
          actor,
          summary: 'Submitted for approval',
        });
        return (await loadBill(tx, bill.id))!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Posts an approved bill as a journal voucher: expenses and GST debited, the payable credited. */
  app.post('/c/:companyId/bills/:billId/post', allowed('post'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = postBody.safeParse(request.body);
    const accounts = parsed.success
      ? {
          payableLedgerId: parsed.data.payableLedgerId,
          taxLedgerId: parsed.data.taxLedgerId || null,
          tdsLedgerId: parsed.data.tdsLedgerId || null,
        }
      : { payableLedgerId: '', taxLedgerId: null, tdsLedgerId: null };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };
    try {
      return await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bills)
          .where(eq(bills.id, params.data.billId))
          .for('update');
        if (!current) throw new BillError(404, NOT_FOUND);
        if (current.status !== 'approved') {
          throw new BillError(409, {
            code: 'CONFLICT',
            message:
              current.status === 'posted'
                ? 'This bill is already posted.'
                : 'Only approved bills can be posted.',
          });
        }
        const bill = (await loadBill(tx, current.id))!;
        const errors = validateBillPosting(bill, accounts);
        if (Object.keys(errors).length > 0) {
          throw new BillError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose the ledgers to post the bill to.',
            fieldErrors: errors,
          });
        }
        const uuid = z.uuid();
        const chosen = [
          accounts.payableLedgerId,
          accounts.taxLedgerId,
          accounts.tdsLedgerId,
        ].filter((id): id is string => Boolean(id));
        const found = chosen.every((id) => uuid.safeParse(id).success)
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, chosen))
          : [];
        const payable = found.find((ledger) => ledger.id === accounts.payableLedgerId);
        if (!payable || payable.nature !== 'liability') {
          throw invalid({ payableLedgerId: 'Choose a liability ledger for the supplier payable.' });
        }
        if (accounts.taxLedgerId && !found.some((ledger) => ledger.id === accounts.taxLedgerId)) {
          throw invalid({ taxLedgerId: 'Choose the input GST ledger from this company.' });
        }
        if (bill.tdsPaise > 0) {
          const tds = found.find((ledger) => ledger.id === accounts.tdsLedgerId);
          if (tds?.nature !== 'liability') {
            throw invalid({ tdsLedgerId: 'Choose a liability ledger for TDS payable.' });
          }
        }

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: bill.invoiceDate,
          narration: `Bill ${bill.supplierInvoiceNumber} from ${bill.partyName}`,
          createdBy: actor.id,
        });
        await insertLines(tx, companyId, voucherId, billPostingLines(bill, accounts));
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, attempt);
        await tx
          .update(bills)
          .set({ status: 'posted', voucherId, updatedAt: new Date() })
          .where(eq(bills.id, bill.id));
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: bill.id,
          action: 'post',
          actor,
          summary: `Posted as voucher ${number}`,
        });
        return (await loadBill(tx, bill.id))!;
      });
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  if (!files) return;

  const billExists = async (tx: Transaction, billId: string) =>
    (await tx.select({ id: bills.id }).from(bills).where(eq(bills.id, billId))).length > 0;

  app.get('/c/:companyId/bills/:billId/attachments', allowed('view'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const list = await withCompany(db, request.company!.id, async (tx) =>
      (await billExists(tx, params.data.billId))
        ? listAttachments(tx, 'bill', params.data.billId)
        : null,
    );
    return list ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(
    '/c/:companyId/bills/:billId/attachments',
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = billParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'invoice');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const billId = params.data.billId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await billExists(tx, billId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'bill', entityId: billId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: billId,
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
    '/c/:companyId/bills/:billId/attachments/:attachmentId/content',
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'bill', params.data.billId, params.data.attachmentId),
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
