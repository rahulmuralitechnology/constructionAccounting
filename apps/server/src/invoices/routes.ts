import { deflateSync, inflateSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  companies,
  creditNotes,
  customerReceipts,
  dimensionValues,
  equipmentHires,
  expenseClaims,
  invoiceLines,
  invoicePeriodItems,
  invoicePeriodPayments,
  invoices,
  labourAttendance,
  ledgers,
  materialMovements,
  materials,
  officeExpenses,
  parties,
  partyNettings,
  pettyCashEntries,
  pettyCashFunds,
  projectMilestones,
  projectRateSchedules,
  projects,
  projectVariations,
  projectWorkEntries,
  receiptAllocations,
  retentionReleases,
  supplierPayments,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  agreedRateAmountPaise,
  calculateMilestoneAmountPaise,
  clientAccountStatementToPdf,
  computeEffectiveProfitRateBp,
  computePeriodStatementColumnTotals,
  creditNotePostingLines,
  creditNoteTotals,
  diffRecords,
  documentTemplateToPdfTemplate,
  effectiveLineTax,
  formatPaise,
  formatPeriodStatementShareText,
  formatQuantityCompact,
  formatRetentionRate,
  inactivePartyMessage,
  invoiceNetReceivable,
  invoiceOutstanding,
  invoicePostingLines,
  invoiceRetentionHeld,
  invoiceToDocumentPdf,
  invoiceTotals,
  isInterState,
  isInvoiceableParty,
  isInvoiceInProjectScope,
  isProjectScoped,
  lineAmount,
  nextCreditNoteNumber,
  nextInvoiceNumber,
  nextRetentionReleaseNumber,
  normalizeGstin,
  partyLabel,
  paymentBillableAmountPaise,
  resolveStoredGstSplit,
  retentionReleasePostingLines,
  stateName,
  validateCreditNote,
  validateInvoice,
  validateInvoicePosting,
  validateRetentionRelease,
  type CreditNoteInput,
  type Invoice,
  type InvoiceBilledCostLink,
  type InvoiceBilledMilestoneLink,
  type InvoiceBilledVariationLink,
  type InvoiceBilledWorkEntryLink,
  type InvoiceBillingMode,
  type InvoiceInput,
  type InvoicePeriodBillingSummary,
  type InvoicePeriodItemSourceType,
  type InvoicePeriodLabourBreakdownRow,
  type InvoicePostingAccounts,
  type InvoiceSummary,
  type IsoDate,
  type PermissionAction,
  type ProjectBillingMarkupType,
  type RetentionReleaseDetail,
  type RetentionReleaseInput,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import type { Mailer } from '../mailer';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { toCompany } from '../companies/routes';
import { loadDocumentTemplateInTx, loadPrimaryBankDetailsInTx } from '../documents/templates';
import { loadUnbilledAttendanceForPeriodInTx } from '../projects/period-billing';
import {
  approvePeriodBillUnlockInTx,
  assertInvoiceNotPeriodLockedInTx,
  loadPeriodEditLockInfoInTx,
  PeriodBillLockError,
  rejectPeriodBillUnlockInTx,
  relockPeriodBillInTx,
  requestPeriodBillUnlockInTx,
} from '../projects/period-lock';
import { assignedProjectSet } from '../projects/routes';
import { listAudit, recordAudit } from '../audit/audit';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { resolveDocumentLinesTaxInTx } from '../tax/tax-codes';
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
import { ensureStarterLedgerInTx } from '../chart/chart';
export interface InvoiceRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
  mailer?: Mailer;
}

