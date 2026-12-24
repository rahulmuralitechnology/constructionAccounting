import type { FastifyInstance } from 'fastify';
import { billWithheldPaise } from '../bills/withheld';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  invoices,
  parties,
  partyNettings,
  paymentAllocations,
  projectMembers,
  projects,
  receiptAllocations,
  retentionReleases,
  supplierPayments,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildPayablesAgeing,
  buildReceivablesAgeing,
  isProjectScoped,
  partyLabel,
  todayInIndia,
  type AgeingBillInput,
  type AgeingBillLineInput,
  type AgeingInvoiceInput,
  type AgeingReport,
  type CompanyRole,
  type IsoDate,
} from '@ledgerworks/domain';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import type { ReportRouteOptions } from './trial-balance';

const query = z.object({
  asAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
    .optional(),
  projectId: z.uuid().optional(),
  partyId: z.uuid().optional(),
});

const PROJECT_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project not found.' };
const NOT_ASSIGNED: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You are not assigned to this project.',
};

async function loadPayablesInputs(
  tx: Transaction,
  asAt: string,
  partyId: string | undefined,
  projectLabels: ReadonlyMap<string, string>,
): Promise<AgeingBillInput[]> {
  const billWhere = and(
    eq(bills.status, 'posted'),
    lte(bills.invoiceDate, asAt),
    partyId ? eq(bills.partyId, partyId) : undefined,
  );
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
    .where(billWhere);
  if (rows.length === 0) return [];

  const [lines, paid, notes, netted] = await Promise.all([
    tx
      .select({
        billId: billLines.billId,
        lineNo: billLines.lineNo,
        amountPaise: billLines.amountPaise,
        taxPaise: billLines.taxPaise,
        projectId: billLines.projectId,
      })
      .from(billLines)
      .innerJoin(bills, eq(bills.id, billLines.billId))
      .where(billWhere)
      .orderBy(asc(billLines.lineNo)),
    tx
      .select({
        billId: paymentAllocations.billId,
        paidPaise: sql<number>`coalesce(sum(${paymentAllocations.amountPaise}), 0)`.mapWith(Number),
      })
      .from(paymentAllocations)
      .innerJoin(bills, eq(bills.id, paymentAllocations.billId))
      .innerJoin(supplierPayments, eq(supplierPayments.id, paymentAllocations.paymentId))
      .where(
        and(
          billWhere,
          lte(sql`coalesce(${paymentAllocations.adjustmentDate}, ${supplierPayments.paymentDate})`, asAt),
        ),
      )
      .groupBy(paymentAllocations.billId),
    tx
      .select({
        billId: debitNotes.billId,
        debitNotePaise: sql<number>`coalesce(sum(${debitNotes.totalPaise}), 0)`.mapWith(Number),
      })
      .from(debitNotes)
      .innerJoin(bills, eq(bills.id, debitNotes.billId))
      .where(and(billWhere, lte(debitNotes.noteDate, asAt)))
      .groupBy(debitNotes.billId),
    tx
      .select({
        billId: partyNettings.billId,
        nettedPaise: sql<number>`coalesce(sum(${partyNettings.amountPaise}), 0)`.mapWith(Number),
      })
      .from(partyNettings)
      .innerJoin(bills, eq(bills.id, partyNettings.billId))
      .where(
        and(billWhere, eq(partyNettings.status, 'posted'), lte(partyNettings.nettingDate, asAt)),
      )
      .groupBy(partyNettings.billId),
  ]);

  const linesByBill = new Map<string, AgeingBillLineInput[]>();
  for (const line of lines) {
    const item: AgeingBillLineInput = {
      lineNo: line.lineNo,
      amountPaise: line.amountPaise,
      taxPaise: line.taxPaise,
      projectId: line.projectId,
      projectLabel: line.projectId ? (projectLabels.get(line.projectId) ?? null) : null,
    };
    const list = linesByBill.get(line.billId);
    if (list) list.push(item);
    else linesByBill.set(line.billId, [item]);
  }
  const paidByBill = new Map(paid.map((entry) => [entry.billId, entry.paidPaise]));
  const notesByBill = new Map(notes.map((entry) => [entry.billId, entry.debitNotePaise]));
  const nettedByBill = new Map(
    netted
      .filter((entry): entry is { billId: string; nettedPaise: number } => Boolean(entry.billId))
      .map((entry) => [entry.billId, entry.nettedPaise]),
  );

  return rows.map(({ partyCode, partyName, ...row }) => ({
    ...row,
    partyName: partyLabel({ code: partyCode, name: partyName }),
    paidPaise: paidByBill.get(row.billId) ?? 0,
    debitNotePaise: notesByBill.get(row.billId) ?? 0,
    nettedPaise: nettedByBill.get(row.billId) ?? 0,
    lines: linesByBill.get(row.billId) ?? [],
  }));
}

