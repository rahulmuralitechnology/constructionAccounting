import type { FastifyInstance } from 'fastify';
import { and, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  companies,
  creditNotes,
  debitNotes,
  invoices,
  officeExpenses,
  parties,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildTaxReport,
  expensePayeeLabel,
  isBillInProjectScope,
  isExpenseInProjectScope,
  isInvoiceInProjectScope,
  isProjectScoped,
  partyLabel,
  resolveTaxReportDateRange,
  taxReportExportFilename,
  taxReportToCsv,
  taxReportToXlsx,
  todayInIndia,
  type IsoDate,
  type TaxReport,
  type TaxReportBillInput,
  type TaxReportCreditNoteInput,
  type TaxReportDebitNoteInput,
  type TaxReportExpenseInput,
  type TaxReportInvoiceInput,
} from '@ledgerworks/domain';
import { listAudit, recordAudit } from '../audit/audit';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import { assignedProjectSet } from '../projects/routes';
import { buildPartyTdsSummaryInTx, listTdsSectionsInTx } from '../tax/tds';
import type { ReportRouteOptions } from './trial-balance';
import { isNotReversedVoucher } from '../vouchers/reversals';

const isoDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

const reportQuery = z.object({
  from: isoDateField.optional(),
  to: isoDateField.optional(),
  periodId: z.uuid().optional(),
});

const exportQuery = reportQuery.extend({
  format: z.enum(['csv', 'xlsx']).default('csv'),
});

const COMPANY_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Company not found.' };
const PERIOD_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Accounting period not found.',
};

export type TaxReportOutcome =
  | { kind: 'ok'; report: TaxReport }
  | { kind: 'not-found'; body: ApiErrorBody }
  | { kind: 'invalid-range'; message: string };