const invoiceBody = z.object({
  partyId: z.string().max(100).default(''),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  projectId: z.string().max(100).nullable().default(null),
  siteId: z.string().max(100).nullable().default(null),
  customerGstin: z.string().max(30).optional(),
  placeOfSupply: z.string().max(10).default(''),
  narration: z.string().max(2000).default(''),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().default(null),
  lines: z
    .array(
      z.object({
        description: z.string().max(1000).default(''),
        ledgerId: z.string().max(100).default(''),
        quantityMilli: z.number().default(Number.NaN),
        ratePaise: z.number().default(Number.NaN),
        taxRate: z.number().default(Number.NaN),
        taxCodeId: z.string().max(100).nullable().optional(),
        taxRateBp: z.number().nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
});
const invoiceParams = z.object({ invoiceId: z.uuid() });
const releaseParams = z.object({ releaseId: z.uuid() });
const attachmentParams = invoiceParams.extend({ attachmentId: z.uuid() });
const postBody = z.object({
  receivableLedgerId: z.string().max(100).default(''),
  taxLedgerId: z.string().max(100).nullable().default(null),
  retentionLedgerId: z.string().max(100).nullable().default(null),
});
const creditNoteBody = z.object({
  noteDate: z.string().max(30).default(''),
  reason: z.string().max(1000).default(''),
  returnLedgerId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
  taxRate: z.number().default(Number.NaN),
  taxLedgerId: z.string().max(100).nullable().default(null),
});
const retentionReleaseBody = z.object({
  releaseDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  notes: z.string().max(1000).default(''),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Invoice not found.' };
const RELEASE_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Retention release not found.',
};

export const INVOICE_AUDIT_FIELDS = {
  customer: 'Customer',
  customerGstin: 'Customer GSTIN',
  invoiceDate: 'Invoice date',
  dueDate: 'Due date',
  placeOfSupply: 'Place of supply',
  narration: 'Narration',
  subtotal: 'Amount before GST',
  tax: 'GST',
  total: 'Total',
  retention: 'Retention',
} as const;
const INVOICE_FIELDS = INVOICE_AUDIT_FIELDS;

export class InvoiceError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new InvoiceError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.lines ??
      errors.customerGstin ??
      errors.placeOfSupply ??
      errors.amountPaise ??
      errors.releaseDate ??
      errors.partyId ??
      'Check the highlighted fields.',
    fieldErrors: errors,
  });

function parseInvoice(body: unknown): InvoiceInput {
  const parsed = invoiceBody.safeParse(body);
  if (!parsed.success) {
    return {
      partyId: '',
      invoiceDate: '',
      dueDate: '',
      projectId: null,
      siteId: null,
      placeOfSupply: '',
      narration: '',
      retentionRateBp: 0,
      retentionReleaseDate: null,
      lines: [],
    };
  }
  const data = parsed.data;
  return {
    ...data,
    projectId: data.projectId || null,
    siteId: data.siteId || null,
    ...(data.customerGstin !== undefined
      ? { customerGstin: normalizeGstin(data.customerGstin) }
      : {}),
    placeOfSupply: data.placeOfSupply.trim(),
    narration: data.narration.trim(),
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
    lines: data.lines.map((line) => {
      const taxCodeId = line.taxCodeId?.trim() || null;
      return {
        ...line,
        description: line.description.trim(),
        taxCodeId,
        taxRateBp: line.taxRateBp ?? null,
        taxRate: taxCodeId && !Number.isFinite(line.taxRate) ? 0 : line.taxRate,
      };
    }),
  };
}

/** Foreign keys ignore row-level security, so references are checked against this company. */
export async function checkInvoiceReferences(tx: Transaction, input: InvoiceInput) {
  const uuid = z.uuid();
  const ids = [
    input.partyId,
    input.projectId,
    input.siteId,
    ...input.lines.map((line) => line.ledgerId),
  ].filter((id): id is string => Boolean(id));
  const wrong = 'Choose the customer, income ledgers, project and site from this company.';
  if (ids.some((id) => !uuid.safeParse(id).success)) throw invalid({ lines: wrong });
  const [party] = await tx.select().from(parties).where(eq(parties.id, input.partyId));
  if (!party) throw invalid({ partyId: 'Choose the customer.' });
  if (!party.active) throw invalid({ partyId: inactivePartyMessage(party) });
  if (!isInvoiceableParty(party.type)) {
    throw invalid({ partyId: 'Invoices are raised for customers.' });
  }
  const ledgerIds = [...new Set(input.lines.map((line) => line.ledgerId))];
  const [foundLedgers, foundProject, foundSite] = await Promise.all([
    tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(inArray(ledgers.id, ledgerIds)),
    input.projectId
      ? tx.select({ id: projects.id }).from(projects).where(eq(projects.id, input.projectId))
      : [],
    input.siteId
      ? tx
          .select({ id: dimensionValues.id })
          .from(dimensionValues)
          .where(and(eq(dimensionValues.id, input.siteId), eq(dimensionValues.kind, 'site')))
      : [],
  ]);
  if (
    foundLedgers.length !== ledgerIds.length ||
    (input.projectId && foundProject.length === 0) ||
    (input.siteId && foundSite.length === 0)
  ) {
    throw invalid({ lines: wrong });
  }
  const errors: Record<string, string> = {};
  input.lines.forEach((line, index) => {
    const ledger = foundLedgers.find((found) => found.id === line.ledgerId);
    if (ledger && ledger.nature !== 'income') {
      errors[`lines.${index}.ledgerId`] = 'Choose an income ledger.';
    }
  });
  if (Object.keys(errors).length > 0) {
    throw invalid({ ...errors, lines: 'Invoice lines are credited to income ledgers.' });
  }
}

async function companyProfile(tx: Transaction, companyId: string) {
  const [row] = await tx
    .select({ stateCode: companies.stateCode, gstin: companies.gstin })
    .from(companies)
    .where(eq(companies.id, companyId));
  return {
    stateCode: row?.stateCode ?? '',
    gstin: row?.gstin ?? '',
  };
}

async function writeLines(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  input: InvoiceInput,
) {
  await tx.insert(invoiceLines).values(
    input.lines.map((line, index) => {
      const amountPaise = lineAmount(line);
      return {
        id: uuidv7(),
        companyId,
        invoiceId,
        lineNo: index + 1,
        description: line.description,
        ledgerId: line.ledgerId,
        quantityMilli: line.quantityMilli,
        ratePaise: line.ratePaise,
        taxCodeId: line.taxCodeId ?? null,
        taxRateBp: line.taxRateBp ?? null,
        taxRate: line.taxRate,
        amountPaise,
        taxPaise: effectiveLineTax(amountPaise, line),
      };
    }),
  );
}

/** Header values stored for an invoice; totals are recomputed from the lines. */
async function headerValues(tx: Transaction, companyId: string, input: InvoiceInput) {
  const comp = await companyProfile(tx, companyId);
  let customerGstin =
    input.customerGstin !== undefined ? normalizeGstin(input.customerGstin) : undefined;
  if (customerGstin === undefined) {
    const [party] = await tx
      .select({ gstin: parties.gstin })
      .from(parties)
      .where(eq(parties.id, input.partyId));
    customerGstin = normalizeGstin(party?.gstin);
  }
  const interState = isInterState(comp.stateCode, input.placeOfSupply);
  const retentionRateBp = input.retentionRateBp ?? 0;
  const { subtotalPaise, taxPaise, cgstPaise, sgstPaise, igstPaise, totalPaise, retentionPaise } =
    invoiceTotals(input.lines, interState, retentionRateBp);
  return {
    partyId: input.partyId,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    projectId: input.projectId,
    siteId: input.siteId,
    customerGstin,
    placeOfSupply: input.placeOfSupply,
    interState,
    narration: input.narration,
    subtotalPaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalPaise,
    retentionRateBp,
    retentionPaise,
    retentionReleaseDate: retentionRateBp > 0 ? (input.retentionReleaseDate ?? null) : null,
  };
}

/**
 * Inserts a draft invoice with the company's next invoice number; returns its id. References
 * must already be checked. Billing methods (cost-plus, milestone …) can generate invoices with it.
 */
export async function insertDraftInvoice(
  tx: Transaction,
  companyId: string,
  input: InvoiceInput,
  createdBy: string,
  invoiceId?: string,
  billingMeta?: {
    billingMode?: InvoiceBillingMode;
    billingMarkupType?: ProjectBillingMarkupType;
    billingMarkupRateBp?: number;
    markupPaise?: number;
    billingPeriodFrom?: IsoDate | null;
    billingPeriodTo?: IsoDate | null;
    profitMode?: 'none' | 'per_entry' | 'total';
    amountNotBilledPaise?: number;
    advanceAdjustedPaise?: number;
    openingBalancePaise?: number;
    closingBalancePaise?: number;
  },
) {
  // Numbers are handed out one at a time per company so two drafts never share a number.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invoice-number:${companyId}`}))`);
  const existing = await tx.select({ number: invoices.invoiceNumber }).from(invoices);
  const id = invoiceId ?? uuidv7();
  await tx.insert(invoices).values({
    id,
    companyId,
    invoiceNumber: nextInvoiceNumber(existing.map((row) => row.number)),
    ...(await headerValues(tx, companyId, input)),
    billingMode: billingMeta?.billingMode ?? 'standard',
    billingMarkupType: billingMeta?.billingMarkupType ?? 'none',
    billingMarkupRateBp: billingMeta?.billingMarkupRateBp ?? 0,
    markupPaise: billingMeta?.markupPaise ?? 0,
    billingPeriodFrom: billingMeta?.billingPeriodFrom ?? null,
    billingPeriodTo: billingMeta?.billingPeriodTo ?? null,
    profitMode: billingMeta?.profitMode ?? 'none',
    amountNotBilledPaise: billingMeta?.amountNotBilledPaise ?? 0,
    advanceAdjustedPaise: billingMeta?.advanceAdjustedPaise ?? 0,
    openingBalancePaise: billingMeta?.openingBalancePaise ?? 0,
    closingBalancePaise: billingMeta?.closingBalancePaise ?? 0,
    createdBy,
  });
  await writeLines(tx, companyId, id, input);
  return id;
}

/**
 * What has been received, credited or released on an invoice. Explicit table names avoid drizzle
 * binding unqualified `id` inside subqueries.
 */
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

const summaryColumns = {
  invoice: invoices,
  partyCode: parties.code,
  partyName: parties.name,
  partyEmail: parties.email,
  partyPhone: parties.phone,
  projectCode: projects.code,
  projectName: projects.name,
  projectLocation: projects.location,
  receivedPaise: invoiceReceivedPaise,
  creditNotePaise: invoiceCreditNotePaise,
  retentionReleasedPaise: invoiceRetentionReleasedPaise,
  nettedPaise: invoiceNettedPaise,
  reversed: isReversedVoucherExpr(invoices.voucherId),
};

const toSummary = ({
  invoice,
  partyCode,
  partyName,
  partyEmail,
  partyPhone,
  projectName,
  projectLocation,
  receivedPaise,
  creditNotePaise,
  retentionReleasedPaise,
  nettedPaise,
  reversed,
}: {
  invoice: typeof invoices.$inferSelect;
  partyCode: string;
  partyName: string;
  partyEmail: string;
  partyPhone: string;
  projectCode: string | null;
  projectName: string | null;
  projectLocation: string | null;
  receivedPaise: number;
  creditNotePaise: number;
  retentionReleasedPaise: number;
  nettedPaise: number;
  reversed?: boolean;
}): InvoiceSummary => ({
  id: invoice.id,
  invoiceNumber: invoice.invoiceNumber,
  partyId: invoice.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  customerEmail: partyEmail || undefined,
  customerPhone: partyPhone || undefined,
  customerGstin: invoice.customerGstin,
  placeOfSupply: invoice.placeOfSupply,
  interState: invoice.interState,
  invoiceDate: invoice.invoiceDate,
  dueDate: invoice.dueDate,
  projectId: invoice.projectId,
  projectName: projectName ?? null,
  projectLocation: projectLocation || null,
  status: invoice.status,
  billingMode: invoice.billingMode as InvoiceBillingMode,
  billingMarkupType: invoice.billingMarkupType as ProjectBillingMarkupType,
  billingMarkupRateBp: invoice.billingMarkupRateBp,
  markupPaise: invoice.markupPaise,
  billingPeriodFrom: (invoice.billingPeriodFrom as IsoDate | null) ?? null,
  billingPeriodTo: (invoice.billingPeriodTo as IsoDate | null) ?? null,
  amountNotBilledPaise: invoice.amountNotBilledPaise,
  advanceAdjustedPaise: invoice.advanceAdjustedPaise,
  openingBalancePaise: invoice.openingBalancePaise,
  closingBalancePaise: invoice.closingBalancePaise,
  subtotalPaise: invoice.subtotalPaise,
  taxPaise: invoice.taxPaise,
  totalPaise: invoice.totalPaise,
  retentionRateBp: invoice.retentionRateBp,
  retentionPaise: invoice.retentionPaise,
  retentionReleaseDate: invoice.retentionReleaseDate,
  retentionReleasedPaise,
  ...resolveStoredGstSplit(invoice.taxPaise, invoice.interState, invoice),
  receivedPaise,
  creditNotePaise,
  nettedPaise,
  reversed: Boolean(reversed),
});

const selectSummaries = (tx: Transaction) =>
  tx
    .select(summaryColumns)
    .from(invoices)
    .innerJoin(parties, eq(parties.id, invoices.partyId))
    .leftJoin(projects, eq(projects.id, invoices.projectId));

async function loadBilledCostsForInvoiceInTx(
  tx: Transaction,
  invoiceId: string,
): Promise<InvoiceBilledCostLink[]> {
  const [expenseRows, claimRows, pettyRows, billLineRows, materialRows, equipmentRows, paymentRows] =
    await Promise.all([
      tx
        .select({
          id: officeExpenses.id,
          expenseNumber: officeExpenses.expenseNumber,
          expenseDate: officeExpenses.expenseDate,
          description: officeExpenses.description,
          amountPaise: officeExpenses.amountPaise,
          projectId: officeExpenses.projectId,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(officeExpenses)
        .leftJoin(projects, eq(projects.id, officeExpenses.projectId))
        .where(eq(officeExpenses.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: expenseClaims.id,
          claimNumber: expenseClaims.claimNumber,
          toDate: expenseClaims.toDate,
          purpose: expenseClaims.purpose,
          origin: expenseClaims.origin,
          destination: expenseClaims.destination,
          totalPaise: expenseClaims.totalPaise,
          projectId: expenseClaims.projectId,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(expenseClaims)
        .leftJoin(projects, eq(projects.id, expenseClaims.projectId))
        .where(eq(expenseClaims.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: pettyCashEntries.id,
          fundId: pettyCashEntries.fundId,
          entryNumber: pettyCashEntries.entryNumber,
          entryDate: pettyCashEntries.entryDate,
          description: pettyCashEntries.description,
          amountPaise: pettyCashEntries.amountPaise,
          projectId: pettyCashEntries.projectId,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(pettyCashEntries)
        .leftJoin(projects, eq(projects.id, pettyCashEntries.projectId))
        .where(eq(pettyCashEntries.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: billLines.id,
          billId: billLines.billId,
          lineNo: billLines.lineNo,
          supplierInvoiceNumber: bills.supplierInvoiceNumber,
          invoiceDate: bills.invoiceDate,
          description: billLines.description,
          amountPaise: billLines.amountPaise,
          projectId: billLines.projectId,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(billLines)
        .innerJoin(bills, eq(bills.id, billLines.billId))
        .leftJoin(projects, eq(projects.id, billLines.projectId))
        .where(eq(billLines.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: materialMovements.id,
          projectId: materialMovements.projectId,
          kind: materialMovements.kind,
          movementDate: materialMovements.movementDate,
          reference: materialMovements.reference,
          activity: materialMovements.activity,
          notes: materialMovements.notes,
          valuePaise: materialMovements.valuePaise,
          materialCode: materials.code,
          materialName: materials.name,
          siteCode: dimensionValues.code,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(materialMovements)
        .innerJoin(materials, eq(materials.id, materialMovements.materialId))
        .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
        .innerJoin(projects, eq(projects.id, materialMovements.projectId))
        .where(eq(materialMovements.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: equipmentHires.id,
          projectId: equipmentHires.projectId,
          startDate: equipmentHires.startDate,
          reference: equipmentHires.reference,
          equipment: equipmentHires.equipment,
          rateBasis: equipmentHires.rateBasis,
          amountPaise: equipmentHires.amountPaise,
          siteCode: dimensionValues.code,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(equipmentHires)
        .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
        .innerJoin(projects, eq(projects.id, equipmentHires.projectId))
        .where(eq(equipmentHires.billedInvoiceId, invoiceId)),
      tx
        .select({
          id: supplierPayments.id,
          paymentDate: supplierPayments.paymentDate,
          reference: supplierPayments.reference,
          narration: supplierPayments.narration,
          amountPaise: supplierPayments.amountPaise,
          advancePaise: supplierPayments.advancePaise,
          projectId: supplierPayments.projectId,
          projectName: projects.name,
          partyCode: parties.code,
          partyName: parties.name,
          voucherNumber: vouchers.number,
        })
        .from(supplierPayments)
        .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
        .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
        .leftJoin(projects, eq(projects.id, supplierPayments.projectId))
        .where(eq(supplierPayments.billedInvoiceId, invoiceId)),
    ]);

  const links: InvoiceBilledCostLink[] = [
    ...expenseRows.map((e) => ({
      id: `expense:${e.id}`,
      sourceType: 'expense' as const,
      sourceId: e.id,
      fundId: null,
      billId: null,
      projectId: e.projectId,
      documentNumber: e.expenseNumber,
      costDate: e.expenseDate,
      description: e.description,
      amountPaise: e.amountPaise,
      projectName: e.projectName ?? null,
    })),
    ...claimRows.map((c) => ({
      id: `claim:${c.id}`,
      sourceType: 'claim' as const,
      sourceId: c.id,
      fundId: null,
      billId: null,
      projectId: c.projectId,
      documentNumber: c.claimNumber,
      costDate: c.toDate,
      description: `${c.purpose} (${c.origin} → ${c.destination})`,
      amountPaise: c.totalPaise,
      projectName: c.projectName ?? null,
    })),
    ...pettyRows.map((p) => ({
      id: `petty_cash:${p.id}`,
      sourceType: 'petty_cash' as const,
      sourceId: p.id,
      fundId: p.fundId,
      billId: null,
      projectId: p.projectId,
      documentNumber: p.entryNumber,
      costDate: p.entryDate,
      description: p.description,
      amountPaise: p.amountPaise,
      projectName: p.projectName ?? null,
    })),
    ...billLineRows.map((b) => ({
      id: `bill_line:${b.id}`,
      sourceType: 'bill_line' as const,
      sourceId: b.id,
      fundId: null,
      billId: b.billId,
      projectId: b.projectId,
      documentNumber: `${b.supplierInvoiceNumber} #${b.lineNo}`,
      costDate: b.invoiceDate,
      description: b.description,
      amountPaise: b.amountPaise,
      projectName: b.projectName ?? null,
    })),
    ...materialRows.map((m) => ({
      id: `material_issue:${m.id}`,
      sourceType: 'material_issue' as const,
      sourceId: m.id,
      fundId: null,
      billId: null,
      projectId: m.projectId,
      documentNumber:
        m.kind === 'receipt' ? '' : m.reference || `${m.materialCode} · ${m.siteCode}`,
      costDate: m.movementDate,
      description:
        m.kind === 'receipt'
          ? m.notes?.trim()
            ? `${m.materialName} — ${m.notes.trim()}`
            : m.materialName
          : m.activity
            ? `${m.materialName} — ${m.activity}`
            : m.materialName,
      amountPaise: m.valuePaise,
      projectName: m.projectName,
    })),
    ...equipmentRows.map((eh) => ({
      id: `equipment_hire:${eh.id}`,
      sourceType: 'equipment_hire' as const,
      sourceId: eh.id,
      fundId: null,
      billId: null,
      projectId: eh.projectId,
      documentNumber: eh.reference || `${eh.siteCode} · ${eh.startDate}`,
      costDate: eh.startDate,
      description: `${eh.equipment} (per ${eh.rateBasis})`,
      amountPaise: eh.amountPaise,
      projectName: eh.projectName,
    })),
    ...paymentRows.map((p) => {
      const party = partyLabel({ code: p.partyCode, name: p.partyName });
      const isAdvance = p.advancePaise > 0;
      return {
        id: `supplier_payment:${p.id}`,
        sourceType: 'supplier_payment' as const,
        sourceId: p.id,
        fundId: null,
        billId: null,
        projectId: p.projectId,
        documentNumber: p.voucherNumber || p.reference || 'Payment',
        costDate: p.paymentDate,
        description:
          p.narration.trim() ||
          (isAdvance ? `Advance payment — ${party}` : `Payment — ${party}`),
        amountPaise: paymentBillableAmountPaise(p),
        projectName: p.projectName ?? null,
      };
    }),
  ];

  return links.sort(
    (a, b) =>
      a.costDate.localeCompare(b.costDate) ||
      a.documentNumber.localeCompare(b.documentNumber) ||
      a.id.localeCompare(b.id),
  );
}

async function releaseBilledCostsForInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  invoiceNumber: string,
  actor: AuthUser,
): Promise<void> {
  const [
    releasedExpenses,
    releasedClaims,
    releasedPetty,
    releasedBillLines,
    releasedMaterials,
    releasedEquipment,
    releasedPayments,
  ] = await Promise.all([
    tx
      .update(officeExpenses)
      .set({ billedInvoiceId: null, updatedAt: new Date() })
      .where(eq(officeExpenses.billedInvoiceId, invoiceId))
      .returning({ id: officeExpenses.id, number: officeExpenses.expenseNumber }),
    tx
      .update(expenseClaims)
      .set({ billedInvoiceId: null, updatedAt: new Date() })
      .where(eq(expenseClaims.billedInvoiceId, invoiceId))
      .returning({ id: expenseClaims.id, number: expenseClaims.claimNumber }),
    tx
      .update(pettyCashEntries)
      .set({ billedInvoiceId: null })
      .where(eq(pettyCashEntries.billedInvoiceId, invoiceId))
      .returning({
        id: pettyCashEntries.id,
        fundId: pettyCashEntries.fundId,
        number: pettyCashEntries.entryNumber,
      }),
    tx
      .update(billLines)
      .set({ billedInvoiceId: null })
      .where(eq(billLines.billedInvoiceId, invoiceId))
      .returning({ id: billLines.id, billId: billLines.billId }),
    tx
      .update(materialMovements)
      .set({ billedInvoiceId: null })
      .where(eq(materialMovements.billedInvoiceId, invoiceId))
      .returning({ id: materialMovements.id, projectId: materialMovements.projectId }),
    tx
      .update(equipmentHires)
      .set({ billedInvoiceId: null })
      .where(eq(equipmentHires.billedInvoiceId, invoiceId))
      .returning({ id: equipmentHires.id, projectId: equipmentHires.projectId }),
    tx
      .update(supplierPayments)
      .set({ billedInvoiceId: null })
      .where(eq(supplierPayments.billedInvoiceId, invoiceId))
      .returning({ id: supplierPayments.id }),
  ]);

  const totalReleased =
    releasedExpenses.length +
    releasedClaims.length +
    releasedPetty.length +
    releasedBillLines.length +
    releasedMaterials.length +
    releasedEquipment.length +
    releasedPayments.length;
  if (totalReleased === 0) return;

  const now = new Date();
  const fundIds = [...new Set(releasedPetty.map((p) => p.fundId))];
  const billIds = [...new Set(releasedBillLines.map((b) => b.billId))];
  const projectIds = [
    ...new Set([
      ...releasedMaterials.map((m) => m.projectId),
      ...releasedEquipment.map((e) => e.projectId),
    ]),
  ];
  await Promise.all([
    fundIds.length
      ? tx.update(pettyCashFunds).set({ updatedAt: now }).where(inArray(pettyCashFunds.id, fundIds))
      : undefined,
    billIds.length
      ? tx.update(bills).set({ updatedAt: now }).where(inArray(bills.id, billIds))
      : undefined,
    ...releasedExpenses.map((exp) =>
      recordAudit(tx, {
        companyId,
        entityType: 'expense',
        entityId: exp.id,
        action: 'edit',
        actor,
        summary: `Released from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    ...releasedClaims.map((clm) =>
      recordAudit(tx, {
        companyId,
        entityType: 'claim',
        entityId: clm.id,
        action: 'edit',
        actor,
        summary: `Released from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    ...releasedPetty.map((pc) =>
      recordAudit(tx, {
        companyId,
        entityType: 'petty_cash',
        entityId: pc.fundId,
        action: 'edit',
        actor,
        summary: `Released petty cash voucher ${pc.number} from deleted draft invoice ${invoiceNumber}`,
      }),
    ),
    ...billIds.map((billId) =>
      recordAudit(tx, {
        companyId,
        entityType: 'bill',
        entityId: billId,
        action: 'edit',
        actor,
        summary: `Released bill line(s) from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    ...projectIds.map((projectId) =>
      recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: projectId,
        action: 'edit',
        actor,
        summary: `Released project material/equipment cost(s) from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    ...releasedPayments.map((pay) =>
      recordAudit(tx, {
        companyId,
        entityType: 'payment',
        entityId: pay.id,
        action: 'edit',
        actor,
        summary: `Released supplier payment from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    recordAudit(tx, {
      companyId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'edit',
      actor,
      summary: `Released ${totalReleased} billed cost(s) back to unbilled`,
    }),
  ]);
}

async function loadBilledWorkEntriesForInvoiceInTx(
  tx: Transaction,
  invoiceId: string,
): Promise<InvoiceBilledWorkEntryLink[]> {
  const rows = await tx
    .select({
      entry: projectWorkEntries,
      itemName: projectRateSchedules.itemName,
      unit: projectRateSchedules.unit,
      ratePaise: projectRateSchedules.ratePaise,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
    })
    .from(projectWorkEntries)
    .innerJoin(projectRateSchedules, eq(projectRateSchedules.id, projectWorkEntries.rateScheduleId))
    .leftJoin(dimensionValues, eq(dimensionValues.id, projectWorkEntries.siteId))
    .where(eq(projectWorkEntries.billedInvoiceId, invoiceId))
    .orderBy(asc(projectWorkEntries.workDate), asc(projectWorkEntries.createdAt));

  return rows.map(({ entry, itemName, unit, ratePaise, siteCode, siteName }) => ({
    id: entry.id,
    projectId: entry.projectId,
    rateScheduleId: entry.rateScheduleId,
    itemName,
    unit,
    workDate: entry.workDate as IsoDate,
    description: entry.description,
    siteName: siteCode && siteName ? `${siteCode} · ${siteName}` : null,
    quantityMilli: entry.quantityMilli,
    ratePaise,
    amountPaise: agreedRateAmountPaise(entry.quantityMilli, ratePaise),
  }));
}

async function releaseBilledWorkEntriesForInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  invoiceNumber: string,
  actor: AuthUser,
): Promise<void> {
  const released = await tx
    .update(projectWorkEntries)
    .set({ billedInvoiceId: null, updatedAt: new Date() })
    .where(eq(projectWorkEntries.billedInvoiceId, invoiceId))
    .returning({
      id: projectWorkEntries.id,
      projectId: projectWorkEntries.projectId,
    });
  if (released.length === 0) return;

  const projectIds = [...new Set(released.map((row) => row.projectId))];
  const noun = released.length === 1 ? 'work entry' : 'work entries';
  await Promise.all([
    ...projectIds.map((projectId) =>
      recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: projectId,
        action: 'edit',
        actor,
        summary: `Released ${released.length} agreed-rate ${noun} from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    recordAudit(tx, {
      companyId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'edit',
      actor,
      summary: `Released ${released.length} billed work ${noun} back to unbilled`,
    }),
  ]);
}

async function loadBilledMilestonesForInvoiceInTx(
  tx: Transaction,
  invoiceId: string,
): Promise<InvoiceBilledMilestoneLink[]> {
  const rows = await tx
    .select({
      milestone: projectMilestones,
      contractValuePaise: projects.contractValuePaise,
    })
    .from(projectMilestones)
    .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
    .where(eq(projectMilestones.billedInvoiceId, invoiceId))
    .orderBy(asc(projectMilestones.sequenceNo), asc(projectMilestones.createdAt));

  return rows.map(({ milestone, contractValuePaise }) => ({
    id: milestone.id,
    projectId: milestone.projectId,
    sequenceNo: milestone.sequenceNo,
    title: milestone.title,
    description: milestone.description,
    percentageBp: milestone.percentageBp,
    amountPaise: calculateMilestoneAmountPaise(contractValuePaise, milestone.percentageBp),
    dueDate: (milestone.dueDate as IsoDate | null) ?? null,
  }));
}

async function releaseBilledMilestonesForInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  invoiceNumber: string,
  actor: AuthUser,
): Promise<void> {
  const released = await tx
    .update(projectMilestones)
    .set({ status: 'pending', billedInvoiceId: null, updatedAt: new Date() })
    .where(eq(projectMilestones.billedInvoiceId, invoiceId))
    .returning({
      id: projectMilestones.id,
      projectId: projectMilestones.projectId,
    });
  if (released.length === 0) return;

  const projectIds = [...new Set(released.map((row) => row.projectId))];
  const noun = released.length === 1 ? 'milestone' : 'milestones';
  await Promise.all([
    ...projectIds.map((projectId) =>
      recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: projectId,
        action: 'edit',
        actor,
        summary: `Released ${released.length} contract ${noun} from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    recordAudit(tx, {
      companyId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'edit',
      actor,
      summary: `Released ${released.length} billed ${noun} back to pending`,
    }),
  ]);
}

async function loadBilledVariationsForInvoiceInTx(
  tx: Transaction,
  invoiceId: string,
): Promise<InvoiceBilledVariationLink[]> {
  const rows = await tx
    .select()
    .from(projectVariations)
    .where(eq(projectVariations.billedInvoiceId, invoiceId))
    .orderBy(asc(projectVariations.variationNumber), asc(projectVariations.createdAt));

  return rows.map((variation) => ({
    id: variation.id,
    projectId: variation.projectId,
    variationNumber: variation.variationNumber,
    variationDate: variation.variationDate as IsoDate,
    title: variation.title,
    description: variation.description,
    amountPaise: variation.amountPaise,
  }));
}

async function loadPeriodBillingForInvoiceInTx(
  tx: Transaction,
  invoiceRow: typeof invoices.$inferSelect,
  creditNotesTotalPaise = 0,
): Promise<InvoicePeriodBillingSummary | null> {
  if (
    invoiceRow.billingMode !== 'project_period' ||
    !invoiceRow.billingPeriodFrom ||
    !invoiceRow.billingPeriodTo
  ) {
    return null;
  }

  const periodFrom = invoiceRow.billingPeriodFrom as IsoDate;
  const periodTo = invoiceRow.billingPeriodTo as IsoDate;

  const [itemRows, paymentRows, unbilledAttendance, projectBills, editLock] = await Promise.all([
    tx
      .select()
      .from(invoicePeriodItems)
      .where(eq(invoicePeriodItems.invoiceId, invoiceRow.id))
      .orderBy(asc(invoicePeriodItems.sequenceNo)),
    tx
      .select()
      .from(invoicePeriodPayments)
      .where(eq(invoicePeriodPayments.invoiceId, invoiceRow.id))
      .orderBy(asc(invoicePeriodPayments.receiptDate), asc(invoicePeriodPayments.voucherNumber)),
    invoiceRow.projectId
      ? loadUnbilledAttendanceForPeriodInTx(tx, invoiceRow.projectId, periodFrom, periodTo)
      : Promise.resolve([]),
    invoiceRow.projectId
      ? tx
          .select({
            id: invoices.id,
            status: invoices.status,
            invoiceDate: invoices.invoiceDate,
            billingPeriodTo: invoices.billingPeriodTo,
            createdAt: invoices.createdAt,
            totalPaise: invoices.totalPaise,
            advanceAdjustedPaise: invoices.advanceAdjustedPaise,
            receivedPaise: invoiceReceivedPaise,
            creditNotePaise: invoiceCreditNotePaise,
          })
          .from(invoices)
          .where(
            and(
              eq(invoices.projectId, invoiceRow.projectId),
              eq(invoices.billingMode, 'project_period'),
            ),
          )
      : Promise.resolve([]),
    loadPeriodEditLockInfoInTx(tx, invoiceRow),
  ]);

  const mapItem = (r: typeof invoicePeriodItems.$inferSelect) => ({
    id: r.id,
    sequenceNo: r.sequenceNo,
    status: (r.status === 'deferred' ? 'deferred' : 'billed') as 'billed' | 'deferred',
    sourceType: r.sourceType as InvoicePeriodItemSourceType,
    sourceId: r.sourceId,
    entryDate: r.entryDate as IsoDate,
    carriedForward: r.carriedForward,
    documentNumber: r.documentNumber,
    categoryLabel: r.categoryLabel,
    description: r.description,
    quantityLabel: r.quantityLabel || '',
    baseAmountPaise: r.baseAmountPaise,
    profitRateBp: r.profitRateBp,
    profitPaise: r.profitPaise,
    billedAmountPaise: r.billedAmountPaise,
    deferralNote: r.deferralNote,
  });

  const billedItems = itemRows.filter((r) => r.status === 'billed').map(mapItem);
  const deferredItems = itemRows.filter((r) => r.status === 'deferred').map(mapItem);

  const billedBillLineIds = [
    ...new Set(
      billedItems.filter((item) => item.sourceType === 'bill_line').map((item) => item.sourceId),
    ),
  ];
  const labourBreakdown: InvoicePeriodLabourBreakdownRow[] = [];
  if (billedBillLineIds.length > 0) {
    const attRows = await tx
      .select({
        att: labourAttendance,
        contractorName: parties.name,
      })
      .from(labourAttendance)
      .innerJoin(parties, eq(parties.id, labourAttendance.contractorId))
      .where(
        or(
          inArray(labourAttendance.billedBillLineId, billedBillLineIds),
          inArray(labourAttendance.billedOtBillLineId, billedBillLineIds),
        ),
      )
      .orderBy(asc(labourAttendance.workDate), asc(labourAttendance.createdAt));

    const attByBillLineId = new Map<string, typeof attRows>();
    for (const row of attRows) {
      for (const blId of [row.att.billedBillLineId, row.att.billedOtBillLineId]) {
        if (!blId) continue;
        const list = attByBillLineId.get(blId) ?? [];
        if (!list.some((item) => item.att.id === row.att.id)) {
          list.push(row);
          attByBillLineId.set(blId, list);
        }
      }
    }

    const breakdownByAttId = new Map<string, (typeof labourBreakdown)[number]>();
    for (const item of billedItems) {
      if (item.sourceType !== 'bill_line') continue;
      const group = attByBillLineId.get(item.sourceId);
      if (!group || group.length === 0) continue;
      const isOtLine = group.every(
        (entry) =>
          entry.att.billedOtBillLineId === item.sourceId &&
          entry.att.billedBillLineId !== item.sourceId,
      );
      const totalWeight = group.reduce(
        (sum, entry) => sum + Math.max(0, isOtLine ? entry.att.hoursCenti : entry.att.workers),
        0,
      );
      let remaining = item.baseAmountPaise;
      group.forEach((entry, idx) => {
        const isLast = idx === group.length - 1;
        const weight = Math.max(0, isOtLine ? entry.att.hoursCenti : entry.att.workers);
        const share = isLast
          ? remaining
          : totalWeight > 0
            ? Math.round((item.baseAmountPaise * weight) / totalWeight)
            : Math.round(item.baseAmountPaise / group.length);
        remaining -= share;
        const existing = breakdownByAttId.get(entry.att.id);
        if (existing) {
          existing.amountPaise += share;
        } else {
          const qtyLabel =
            entry.att.workers > 0
              ? `${entry.att.workers} NOS`
              : entry.att.hoursCenti > 0
                ? `${formatQuantityCompact(entry.att.hoursCenti * 10)} HRS`
                : '';
          breakdownByAttId.set(entry.att.id, {
            id: entry.att.id,
            workDate: entry.att.workDate as IsoDate,
            contractorName: entry.contractorName,
            activity: entry.att.activity,
            workers: entry.att.workers,
            hoursCenti: entry.att.hoursCenti,
            quantityLabel: qtyLabel,
            amountPaise: share,
            notes: entry.att.notes,
          });
        }
      });
    }
    labourBreakdown.push(...breakdownByAttId.values());
    labourBreakdown.sort(
      (a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id),
    );
  }

  const baseBilledPaise = billedItems.reduce((sum, item) => sum + item.baseAmountPaise, 0);
  const advanceAdjustedPaise = paymentRows.reduce((sum, p) => sum + p.appliedPaise, 0);
  const profitMode = (invoiceRow.profitMode as 'none' | 'per_entry' | 'total') ?? 'none';
  const totalProfitType = invoiceRow.billingMarkupType === 'fixed' ? 'fixed' : 'percent';
  const effectiveProfitRateBp =
    profitMode === 'total' && invoiceRow.billingMarkupType !== 'fixed' && baseBilledPaise > 0
      ? invoiceRow.billingMarkupRateBp
      : computeEffectiveProfitRateBp(baseBilledPaise, invoiceRow.markupPaise);
  const totalAmountWithOpeningPaise = invoiceRow.totalPaise + invoiceRow.openingBalancePaise;
  const thisPeriodNetPaise = invoiceRow.totalPaise - advanceAdjustedPaise;

  const summaryBase: InvoicePeriodBillingSummary = {
    periodFrom,
    periodTo,
    profitMode,
    totalProfitType,
    totalProfitRateBp: invoiceRow.billingMarkupRateBp,
    effectiveProfitRateBp,
    baseBilledPaise,
    profitPaise: invoiceRow.markupPaise,
    amountBilledPreTaxPaise: invoiceRow.subtotalPaise,
    amountBilledTotalPaise: invoiceRow.totalPaise,
    amountNotBilledPaise: invoiceRow.amountNotBilledPaise,
    advanceAdjustedPaise,
    openingBalancePaise: invoiceRow.openingBalancePaise,
    totalAmountWithOpeningPaise,
    thisPeriodNetPaise,
    closingBalancePaise: invoiceRow.closingBalancePaise,
    netBalancePaise: invoiceRow.closingBalancePaise,
    billedItems,
    deferredItems,
    payments: paymentRows.map((p) => ({
      id: p.id,
      receiptId: p.receiptId,
      receiptDate: p.receiptDate as IsoDate,
      voucherNumber: p.voucherNumber,
      mode: p.mode,
      reference: p.reference,
      appliedPaise: p.appliedPaise,
      allocatedAtPosting: p.allocatedAtPosting,
    })),
    unbilledAttendance,
    labourBreakdown,
  };

  const columnTotals = computePeriodStatementColumnTotals(
    summaryBase,
    { taxPaise: invoiceRow.taxPaise },
    creditNotesTotalPaise > 0
      ? [
          {
            id: 'credit-notes-summary',
            creditNoteNumber: '',
            noteDate: periodTo,
            reason: '',
            totalPaise: creditNotesTotalPaise,
          },
        ]
      : [],
  );

  const chronologicalBills = projectBills
    .slice()
    .sort(
      (a, b) =>
        (a.billingPeriodTo ?? a.invoiceDate).localeCompare(b.billingPeriodTo ?? b.invoiceDate) ||
        a.invoiceDate.localeCompare(b.invoiceDate) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  const thisBillIndex = chronologicalBills.findIndex((b) => b.id === invoiceRow.id);
  const periodBillNo = thisBillIndex >= 0 ? thisBillIndex + 1 : undefined;
  const billsUpToNow = thisBillIndex >= 0 ? chronologicalBills.slice(0, thisBillIndex + 1) : [];
  const cumulativeBilledPaise = billsUpToNow.length
    ? billsUpToNow.reduce((sum, b) => sum + b.totalPaise, 0)
    : invoiceRow.totalPaise;
  const cumulativeReceivedPaise = billsUpToNow.length
    ? billsUpToNow.reduce(
        (sum, b) => sum + Math.max(b.advanceAdjustedPaise, b.receivedPaise) + b.creditNotePaise,
        0,
      )
    : advanceAdjustedPaise + creditNotesTotalPaise;

  return {
    ...summaryBase,
    periodBillNo,
    totalDebitPaise: columnTotals.totalDebitPaise,
    totalCreditPaise: columnTotals.totalCreditPaise,
    creditNotesPaise: columnTotals.creditNotesPaise,
    cumulativeBilledPaise,
    cumulativeReceivedPaise,
    cumulativeNetBalancePaise: columnTotals.closingBalancePaise,
    editLock,
  };
}

async function releaseBilledVariationsForInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  invoiceNumber: string,
  actor: AuthUser,
): Promise<void> {
  const released = await tx
    .update(projectVariations)
    .set({ status: 'active', billedInvoiceId: null, updatedAt: new Date() })
    .where(eq(projectVariations.billedInvoiceId, invoiceId))
    .returning({
      id: projectVariations.id,
      projectId: projectVariations.projectId,
    });
  if (released.length === 0) return;

  const projectIds = [...new Set(released.map((row) => row.projectId))];
  const noun = released.length === 1 ? 'variation' : 'variations';
  await Promise.all([
    ...projectIds.map((projectId) =>
      recordAudit(tx, {
        companyId,
        entityType: 'project',
        entityId: projectId,
        action: 'edit',
        actor,
        summary: `Released ${released.length} ${noun} from deleted draft invoice ${invoiceNumber}; available for billing again`,
      }),
    ),
    recordAudit(tx, {
      companyId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'edit',
      actor,
      summary: `Released ${released.length} billed ${noun} back to active`,
    }),
  ]);
}

export async function loadInvoice(tx: Transaction, invoiceId: string): Promise<Invoice | null> {
  const [row] = await selectSummaries(tx).where(eq(invoices.id, invoiceId));
  if (!row) return null;
  const lines = await tx
    .select({
      line: invoiceLines,
      ledgerName: ledgers.name,
      taxCodeCode: taxCodes.code,
      taxCodeName: taxCodes.name,
    })
    .from(invoiceLines)
    .innerJoin(ledgers, eq(ledgers.id, invoiceLines.ledgerId))
    .leftJoin(taxCodes, eq(taxCodes.id, invoiceLines.taxCodeId))
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(asc(invoiceLines.lineNo));
  const [site] = row.invoice.siteId
    ? await tx
        .select({ code: dimensionValues.code, name: dimensionValues.name })
        .from(dimensionValues)
        .where(eq(dimensionValues.id, row.invoice.siteId))
    : [];
  const [retentionLedger] = row.invoice.retentionLedgerId
    ? await tx
        .select({ name: ledgers.name })
        .from(ledgers)
        .where(eq(ledgers.id, row.invoice.retentionLedgerId))
    : [];
  const [voucher] = row.invoice.voucherId
    ? await tx
        .select({ number: vouchers.number })
        .from(vouchers)
        .where(eq(vouchers.id, row.invoice.voucherId))
    : [];
  const [receipts, notes, releases] = await Promise.all([
    tx
      .select({
        receiptId: customerReceipts.id,
        receiptDate: customerReceipts.receiptDate,
        mode: customerReceipts.mode,
        reference: customerReceipts.reference,
        bankReference: customerReceipts.bankReference,
        chequeDate: customerReceipts.chequeDate,
        voucherNumber: vouchers.number,
        amountPaise: receiptAllocations.amountPaise,
      })
      .from(receiptAllocations)
      .innerJoin(customerReceipts, eq(customerReceipts.id, receiptAllocations.receiptId))
      .innerJoin(vouchers, eq(vouchers.id, customerReceipts.voucherId))
      .where(eq(receiptAllocations.invoiceId, invoiceId))
      .orderBy(asc(customerReceipts.receiptDate), asc(customerReceipts.createdAt)),
    tx
      .select({
        note: creditNotes,
        returnLedgerName: ledgers.name,
        voucherNumber: vouchers.number,
      })
      .from(creditNotes)
      .innerJoin(ledgers, eq(ledgers.id, creditNotes.returnLedgerId))
      .innerJoin(vouchers, eq(vouchers.id, creditNotes.voucherId))
      .where(eq(creditNotes.invoiceId, invoiceId))
      .orderBy(asc(creditNotes.noteDate), asc(creditNotes.createdAt)),
    tx
      .select({
        release: retentionReleases,
        voucherNumber: vouchers.number,
      })
      .from(retentionReleases)
      .innerJoin(vouchers, eq(vouchers.id, retentionReleases.voucherId))
      .where(eq(retentionReleases.invoiceId, invoiceId))
      .orderBy(asc(retentionReleases.releaseDate), asc(retentionReleases.createdAt)),
  ]);
  const comp = await companyProfile(tx, row.invoice.companyId);
  return {
    ...toSummary(row),
    companyGstin: comp.gstin,
    siteId: row.invoice.siteId,
    siteName: site ? `${site.code} · ${site.name}` : null,
    customerGstin: row.invoice.customerGstin,
    placeOfSupply: row.invoice.placeOfSupply,
    interState: row.invoice.interState,
    narration: row.invoice.narration,
    retentionLedgerId: row.invoice.retentionLedgerId,
    retentionLedgerName: retentionLedger?.name ?? null,
    createdAt: row.invoice.createdAt.toISOString(),
    updatedAt: row.invoice.updatedAt.toISOString(),
    voucher: row.invoice.voucherId
      ? { id: row.invoice.voucherId, number: voucher?.number ?? null }
      : null,
    receipts,
    creditNotes: notes.map(({ note, returnLedgerName, voucherNumber }) => ({
      id: note.id,
      invoiceId: note.invoiceId,
      creditNoteNumber: note.creditNoteNumber,
      noteDate: note.noteDate,
      reason: note.reason,
      returnLedgerId: note.returnLedgerId,
      returnLedgerName,
      amountPaise: note.amountPaise,
      taxRate: note.taxRate,
      taxPaise: note.taxPaise,
      totalPaise: note.totalPaise,
      voucher: { id: note.voucherId, number: voucherNumber },
      createdAt: note.createdAt.toISOString(),
    })),
    retentionReleases: releases.map(({ release, voucherNumber }) => ({
      id: release.id,
      invoiceId: release.invoiceId,
      releaseNumber: release.releaseNumber,
      releaseDate: release.releaseDate,
      amountPaise: release.amountPaise,
      notes: release.notes,
      voucher: { id: release.voucherId, number: voucherNumber },
      createdAt: release.createdAt.toISOString(),
    })),
    nettings: await (async () => {
      const nettingRows = await tx
        .select({
          netting: partyNettings,
          supplierInvoiceNumber: bills.supplierInvoiceNumber,
          voucherNumber: vouchers.number,
        })
        .from(partyNettings)
        .leftJoin(bills, eq(bills.id, partyNettings.billId))
        .leftJoin(vouchers, eq(vouchers.id, partyNettings.voucherId))
        .where(and(eq(partyNettings.invoiceId, invoiceId), eq(partyNettings.status, 'posted')))
        .orderBy(asc(partyNettings.nettingDate), asc(partyNettings.createdAt));
      const payableVoucherIds = [
        ...new Set(
          nettingRows
            .map((entry) => entry.netting.payableVoucherId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const payableVouchers = payableVoucherIds.length
        ? await tx
            .select({ id: vouchers.id, number: vouchers.number })
            .from(vouchers)
            .where(inArray(vouchers.id, payableVoucherIds))
        : [];
      const payableNumberById = new Map(payableVouchers.map((v) => [v.id, v.number]));
      return nettingRows.map(({ netting, supplierInvoiceNumber, voucherNumber }) => {
        const payVoucherId = netting.payableVoucherId ?? '';
        const payableLabel = supplierInvoiceNumber
          ? `Bill ${supplierInvoiceNumber}`
          : `Voucher ${payableNumberById.get(payVoucherId) ?? payVoucherId.slice(0, 8)}`;
        return {
          nettingId: netting.id,
          nettingNumber: netting.nettingNumber,
          nettingDate: netting.nettingDate,
          payableLabel,
          voucherNumber,
          amountPaise: netting.amountPaise,
        };
      });
    })(),
    lines: lines.map(({ line, ledgerName, taxCodeCode, taxCodeName }) => ({
      lineNo: line.lineNo,
      description: line.description,
      ledgerId: line.ledgerId,
      ledgerName,
      quantityMilli: line.quantityMilli,
      ratePaise: line.ratePaise,
      taxCodeId: line.taxCodeId ?? null,
      taxCodeCode: taxCodeCode ?? null,
      taxCodeName: taxCodeName ?? null,
      taxRateBp: line.taxRateBp ?? null,
      taxRate: line.taxRate,
      amountPaise: line.amountPaise,
      taxPaise: line.taxPaise,
    })),
    billedCosts: await loadBilledCostsForInvoiceInTx(tx, invoiceId),
    billedWorkEntries: await loadBilledWorkEntriesForInvoiceInTx(tx, invoiceId),
    billedMilestones: await loadBilledMilestonesForInvoiceInTx(tx, invoiceId),
    billedVariations: await loadBilledVariationsForInvoiceInTx(tx, invoiceId),
    periodBilling: await loadPeriodBillingForInvoiceInTx(
      tx,
      row.invoice,
      notes.reduce((sum, entry) => sum + entry.note.totalPaise, 0),
    ),
  };
}

export async function loadRetentionRelease(
  tx: Transaction,
  releaseId: string,
): Promise<RetentionReleaseDetail | null> {
  const [row] = await tx
    .select({
      release: retentionReleases,
      invoice: invoices,
      partyCode: parties.code,
      partyName: parties.name,
      projectCode: projects.code,
      projectName: projects.name,
      voucherNumber: vouchers.number,
    })
    .from(retentionReleases)
    .innerJoin(invoices, eq(invoices.id, retentionReleases.invoiceId))
    .innerJoin(parties, eq(parties.id, invoices.partyId))
    .leftJoin(projects, eq(projects.id, invoices.projectId))
    .innerJoin(vouchers, eq(vouchers.id, retentionReleases.voucherId))
    .where(eq(retentionReleases.id, releaseId));
  if (!row) return null;
  const releaseLines = await tx
    .select({
      debitPaise: voucherLines.debitPaise,
      creditPaise: voucherLines.creditPaise,
      ledgerName: ledgers.name,
    })
    .from(voucherLines)
    .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
    .where(eq(voucherLines.voucherId, row.release.voucherId));
  const receivableLedgerName = releaseLines.find((line) => line.debitPaise > 0)?.ledgerName ?? '';
  const retentionLedgerName = releaseLines.find((line) => line.creditPaise > 0)?.ledgerName ?? '';
  return {
    id: row.release.id,
    invoiceId: row.release.invoiceId,
    invoiceNumber: row.invoice.invoiceNumber,
    partyId: row.invoice.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    projectName: row.projectName ?? null,
    releaseNumber: row.release.releaseNumber,
    releaseDate: row.release.releaseDate,
    amountPaise: row.release.amountPaise,
    notes: row.release.notes,
    receivableLedgerName,
    retentionLedgerName,
    voucher: { id: row.release.voucherId, number: row.voucherNumber },
    createdAt: row.release.createdAt.toISOString(),
  };
}

export const invoiceAuditView = (invoice: Invoice) => ({
  customer: invoice.partyName,
  customerGstin: invoice.customerGstin || null,
  invoiceDate: invoice.invoiceDate,
  dueDate: invoice.dueDate,
  placeOfSupply: invoice.placeOfSupply
    ? (stateName(invoice.placeOfSupply) ?? invoice.placeOfSupply)
    : null,
  narration: invoice.narration,
  subtotal: formatPaise(invoice.subtotalPaise),
  tax: formatPaise(invoice.taxPaise),
  total: formatPaise(invoice.totalPaise),
  retention:
    invoice.retentionPaise > 0
      ? `${formatRetentionRate(invoice.retentionRateBp)}: ${formatPaise(invoice.retentionPaise)} until ${invoice.retentionReleaseDate}`
      : null,
});
const auditView = invoiceAuditView;

async function invoiceReceivableLedgerId(tx: Transaction, voucherId: string, partyId: string) {
  const [receivable] = await tx
    .select({ ledgerId: voucherLines.ledgerId })
    .from(voucherLines)
    .where(
      and(
        eq(voucherLines.voucherId, voucherId),
        gt(voucherLines.debitPaise, 0),
        eq(voucherLines.partyId, partyId),
      ),
    );
  return receivable?.ledgerId ?? null;
}

function validatedInvoice(body: unknown) {
  const input = parseInvoice(body);
  const errors = validateInvoice(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);
  return input;
}

async function lockInvoiceRow(tx: Transaction, invoiceId: string) {
  const [current] = await tx
    .select()
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .for('update');
  if (!current) throw new InvoiceError(404, NOT_FOUND);
  return current;
}

const invoiceConflict = (message: string) => new InvoiceError(409, { code: 'CONFLICT', message });

export async function createDraftInvoiceInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  invoiceId?: string,
): Promise<Invoice> {
  const input = validatedInvoice(body);
  await checkInvoiceReferences(tx, input);
  const resolved = await resolveDocumentLinesTaxInTx(tx, input.invoiceDate as IsoDate, input.lines);
  if (Object.keys(resolved.errors).length > 0) throw invalid(resolved.errors);
  const resolvedInput: InvoiceInput = { ...input, lines: resolved.lines };
  const id = await insertDraftInvoice(tx, companyId, resolvedInput, actor.id, invoiceId);
  const created = (await loadInvoice(tx, id))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, auditView(created), INVOICE_FIELDS),
    summary: `Invoice ${created.invoiceNumber} created`,
  });
  return created;
}

async function assertLockedInvoiceLinesUnchangedInTx(
  tx: Transaction,
  current: typeof invoices.$inferSelect,
  input: InvoiceInput,
  conflictMessage: string,
) {
  const existingLines = await tx
    .select({
      quantityMilli: invoiceLines.quantityMilli,
      ratePaise: invoiceLines.ratePaise,
    })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, current.id))
    .orderBy(asc(invoiceLines.lineNo));
  const nextSubtotal = invoiceTotals(input.lines).subtotalPaise;
  const linesMatch =
    input.lines.length === existingLines.length &&
    input.lines.every(
      (line, index) =>
        line.quantityMilli === existingLines[index]!.quantityMilli &&
        line.ratePaise === existingLines[index]!.ratePaise,
    );
  if (
    input.partyId !== current.partyId ||
    input.projectId !== current.projectId ||
    !linesMatch ||
    nextSubtotal !== current.subtotalPaise
  ) {
    throw invoiceConflict(conflictMessage);
  }
}

async function assertInvoiceHasNoSettlementsInTx(
  tx: Transaction,
  invoiceId: string,
  action: 'edit' | 'delete',
): Promise<void> {
  const [alloc, cn, rel, netting] = await Promise.all([
    tx
      .select({ id: receiptAllocations.id })
      .from(receiptAllocations)
      .where(eq(receiptAllocations.invoiceId, invoiceId))
      .limit(1),
    tx
      .select({ id: creditNotes.id })
      .from(creditNotes)
      .where(eq(creditNotes.invoiceId, invoiceId))
      .limit(1),
    tx
      .select({ id: retentionReleases.id })
      .from(retentionReleases)
      .where(eq(retentionReleases.invoiceId, invoiceId))
      .limit(1),
    tx
      .select({ id: partyNettings.id })
      .from(partyNettings)
      .where(eq(partyNettings.invoiceId, invoiceId))
      .limit(1),
  ]);
  if (alloc.length > 0 || cn.length > 0 || rel.length > 0 || netting.length > 0) {
    throw invoiceConflict(
      `This invoice has receipts, credit notes, nettings, or retention releases recorded against it. Remove them before trying to ${action} this invoice.`,
    );
  }
}

async function resolveExistingInvoicePostingAccountsInTx(
  tx: Transaction,
  companyId: string,
  current: typeof invoices.$inferSelect,
  updatedInvoice: Invoice,
): Promise<InvoicePostingAccounts> {
  const existingLines = current.voucherId
    ? await tx
        .select({
          ledgerId: voucherLines.ledgerId,
          debitPaise: voucherLines.debitPaise,
          creditPaise: voucherLines.creditPaise,
          partyId: voucherLines.partyId,
          nature: ledgers.nature,
          name: ledgers.name,
        })
        .from(voucherLines)
        .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
        .where(eq(voucherLines.voucherId, current.voucherId))
    : [];

  let receivableLedgerId =
    existingLines.find(
      (l) =>
        l.partyId === current.partyId &&
        l.nature === 'asset' &&
        l.debitPaise > 0 &&
        l.ledgerId !== current.retentionLedgerId,
    )?.ledgerId ??
    existingLines.find(
      (l) => l.nature === 'asset' && l.debitPaise > 0 && l.ledgerId !== current.retentionLedgerId,
    )?.ledgerId ??
    null;
  if (!receivableLedgerId) {
    receivableLedgerId = (await ensureStarterLedgerInTx(tx, companyId, 'Trade Receivables')).id;
  }

  let taxLedgerId: string | null = null;
  if (updatedInvoice.taxPaise > 0) {
    taxLedgerId =
      existingLines.find(
        (l) =>
          l.nature === 'liability' &&
          l.creditPaise > 0 &&
          (l.name.toLowerCase().includes('gst') || l.name.toLowerCase().includes('tax')),
      )?.ledgerId ?? null;
    if (!taxLedgerId) {
      const [gst] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(
          and(
            eq(ledgers.nature, 'liability'),
            sql`lower(${ledgers.name}) like '%output%gst%' or lower(${ledgers.name}) like '%gst%'`,
          ),
        )
        .limit(1);
      taxLedgerId = gst?.id ?? null;
    }
  }

  let retentionLedgerId: string | null = null;
  if (updatedInvoice.retentionPaise > 0) {
    retentionLedgerId = current.retentionLedgerId ?? null;
    if (!retentionLedgerId) {
      const [ret] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(and(eq(ledgers.nature, 'asset'), sql`lower(${ledgers.name}) like '%retention%'`))
        .limit(1);
      retentionLedgerId = ret?.id ?? null;
    }
  }

  return { receivableLedgerId, taxLedgerId, retentionLedgerId };
}

export async function updateInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
  body: unknown,
): Promise<Invoice> {
  const input = validatedInvoice(body);
  const current = await lockInvoiceRow(tx, invoiceId);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw invoiceConflict('This invoice cannot be edited.');
  }
  await assertInvoiceNotPeriodLockedInTx(tx, actor, current.id, 'edit this period bill');
  if (current.status === 'posted') {
    await assertInvoiceHasNoSettlementsInTx(tx, current.id, 'edit');
    if (current.voucherId) {
      await assertLinkedVoucherEditableInTx(tx, current.voucherId, input.invoiceDate);
    }
  }
  const linkedCosts = await loadBilledCostsForInvoiceInTx(tx, current.id);
  if (linkedCosts.length > 0) {
    const linkedSubtotal = linkedCosts.reduce((sum, item) => sum + item.amountPaise, 0);
    const expectedMarkup = current.markupPaise ?? 0;
    const expectedLineCount = linkedCosts.length + (expectedMarkup > 0 ? 1 : 0);
    const expectedSubtotal = linkedSubtotal + expectedMarkup;
    const nextSubtotal = invoiceTotals(input.lines).subtotalPaise;
    if (
      input.partyId !== current.partyId ||
      input.projectId !== current.projectId ||
      input.lines.length !== expectedLineCount ||
      nextSubtotal !== expectedSubtotal
    ) {
      throw invoiceConflict(
        'This invoice recovers locked billable costs. Customer, project, and recoverable cost totals cannot be changed.',
      );
    }
  }
  const [linkedWorkEntries, linkedMilestones, linkedVariations] = await Promise.all([
    loadBilledWorkEntriesForInvoiceInTx(tx, current.id),
    loadBilledMilestonesForInvoiceInTx(tx, current.id),
    loadBilledVariationsForInvoiceInTx(tx, current.id),
  ]);
  if (current.billingMode === 'agreed_rate' || linkedWorkEntries.length > 0) {
    await assertLockedInvoiceLinesUnchangedInTx(
      tx,
      current,
      input,
      'This agreed-rate invoice is locked to billed work entries. Customer, project, quantities, and rates cannot be changed.',
    );
  }
  if (current.billingMode === 'milestone' || linkedMilestones.length > 0) {
    await assertLockedInvoiceLinesUnchangedInTx(
      tx,
      current,
      input,
      'This milestone invoice is locked to billed contract milestones. Customer, project, quantities, and amounts cannot be changed.',
    );
  }
  if (current.billingMode === 'variation' || linkedVariations.length > 0) {
    await assertLockedInvoiceLinesUnchangedInTx(
      tx,
      current,
      input,
      'This variation invoice is locked to billed project variations. Customer, project, quantities, and amounts cannot be changed.',
    );
  }
  if (current.billingMode === 'project_period') {
    await assertLockedInvoiceLinesUnchangedInTx(
      tx,
      current,
      input,
      'This project period bill is locked to its billed entries and profit calculation. Customer, project, quantities, and amounts cannot be changed.',
    );
  }
  await checkInvoiceReferences(tx, input);
  const existingTaxCodeRows = await tx
    .select({ taxCodeId: invoiceLines.taxCodeId })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, current.id));
  const existingTaxCodeIds = new Set(
    existingTaxCodeRows.map((r) => r.taxCodeId).filter((id): id is string => Boolean(id)),
  );
  const resolved = await resolveDocumentLinesTaxInTx(
    tx,
    input.invoiceDate as IsoDate,
    input.lines,
    existingTaxCodeIds,
  );
  if (Object.keys(resolved.errors).length > 0) throw invalid(resolved.errors);
  const resolvedInput: InvoiceInput = { ...input, lines: resolved.lines };
  const before = auditView((await loadInvoice(tx, current.id))!);
  await tx
    .update(invoices)
    .set({
      ...(await headerValues(tx, companyId, resolvedInput)),
      status: current.status,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, current.id));
  await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, current.id));
  await writeLines(tx, companyId, current.id, resolvedInput);
  let updated = (await loadInvoice(tx, current.id))!;

  if (current.status === 'posted' && current.voucherId) {
    const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, current.voucherId));
    if (voucher) {
      await validatePeriodAndYearForPosting(
        tx,
        { ...voucher, voucherDate: resolvedInput.invoiceDate },
        { system: true },
      );
      const postingAccounts = await resolveExistingInvoicePostingAccountsInTx(
        tx,
        companyId,
        current,
        updated,
      );
      const lines = invoicePostingLines(updated, postingAccounts);
      await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
      await tx
        .update(vouchers)
        .set({
          voucherDate: resolvedInput.invoiceDate,
          narration: `Invoice ${updated.invoiceNumber} to ${updated.partyName}`,
          updatedAt: new Date(),
        })
        .where(eq(vouchers.id, voucher.id));
      await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
      await insertLines(tx, companyId, voucher.id, lines);
      await validateLinesAndDimensionsForPosting(tx, {
        ...voucher,
        voucherDate: resolvedInput.invoiceDate,
      });
      if (updated.retentionPaise > 0 && postingAccounts.retentionLedgerId) {
        await tx
          .update(invoices)
          .set({ retentionLedgerId: postingAccounts.retentionLedgerId })
          .where(eq(invoices.id, current.id));
      } else if (updated.retentionPaise === 0 && current.retentionLedgerId) {
        await tx
          .update(invoices)
          .set({ retentionLedgerId: null })
          .where(eq(invoices.id, current.id));
      }
      updated = (await loadInvoice(tx, current.id))!;
    }
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: current.id,
    action: 'edit',
    actor,
    changes: diffRecords(before, auditView(updated), INVOICE_FIELDS),
    summary:
      current.status === 'posted' ? `Edited posted invoice ${updated.invoiceNumber}` : undefined,
  });
  return updated;
}

export const updateDraftInvoiceInTx = updateInvoiceInTx;

export async function deleteInvoiceInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string }> {
  const current = await lockInvoiceRow(tx, invoiceId);
  await assertInvoiceNotPeriodLockedInTx(tx, actor, current.id, 'delete this period bill');
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw invoiceConflict('This invoice cannot be deleted.');
  }
  if (current.status === 'posted') {
    await assertInvoiceHasNoSettlementsInTx(tx, current.id, 'delete');
    if (current.voucherId) {
      await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
    }
  }
  const invoiceNumber = current.invoiceNumber;
  await releaseBilledCostsForInvoiceInTx(tx, companyId, current.id, invoiceNumber, actor);
  await releaseBilledWorkEntriesForInvoiceInTx(tx, companyId, current.id, invoiceNumber, actor);
  await releaseBilledMilestonesForInvoiceInTx(tx, companyId, current.id, invoiceNumber, actor);
  await releaseBilledVariationsForInvoiceInTx(tx, companyId, current.id, invoiceNumber, actor);
  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted ${current.status} invoice ${invoiceNumber} (${formatPaise(current.totalPaise)})`,
  });
  await tx.delete(invoices).where(eq(invoices.id, current.id));
  if (current.voucherId) {
    await deleteLinkedVoucherInTx(tx, current.voucherId);
  }
  return { deleted: true, id: current.id };
}

export const deleteDraftInvoiceInTx = deleteInvoiceInTx;

export async function deleteCreditNoteInTx(
  tx: Transaction,
  companyId: string,
  creditNoteId: string,
  actor: AuthUser,
  expectedInvoiceId?: string,
): Promise<{ deleted: true; id: string; invoiceId: string } | null> {
  const [note] = await tx
    .select()
    .from(creditNotes)
    .where(
      expectedInvoiceId
        ? and(eq(creditNotes.id, creditNoteId), eq(creditNotes.invoiceId, expectedInvoiceId))
        : eq(creditNotes.id, creditNoteId),
    )
    .for('update');
  if (!note) return null;
  await assertInvoiceNotPeriodLockedInTx(
    tx,
    actor,
    note.invoiceId,
    'delete a credit note on this period bill',
  );
  await assertLinkedVoucherDeletableInTx(tx, note.voucherId);
  await tx.delete(creditNotes).where(eq(creditNotes.id, note.id));
  await deleteLinkedVoucherInTx(tx, note.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'credit_note',
    entityId: note.id,
    action: 'delete',
    actor,
    summary: `Deleted credit note ${note.creditNoteNumber} (${formatPaise(note.totalPaise)})`,
  });
  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: note.invoiceId,
    action: 'adjust',
    actor,
    summary: `Removed credit note ${note.creditNoteNumber} (${formatPaise(note.totalPaise)})`,
  });
  return { deleted: true, id: note.id, invoiceId: note.invoiceId };
}

export async function deleteRetentionReleaseInTx(
  tx: Transaction,
  companyId: string,
  releaseId: string,
  actor: AuthUser,
  expectedInvoiceId?: string,
): Promise<{ deleted: true; id: string; invoiceId: string } | null> {
  const [rel] = await tx
    .select()
    .from(retentionReleases)
    .where(
      expectedInvoiceId
        ? and(
            eq(retentionReleases.id, releaseId),
            eq(retentionReleases.invoiceId, expectedInvoiceId),
          )
        : eq(retentionReleases.id, releaseId),
    )
    .for('update');
  if (!rel) return null;
  await assertInvoiceNotPeriodLockedInTx(
    tx,
    actor,
    rel.invoiceId,
    'delete a retention release on this period bill',
  );
  await assertLinkedVoucherDeletableInTx(tx, rel.voucherId);
  await tx.delete(retentionReleases).where(eq(retentionReleases.id, rel.id));
  await deleteLinkedVoucherInTx(tx, rel.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'retention_release',
    entityId: rel.id,
    action: 'delete',
    actor,
    summary: `Deleted retention release ${rel.releaseNumber} (${formatPaise(rel.amountPaise)})`,
  });
  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: rel.invoiceId,
    action: 'adjust',
    actor,
    summary: `Removed retention release ${rel.releaseNumber} (${formatPaise(rel.amountPaise)})`,
  });
  return { deleted: true, id: rel.id, invoiceId: rel.invoiceId };
}

export function registerInvoiceRoutes(app: FastifyInstance, options: InvoiceRouteOptions) {
  const { db, companyAccess, files, mailer } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/invoices';
  const releasesBase = '/c/:companyId/retention-releases';

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof InvoiceError) return reply.code(error.status).send(error.body);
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

  const lockInvoice = lockInvoiceRow;
  const conflict = invoiceConflict;

  const invoiceListQuery = z.object({
    limit: z.coerce.number().int().min(1).max(2000).optional(),
  });

  app.get(base, allowed('view'), async (request) => {
    const parsedQuery = invoiceListQuery.safeParse(request.query);
    const limit = parsedQuery.success && parsedQuery.data.limit ? parsedQuery.data.limit : 1000;
    return withCompany(db, request.company!.id, async (tx) => {
      let scopeWhere;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (assigned.size === 0) return [];
        scopeWhere = inArray(invoices.projectId, [...assigned]);
      }
      return (
        await selectSummaries(tx)
          .where(scopeWhere)
          .orderBy(desc(invoices.invoiceDate), desc(invoices.invoiceNumber))
          .limit(limit)
      ).map(toSummary);
    });
  });

  /** What the invoice form needs to preview GST the way the server will charge it. */
  app.get(`${base}/defaults`, allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const comp = await companyProfile(tx, request.company!.id);
      return {
        companyStateCode: comp.stateCode,
        companyGstin: comp.gstin,
      };
    }),
  );

  app.post(base, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const invoice = await withCompany(db, companyId, (tx) =>
        createDraftInvoiceInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(invoice);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:invoiceId`, allowed('view'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const invoice = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadInvoice(tx, params.data.invoiceId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isInvoiceInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return invoice ?? reply.code(404).send(NOT_FOUND);
  });

  app.put(`${base}/:invoiceId`, allowed('edit'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateDraftInvoiceInTx(
          tx,
          companyId,
          params.data.invoiceId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:invoiceId/history`, allowed('view'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, async (tx) => {
      if (isProjectScoped(request.company!.role)) {
        const loaded = await loadInvoice(tx, params.data.invoiceId);
        if (!loaded) return [];
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isInvoiceInProjectScope(loaded, assigned)) return [];
      }
      return listAudit(tx, 'invoice', params.data.invoiceId);
    });
  });

  app.delete(`${base}/:invoiceId`, allowed('edit'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, (tx) =>
        deleteDraftInvoiceInTx(tx, companyId, params.data.invoiceId, actor),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(
    `${base}/:invoiceId/period-lock/request-unlock`,
    allowed('edit'),
    async (request, reply) => {
      const params = invoiceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          await requestPeriodBillUnlockInTx(
            tx,
            companyId,
            params.data.invoiceId,
            actor,
            request.body,
          );
          return (await loadInvoice(tx, params.data.invoiceId))!;
        });
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    `${base}/:invoiceId/period-lock/approve-unlock`,
    { preHandler: companyAccess },
    async (request, reply) => {
      const params = invoiceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          await approvePeriodBillUnlockInTx(
            tx,
            companyId,
            params.data.invoiceId,
            actor,
            request.body,
          );
          return (await loadInvoice(tx, params.data.invoiceId))!;
        });
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    `${base}/:invoiceId/period-lock/reject-unlock`,
    { preHandler: companyAccess },
    async (request, reply) => {
      const params = invoiceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          await rejectPeriodBillUnlockInTx(
            tx,
            companyId,
            params.data.invoiceId,
            actor,
            request.body,
          );
          return (await loadInvoice(tx, params.data.invoiceId))!;
        });
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    `${base}/:invoiceId/period-lock/lock`,
    { preHandler: companyAccess },
    async (request, reply) => {
      const params = invoiceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        return await withCompany(db, companyId, async (tx) => {
          await relockPeriodBillInTx(tx, companyId, params.data.invoiceId, actor, request.body);
          return (await loadInvoice(tx, params.data.invoiceId))!;
        });
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  /** Posts a draft invoice: receivable (and any retention) debited, income and GST credited. */
  app.post(`${base}/:invoiceId/post`, allowed('post'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = postBody.safeParse(request.body);
    const accounts: InvoicePostingAccounts = parsed.success
      ? {
          receivableLedgerId: parsed.data.receivableLedgerId,
          taxLedgerId: parsed.data.taxLedgerId || null,
          retentionLedgerId: parsed.data.retentionLedgerId || null,
        }
      : { receivableLedgerId: '', taxLedgerId: null, retentionLedgerId: null };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockInvoice(tx, params.data.invoiceId);
        if (current.status !== 'draft') {
          throw conflict(
            current.status === 'posted'
              ? 'This invoice is already posted.'
              : 'Only draft invoices can be posted.',
          );
        }
        const invoice = (await loadInvoice(tx, current.id))!;
        const errors = validateInvoicePosting(invoice, accounts);
        if (Object.keys(errors).length > 0) {
          throw new InvoiceError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose the ledgers to post the invoice to.',
            fieldErrors: errors,
          });
        }
        const uuid = z.uuid();
        const chosen = [
          accounts.receivableLedgerId,
          accounts.taxLedgerId,
          accounts.retentionLedgerId,
        ].filter((id): id is string => Boolean(id));
        const found = chosen.every((id) => uuid.safeParse(id).success)
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, chosen))
          : [];
        const receivable = found.find((ledger) => ledger.id === accounts.receivableLedgerId);
        if (receivable?.nature !== 'asset') {
          throw invalid({
            receivableLedgerId: 'Choose an asset ledger for the customer receivable.',
          });
        }
        if (invoice.taxPaise > 0) {
          const tax = found.find((ledger) => ledger.id === accounts.taxLedgerId);
          if (tax?.nature !== 'liability') {
            throw invalid({ taxLedgerId: 'Choose a liability ledger for output GST.' });
          }
        }
        if (invoice.retentionPaise > 0) {
          const retention = found.find((ledger) => ledger.id === accounts.retentionLedgerId);
          if (retention?.nature !== 'asset') {
            throw invalid({
              retentionLedgerId: 'Choose an asset ledger for retention receivable.',
            });
          }
        }

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: invoice.invoiceDate,
          narration: `Invoice ${invoice.invoiceNumber} to ${invoice.partyName}`,
          createdBy: actor.id,
        });
        await insertLines(tx, companyId, voucherId, invoicePostingLines(invoice, accounts));
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });
        await tx
          .update(invoices)
          .set({
            status: 'posted',
            voucherId,
            retentionLedgerId:
              invoice.retentionPaise > 0 ? (accounts.retentionLedgerId ?? null) : null,
            updatedAt: new Date(),
          })
          .where(eq(invoices.id, invoice.id));
        const dueNow = invoiceNetReceivable(invoice);
        const retentionNote =
          invoice.retentionPaise > 0
            ? `, ${formatPaise(invoice.retentionPaise)} held in retention until ${invoice.retentionReleaseDate}`
            : '';

        if (current.billingMode === 'project_period') {
          let remainingToSettle = dueNow;

          // First apply any advance credit carried forward via negative opening balance from earlier period bills.
          if (current.openingBalancePaise < 0 && current.projectId && remainingToSettle > 0) {
            let creditRemaining = Math.min(-current.openingBalancePaise, remainingToSettle);
            const priorPeriodReceipts = await tx
              .select({
                receiptId: invoicePeriodPayments.receiptId,
                appliedPaise: invoicePeriodPayments.appliedPaise,
              })
              .from(invoicePeriodPayments)
              .innerJoin(invoices, eq(invoices.id, invoicePeriodPayments.invoiceId))
              .where(
                and(
                  eq(invoices.projectId, current.projectId),
                  eq(invoices.billingMode, 'project_period'),
                  ne(invoices.id, invoice.id),
                ),
              )
              .orderBy(asc(invoicePeriodPayments.receiptDate));
            const priorPeriodReservedByReceipt = new Map<string, number>();
            for (const row of priorPeriodReceipts) {
              priorPeriodReservedByReceipt.set(
                row.receiptId,
                (priorPeriodReservedByReceipt.get(row.receiptId) ?? 0) + row.appliedPaise,
              );
            }
            const seenCreditReceipts = new Set<string>();
            for (const row of priorPeriodReceipts) {
              if (creditRemaining <= 0 || remainingToSettle <= 0) break;
              if (seenCreditReceipts.has(row.receiptId)) continue;
              seenCreditReceipts.add(row.receiptId);
              const [receiptRow] = await tx
                .select({ amountPaise: customerReceipts.amountPaise })
                .from(customerReceipts)
                .where(eq(customerReceipts.id, row.receiptId))
                .for('update');
              if (!receiptRow) continue;
              const [[allocSum], [priorPeriodAllocSum]] = await Promise.all([
                tx
                  .select({
                    allocatedPaise:
                      sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
                        Number,
                      ),
                  })
                  .from(receiptAllocations)
                  .where(eq(receiptAllocations.receiptId, row.receiptId)),
                tx
                  .select({
                    allocatedPaise:
                      sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
                        Number,
                      ),
                  })
                  .from(receiptAllocations)
                  .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
                  .where(
                    and(
                      eq(receiptAllocations.receiptId, row.receiptId),
                      eq(invoices.projectId, current.projectId),
                      eq(invoices.billingMode, 'project_period'),
                      ne(invoices.id, invoice.id),
                    ),
                  ),
              ]);
              const unallocated = Math.max(
                0,
                receiptRow.amountPaise - (allocSum?.allocatedPaise ?? 0),
              );
              const priorPeriodReserved = priorPeriodReservedByReceipt.get(row.receiptId) ?? 0;
              const priorPeriodAllocated = priorPeriodAllocSum?.allocatedPaise ?? 0;
              const carryCreditCap = Math.max(0, priorPeriodReserved - priorPeriodAllocated);
              const allocatePaise = Math.min(
                creditRemaining,
                unallocated,
                carryCreditCap,
                remainingToSettle,
              );
              if (allocatePaise <= 0) continue;

              await tx.insert(receiptAllocations).values({
                id: uuidv7(),
                companyId,
                receiptId: row.receiptId,
                invoiceId: invoice.id,
                amountPaise: allocatePaise,
              });
              creditRemaining -= allocatePaise;
              remainingToSettle -= allocatePaise;

              await recordAudit(tx, {
                companyId,
                entityType: 'receipt',
                entityId: row.receiptId,
                action: 'edit',
                actor,
                summary: `Auto-allocated ${formatPaise(allocatePaise)} carried-forward advance to period invoice ${invoice.invoiceNumber}`,
              });
            }
          }

          const periodPayments = await tx
            .select()
            .from(invoicePeriodPayments)
            .where(
              and(
                eq(invoicePeriodPayments.invoiceId, invoice.id),
                eq(invoicePeriodPayments.allocatedAtPosting, false),
              ),
            )
            .orderBy(
              asc(invoicePeriodPayments.receiptDate),
              asc(invoicePeriodPayments.voucherNumber),
            );
          for (const pp of periodPayments) {
            if (remainingToSettle <= 0) break;
            const [receiptRow] = await tx
              .select({ amountPaise: customerReceipts.amountPaise })
              .from(customerReceipts)
              .where(eq(customerReceipts.id, pp.receiptId))
              .for('update');
            if (!receiptRow) continue;
            const [allocSum] = await tx
              .select({
                allocatedPaise:
                  sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(Number),
              })
              .from(receiptAllocations)
              .where(eq(receiptAllocations.receiptId, pp.receiptId));
            const unallocated = Math.max(
              0,
              receiptRow.amountPaise - (allocSum?.allocatedPaise ?? 0),
            );
            const allocatePaise = Math.min(pp.appliedPaise, unallocated, remainingToSettle);
            if (allocatePaise <= 0) continue;

            await tx.insert(receiptAllocations).values({
              id: uuidv7(),
              companyId,
              receiptId: pp.receiptId,
              invoiceId: invoice.id,
              amountPaise: allocatePaise,
            });
            await tx
              .update(invoicePeriodPayments)
              .set({ allocatedAtPosting: true })
              .where(eq(invoicePeriodPayments.id, pp.id));
            remainingToSettle -= allocatePaise;

            await recordAudit(tx, {
              companyId,
              entityType: 'receipt',
              entityId: pp.receiptId,
              action: 'edit',
              actor,
              summary: `Auto-allocated ${formatPaise(allocatePaise)} to posted period invoice ${invoice.invoiceNumber}`,
            });
          }
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'invoice',
          entityId: invoice.id,
          action: 'post',
          actor,
          summary: `Posted as voucher ${number}; ${formatPaise(dueNow)} receivable from ${invoice.partyName}${retentionNote}`,
        });
        return (await loadInvoice(tx, invoice.id))!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Raises a credit note against a posted client invoice and posts it as a journal voucher. */
  app.post(`${base}/:invoiceId/credit-notes`, allowed('post'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = creditNoteBody.safeParse(request.body);
    const input: CreditNoteInput = parsed.success
      ? {
          ...parsed.data,
          reason: parsed.data.reason.trim(),
          taxLedgerId: parsed.data.taxLedgerId || null,
        }
      : {
          noteDate: '',
          reason: '',
          returnLedgerId: '',
          amountPaise: Number.NaN,
          taxRate: Number.NaN,
          taxLedgerId: null,
        };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const current = await lockInvoice(tx, params.data.invoiceId);
        await assertInvoiceNotPeriodLockedInTx(
          tx,
          actor,
          current.id,
          'raise a credit note on this period bill',
        );
        if (current.status !== 'posted') {
          throw conflict('Credit notes can only be raised against posted invoices.');
        }
        const before = (await loadInvoice(tx, current.id))!;
        const outstandingPaise = invoiceOutstanding(before);
        const errors = validateCreditNote(input, {
          invoiceDate: before.invoiceDate,
          outstandingPaise,
        });
        const uuid = z.uuid();
        const ids = [input.returnLedgerId, input.taxLedgerId].filter((id): id is string =>
          Boolean(id),
        );
        const found = ids.every((id) => uuid.safeParse(id).success)
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, ids))
          : [];
        const returnLedger = found.find((ledger) => ledger.id === input.returnLedgerId);
        if (
          !errors.returnLedgerId &&
          (!returnLedger || (returnLedger.nature !== 'income' && returnLedger.nature !== 'expense'))
        ) {
          errors.returnLedgerId = 'Choose an income or expense ledger to debit.';
        }
        const totals = creditNoteTotals(
          Number.isSafeInteger(input.amountPaise) ? input.amountPaise : 0,
          input.taxRate,
        );
        if (totals.taxPaise > 0 && !errors.taxLedgerId) {
          const taxLedger = found.find((ledger) => ledger.id === input.taxLedgerId);
          if (taxLedger?.nature !== 'liability') {
            errors.taxLedgerId = 'Choose a liability ledger for output GST.';
          }
        }
        if (Object.keys(errors).length > 0) throw invalid(errors);

        const receivableLedgerId = await invoiceReceivableLedgerId(
          tx,
          current.voucherId!,
          current.partyId,
        );
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`credit-note-number:${companyId}`}))`,
        );
        const existing = await tx
          .select({ number: creditNotes.creditNoteNumber })
          .from(creditNotes);
        const creditNoteNumber = nextCreditNoteNumber(existing.map((row) => row.number));

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: input.noteDate,
          narration: `Credit note ${creditNoteNumber} against invoice ${before.invoiceNumber}: ${input.reason}`,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          creditNotePostingLines(input, {
            partyId: current.partyId,
            receivableLedgerId: receivableLedgerId!,
            projectId: current.projectId,
            siteId: current.siteId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });

        const id = uuidv7();
        await tx.insert(creditNotes).values({
          id,
          companyId,
          invoiceId: current.id,
          creditNoteNumber,
          noteDate: input.noteDate,
          reason: input.reason,
          returnLedgerId: input.returnLedgerId,
          amountPaise: input.amountPaise,
          taxRate: input.taxRate,
          ...totals,
          voucherId,
          createdBy: actor.id,
        });
        const remaining = outstandingPaise - totals.totalPaise;
        await recordAudit(tx, {
          companyId,
          entityType: 'credit_note',
          entityId: id,
          action: 'create',
          actor,
          summary: `Credit note ${creditNoteNumber} (${number}) for ${formatPaise(totals.totalPaise)} against invoice ${before.invoiceNumber}`,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'invoice',
          entityId: current.id,
          action: 'adjust',
          actor,
          summary: `Credit note ${creditNoteNumber} (${number}) for ${formatPaise(totals.totalPaise)}: ${input.reason}; ${
            remaining > 0 ? `${formatPaise(remaining)} still receivable` : 'nothing left due now'
          }`,
        });
        return (await loadInvoice(tx, current.id))!;
      });
      return reply.code(201).send(updated);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Releases held retention on a posted invoice via a retention release document and journal voucher. */
  app.post(`${base}/:invoiceId/retention-releases`, allowed('post'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = retentionReleaseBody.safeParse(request.body);
    const input: RetentionReleaseInput = parsed.success
      ? {
          releaseDate: parsed.data.releaseDate.trim(),
          amountPaise: parsed.data.amountPaise,
          notes: parsed.data.notes.trim(),
        }
      : { releaseDate: '', amountPaise: Number.NaN, notes: '' };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const current = await lockInvoice(tx, params.data.invoiceId);
        await assertInvoiceNotPeriodLockedInTx(
          tx,
          actor,
          current.id,
          'release retention on this period bill',
        );
        if (current.status !== 'posted') {
          throw conflict('Retention can only be released on posted invoices.');
        }
        const before = (await loadInvoice(tx, current.id))!;
        if (before.retentionPaise <= 0 || !current.retentionLedgerId) {
          throw conflict('This invoice has no retention holdback.');
        }
        const retentionHeldPaise = invoiceRetentionHeld(before);
        if (retentionHeldPaise <= 0) {
          throw conflict('All retention on this invoice has already been released.');
        }
        const errors = validateRetentionRelease(input, {
          retentionReleaseDate: before.retentionReleaseDate,
          retentionHeldPaise,
        });
        if (Object.keys(errors).length > 0) throw invalid(errors);

        const receivableLedgerId = await invoiceReceivableLedgerId(
          tx,
          current.voucherId!,
          current.partyId,
        );
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`retention-release-number:${companyId}`}))`,
        );
        const existing = await tx
          .select({ number: retentionReleases.releaseNumber })
          .from(retentionReleases);
        const releaseNumber = nextRetentionReleaseNumber(existing.map((row) => row.number));

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: input.releaseDate,
          narration: `Retention release ${releaseNumber} for invoice ${before.invoiceNumber} from ${before.partyName}${input.notes ? `: ${input.notes}` : ''}`,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          retentionReleasePostingLines(input.amountPaise, {
            partyId: current.partyId,
            receivableLedgerId: receivableLedgerId!,
            retentionLedgerId: current.retentionLedgerId,
            projectId: current.projectId,
            siteId: current.siteId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });

        const id = uuidv7();
        await tx.insert(retentionReleases).values({
          id,
          companyId,
          invoiceId: current.id,
          releaseNumber,
          releaseDate: input.releaseDate,
          amountPaise: input.amountPaise,
          notes: input.notes,
          voucherId,
          createdBy: actor.id,
        });
        const remainingHeld = retentionHeldPaise - input.amountPaise;
        await recordAudit(tx, {
          companyId,
          entityType: 'retention_release',
          entityId: id,
          action: 'create',
          actor,
          summary: `Retention release ${releaseNumber} (${number}) for ${formatPaise(input.amountPaise)} on invoice ${before.invoiceNumber}`,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'invoice',
          entityId: current.id,
          action: 'release',
          actor,
          summary: `Retention release ${releaseNumber} (${number}) for ${formatPaise(input.amountPaise)}${input.notes ? `: ${input.notes}` : ''}; ${
            remainingHeld > 0
              ? `${formatPaise(remainingHeld)} still held in retention`
              : 'retention fully released'
          }`,
        });
        return (await loadInvoice(tx, current.id))!;
      });
      return reply.code(201).send(updated);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${releasesBase}/:releaseId`, allowed('view'), async (request, reply) => {
    const params = releaseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(RELEASE_NOT_FOUND);
    const release = await withCompany(db, request.company!.id, (tx) =>
      loadRetentionRelease(tx, params.data.releaseId),
    );
    return release ?? reply.code(404).send(RELEASE_NOT_FOUND);
  });

  app.get(`${releasesBase}/:releaseId/history`, allowed('view'), async (request, reply) => {
    const params = releaseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(RELEASE_NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'retention_release', params.data.releaseId),
    );
  });

  app.delete(
    `${base}/:invoiceId/credit-notes/:creditNoteId`,
    allowed('edit'),
    async (request, reply) => {
      const { invoiceId, creditNoteId } = request.params as {
        invoiceId: string;
        creditNoteId: string;
      };
      if (!z.uuid().safeParse(invoiceId).success || !z.uuid().safeParse(creditNoteId).success) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Credit note not found.' } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const result = await withCompany(db, companyId, (tx) =>
          deleteCreditNoteInTx(tx, companyId, creditNoteId, actor, invoiceId),
        );
        return (
          result ??
          reply
            .code(404)
            .send({ code: 'NOT_FOUND', message: 'Credit note not found.' } satisfies ApiErrorBody)
        );
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.delete(
    `${base}/:invoiceId/retention-releases/:releaseId`,
    allowed('edit'),
    async (request, reply) => {
      const { invoiceId, releaseId } = request.params as {
        invoiceId: string;
        releaseId: string;
      };
      if (!z.uuid().safeParse(invoiceId).success || !z.uuid().safeParse(releaseId).success) {
        return reply.code(404).send(RELEASE_NOT_FOUND);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const result = await withCompany(db, companyId, (tx) =>
          deleteRetentionReleaseInTx(tx, companyId, releaseId, actor, invoiceId),
        );
        return result ?? reply.code(404).send(RELEASE_NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  const shareEmailBody = z.object({
    to: z.string().trim().email('Enter a valid recipient email address.').max(200),
    subject: z.string().trim().min(1).max(300).optional(),
    message: z.string().max(4000).optional(),
    layout: z.enum(['standard', 'client_bill']).default('client_bill'),
    includeDeferred: z.boolean().optional(),
    includePayments: z.boolean().optional(),
    includeUnbilledAttendance: z.boolean().optional(),
    includeLabourBreakdown: z.boolean().optional(),
  });

  app.post(`${base}/:invoiceId/share-email`, allowed('export'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsedBody = shareEmailBody.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Enter a valid recipient email address.',
        fieldErrors: { to: 'Enter a valid recipient email address.' },
      } satisfies ApiErrorBody);
    }
    if (!mailer) {
      return reply.code(501).send({
        code: 'CONFLICT',
        message: 'Email delivery is not configured on this server.',
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const outcome = await withCompany(db, companyId, async (tx) => {
      const invoice = await loadInvoice(tx, params.data.invoiceId);
      if (!invoice) return { kind: 'not_found' as const };
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isInvoiceInProjectScope(invoice, assigned)) {
          return { kind: 'not_found' as const };
        }
      }
      const [compRow, partyRow, template, bankDetails] = await Promise.all([
        tx
          .select()
          .from(companies)
          .where(eq(companies.id, companyId))
          .then((r) => r[0]),
        tx
          .select({
            address: parties.address,
            stateCode: parties.stateCode,
            pincode: parties.pincode,
            pan: parties.pan,
            gstin: parties.gstin,
          })
          .from(parties)
          .where(eq(parties.id, invoice.partyId))
          .then((r) => r[0] ?? null),
        loadDocumentTemplateInTx(tx, companyId, 'invoice'),
        loadPrimaryBankDetailsInTx(tx),
      ]);
      if (!compRow) return { kind: 'not_found' as const };
      const company = toCompany(compRow);
      const pdfTemplate = documentTemplateToPdfTemplate(template, {
        inflateZlib: inflateSync,
        deflateZlib: deflateSync,
      });
      const pdf =
        invoice.periodBilling && parsedBody.data.layout === 'client_bill'
          ? clientAccountStatementToPdf(
              invoice,
              { ...company, bankDetails },
              { template: pdfTemplate },
            )
          : invoiceToDocumentPdf(
              invoice,
              { ...company, bankDetails },
              { party: partyRow, template: pdfTemplate },
            );
      const defaultSummary = invoice.periodBilling
        ? formatPeriodStatementShareText(invoice, company, {
            includeDeferred: parsedBody.data.includeDeferred,
            includePayments: parsedBody.data.includePayments,
            includeUnbilledAttendance: parsedBody.data.includeUnbilledAttendance,
          })
        : [
            company.legalName,
            `Invoice ${invoice.invoiceNumber} — ${invoice.partyName}`,
            `Date: ${invoice.invoiceDate} · Due: ${invoice.dueDate}`,
            `Total: ${formatPaise(invoice.totalPaise)}`,
          ].join('\n');
      const customNote = parsedBody.data.message?.trim();
      const textBody = customNote ? `${customNote}\n\n${defaultSummary}` : defaultSummary;
      const billNo = invoice.periodBilling?.periodBillNo;
      const defaultSubject = billNo
        ? `${company.legalName} — Account Statement Bill No. ${billNo} (${invoice.invoiceNumber})`
        : `${company.legalName} — Client Bill ${invoice.invoiceNumber}`;
      const subject = parsedBody.data.subject || defaultSubject;

      await recordAudit(tx, {
        companyId,
        entityType: 'invoice',
        entityId: invoice.id,
        action: 'export',
        actor: request.auth!.user,
        summary: `Shared bill statement (${invoice.invoiceNumber}) by email to ${parsedBody.data.to}`,
      });

      return {
        kind: 'ok' as const,
        to: parsedBody.data.to,
        subject,
        textBody,
        pdf,
      };
    });

    if (outcome.kind === 'not_found') return reply.code(404).send(NOT_FOUND);

    const escapeHtml = (value: string) =>
      value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
    const html = `<pre style="font-family:system-ui,-apple-system,sans-serif;white-space:pre-wrap;line-height:1.45">${escapeHtml(outcome.textBody)}</pre>`;

    await mailer.send({
      to: outcome.to,
      subject: outcome.subject,
      text: outcome.textBody,
      html,
      attachments: [
        {
          filename: outcome.pdf.filename,
          content: Buffer.from(outcome.pdf.bytes),
          contentType: outcome.pdf.contentType,
        },
      ],
    });

    return { ok: true, to: outcome.to, subject: outcome.subject };
  });

  if (!files) return;

  const invoiceExists = async (tx: Transaction, invoiceId: string) =>
    (await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, invoiceId))).length >
    0;

  app.get(`${base}/:invoiceId/attachments`, allowed('view'), async (request, reply) => {
    const params = invoiceParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const list = await withCompany(db, request.company!.id, async (tx) =>
      (await invoiceExists(tx, params.data.invoiceId))
        ? listAttachments(tx, 'invoice', params.data.invoiceId)
        : null,
    );
    return list ?? reply.code(404).send(NOT_FOUND);
  });

  app.post(
    `${base}/:invoiceId/attachments`,
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = invoiceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'invoice');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const invoiceId = params.data.invoiceId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await invoiceExists(tx, invoiceId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'invoice', entityId: invoiceId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'invoice',
          entityId: invoiceId,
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
    `${base}/:invoiceId/attachments/:attachmentId/content`,
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'invoice', params.data.invoiceId, params.data.attachmentId),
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
