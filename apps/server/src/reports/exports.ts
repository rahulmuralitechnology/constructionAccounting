import { deflateSync, inflateSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { companies, parties } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  AUDIT_ACTION_LABELS,
  billToDocumentPdf,
  claimToDocumentPdf,
  clientAccountStatementToPdf,
  DIMENSIONS,
  documentTemplateToPdfTemplate,
  EXPENSE_REPORT_STATUSES,
  EXPORTABLE_REPORT_KINDS,
  filterAndSortPartyLedger,
  invoiceToDocumentPdf,
  PARTY_LEDGER_SORTS,
  partyLedgerProjectFilterLabel,
  PRINTABLE_DOCUMENT_TYPES,
  REPORT_EXPORT_FORMATS,
  resolveCashFlowDateRange,
  serializeReportExport,
  tdsSectionConfigLabel,
  tdsSectionLabel,
  todayInIndia,
  UNASSIGNED_PROJECT_SITE_FILTER,
  voucherToDocumentPdf,
  voucherTypeLabel,
  type AuditAction,
  type AuditEntityType,
  type ExportFilePayload,
  type ReportExportPayload,
} from '@ledgerworks/domain';
import { listCompanyAudit, recordAudit } from '../audit/audit';
import { loadBill } from '../bills/routes';
import { loadExpenseClaim } from '../claims/routes';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { toCompany } from '../companies/routes';
import { loadDocumentTemplateInTx, loadPrimaryBankDetailsInTx } from '../documents/templates';
import { listFinancialYears } from '../financial-years/years';
import { loadInvoice } from '../invoices/routes';
import { loadLedgerStatementInTx } from '../ledgers/routes';
import { loadPartyInTx, loadPartyLedgerInTx } from '../parties/routes';
import { listTdsSectionsInTx } from '../tax/tds';
import { loadVoucher } from '../vouchers/routes';
import { loadAgeingReportInTx } from './ageing';
import { loadBalanceSheetInTx } from './balance-sheet';
import { loadCompanyCashFlowInTx } from './cash-flow';
import { loadExpenseReportInTx } from './expense-reports';
import { loadProfitLossInTx } from './profit-loss';
import { loadProjectReportInTx } from './project-reports';
import { loadTrialBalanceInTx, type ReportRouteOptions } from './trial-balance';

const isoDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

const reportQuery = z.object({
  report: z.enum(EXPORTABLE_REPORT_KINDS),
  format: z.enum(REPORT_EXPORT_FORMATS).default('pdf'),
  delivery: z.enum(['binary', 'base64']).default('binary'),
  year: z.uuid().optional(),
  period: z.uuid().optional(),
  periodId: z.uuid().optional(),
  compare: z.enum(['previous']).optional(),
  asAt: isoDateField.optional(),
  from: isoDateField.optional(),
  to: isoDateField.optional(),
  fromDate: isoDateField.optional(),
  toDate: isoDateField.optional(),
  ledgerId: z.uuid().optional(),
  dimension: z.enum(DIMENSIONS.map((option) => option.value)).optional(),
  value: z.uuid().optional(),
  projectId: z.uuid().optional(),
  siteId: z.union([z.uuid(), z.literal(UNASSIGNED_PROJECT_SITE_FILTER)]).optional(),
  partyId: z.uuid().optional(),
  projectName: z.string().max(300).optional(),
  sort: z.enum(PARTY_LEDGER_SORTS).optional(),
  employeeId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  status: z.enum(EXPENSE_REPORT_STATUSES).optional(),
});

const documentQuery = z.object({
  type: z.enum(PRINTABLE_DOCUMENT_TYPES),
  id: z.uuid(),
  delivery: z.enum(['binary', 'base64']).default('binary'),
  layout: z.enum(['standard', 'client_bill']).default('standard'),
});

const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS) as [AuditAction, ...AuditAction[]];

