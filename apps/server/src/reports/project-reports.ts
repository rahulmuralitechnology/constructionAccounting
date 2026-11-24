import type { FastifyInstance } from 'fastify';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  creditNotes,
  debitNotes,
  dimensionValues,
  invoices,
  ledgers,
  parties,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildEmptyProjectReportPack,
  buildProjectReportPack,
  isProjectScoped,
  partyLabel,
  resolveProjectReportDateRange,
  UNASSIGNED_PROJECT_SITE_FILTER,
  type CompanyRole,
  type InvoiceBillingMode,
  type IsoDate,
  type PartyType,
  type ProjectCostBillInput,
  type ProjectReportBillInput,
  type ProjectReportInvoiceInput,
  type ProjectReportPack,
} from '@ledgerworks/domain';
import { listBillableCostsInTx } from '../billable-costs/routes';
import { billRetentionReleasedPaise } from '../bills/withheld';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import {
  assignedProjectSet,
  loadProjectCostsInTx,
  loadProjectDetailsInTx,
} from '../projects/routes';
import type { ReportRouteOptions } from './trial-balance';

const isoDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

const siteFilterSchema = z.union([z.uuid(), z.literal(UNASSIGNED_PROJECT_SITE_FILTER)]);

const querySchema = z.object({
  projectId: z.uuid().optional(),
  siteId: siteFilterSchema.optional(),
  periodId: z.uuid().optional(),
  fromDate: isoDateField.optional(),
  toDate: isoDateField.optional(),
});

const PROJECT_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project not found.' };
const SITE_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project site not found.' };
const PERIOD_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Accounting period not found.',
};
const NOT_ASSIGNED: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You are not assigned to this project.',
};

const billPaidPaise =
  sql<number>`coalesce((select sum(pa.amount_paise) from payment_allocations pa where pa.bill_id = "bills"."id"), 0)`.mapWith(
    Number,
  );
const billDebitNotePaise =
  sql<number>`coalesce((select sum(dn.total_paise) from debit_notes dn where dn.bill_id = "bills"."id"), 0)`.mapWith(
    Number,
  );
const billNettedPaise =
  sql<number>`coalesce((select sum(pn.amount_paise) from party_nettings pn where pn.bill_id = "bills"."id" and pn.status = 'posted'), 0)`.mapWith(
    Number,
  );

const invoiceReceivedPaise =
  sql<number>`coalesce((select sum(ra.amount_paise) from receipt_allocations ra where ra.invoice_id = "invoices"."id"), 0)`.mapWith(
    Number,
  );
const invoiceCreditNotePaise =
  sql<number>`coalesce((select sum(cn.total_paise) from credit_notes cn where cn.invoice_id = "invoices"."id"), 0)`.mapWith(
    Number,
  );
const invoiceRetentionReleasedPaise =
  sql<number>`coalesce((select sum(rr.amount_paise) from retention_releases rr where rr.invoice_id = "invoices"."id"), 0)`.mapWith(
    Number,
  );
const invoiceNettedPaise =
  sql<number>`coalesce((select sum(pn.amount_paise) from party_nettings pn where pn.invoice_id = "invoices"."id" and pn.status = 'posted'), 0)`.mapWith(
    Number,
  );

/** Loads the consolidated Project Report Pack inside an RLS-scoped transaction. */
export async function loadProjectReportInTx(
  tx: Transaction,
  options: {
    userId: string;
    role: CompanyRole | null;
    projectId?: string;
    siteId?: string;
    periodId?: string;
    fromDate?: IsoDate;
    toDate?: IsoDate;
  },
): Promise<
  | { kind: 'ok'; report: ProjectReportPack }
  | { kind: 'not-found'; body: ApiErrorBody }
  | { kind: 'forbidden' }
  | { kind: 'invalid-range'; message: string }