export async function buildTaxReportInTx(
  tx: Transaction,
  options: {
    companyId: string;
    userId: string;
    role: Parameters<typeof isProjectScoped>[0];
    from?: IsoDate;
    to?: IsoDate;
    periodId?: string;
  },
): Promise<TaxReportOutcome> {
  const [[comp], years] = await Promise.all([
    tx
      .select({
        id: companies.id,
        code: companies.code,
        legalName: companies.legalName,
        gstin: companies.gstin,
        pan: companies.pan,
        tan: companies.tan,
        stateCode: companies.stateCode,
        fyStartMonth: companies.fyStartMonth,
      })
      .from(companies)
      .where(eq(companies.id, options.companyId)),
    listFinancialYears(tx),
  ]);
  if (!comp) return { kind: 'not-found', body: COMPANY_NOT_FOUND };

  const range = resolveTaxReportDateRange(
    {
      periodId: options.periodId,
      from: options.from,
      to: options.to,
    },
    years,
    comp.fyStartMonth,
    todayInIndia(),
  );
  if (range.kind === 'period-not-found') {
    return { kind: 'not-found', body: PERIOD_NOT_FOUND };
  }
  if (range.kind === 'invalid-range') {
    return { kind: 'invalid-range', message: range.message };
  }

  const scoped = isProjectScoped(options.role);
  const [
    assigned,
    invoiceRows,
    creditNoteRows,
    billRows,
    debitNoteRows,
    expenseRows,
    tdsSummary,
    tdsConfigs,
  ] = await Promise.all([
    scoped ? assignedProjectSet(tx, options.userId) : Promise.resolve(null),
    tx
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        invoiceDate: invoices.invoiceDate,
        status: invoices.status,
        partyId: invoices.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        projectId: invoices.projectId,
        customerGstin: invoices.customerGstin,
        placeOfSupply: invoices.placeOfSupply,
        interState: invoices.interState,
        subtotalPaise: invoices.subtotalPaise,
        taxPaise: invoices.taxPaise,
        cgstPaise: invoices.cgstPaise,
        sgstPaise: invoices.sgstPaise,
        igstPaise: invoices.igstPaise,
        totalPaise: invoices.totalPaise,
      })
      .from(invoices)
      .innerJoin(parties, eq(parties.id, invoices.partyId))
      .where(and(eq(invoices.status, 'posted'), isNotReversedVoucher(invoices.voucherId))),
    tx
      .select({
        id: creditNotes.id,
        invoiceId: creditNotes.invoiceId,
        creditNoteNumber: creditNotes.creditNoteNumber,
        noteDate: creditNotes.noteDate,
        amountPaise: creditNotes.amountPaise,
        taxPaise: creditNotes.taxPaise,
        totalPaise: creditNotes.totalPaise,
        invoiceStatus: invoices.status,
        invoiceNumber: invoices.invoiceNumber,
        invoiceProjectId: invoices.projectId,
        partyId: invoices.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        customerGstin: invoices.customerGstin,
        placeOfSupply: invoices.placeOfSupply,
        interState: invoices.interState,
      })
      .from(creditNotes)
      .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
      .innerJoin(parties, eq(parties.id, invoices.partyId))
      .where(
        and(
          eq(invoices.status, 'posted'),
          gte(creditNotes.noteDate, range.fromDate),
          lte(creditNotes.noteDate, range.toDate),
        ),
      ),
    tx
      .select({
        id: bills.id,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        invoiceDate: bills.invoiceDate,
        status: bills.status,
        partyId: bills.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        supplierGstin: bills.supplierGstin,
        placeOfSupply: bills.placeOfSupply,
        interState: bills.interState,
        inputTaxEligible: bills.inputTaxEligible,
        inputTaxIneligibleReason: bills.inputTaxIneligibleReason,
        subtotalPaise: bills.subtotalPaise,
        taxPaise: bills.taxPaise,
        cgstPaise: bills.cgstPaise,
        sgstPaise: bills.sgstPaise,
        igstPaise: bills.igstPaise,
        totalPaise: bills.totalPaise,
      })
      .from(bills)
      .innerJoin(parties, eq(parties.id, bills.partyId))
      .where(and(eq(bills.status, 'posted'), isNotReversedVoucher(bills.voucherId))),
    tx
      .select({
        id: debitNotes.id,
        billId: debitNotes.billId,
        noteDate: debitNotes.noteDate,
        amountPaise: debitNotes.amountPaise,
        taxPaise: debitNotes.taxPaise,
        totalPaise: debitNotes.totalPaise,
        voucherNumber: vouchers.number,
        billStatus: bills.status,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        partyId: bills.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        supplierGstin: bills.supplierGstin,
        placeOfSupply: bills.placeOfSupply,
        interState: bills.interState,
        inputTaxEligible: bills.inputTaxEligible,
        inputTaxIneligibleReason: bills.inputTaxIneligibleReason,
      })
      .from(debitNotes)
      .innerJoin(bills, eq(bills.id, debitNotes.billId))
      .innerJoin(parties, eq(parties.id, bills.partyId))
      .leftJoin(vouchers, eq(vouchers.id, debitNotes.voucherId))
      .where(
        and(
          eq(bills.status, 'posted'),
          gte(debitNotes.noteDate, range.fromDate),
          lte(debitNotes.noteDate, range.toDate),
        ),
      ),
    tx
      .select({
        id: officeExpenses.id,
        expenseNumber: officeExpenses.expenseNumber,
        expenseDate: officeExpenses.expenseDate,
        status: officeExpenses.status,
        partyId: officeExpenses.partyId,
        partyCode: parties.code,
        partyName: parties.name,
        vendorName: officeExpenses.vendorName,
        projectId: officeExpenses.projectId,
        vendorGstin: officeExpenses.vendorGstin,
        placeOfSupply: officeExpenses.placeOfSupply,
        interState: officeExpenses.interState,
        inputTaxEligible: officeExpenses.inputTaxEligible,
        inputTaxIneligibleReason: officeExpenses.inputTaxIneligibleReason,
        amountPaise: officeExpenses.amountPaise,
        taxPaise: officeExpenses.taxPaise,
        cgstPaise: officeExpenses.cgstPaise,
        sgstPaise: officeExpenses.sgstPaise,
        igstPaise: officeExpenses.igstPaise,
        totalPaise: officeExpenses.totalPaise,
      })
      .from(officeExpenses)
      .leftJoin(parties, eq(parties.id, officeExpenses.partyId))
      .where(
        and(
          eq(officeExpenses.status, 'posted'),
          gte(officeExpenses.expenseDate, range.fromDate),
          lte(officeExpenses.expenseDate, range.toDate),
        ),
      ),
    buildPartyTdsSummaryInTx(tx, {
      userId: options.userId,
      role: options.role,
      from: range.fromDate,
      to: range.toDate,
    }),
    listTdsSectionsInTx(tx),
  ]);

  let scopedBillRows = billRows;
  let scopedInvoiceRows = invoiceRows;
  let scopedCreditNoteRows = creditNoteRows;
  let scopedDebitNoteRows = debitNoteRows;
  let scopedExpenseRows = expenseRows;

  if (assigned !== null) {
    scopedInvoiceRows = invoiceRows.filter((row) => isInvoiceInProjectScope(row, assigned));
    scopedCreditNoteRows = creditNoteRows.filter((row) =>
      isInvoiceInProjectScope({ projectId: row.invoiceProjectId }, assigned),
    );
    scopedExpenseRows = expenseRows.filter((row) => isExpenseInProjectScope(row, assigned));

    if (billRows.length > 0) {
      const lineRows = await tx
        .select({ billId: billLines.billId, projectId: billLines.projectId })
        .from(billLines);
      const linesByBill = new Map<string, { projectId: string | null }[]>();
      for (const line of lineRows) {
        const list = linesByBill.get(line.billId) ?? [];
        list.push({ projectId: line.projectId });
        linesByBill.set(line.billId, list);
      }
      scopedBillRows = billRows.filter((row) =>
        isBillInProjectScope({ lines: (linesByBill.get(row.id) ?? []) as never[] }, assigned),
      );
      const scopedBillIds = new Set(scopedBillRows.map((row) => row.id));
      scopedDebitNoteRows = debitNoteRows.filter((row) => scopedBillIds.has(row.billId));
    } else {
      scopedDebitNoteRows = [];
    }
  }

  const mappedInvoices: TaxReportInvoiceInput[] = scopedInvoiceRows.map((row) => ({
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    invoiceDate: row.invoiceDate,
    status: row.status,
    partyId: row.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    customerGstin: row.customerGstin,
    placeOfSupply: row.placeOfSupply,
    interState: row.interState,
    subtotalPaise: row.subtotalPaise,
    taxPaise: row.taxPaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    igstPaise: row.igstPaise,
    totalPaise: row.totalPaise,
  }));

  const mappedCreditNotes: TaxReportCreditNoteInput[] = scopedCreditNoteRows.map((row) => ({
    id: row.id,
    invoiceId: row.invoiceId,
    creditNoteNumber: row.creditNoteNumber,
    noteDate: row.noteDate,
    amountPaise: row.amountPaise,
    taxPaise: row.taxPaise,
    totalPaise: row.totalPaise,
    invoiceStatus: row.invoiceStatus,
    invoiceNumber: row.invoiceNumber,
    partyId: row.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    customerGstin: row.customerGstin,
    placeOfSupply: row.placeOfSupply,
    interState: row.interState,
  }));

  const mappedBills: TaxReportBillInput[] = scopedBillRows.map((row) => ({
    id: row.id,
    supplierInvoiceNumber: row.supplierInvoiceNumber,
    invoiceDate: row.invoiceDate,
    status: row.status,
    partyId: row.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    supplierGstin: row.supplierGstin,
    placeOfSupply: row.placeOfSupply,
    interState: row.interState,
    inputTaxEligible: row.inputTaxEligible,
    inputTaxIneligibleReason: row.inputTaxIneligibleReason,
    subtotalPaise: row.subtotalPaise,
    taxPaise: row.taxPaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    igstPaise: row.igstPaise,
    totalPaise: row.totalPaise,
  }));

  const mappedDebitNotes: TaxReportDebitNoteInput[] = scopedDebitNoteRows.map((row) => ({
    id: row.id,
    billId: row.billId,
    noteDate: row.noteDate,
    amountPaise: row.amountPaise,
    taxPaise: row.taxPaise,
    totalPaise: row.totalPaise,
    documentNumber: row.voucherNumber ?? `DN-${row.id.slice(0, 8)}`,
    voucherNumber: row.voucherNumber,
    billStatus: row.billStatus,
    supplierInvoiceNumber: row.supplierInvoiceNumber,
    partyId: row.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    supplierGstin: row.supplierGstin,
    placeOfSupply: row.placeOfSupply,
    interState: row.interState,
    inputTaxEligible: row.inputTaxEligible,
    inputTaxIneligibleReason: row.inputTaxIneligibleReason,
  }));

  const mappedExpenses: TaxReportExpenseInput[] = scopedExpenseRows.map((row) => {
    const formattedParty =
      row.partyCode && row.partyName
        ? partyLabel({ code: row.partyCode, name: row.partyName })
        : null;
    return {
      id: row.id,
      expenseNumber: row.expenseNumber,
      expenseDate: row.expenseDate,
      status: row.status,
      partyId: row.partyId,
      partyName: formattedParty,
      vendorName: row.vendorName,
      payeeLabel: expensePayeeLabel({ partyName: formattedParty, vendorName: row.vendorName }),
      vendorGstin: row.vendorGstin,
      placeOfSupply: row.placeOfSupply,
      interState: row.interState,
      inputTaxEligible: row.inputTaxEligible,
      inputTaxIneligibleReason: row.inputTaxIneligibleReason,
      amountPaise: row.amountPaise,
      taxPaise: row.taxPaise,
      cgstPaise: row.cgstPaise,
      sgstPaise: row.sgstPaise,
      igstPaise: row.igstPaise,
      totalPaise: row.totalPaise,
    };
  });

  const report = buildTaxReport({
    company: {
      id: comp.id,
      code: comp.code,
      legalName: comp.legalName,
      gstin: comp.gstin,
      pan: comp.pan,
      tan: comp.tan,
      stateCode: comp.stateCode,
    },
    fromDate: range.fromDate,
    toDate: range.toDate,
    periodId: range.periodId,
    periodLabel: range.periodLabel,
    invoices: mappedInvoices,
    creditNotes: mappedCreditNotes,
    bills: mappedBills,
    debitNotes: mappedDebitNotes,
    officeExpenses: mappedExpenses,
    tdsSummary,
    tdsConfigs,
  });

  return { kind: 'ok', report };
}