const auditQuery = z.object({
  action: z.enum(AUDIT_ACTIONS).optional(),
  entityType: z.string().max(60).optional(),
  entityId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

type ExportOutcome =
  | { kind: 'ok'; file: ExportFilePayload }
  | { kind: 'error'; status: number; body: ApiErrorBody };

const COMPANY_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Company not found.' };

async function loadPartyAddress(tx: Transaction, partyId: string) {
  const [party] = await tx
    .select({
      address: parties.address,
      stateCode: parties.stateCode,
      pincode: parties.pincode,
      pan: parties.pan,
      gstin: parties.gstin,
    })
    .from(parties)
    .where(eq(parties.id, partyId));
  return party ?? null;
}

function sendExportFile(
  reply: {
    header: (name: string, value: string) => typeof reply;
    send: (payload: unknown) => unknown;
  },
  file: ExportFilePayload,
  delivery: 'binary' | 'base64',
) {
  if (delivery === 'base64') {
    return {
      filename: file.filename,
      contentType: file.contentType,
      contentBase64: Buffer.from(file.bytes).toString('base64'),
    };
  }
  return reply
    .header('content-type', file.contentType)
    .header('content-disposition', `attachment; filename="${file.filename}"`)
    .header('cache-control', 'no-store')
    .send(Buffer.from(file.bytes));
}

export function registerExportRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /** Exports any supported accounting or project report as CSV, Excel (.xlsx), or PDF, audited as `export`. */
  app.get(
    '/c/:companyId/exports/report',
    { preHandler: [...companyAccess, requirePermission('accounting', 'export')] },
    async (request, reply) => {
      const parsed = reportQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify a valid report, format (csv, xlsx, pdf), and filter parameters.',
        } satisfies ApiErrorBody);
      }

      const params = parsed.data;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const role = request.company!.role;

      const outcome: ExportOutcome = await withCompany(db, companyId, async (tx) => {
        const [compRow] = await tx.select().from(companies).where(eq(companies.id, companyId));
        if (!compRow) return { kind: 'error', status: 404, body: COMPANY_NOT_FOUND };
        const company = toCompany(compRow);

        let payload: ReportExportPayload;
        let auditEntityId = companyId;
        let summaryDetail = '';

        switch (params.report) {
          case 'trial-balance': {
            const report = await loadTrialBalanceInTx(tx, {
              yearId: params.year,
              periodId: params.period,
            });
            if (!report) {
              return {
                kind: 'error',
                status: 404,
                body: { code: 'NOT_FOUND', message: 'Financial year not found.' },
              };
            }
            payload = { kind: 'trial-balance', company, report };
            summaryDetail = `trial balance (${report.from} to ${report.to})`;
            break;
          }

          case 'profit-and-loss': {
            const report = await loadProfitLossInTx(tx, {
              year: params.year,
              period: params.period,
              compare: params.compare,
            });
            if (!report) {
              return {
                kind: 'error',
                status: 404,
                body: { code: 'NOT_FOUND', message: 'Financial year not found.' },
              };
            }
            payload = { kind: 'profit-and-loss', company, report };
            summaryDetail = `profit and loss (${report.range.from} to ${report.range.to})`;
            break;
          }

          case 'balance-sheet': {
            const asAt = params.asAt ?? todayInIndia();
            const report = await loadBalanceSheetInTx(tx, asAt);
            payload = { kind: 'balance-sheet', company, report };
            summaryDetail = `balance sheet (as at ${report.asAt})`;
            break;
          }

          case 'general-ledger': {
            if (!params.ledgerId) {
              return {
                kind: 'error',
                status: 400,
                body: { code: 'VALIDATION_FAILED', message: 'Choose a ledger to export.' },
              };
            }
            if (params.from && params.to && params.from > params.to) {
              return {
                kind: 'error',
                status: 400,
                body: {
                  code: 'VALIDATION_FAILED',
                  message: 'Choose a start date on or before the end date.',
                },
              };
            }
            const loaded = await loadLedgerStatementInTx(tx, {
              ledgerId: params.ledgerId,
              from: params.from,
              to: params.to,
              dimension: params.dimension,
              value: params.value,
            });
            if (!loaded) {
              return {
                kind: 'error',
                status: 404,
                body: { code: 'NOT_FOUND', message: 'Ledger not found.' },
              };
            }
            payload = {
              kind: 'general-ledger',
              company,
              ledger: loaded.ledger,
              statement: loaded.statement,
            };
            auditEntityId = loaded.ledger.id;
            summaryDetail = `general ledger ${loaded.ledger.name} (${loaded.statement.from} to ${loaded.statement.to})`;
            break;
          }

          case 'party-ledger': {
            if (!params.partyId) {
              return {
                kind: 'error',
                status: 400,
                body: { code: 'VALIDATION_FAILED', message: 'Choose a party to export.' },
              };
            }
            const [party, ledger] = await Promise.all([
              loadPartyInTx(tx, companyId, params.partyId),
              loadPartyLedgerInTx(tx, params.partyId),
            ]);
            if (!party || !ledger) {
              return {
                kind: 'error',
                status: 404,
                body: { code: 'NOT_FOUND', message: 'Party not found.' },
              };
            }
            const filteredLedger = filterAndSortPartyLedger(ledger, {
              projectName: params.projectName,
              sort: params.sort,
            });
            const projectFilterLabel = partyLedgerProjectFilterLabel(params.projectName);
            payload = {
              kind: 'party-ledger',
              company,
              party,
              ledger: filteredLedger,
              asAt: todayInIndia(),
              projectFilterLabel,
            };
            auditEntityId = party.id;
            summaryDetail = projectFilterLabel
              ? `party ledger ${party.code} ${party.name} (${projectFilterLabel})`
              : `party ledger ${party.code} ${party.name}`;
            break;
          }

          case 'ageing': {
            const asAt = params.asAt ?? todayInIndia();
            const res = await loadAgeingReportInTx(tx, {
              asAt,
              projectId: params.projectId,
              partyId: params.partyId,
              userId: actor.id,
              role,
            });
            if (res.kind === 'not-found') {
              return {
                kind: 'error',
                status: 404,
                body: { code: 'NOT_FOUND', message: 'Project not found.' },
              };
            }
            if (res.kind === 'forbidden') {
              return {
                kind: 'error',
                status: 403,
                body: { code: 'FORBIDDEN', message: 'You are not assigned to this project.' },
              };
            }
            payload = { kind: 'ageing', company, report: res.report };
            summaryDetail = `ageing report (as at ${res.report.asAt})`;
            break;
          }

          case 'expense-reports': {
            const res = await loadExpenseReportInTx(tx, {
              userId: actor.id,
              role,
              periodId: params.periodId,
              fromDate: params.fromDate,
              toDate: params.toDate,
              employeeId: params.employeeId,
              categoryId: params.categoryId,
              projectId: params.projectId,
              siteId: params.siteId,
              status: params.status,
            });
            if (res.kind === 'not-found') {
              return { kind: 'error', status: 404, body: res.body };
            }
            if (res.kind === 'forbidden') {
              return {
                kind: 'error',
                status: 403,
                body: { code: 'FORBIDDEN', message: 'You are not assigned to this project.' },
              };
            }
            if (res.kind === 'invalid-range') {
              return {
                kind: 'error',
                status: 400,
                body: { code: 'VALIDATION_FAILED', message: res.message },
              };
            }
            payload = { kind: 'expense-reports', company, report: res.report };
            summaryDetail = `expense report (${res.report.periodLabel ?? 'all dates'})`;
            break;
          }

          case 'project-reports': {
            const res = await loadProjectReportInTx(tx, {
              userId: actor.id,
              role,
              projectId: params.projectId,
              siteId: params.siteId,
              periodId: params.periodId,
              fromDate: params.fromDate,
              toDate: params.toDate,
            });
            if (res.kind === 'not-found') {
              return { kind: 'error', status: 404, body: res.body };
            }
            if (res.kind === 'forbidden') {
              return {
                kind: 'error',
                status: 403,
                body: { code: 'FORBIDDEN', message: 'You are not assigned to this project.' },
              };
            }
            if (res.kind === 'invalid-range') {
              return {
                kind: 'error',
                status: 400,
                body: { code: 'VALIDATION_FAILED', message: res.message },
              };
            }
            payload = { kind: 'project-reports', company, report: res.report };
            auditEntityId = res.report.project?.id ?? companyId;
            summaryDetail = `project report (${res.report.project?.code ?? 'none'})`;
            break;
          }

          case 'cash-flow': {
            const years = await listFinancialYears(tx);
            const range = resolveCashFlowDateRange(
              years,
              { from: params.from, to: params.to },
              todayInIndia(),
            );
            if (range.kind === 'invalid-range') {
              return {
                kind: 'error',
                status: 400,
                body: { code: 'VALIDATION_FAILED', message: range.message },
              };
            }
            const report = await loadCompanyCashFlowInTx(
              tx,
              {
                id: company.id,
                code: company.code,
                legalName: company.legalName,
                status: company.status,
              },
              { fromDate: range.fromDate, toDate: range.toDate },
            );
            payload = { kind: 'cash-flow', company, report };
            summaryDetail = `cash flow (${report.fromDate} to ${report.toDate})`;
            break;
          }
        }

        const file = serializeReportExport(payload, params.format);
        await recordAudit(tx, {
          companyId,
          entityType: 'report',
          entityId: auditEntityId,
          action: 'export',
          actor,
          summary: `Exported ${summaryDetail} (${params.format.toUpperCase()})`,
        });
        return { kind: 'ok', file };
      });

      if (outcome.kind === 'error') {
        return reply.code(outcome.status).send(outcome.body);
      }
      return sendExportFile(reply, outcome.file, params.delivery);
    },
  );

  /** Exports an invoice, supplier bill, voucher, or TA/DA claim as a formatted `%PDF-1.4` document, audited as `export`. */
  app.get(
    '/c/:companyId/exports/document',
    { preHandler: [...companyAccess, requirePermission('accounting', 'export')] },
    async (request, reply) => {
      const parsed = documentQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message:
            'Specify document type (invoice, bill, voucher, claim) and a valid document ID.',
        } satisfies ApiErrorBody);
      }

      const { type, id, delivery, layout } = parsed.data;
      const companyId = request.company!.id;
      const actor = request.auth!.user;

      const outcome: ExportOutcome = await withCompany(db, companyId, async (tx) => {
        const [compRow] = await tx.select().from(companies).where(eq(companies.id, companyId));
        if (!compRow) return { kind: 'error', status: 404, body: COMPANY_NOT_FOUND };
        const company = toCompany(compRow);

        let file: ExportFilePayload;
        let summary: string;

        if (type === 'invoice') {
          const invoice = await loadInvoice(tx, id);
          if (!invoice) {
            return {
              kind: 'error',
              status: 404,
              body: { code: 'NOT_FOUND', message: 'Invoice not found.' },
            };
          }
          const [party, template, bankDetails] = await Promise.all([
            loadPartyAddress(tx, invoice.partyId),
            loadDocumentTemplateInTx(tx, companyId, 'invoice'),
            loadPrimaryBankDetailsInTx(tx),
          ]);
          const pdfTemplate = documentTemplateToPdfTemplate(template, {
            inflateZlib: inflateSync,
            deflateZlib: deflateSync,
          });
          file =
            layout === 'client_bill' && invoice.periodBilling
              ? clientAccountStatementToPdf(
                  invoice,
                  { ...company, bankDetails },
                  { template: pdfTemplate },
                )
              : invoiceToDocumentPdf(
                  invoice,
                  { ...company, bankDetails },
                  { party, template: pdfTemplate },
                );
          summary = `Exported PDF for Invoice ${invoice.invoiceNumber}`;
        } else if (type === 'bill') {
          const bill = await loadBill(tx, id);
          if (!bill) {
            return {
              kind: 'error',
              status: 404,
              body: { code: 'NOT_FOUND', message: 'Bill not found.' },
            };
          }
          const [party, tdsConfigs] = await Promise.all([
            loadPartyAddress(tx, bill.partyId),
            bill.tdsSection ? listTdsSectionsInTx(tx) : Promise.resolve([]),
          ]);
          const matchedTds = bill.tdsSection
            ? tdsConfigs.find(
                (cfg) => cfg.section.toUpperCase() === bill.tdsSection!.toUpperCase(),
              )
            : null;
          const tdsSectionDisplay = bill.tdsSection
            ? matchedTds
              ? tdsSectionConfigLabel(matchedTds)
              : tdsSectionLabel(bill.tdsSection)
            : null;
          file = billToDocumentPdf(bill, company, { party, tdsSectionDisplay });
          summary = `Exported PDF for Bill ${bill.supplierInvoiceNumber}`;
        } else if (type === 'claim') {
          const claim = await loadExpenseClaim(tx, id);
          if (!claim) {
            return {
              kind: 'error',
              status: 404,
              body: { code: 'NOT_FOUND', message: 'TA/DA claim not found.' },
            };
          }
          const template = await loadDocumentTemplateInTx(tx, companyId, 'expense_claim');
          file = claimToDocumentPdf(claim, company, {
            template: documentTemplateToPdfTemplate(template, {
              inflateZlib: inflateSync,
              deflateZlib: deflateSync,
            }),
          });
          summary = `Exported PDF for TA/DA Claim ${claim.claimNumber}`;
        } else {
          const voucher = await loadVoucher(tx, id);
          if (!voucher) {
            return {
              kind: 'error',
              status: 404,
              body: { code: 'NOT_FOUND', message: 'Voucher not found.' },
            };
          }
          const template = await loadDocumentTemplateInTx(tx, companyId, 'voucher');
          file = voucherToDocumentPdf(voucher, company, {
            template: documentTemplateToPdfTemplate(template, {
              preserveDefaultTitle: true,
              inflateZlib: inflateSync,
              deflateZlib: deflateSync,
            }),
          });
          summary = `Exported PDF for ${voucherTypeLabel(voucher.type)} voucher ${voucher.number ?? voucher.id}`;
        }

        await recordAudit(tx, {
          companyId,
          entityType: type,
          entityId: id,
          action: 'export',
          actor,
          summary,
        });
        return { kind: 'ok', file };
      });

      if (outcome.kind === 'error') {
        return reply.code(outcome.status).send(outcome.body);
      }
      return sendExportFile(reply, outcome.file, delivery);
    },
  );

  /** Lists company audit entries (filterable by `action`, `entityType`, `entityId`, `limit`). */
  app.get(
    '/c/:companyId/audit',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = auditQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify valid audit filter parameters.',
        } satisfies ApiErrorBody);
      }
      return withCompany(db, request.company!.id, (tx) =>
        listCompanyAudit(tx, {
          companyId: request.company!.id,
          action: parsed.data.action as AuditAction | undefined,
          entityType: parsed.data.entityType as AuditEntityType | undefined,
          entityId: parsed.data.entityId,
          limit: parsed.data.limit,
        }),
      );
    },
  );

  /** Lists export audit entries for the company (`action = 'export'`). */
  app.get(
    '/c/:companyId/exports/audit',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = auditQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify valid audit filter parameters.',
        } satisfies ApiErrorBody);
      }
      return withCompany(db, request.company!.id, (tx) =>
        listCompanyAudit(tx, {
          companyId: request.company!.id,
          action: 'export',
          entityType: parsed.data.entityType as AuditEntityType | undefined,
          entityId: parsed.data.entityId,
          limit: parsed.data.limit,
        }),
      );
    },
  );
}