> {
  const { projectId, siteId, periodId, fromDate, toDate, userId, role } = options;
  const scoped = isProjectScoped(role);
  const [years, assigned] = await Promise.all([
    listFinancialYears(tx),
    scoped ? assignedProjectSet(tx, userId) : Promise.resolve(null),
  ]);

  const range = resolveProjectReportDateRange({ periodId, fromDate, toDate }, years);
  if (range.kind === 'period-not-found') {
    return { kind: 'not-found', body: PERIOD_NOT_FOUND };
  }
  if (range.kind === 'invalid-range') {
    return { kind: 'invalid-range', message: range.message };
  }

  let project;
  if (projectId) {
    const [loaded] = await loadProjectDetailsInTx(tx, [projectId]);
    if (!loaded) {
      return { kind: 'not-found', body: PROJECT_NOT_FOUND };
    }
    if (assigned && !assigned.has(loaded.id)) {
      return { kind: 'forbidden' };
    }
    project = loaded;
  } else if (assigned && assigned.size === 0) {
    project = undefined;
  } else {
    const loaded = await loadProjectDetailsInTx(
      tx,
      assigned ? [...assigned] : undefined,
    );
    project = loaded[0];
  }

  if (!project) {
    return {
      kind: 'ok',
      report: buildEmptyProjectReportPack(
        {
          projectId: null,
          siteId: siteId ?? null,
          periodId: range.periodId,
          fromDate: range.fromDate,
          toDate: range.toDate,
        },
        range.periodLabel,
      ),
    };
  }

  const [
    siteRows,
    ledgerRows,
    partyRows,
    billRows,
    invoiceRows,
    readyBillableCostsResponse,
    costSummary,
  ] = await Promise.all([
    tx
      .select({
        id: dimensionValues.id,
        code: dimensionValues.code,
        name: dimensionValues.name,
        projectId: dimensionValues.projectId,
        active: dimensionValues.active,
      })
      .from(dimensionValues)
      .where(eq(dimensionValues.kind, 'site')),
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        costCategory: ledgers.costCategory,
      })
      .from(ledgers),
    tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
      })
      .from(parties),
    tx
      .select({
        bill: bills,
        partyCode: parties.code,
        partyName: parties.name,
        partyType: parties.type,
        voucherNumber: vouchers.number,
        paidPaise: billPaidPaise,
        debitNotePaise: billDebitNotePaise,
        nettedPaise: billNettedPaise,
        retentionReleasedPaise: billRetentionReleasedPaise,
      })
      .from(bills)
      .innerJoin(parties, eq(parties.id, bills.partyId))
      .leftJoin(vouchers, eq(vouchers.id, bills.voucherId)),
    tx
      .select({
        invoice: invoices,
        partyCode: parties.code,
        partyName: parties.name,
        siteCode: dimensionValues.code,
        siteName: dimensionValues.name,
        receivedPaise: invoiceReceivedPaise,
        creditNotePaise: invoiceCreditNotePaise,
        retentionReleasedPaise: invoiceRetentionReleasedPaise,
        nettedPaise: invoiceNettedPaise,
      })
      .from(invoices)
      .innerJoin(parties, eq(parties.id, invoices.partyId))
      .leftJoin(dimensionValues, eq(dimensionValues.id, invoices.siteId))
      .where(eq(invoices.projectId, project.id)),
    listBillableCostsInTx(tx, role, userId, {
      view: 'ready_to_bill',
      projectId: project.id,
    }),
    loadProjectCostsInTx(tx, project, {
      siteId: siteId ?? null,
      fromDate: range.fromDate,
      toDate: range.toDate,
    }),
  ]);

  if (siteId && siteId !== UNASSIGNED_PROJECT_SITE_FILTER) {
    const belongsToProject =
      project.sites.some((site) => site.id === siteId) ||
      siteRows.some((site) => site.id === siteId && site.projectId === project.id);
    if (!belongsToProject) {
      return { kind: 'not-found', body: SITE_NOT_FOUND };
    }
  }

  const billIds = billRows.map((row) => row.bill.id);
  const invoiceIds = invoiceRows.map((row) => row.invoice.id);

  const [billLineRows, debitNoteRows, creditNoteRows] = await Promise.all([
    billIds.length > 0
      ? tx
          .select({
            line: billLines,
            ledgerName: ledgers.name,
          })
          .from(billLines)
          .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
          .where(inArray(billLines.billId, billIds))
          .orderBy(asc(billLines.lineNo))
      : [],
    billIds.length > 0
      ? tx
          .select({
            note: debitNotes,
            returnLedgerName: ledgers.name,
            voucherNumber: vouchers.number,
          })
          .from(debitNotes)
          .innerJoin(ledgers, eq(ledgers.id, debitNotes.returnLedgerId))
          .innerJoin(vouchers, eq(vouchers.id, debitNotes.voucherId))
          .where(inArray(debitNotes.billId, billIds))
          .orderBy(asc(debitNotes.noteDate), asc(debitNotes.createdAt))
      : [],
    invoiceIds.length > 0
      ? tx
          .select()
          .from(creditNotes)
          .where(inArray(creditNotes.invoiceId, invoiceIds))
          .orderBy(asc(creditNotes.noteDate), asc(creditNotes.creditNoteNumber))
      : [],
  ]);

  const linesByBillId = new Map<string, ProjectReportBillInput['lines'][number][]>();
  for (const { line, ledgerName } of billLineRows) {
    const list = linesByBillId.get(line.billId) ?? [];
    list.push({
      lineNo: line.lineNo,
      description: line.description,
      ledgerId: line.ledgerId,
      ledgerName,
      amountPaise: line.amountPaise,
      taxPaise: line.taxPaise,
      projectId: line.projectId,
      siteId: line.siteId,
      costCategory: line.costCategory ?? null,
    });
    linesByBillId.set(line.billId, list);
  }

  const debitNotesByBillId = new Map<string, ProjectCostBillInput['debitNotes'][number][]>();
  for (const { note, returnLedgerName, voucherNumber } of debitNoteRows) {
    const list = debitNotesByBillId.get(note.billId) ?? [];
    list.push({
      id: note.id,
      noteDate: note.noteDate,
      reason: note.reason,
      returnLedgerId: note.returnLedgerId,
      returnLedgerName,
      amountPaise: note.amountPaise,
      voucher: { id: note.voucherId, number: voucherNumber },
    });
    debitNotesByBillId.set(note.billId, list);
  }

  const creditNotesByInvoiceId = new Map<
    string,
    NonNullable<ProjectReportInvoiceInput['creditNotes']>[number][]
  >();
  for (const note of creditNoteRows) {
    const list = creditNotesByInvoiceId.get(note.invoiceId) ?? [];
    list.push({
      id: note.id,
      creditNoteNumber: note.creditNoteNumber,
      noteDate: note.noteDate,
      reason: note.reason,
      amountPaise: note.amountPaise,
      taxPaise: note.taxPaise,
      totalPaise: note.totalPaise,
    });
    creditNotesByInvoiceId.set(note.invoiceId, list);
  }

  const reportBills: ProjectReportBillInput[] = billRows.map((row) => ({
    id: row.bill.id,
    partyId: row.bill.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    partyType: row.partyType as PartyType,
    supplierInvoiceNumber: row.bill.supplierInvoiceNumber,
    invoiceDate: row.bill.invoiceDate,
    dueDate: row.bill.dueDate,
    status: row.bill.status,
    subtotalPaise: row.bill.subtotalPaise,
    taxPaise: row.bill.taxPaise,
    totalPaise: row.bill.totalPaise,
    tdsPaise: row.bill.tdsPaise,
    deductions: {
      advanceRecoveryPaise: row.bill.advanceRecoveryPaise,
      retentionPaise: row.bill.retentionPaise,
      recoveryPaise: row.bill.recoveryPaise,
      otherDeductionPaise: row.bill.otherDeductionPaise,
      otherDeductionNote: row.bill.otherDeductionNote,
    },
    paidPaise: row.paidPaise,
    debitNotePaise: row.debitNotePaise,
    nettedPaise: row.nettedPaise,
    retentionReleasedPaise: row.retentionReleasedPaise,
    lines: linesByBillId.get(row.bill.id) ?? [],
    debitNotes: debitNotesByBillId.get(row.bill.id) ?? [],
    voucher: row.bill.voucherId
      ? { id: row.bill.voucherId, number: row.voucherNumber ?? null }
      : null,
  }));

  const reportInvoices: ProjectReportInvoiceInput[] = invoiceRows.map((row) => ({
    id: row.invoice.id,
    invoiceNumber: row.invoice.invoiceNumber,
    invoiceDate: row.invoice.invoiceDate,
    dueDate: row.invoice.dueDate,
    partyId: row.invoice.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    projectId: row.invoice.projectId,
    siteId: row.invoice.siteId,
    siteName: row.siteName
      ? row.siteCode
        ? `${row.siteCode} · ${row.siteName}`
        : row.siteName
      : null,
    status: row.invoice.status,
    billingMode: (row.invoice.billingMode as InvoiceBillingMode) ?? 'standard',
    markupPaise: row.invoice.markupPaise,
    subtotalPaise: row.invoice.subtotalPaise,
    taxPaise: row.invoice.taxPaise,
    totalPaise: row.invoice.totalPaise,
    retentionPaise: row.invoice.retentionPaise,
    retentionReleasedPaise: row.retentionReleasedPaise,
    receivedPaise: row.receivedPaise,
    creditNotePaise: row.creditNotePaise,
    nettedPaise: row.nettedPaise,
    creditNotes: creditNotesByInvoiceId.get(row.invoice.id) ?? [],
  }));

  const report = buildProjectReportPack(
    {
      project,
      sites: siteRows,
      ledgers: ledgerRows,
      parties: partyRows,
      costSummary,
      bills: reportBills,
      invoices: reportInvoices,
      readyBillableCosts: readyBillableCostsResponse.items,
      periodLabel: range.periodLabel,
    },
    {
      siteId: siteId ?? null,
      periodId: range.periodId,
      fromDate: range.fromDate,
      toDate: range.toDate,
    },
  );

  return { kind: 'ok', report };
}

export function registerProjectReportRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /**
   * Consolidated project report pack covering project & site costs, budget variance (with
   * committed amounts), client billing & unbilled backlog, contractor costs & payable retention,
   * and profitability, filterable by site and period/date range (Req 12.9).
   */
  app.get(
    '/c/:companyId/project-reports',
    { preHandler: [...companyAccess, requirePermission('projects', 'view')] },
    async (request, reply) => {
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid project report filters.',
        } satisfies ApiErrorBody);
      }

      const company = request.company!;
      const userId = request.auth!.user.id;
      const outcome = await withCompany(db, company.id, (tx) =>
        loadProjectReportInTx(tx, {
          userId,
          role: company.role,
          ...parsed.data,
        }),
      );

      if (outcome.kind === 'not-found') return reply.code(404).send(outcome.body);
      if (outcome.kind === 'forbidden') return reply.code(403).send(NOT_ASSIGNED);
      if (outcome.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: outcome.message,
        } satisfies ApiErrorBody);
      }
      return outcome.report;
    },
  );
}