async function loadReceivablesInputs(
  tx: Transaction,
  asAt: string,
  projectId: string | undefined,
  partyId: string | undefined,
  projectLabels: ReadonlyMap<string, string>,
): Promise<AgeingInvoiceInput[]> {
  const invoiceWhere = and(
    eq(invoices.status, 'posted'),
    lte(invoices.invoiceDate, asAt),
    projectId ? eq(invoices.projectId, projectId) : undefined,
    partyId ? eq(invoices.partyId, partyId) : undefined,
  );
  const rows = await tx
    .select({
      invoiceId: invoices.id,
      partyId: invoices.partyId,
      partyCode: parties.code,
      partyName: parties.name,
      partyType: parties.type,
      invoiceNumber: invoices.invoiceNumber,
      invoiceDate: invoices.invoiceDate,
      dueDate: invoices.dueDate,
      projectId: invoices.projectId,
      totalPaise: invoices.totalPaise,
      retentionPaise: invoices.retentionPaise,
    })
    .from(invoices)
    .innerJoin(parties, eq(parties.id, invoices.partyId))
    .where(invoiceWhere);
  if (rows.length === 0) return [];

  const [received, credited, released, netted] = await Promise.all([
    tx
      .select({
        invoiceId: receiptAllocations.invoiceId,
        receivedPaise: sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(receiptAllocations)
      .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
      .innerJoin(customerReceipts, eq(customerReceipts.id, receiptAllocations.receiptId))
      .where(and(invoiceWhere, lte(customerReceipts.receiptDate, asAt)))
      .groupBy(receiptAllocations.invoiceId),
    tx
      .select({
        invoiceId: creditNotes.invoiceId,
        creditNotePaise: sql<number>`coalesce(sum(${creditNotes.totalPaise}), 0)`.mapWith(Number),
      })
      .from(creditNotes)
      .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
      .where(and(invoiceWhere, lte(creditNotes.noteDate, asAt)))
      .groupBy(creditNotes.invoiceId),
    tx
      .select({
        invoiceId: retentionReleases.invoiceId,
        retentionReleasedPaise:
          sql<number>`coalesce(sum(${retentionReleases.amountPaise}), 0)`.mapWith(Number),
      })
      .from(retentionReleases)
      .innerJoin(invoices, eq(invoices.id, retentionReleases.invoiceId))
      .where(and(invoiceWhere, lte(retentionReleases.releaseDate, asAt)))
      .groupBy(retentionReleases.invoiceId),
    tx
      .select({
        invoiceId: partyNettings.invoiceId,
        nettedPaise: sql<number>`coalesce(sum(${partyNettings.amountPaise}), 0)`.mapWith(Number),
      })
      .from(partyNettings)
      .innerJoin(invoices, eq(invoices.id, partyNettings.invoiceId))
      .where(
        and(invoiceWhere, eq(partyNettings.status, 'posted'), lte(partyNettings.nettingDate, asAt)),
      )
      .groupBy(partyNettings.invoiceId),
  ]);

  const receivedByInvoice = new Map(
    received.map((entry) => [entry.invoiceId, entry.receivedPaise]),
  );
  const creditedByInvoice = new Map(
    credited.map((entry) => [entry.invoiceId, entry.creditNotePaise]),
  );
  const releasedByInvoice = new Map(
    released.map((entry) => [entry.invoiceId, entry.retentionReleasedPaise]),
  );
  const nettedByInvoice = new Map(
    netted
      .filter((entry): entry is { invoiceId: string; nettedPaise: number } =>
        Boolean(entry.invoiceId),
      )
      .map((entry) => [entry.invoiceId, entry.nettedPaise]),
  );

  return rows.map(({ partyCode, partyName, ...row }) => ({
    ...row,
    partyName: partyLabel({ code: partyCode, name: partyName }),
    projectLabel: row.projectId ? (projectLabels.get(row.projectId) ?? null) : null,
    receivedPaise: receivedByInvoice.get(row.invoiceId) ?? 0,
    creditNotePaise: creditedByInvoice.get(row.invoiceId) ?? 0,
    retentionReleasedPaise: releasedByInvoice.get(row.invoiceId) ?? 0,
    nettedPaise: nettedByInvoice.get(row.invoiceId) ?? 0,
  }));
}

async function loadUnallocatedReceiptsPaise(
  tx: Transaction,
  asAt: string,
  partyId: string | undefined,
): Promise<number> {
  const receiptWhere = and(
    lte(customerReceipts.receiptDate, asAt),
    partyId ? eq(customerReceipts.partyId, partyId) : undefined,
  );
  const receipts = await tx
    .select({
      id: customerReceipts.id,
      amountPaise: customerReceipts.amountPaise,
    })
    .from(customerReceipts)
    .where(receiptWhere);
  if (receipts.length === 0) return 0;

  const allocated = await tx
    .select({
      receiptId: receiptAllocations.receiptId,
      allocatedPaise: sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
        Number,
      ),
    })
    .from(receiptAllocations)
    .innerJoin(customerReceipts, eq(customerReceipts.id, receiptAllocations.receiptId))
    .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
    .where(and(receiptWhere, lte(invoices.invoiceDate, asAt)))
    .groupBy(receiptAllocations.receiptId);

  const allocatedByReceipt = new Map(
    allocated.map((entry) => [entry.receiptId, entry.allocatedPaise]),
  );
  let total = 0;
  for (const receipt of receipts) {
    total += Math.max(0, receipt.amountPaise - (allocatedByReceipt.get(receipt.id) ?? 0));
  }
  return total;
}

async function loadOpeningBalanceAgeingInputsInTx(
  tx: Transaction,
  asAt: string,
  partyId: string | undefined,
): Promise<{ payables: AgeingBillInput[]; receivables: AgeingInvoiceInput[] }> {
  const rows = await tx
    .select({
      partyId: parties.id,
      partyCode: parties.code,
      partyName: parties.name,
      partyType: parties.type,
      netPaise: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
      openingDate: sql<string>`min(${vouchers.voucherDate})`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .innerJoin(parties, eq(parties.id, voucherLines.partyId))
    .where(
      and(
        sql`${voucherLines.partyId} is not null`,
        eq(vouchers.type, 'journal'),
        eq(vouchers.status, 'posted'),
        sql`(${vouchers.narration} like 'Opening balance%' or exists (select 1 from vouchers orig where orig.id = ${vouchers.reversalOfId} and orig.narration like 'Opening balance%'))`,
        lte(vouchers.voucherDate, asAt),
        partyId ? eq(voucherLines.partyId, partyId) : undefined,
      ),
    )
    .groupBy(parties.id, parties.code, parties.name, parties.type);

  const payables: AgeingBillInput[] = [];
  const receivables: AgeingInvoiceInput[] = [];

  for (const row of rows) {
    const net = Number(row.netPaise ?? 0);
    const openingDate = row.openingDate || asAt;
    if (row.partyType === 'customer' && net > 0) {
      receivables.push({
        invoiceId: `opening:${row.partyId}`,
        partyId: row.partyId,
        partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
        partyType: row.partyType,
        projectId: null,
        projectLabel: null,
        invoiceNumber: 'Opening balance',
        invoiceDate: openingDate,
        dueDate: openingDate,
        totalPaise: net,
        retentionPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 0,
        retentionReleasedPaise: 0,
        nettedPaise: 0,
      });
    } else if (row.partyType !== 'customer' && net < 0) {
      payables.push({
        billId: `opening:${row.partyId}`,
        partyId: row.partyId,
        partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
        partyType: row.partyType,
        supplierInvoiceNumber: 'Opening balance',
        invoiceDate: openingDate,
        dueDate: openingDate,
        totalPaise: -net,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        nettedPaise: 0,
        lines: [],
      });
    }
  }
  return { payables, receivables };
}

export async function loadAgeingReportInTx(
  tx: Transaction,
  options: {
    asAt: IsoDate;
    projectId?: string;
    partyId?: string;
    userId?: string;
    role?: CompanyRole | null;
  },
): Promise<{ kind: 'ok'; report: AgeingReport } | { kind: 'not-found' } | { kind: 'forbidden' }> {
  const { asAt, projectId, partyId, userId, role = null } = options;

  const companyProjects = await tx
    .select({ id: projects.id, code: projects.code, name: projects.name })
    .from(projects);
  const projectLabels = new Map(
    companyProjects.map((project) => [project.id, project.name]),
  );

  if (projectId) {
    if (!projectLabels.has(projectId)) return { kind: 'not-found' };
    if (isProjectScoped(role) && userId) {
      const [member] = await tx
        .select({ projectId: projectMembers.projectId })
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
      if (!member) return { kind: 'forbidden' };
    }
  }

  const [billInputs, invoiceInputs, unallocatedReceiptsPaise, openingInputs] = await Promise.all([
    loadPayablesInputs(tx, asAt, partyId, projectLabels),
    loadReceivablesInputs(tx, asAt, projectId, partyId, projectLabels),
    projectId ? Promise.resolve(0) : loadUnallocatedReceiptsPaise(tx, asAt, partyId),
    projectId
      ? Promise.resolve({ payables: [] as AgeingBillInput[], receivables: [] as AgeingInvoiceInput[] })
      : loadOpeningBalanceAgeingInputsInTx(tx, asAt, partyId),
  ]);

  const filter = { projectId: projectId ?? null, partyId: partyId ?? null };
  const payables = buildPayablesAgeing([...billInputs, ...openingInputs.payables], asAt, filter);
  const receivables = buildReceivablesAgeing(
    [...invoiceInputs, ...openingInputs.receivables],
    asAt,
    filter,
  );

  const report: AgeingReport = {
    asAt,
    projectId: projectId ?? null,
    projectLabel: projectId ? (projectLabels.get(projectId) ?? null) : null,
    payables,
    receivables: {
      ...receivables,
      unallocatedReceiptsPaise,
    },
  };
  return { kind: 'ok', report };
}

export function registerAgeingRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /** Payables (AP) and receivables (AR) ageing buckets by party, scoped to company and optional project. */
  app.get(
    '/c/:companyId/ageing',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = query.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter the date as YYYY-MM-DD and choose valid filters.',
        } satisfies ApiErrorBody);
      }

      const asAt = parsed.data.asAt ?? todayInIndia();
      const { projectId, partyId } = parsed.data;
      const company = request.company!;

      const outcome = await withCompany(db, company.id, (tx) =>
        loadAgeingReportInTx(tx, {
          asAt,
          projectId,
          partyId,
          userId: request.auth!.user.id,
          role: company.role,
        }),
      );

      if (outcome.kind === 'not-found') return reply.code(404).send(PROJECT_NOT_FOUND);
      if (outcome.kind === 'forbidden') return reply.code(403).send(NOT_ASSIGNED);
      return outcome.report;
    },
  );
}