export function registerTaxReportRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/tax-reports',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = reportQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid tax report filters.',
        } satisfies ApiErrorBody);
      }

      const outcome = await withCompany(db, request.company!.id, (tx) =>
        buildTaxReportInTx(tx, {
          companyId: request.company!.id,
          userId: request.auth!.user.id,
          role: request.company!.role,
          from: parsed.data.from,
          to: parsed.data.to,
          periodId: parsed.data.periodId,
        }),
      );

      if (outcome.kind === 'not-found') return reply.code(404).send(outcome.body);
      if (outcome.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: outcome.message,
        } satisfies ApiErrorBody);
      }
      return outcome.report;
    },
  );

  app.get(
    '/c/:companyId/tax-reports/export',
    { preHandler: [...companyAccess, requirePermission('accounting', 'export')] },
    async (request, reply) => {
      const parsed = exportQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify format (csv or xlsx) and valid YYYY-MM-DD date filters.',
        } satisfies ApiErrorBody);
      }

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const { format, from, to, periodId } = parsed.data;

      const outcome = await withCompany(db, companyId, async (tx) => {
        const result = await buildTaxReportInTx(tx, {
          companyId,
          userId: actor.id,
          role: request.company!.role,
          from,
          to,
          periodId,
        });
        if (result.kind !== 'ok') return result;

        await recordAudit(tx, {
          companyId,
          entityType: 'tax_report',
          entityId: companyId,
          action: 'export',
          actor,
          summary: `Exported tax report (${format.toUpperCase()}) for ${result.report.fromDate} to ${result.report.toDate}`,
        });
        return result;
      });

      if (outcome.kind === 'not-found') return reply.code(404).send(outcome.body);
      if (outcome.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: outcome.message,
        } satisfies ApiErrorBody);
      }

      const filename = taxReportExportFilename(outcome.report, format);
      if (format === 'csv') {
        const csvBytes = Buffer.from(taxReportToCsv(outcome.report), 'utf8');
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${filename}"`)
          .header('cache-control', 'no-store')
          .send(csvBytes);
      }

      const xlsxBytes = Buffer.from(taxReportToXlsx(outcome.report));
      return reply
        .header(
          'content-type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('content-disposition', `attachment; filename="${filename}"`)
        .header('cache-control', 'no-store')
        .send(xlsxBytes);
    },
  );

  app.get(
    '/c/:companyId/tax-reports/history',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) =>
      withCompany(db, request.company!.id, (tx) =>
        listAudit(tx, 'tax_report', request.company!.id),
      ),
  );
}
