import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gt, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  billLines,
  bills,
  companies,
  debitNotes,
  dimensionValues,
  equipmentHires,
  invoices,
  labourAttendance,
  ledgers,
  materialMovements,
  payableRetentionReleases,
  parties,
  partyNettings,
  paymentAllocations,
  projects,
  supplierPayments,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  billLineToBillableCostItem,
  billOutstanding,
  billPostingLines,
  DEDUCTION_KINDS,
  NO_DEDUCTIONS,
  retentionBalance,
  retentionReleaseLines,
  totalDeductions,
  validatePayableRetentionRelease,
  type BillableCostItem,
  type BillableStatus,
  type BillDeductions,
  type PayableRetentionRow,
  debitNotePostingLines,
  debitNoteTotals,
  billTotals,
  describeBillDuplicate,
  diffRecords,
  duplicateBillMessage,
  effectiveLineTax,
  findBillDuplicates,
  formatPaise,
  formatTdsRate,
  inactivePartyMessage,
  isBillInProjectScope,
  isInterState,
  isInvoiceableParty,
  isProjectScoped,
  lineAmount,
  normalizeBillableStatus,
  normalizeGstin,
  normalizeTdsSectionCode,
  partyLabel,
  resolvePlaceOfSupply,
  resolveStoredGstSplit,
  stateName,
  validateBill,
  validateBillPosting,
  validateDebitNote,
  type DebitNoteInput,
  type Bill,
  type BillInput,
  type BillPostingAccounts,
  type BillSummary,
  type IsoDate,
  type PermissionAction,
  type ProjectCostCategory,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { billRetentionReleasedPaise } from './withheld';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
import {
  assertBillNotPeriodLockedInTx,
  findBillPeriodLockInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
import { listAudit, recordAudit } from '../audit/audit';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { resolveDocumentLinesTaxInTx } from '../tax/tax-codes';
import { listAllowedTdsSectionsInTx } from '../tax/tds';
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
import { ensureDefaultExpenseLedgerInTx, ensureStarterLedgerInTx } from '../chart/chart';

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
        taxCodeId: z.string().max(100).nullable().optional(),
        taxRateBp: z.number().nullable().optional(),
        projectId: z.string().max(100).nullable().optional(),
        siteId: z.string().max(100).nullable().optional(),
        costCategory: z.string().max(40).nullable().optional(),
        billableStatus: z.string().max(40).optional(),
        clientId: z.string().max(100).nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
  tdsSection: z.string().max(20).nullable().default(null),
  tdsRateBp: z.number().default(0),
  supplierGstin: z.string().max(30).optional(),
  placeOfSupply: z.string().max(10).optional(),
  inputTaxEligible: z.boolean().optional(),
  inputTaxIneligibleReason: z.string().max(1000).optional(),
  deductions: z
    .object({
      advanceRecoveryPaise: z.number().default(0),
      retentionPaise: z.number().default(0),
      recoveryPaise: z.number().default(0),
      otherDeductionPaise: z.number().default(0),
      otherDeductionNote: z.string().max(1000).default(''),
    })
    .nullable()
    .optional(),
  /** Set once the user has reviewed a possible duplicate and wants to save anyway. */
  allowDuplicate: z.boolean().default(false),
});
const billParams = z.object({ billId: z.uuid() });
const postBody = z.object({
  payableLedgerId: z.string().max(100).default(''),
  taxLedgerId: z.string().max(100).nullable().default(null),
  tdsLedgerId: z.string().max(100).nullable().default(null),
  advanceLedgerId: z.string().max(100).nullable().default(null),
  retentionLedgerId: z.string().max(100).nullable().default(null),
  recoveryLedgerId: z.string().max(100).nullable().default(null),
  otherDeductionLedgerId: z.string().max(100).nullable().default(null),
});
const retentionReleaseBody = z.object({
  releaseDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  notes: z.string().max(2000).default(''),
});
const debitNoteBody = z.object({
  noteDate: z.string().max(30).default(''),
  reason: z.string().max(1000).default(''),
  returnLedgerId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
  taxRate: z.number().default(Number.NaN),
  taxLedgerId: z.string().max(100).nullable().default(null),
});
const attachmentParams = billParams.extend({ attachmentId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Bill not found.' };
const BILLABLE_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

const BILL_FIELDS = {
  supplierInvoiceNumber: 'Invoice number',
  invoiceDate: 'Invoice date',
  dueDate: 'Due date',
  supplierGstin: 'Supplier GSTIN',
  placeOfSupply: 'Place of supply',
  inputTaxEligible: 'Input tax (ITC)',
  inputTaxIneligibleReason: 'Ineligible ITC reason',
  narration: 'Narration',
  total: 'Total',
  tds: 'TDS',
  deductions: 'Deductions',
} as const;

export class BillError extends Error {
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
    message:
      errors.lines ??
      errors.supplierGstin ??
      errors.placeOfSupply ??
      errors.inputTaxIneligibleReason ??
      errors.partyId ??
      'Check the highlighted fields.',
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
  const inputTaxEligible = data.inputTaxEligible ?? true;
  const input: BillInput = {
    ...data,
    supplierInvoiceNumber: data.supplierInvoiceNumber.trim(),
    dueDate: data.dueDate.trim(),
    narration: data.narration.trim(),
    tdsSection: data.tdsSection?.trim()
      ? (normalizeTdsSectionCode(data.tdsSection) as BillInput['tdsSection'])
      : null,
    tdsRateBp: data.tdsRateBp,
    ...(data.supplierGstin !== undefined
      ? { supplierGstin: normalizeGstin(data.supplierGstin) }
      : {}),
    ...(data.placeOfSupply !== undefined ? { placeOfSupply: data.placeOfSupply.trim() } : {}),
    inputTaxEligible,
    inputTaxIneligibleReason: inputTaxEligible ? '' : (data.inputTaxIneligibleReason ?? '').trim(),
    deductions: data.deductions
      ? { ...data.deductions, otherDeductionNote: data.deductions.otherDeductionNote.trim() }
      : { ...NO_DEDUCTIONS },
    lines: data.lines.map((line) => {
      const taxCodeId = line.taxCodeId?.trim() || null;
      return {
        ...line,
        description: line.description.trim(),
        ledgerId: line.ledgerId.trim(),
        taxCodeId,
        taxRateBp: taxCodeId ? (line.taxRateBp ?? null) : null,
        taxRate: taxCodeId && !Number.isFinite(line.taxRate) ? 0 : line.taxRate,
        projectId: line.projectId || null,
        siteId: line.siteId || null,
        costCategory: (line.costCategory?.trim() || null) as ProjectCostCategory | null,
        billableStatus:
          line.billableStatus !== undefined
            ? (line.billableStatus.trim() as BillableStatus)
            : undefined,
        clientId: line.clientId?.trim() || null,
      };
    }),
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
    ...input.lines.flatMap((line) => [line.ledgerId, line.projectId, line.siteId, line.clientId]),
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
  const clientIds = unique(input.lines.map((line) => line.clientId));
  const [foundLedgers, foundProjects, foundSites, foundClients] = await Promise.all([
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
    clientIds.length
      ? tx
          .select({
            id: parties.id,
            code: parties.code,
            name: parties.name,
            type: parties.type,
            active: parties.active,
          })
          .from(parties)
          .where(inArray(parties.id, clientIds))
      : [],
  ]);
  if (
    foundLedgers.length !== ledgerIds.length ||
    foundProjects.length !== projectIds.length ||
    foundSites.length !== siteIds.length ||
    foundClients.length !== clientIds.length
  ) {
    throw invalid({ lines: 'Choose the supplier, ledgers, projects and sites from this company.' });
  }
  const clientById = new Map(foundClients.map((client) => [client.id, client]));
  const clientErrors: Record<string, string> = {};
  input.lines.forEach((line, index) => {
    if (!line.clientId) return;
    const client = clientById.get(line.clientId);
    if (!client) {
      clientErrors[`lines.${index}.clientId`] = 'Choose a client from this company.';
      return;
    }
    if (!client.active) {
      clientErrors[`lines.${index}.clientId`] = inactivePartyMessage(client);
      return;
    }
    if (!isInvoiceableParty(client.type)) {
      clientErrors[`lines.${index}.clientId`] = 'Choose a customer party as the client.';
    }
  });
  if (Object.keys(clientErrors).length > 0) {
    throw invalid(clientErrors);
  }
  const block = await findClosedCostBlockInTx(tx, {
    pairs: input.lines.map((line, index) => ({
      projectId: line.projectId ?? null,
      siteId: line.siteId ?? null,
      projectField: `lines.${index}.projectId`,
      siteField: `lines.${index}.siteId`,
    })),
  });
  if (block) {
    throw new BillError(block.code === 'PROJECT_CLOSED' ? 409 : 400, {
      code: block.code,
      message: block.message,
      fieldErrors: {
        lines: block.message,
        ...(block.field ? { [block.field]: block.message } : {}),
      },
    });
  }
}

async function writeLines(tx: Transaction, companyId: string, billId: string, input: BillInput) {
  await tx.insert(billLines).values(
    input.lines.map((line, index) => {
      const amountPaise = lineAmount(line);
      const billableStatus = normalizeBillableStatus(line.billableStatus);
      return {
        id: uuidv7(),
        companyId,
        billId,
        lineNo: index + 1,
        description: line.description,
        ledgerId: line.ledgerId!,
        quantityMilli: line.quantityMilli,
        ratePaise: line.ratePaise,
        taxCodeId: line.taxCodeId ?? null,
        taxRateBp: line.taxRateBp ?? null,
        taxRate: line.taxRate,
        amountPaise,
        taxPaise: effectiveLineTax(amountPaise, line),
        projectId: line.projectId ?? null,
        siteId: line.siteId ?? null,
        costCategory: line.costCategory ?? null,
        billableStatus,
        clientId: billableStatus === 'non_billable' ? null : (line.clientId ?? null),
      };
    }),
  );
}

const deductionColumns = (deductions: BillDeductions | undefined) => {
  const value = deductions ?? NO_DEDUCTIONS;
  return {
    advanceRecoveryPaise: value.advanceRecoveryPaise,
    retentionPaise: value.retentionPaise,
    recoveryPaise: value.recoveryPaise,
    otherDeductionPaise: value.otherDeductionPaise,
    otherDeductionNote: value.otherDeductionNote,
  };
};

const deductionsOf = (bill: typeof bills.$inferSelect): BillDeductions => ({
  advanceRecoveryPaise: bill.advanceRecoveryPaise,
  retentionPaise: bill.retentionPaise,
  recoveryPaise: bill.recoveryPaise,
  otherDeductionPaise: bill.otherDeductionPaise,
  otherDeductionNote: bill.otherDeductionNote,
});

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

async function resolveBillHeaderAmountsAndGst(
  tx: Transaction,
  companyId: string,
  input: BillInput,
) {
  const [comp, partyRows] = await Promise.all([
    companyProfile(tx, companyId),
    tx
      .select({ gstin: parties.gstin, stateCode: parties.stateCode })
      .from(parties)
      .where(eq(parties.id, input.partyId)),
  ]);
  const party = partyRows[0];
  const supplierGstin =
    input.supplierGstin !== undefined
      ? normalizeGstin(input.supplierGstin)
      : normalizeGstin(party?.gstin);
  const placeOfSupply =
    input.placeOfSupply !== undefined
      ? input.placeOfSupply.trim()
      : resolvePlaceOfSupply(undefined, party?.stateCode, comp.stateCode);
  const interState = isInterState(comp.stateCode, placeOfSupply);
  const inputTaxEligible = input.inputTaxEligible ?? true;
  const inputTaxIneligibleReason = inputTaxEligible
    ? ''
    : (input.inputTaxIneligibleReason ?? '').trim();
  const totals = billTotals(input.lines, input.tdsRateBp, input.deductions, {
    interState,
    inputTaxEligible,
  });
  return {
    subtotalPaise: totals.subtotalPaise,
    taxPaise: totals.taxPaise,
    totalPaise: totals.totalPaise,
    tdsPaise: totals.tdsPaise,
    deductionsPaise: totals.deductionsPaise ?? 0,
    supplierGstin,
    placeOfSupply,
    interState,
    cgstPaise: totals.cgstPaise ?? 0,
    sgstPaise: totals.sgstPaise ?? 0,
    igstPaise: totals.igstPaise ?? 0,
    inputTaxEligible,
    inputTaxIneligibleReason,
  };
}

/**
 * Inserts a draft bill and its lines; returns its id. References must already be checked.
 * `recurring` links a bill generated from a recurring bill template to its occurrence.
 */
export async function insertDraftBill(
  tx: Transaction,
  companyId: string,
  input: BillInput,
  createdBy: string,
  recurring?: { recurringBillId: string; recurringIndex: number },
  billId?: string,
) {
  const id = billId ?? uuidv7();
  const gstAndTotals = await resolveBillHeaderAmountsAndGst(tx, companyId, input);
  await tx.insert(bills).values({
    id,
    companyId,
    partyId: input.partyId,
    supplierInvoiceNumber: input.supplierInvoiceNumber,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate || input.invoiceDate,
    narration: input.narration,
    ...gstAndTotals,
    ...deductionColumns(input.deductions),
    tdsSection: input.tdsSection,
    tdsRateBp: input.tdsRateBp,
    recurringBillId: recurring?.recurringBillId ?? null,
    recurringIndex: recurring?.recurringIndex ?? null,
    createdBy,
  });
  await writeLines(tx, companyId, id, input);
  return id;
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

const billDebitNotePaise =
  sql<number>`coalesce((select sum(dn.total_paise) from debit_notes dn where dn.bill_id = "bills"."id"), 0)`.mapWith(
    Number,
  );

const billNettedPaise =
  sql<number>`coalesce((select sum(pn.amount_paise) from party_nettings pn where pn.bill_id = "bills"."id" and pn.status = 'posted'), 0)`.mapWith(
    Number,
  );

const summaryColumns = {
  bill: bills,
  partyCode: parties.code,
  partyName: parties.name,
  paidPaise: billPaidPaise,
  debitNotePaise: billDebitNotePaise,
  nettedPaise: billNettedPaise,
  retentionReleasedPaise: billRetentionReleasedPaise,
};

const toSummary = ({
  bill,
  partyCode,
  partyName,
  paidPaise,
  debitNotePaise,
  nettedPaise,
  retentionReleasedPaise,
}: {
  bill: typeof bills.$inferSelect;
  partyCode: string;
  partyName: string;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise: number;
  retentionReleasedPaise: number;
}): BillSummary => ({
  id: bill.id,
  partyId: bill.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  supplierInvoiceNumber: bill.supplierInvoiceNumber,
  invoiceDate: bill.invoiceDate,
  dueDate: bill.dueDate,
  status: bill.status,
  supplierGstin: bill.supplierGstin,
  placeOfSupply: bill.placeOfSupply,
  interState: bill.interState,
  ...resolveStoredGstSplit(bill.taxPaise, bill.interState, bill),
  inputTaxEligible: bill.inputTaxEligible,
  inputTaxIneligibleReason: bill.inputTaxIneligibleReason,
  eligibleInputTaxPaise: bill.inputTaxEligible ? bill.taxPaise : 0,
  ineligibleInputTaxPaise: bill.inputTaxEligible ? 0 : bill.taxPaise,
  subtotalPaise: bill.subtotalPaise,
  taxPaise: bill.taxPaise,
  totalPaise: bill.totalPaise,
  tdsPaise: bill.tdsPaise,
  deductionsPaise: bill.deductionsPaise,
  paidPaise,
  debitNotePaise,
  nettedPaise,
  retentionReleasedPaise,
});

const billLineClientAlias = alias(parties, 'bill_line_client');
const billLineBilledInvoiceAlias = alias(invoices, 'bill_line_billed_invoice');
const billLineSiteAlias = alias(dimensionValues, 'bill_line_site');

export async function listBillableBillLineItemsInTx(
  tx: Transaction,
  options?: { billLineIds?: readonly string[]; assignedProjects?: ReadonlySet<string> | null },
): Promise<BillableCostItem[]> {
  const filterByIds =
    options?.billLineIds && options.billLineIds.length > 0
      ? or(
          ne(billLines.billableStatus, 'non_billable'),
          inArray(billLines.id, [...options.billLineIds]),
        )
      : ne(billLines.billableStatus, 'non_billable');

  const rows = await tx
    .select({
      line: billLines,
      bill: bills,
      supplierCode: parties.code,
      supplierName: parties.name,
      ledgerName: ledgers.name,
      clientCode: billLineClientAlias.code,
      clientName: billLineClientAlias.name,
      projectCode: projects.code,
      projectName: projects.name,
      siteCode: billLineSiteAlias.code,
      siteName: billLineSiteAlias.name,
      billedInvoiceNumber: billLineBilledInvoiceAlias.invoiceNumber,
      voucherNumber: vouchers.number,
    })
    .from(billLines)
    .innerJoin(bills, eq(bills.id, billLines.billId))
    .innerJoin(parties, eq(parties.id, bills.partyId))
    .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
    .leftJoin(billLineClientAlias, eq(billLineClientAlias.id, billLines.clientId))
    .leftJoin(projects, eq(projects.id, billLines.projectId))
    .leftJoin(billLineSiteAlias, eq(billLineSiteAlias.id, billLines.siteId))
    .leftJoin(
      billLineBilledInvoiceAlias,
      eq(billLineBilledInvoiceAlias.id, billLines.billedInvoiceId),
    )
    .leftJoin(vouchers, eq(vouchers.id, bills.voucherId))
    .where(filterByIds);

  const lineIds = rows.map((row) => row.line.id);
  const workersByLineId = new Map<string, number>();
  if (lineIds.length > 0) {
    const attRows = await tx
      .select({
        billedBillLineId: labourAttendance.billedBillLineId,
        workers: sql<number>`coalesce(sum(${labourAttendance.workers}), 0)`.mapWith(Number),
      })
      .from(labourAttendance)
      .where(inArray(labourAttendance.billedBillLineId, lineIds))
      .groupBy(labourAttendance.billedBillLineId);
    for (const att of attRows) {
      if (att.billedBillLineId) {
        workersByLineId.set(att.billedBillLineId, att.workers);
      }
    }
  }

  const items: BillableCostItem[] = [];
  for (const row of rows) {
    if (
      options?.assignedProjects &&
      (!row.line.projectId || !options.assignedProjects.has(row.line.projectId))
    ) {
      continue;
    }
    const totalWorkers = workersByLineId.get(row.line.id) ?? 0;
    const item = billLineToBillableCostItem(
      {
        id: row.bill.id,
        supplierInvoiceNumber: row.bill.supplierInvoiceNumber,
        invoiceDate: row.bill.invoiceDate,
        partyName: partyLabel({ code: row.supplierCode, name: row.supplierName }),
        status: row.bill.status,
        voucher: row.bill.voucherId
          ? { id: row.bill.voucherId, number: row.voucherNumber ?? null }
          : null,
      },
      {
        id: row.line.id,
        lineNo: row.line.lineNo,
        description: row.line.description,
        ledgerId: row.line.ledgerId,
        ledgerName: row.ledgerName,
        quantityMilli: row.line.quantityMilli,
        ratePaise: row.line.ratePaise,
        taxRate: row.line.taxRate,
        amountPaise: row.line.amountPaise,
        taxPaise: row.line.taxPaise,
        projectId: row.line.projectId,
        siteId: row.line.siteId,
        costCategory: row.line.costCategory ?? null,
        billableStatus: row.line.billableStatus,
        clientId: row.line.clientId ?? null,
        clientName: row.clientCode
          ? partyLabel({ code: row.clientCode, name: row.clientName! })
          : null,
        billedInvoiceId: row.line.billedInvoiceId ?? null,
        billedInvoiceNumber: row.billedInvoiceNumber ?? null,
      },
      {
        projectName: row.projectName ?? null,
        siteName: row.siteCode ? `${row.siteCode} · ${row.siteName}` : null,
        quantityLabel: totalWorkers > 0 ? `${totalWorkers} NOS` : undefined,
      },
    );
    if (item) items.push(item);
  }
  return items;
}

export async function loadBill(tx: Transaction, billId: string): Promise<Bill | null> {
  const [row] = await tx
    .select(summaryColumns)
    .from(bills)
    .innerJoin(parties, eq(parties.id, bills.partyId))
    .where(eq(bills.id, billId));
  if (!row) return null;
  const lines = await tx
    .select({
      line: billLines,
      ledgerName: ledgers.name,
      projectCode: projects.code,
      projectName: projects.name,
      clientCode: billLineClientAlias.code,
      clientName: billLineClientAlias.name,
      billedInvoiceNumber: billLineBilledInvoiceAlias.invoiceNumber,
      taxCodeCode: taxCodes.code,
      taxCodeName: taxCodes.name,
    })
    .from(billLines)
    .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
    .leftJoin(projects, eq(projects.id, billLines.projectId))
    .leftJoin(billLineClientAlias, eq(billLineClientAlias.id, billLines.clientId))
    .leftJoin(
      billLineBilledInvoiceAlias,
      eq(billLineBilledInvoiceAlias.id, billLines.billedInvoiceId),
    )
    .leftJoin(taxCodes, eq(taxCodes.id, billLines.taxCodeId))
    .where(eq(billLines.billId, billId))
    .orderBy(asc(billLines.lineNo));
  const adjVoucherAlias = alias(vouchers, 'payment_alloc_adj_voucher');
  const payments = await tx
    .select({
      paymentId: supplierPayments.id,
      paymentDate: sql<string>`coalesce(${paymentAllocations.adjustmentDate}, ${supplierPayments.paymentDate})`,
      mode: supplierPayments.mode,
      reference: supplierPayments.reference,
      bankReference: supplierPayments.bankReference,
      chequeDate: supplierPayments.chequeDate,
      voucherNumber: sql<string | null>`coalesce(${adjVoucherAlias.number}, ${vouchers.number})`,
      amountPaise: paymentAllocations.amountPaise,
      isAdvanceAdjustment: paymentAllocations.isAdvanceAdjustment,
    })
    .from(paymentAllocations)
    .innerJoin(supplierPayments, eq(supplierPayments.id, paymentAllocations.paymentId))
    .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
    .leftJoin(adjVoucherAlias, eq(adjVoucherAlias.id, paymentAllocations.voucherId))
    .where(eq(paymentAllocations.billId, billId))
    .orderBy(
      asc(sql`coalesce(${paymentAllocations.adjustmentDate}, ${supplierPayments.paymentDate})`),
      asc(paymentAllocations.allocatedAt),
    );
  const comp = await companyProfile(tx, row.bill.companyId);
  return {
    ...toSummary(row),
    companyGstin: comp.gstin,
    narration: row.bill.narration,
    tdsSection: row.bill.tdsSection as Bill['tdsSection'],
    tdsRateBp: row.bill.tdsRateBp,
    recurringBillId: row.bill.recurringBillId,
    createdAt: row.bill.createdAt.toISOString(),
    updatedAt: row.bill.updatedAt.toISOString(),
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
    deductions: deductionsOf(row.bill),
    retentionReleases: (
      await tx
        .select({ release: payableRetentionReleases, voucherNumber: vouchers.number })
        .from(payableRetentionReleases)
        .innerJoin(vouchers, eq(vouchers.id, payableRetentionReleases.voucherId))
        .where(eq(payableRetentionReleases.billId, billId))
        .orderBy(asc(payableRetentionReleases.releaseDate), asc(payableRetentionReleases.createdAt))
    ).map(({ release, voucherNumber }) => ({
      id: release.id,
      billId: release.billId,
      releaseDate: release.releaseDate,
      amountPaise: release.amountPaise,
      notes: release.notes,
      voucher: { id: release.voucherId, number: voucherNumber },
      createdAt: release.createdAt.toISOString(),
    })),
    debitNotes: (
      await tx
        .select({
          note: debitNotes,
          returnLedgerName: ledgers.name,
          voucherNumber: vouchers.number,
        })
        .from(debitNotes)
        .innerJoin(ledgers, eq(ledgers.id, debitNotes.returnLedgerId))
        .innerJoin(vouchers, eq(vouchers.id, debitNotes.voucherId))
        .where(eq(debitNotes.billId, billId))
        .orderBy(asc(debitNotes.noteDate), asc(debitNotes.createdAt))
    ).map(({ note, returnLedgerName, voucherNumber }) => ({
      id: note.id,
      billId: note.billId,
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
    nettings: await (async () => {
      const nettingRows = await tx
        .select({
          netting: partyNettings,
          invoiceNumber: invoices.invoiceNumber,
          voucherNumber: vouchers.number,
        })
        .from(partyNettings)
        .leftJoin(invoices, eq(invoices.id, partyNettings.invoiceId))
        .leftJoin(vouchers, eq(vouchers.id, partyNettings.voucherId))
        .where(and(eq(partyNettings.billId, billId), eq(partyNettings.status, 'posted')))
        .orderBy(asc(partyNettings.nettingDate), asc(partyNettings.createdAt));
      const receivableVoucherIds = [
        ...new Set(
          nettingRows
            .map((entry) => entry.netting.receivableVoucherId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const receivableVouchers = receivableVoucherIds.length
        ? await tx
            .select({ id: vouchers.id, number: vouchers.number })
            .from(vouchers)
            .where(inArray(vouchers.id, receivableVoucherIds))
        : [];
      const receivableNumberById = new Map(receivableVouchers.map((v) => [v.id, v.number]));
      return nettingRows.map(({ netting, invoiceNumber, voucherNumber }) => {
        const recVoucherId = netting.receivableVoucherId ?? '';
        const receivableLabel = invoiceNumber
          ? `Invoice ${invoiceNumber}`
          : `Voucher ${receivableNumberById.get(recVoucherId) ?? recVoucherId.slice(0, 8)}`;
        return {
          nettingId: netting.id,
          nettingNumber: netting.nettingNumber,
          nettingDate: netting.nettingDate,
          receivableLabel,
          voucherNumber,
          amountPaise: netting.amountPaise,
        };
      });
    })(),
    lines: lines.map(
      ({
        line,
        ledgerName,
        projectName,
        clientCode,
        clientName,
        billedInvoiceNumber,
        taxCodeCode,
        taxCodeName,
      }) => ({
        id: line.id,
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
        projectId: line.projectId,
        projectName: projectName ?? null,
        siteId: line.siteId,
        costCategory: line.costCategory ?? null,
        billableStatus: line.billableStatus,
        clientId: line.clientId ?? null,
        clientName: clientCode ? partyLabel({ code: clientCode, name: clientName! }) : null,
        billedInvoiceId: line.billedInvoiceId ?? null,
        billedInvoiceNumber: billedInvoiceNumber ?? null,
      }),
    ),
    periodBillLock: await findBillPeriodLockInTx(tx, billId),
  };
}

const auditView = (
  bill: Pick<
    Bill,
    | 'supplierInvoiceNumber'
    | 'invoiceDate'
    | 'dueDate'
    | 'supplierGstin'
    | 'placeOfSupply'
    | 'inputTaxEligible'
    | 'inputTaxIneligibleReason'
    | 'narration'
    | 'totalPaise'
    | 'tdsSection'
    | 'tdsRateBp'
    | 'tdsPaise'
    | 'deductions'
  >,
) => ({
  supplierInvoiceNumber: bill.supplierInvoiceNumber,
  invoiceDate: bill.invoiceDate,
  dueDate: bill.dueDate,
  supplierGstin: bill.supplierGstin || null,
  placeOfSupply: bill.placeOfSupply ? (stateName(bill.placeOfSupply) ?? bill.placeOfSupply) : null,
  inputTaxEligible: bill.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC',
  inputTaxIneligibleReason: bill.inputTaxIneligibleReason || null,
  narration: bill.narration,
  total: formatPaise(bill.totalPaise),
  tds: bill.tdsSection
    ? `${bill.tdsSection} at ${formatTdsRate(bill.tdsRateBp)}: ${formatPaise(bill.tdsPaise)}`
    : null,
  deductions:
    totalDeductions(bill.deductions) > 0
      ? DEDUCTION_KINDS.filter((kind) => (bill.deductions?.[kind.key] ?? 0) > 0)
          .map((kind) => `${kind.label} ${formatPaise(bill.deductions![kind.key])}`)
          .join(', ')
      : null,
});

/** Validates ledgers and posts a draft bill into a journal voucher inside `tx`. */
export async function postBillInTx(
  tx: Transaction,
  companyId: string,
  billId: string,
  accounts: BillPostingAccounts,
  actor: AuthUser,
  attempt: { number: string } = { number: '' },
  options?: { system?: boolean; voucherNarration?: string },
): Promise<Bill> {
  const [current] = await tx.select().from(bills).where(eq(bills.id, billId)).for('update');
  if (!current) throw new BillError(404, NOT_FOUND);
  if (current.status !== 'draft') {
    throw new BillError(409, {
      code: 'CONFLICT',
      message:
        current.status === 'posted'
          ? 'This bill is already posted.'
          : 'Only draft bills can be posted.',
    });
  }
  const bill = (await loadBill(tx, current.id))!;
  const closedBlock = await findClosedCostBlockInTx(tx, {
    pairs: bill.lines.map((line) => ({ projectId: line.projectId, siteId: line.siteId })),
  });
  if (closedBlock) {
    throw new BillError(409, { code: closedBlock.code, message: closedBlock.message });
  }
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
    ...DEDUCTION_KINDS.map((kind) =>
      (bill.deductions?.[kind.key] ?? 0) > 0 ? accounts[kind.ledger] : null,
    ),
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
  for (const kind of DEDUCTION_KINDS) {
    if ((bill.deductions?.[kind.key] ?? 0) === 0) continue;
    const ledger = found.find((entry) => entry.id === accounts[kind.ledger]);
    if (!ledger) {
      throw invalid({ [kind.ledger]: 'Choose a ledger from this company.' });
    }
    if (kind.key === 'retentionPaise' && ledger.nature !== 'liability') {
      throw invalid({
        retentionLedgerId: 'Choose a liability ledger for retention payable.',
      });
    }
    if (kind.key === 'advanceRecoveryPaise' && ledger.nature !== 'asset') {
      throw invalid({
        advanceLedgerId: 'Choose the asset ledger holding contractor advances.',
      });
    }
  }

  const voucherId = uuidv7();
  await tx.insert(vouchers).values({
    id: voucherId,
    companyId,
    type: 'journal',
    status: 'draft',
    voucherDate: bill.invoiceDate,
    narration:
      options?.voucherNarration ?? `Bill ${bill.supplierInvoiceNumber} from ${bill.partyName}`,
    createdBy: actor.id,
  });
  await insertLines(tx, companyId, voucherId, billPostingLines(bill, accounts));
  const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
  const number = await postDraft(tx, draft!, actor, attempt, { system: options?.system });
  await tx
    .update(bills)
    .set({
      status: 'posted',
      voucherId,
      retentionLedgerId:
        (bill.deductions?.retentionPaise ?? 0) > 0 ? (accounts.retentionLedgerId ?? null) : null,
      updatedAt: new Date(),
    })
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
}

function validatedBill(body: unknown, allowedTdsSections?: readonly string[]) {
  const parsed = parseBill(body);
  const errors = validateBill(parsed.input, { allowedTdsSections });
  if (Object.keys(errors).length > 0) throw invalid(errors);
  return parsed;
}

/**
 * Fills omitted optional bill fields before reference checks and persistence:
 * - defaults blank `dueDate` to `invoiceDate`,
 * - derives `clientId` from the line's project when billable/pending_review and `clientId` is blank,
 * - resolves missing line `ledgerId` from the line's `costCategory` via starter/company expense ledgers.
 */
async function resolveBillDefaultsInTx(
  tx: Transaction,
  companyId: string,
  input: BillInput,
): Promise<BillInput> {
  const uuid = z.uuid();
  const projectIdsNeedingClient = [
    ...new Set(
      input.lines
        .filter(
          (line) =>
            normalizeBillableStatus(line.billableStatus) !== 'non_billable' &&
            line.projectId &&
            !line.clientId &&
            uuid.safeParse(line.projectId).success,
        )
        .map((line) => line.projectId!),
    ),
  ];
  const projectClientMap = new Map<string, string | null>();
  if (projectIdsNeedingClient.length > 0) {
    const projectRows = await tx
      .select({ id: projects.id, clientId: projects.clientId })
      .from(projects)
      .where(inArray(projects.id, projectIdsNeedingClient));
    for (const row of projectRows) {
      projectClientMap.set(row.id, row.clientId ?? null);
    }
  }

  const resolvedLedgers = new Map<ProjectCostCategory, string>();
  const lines = [];
  for (const line of input.lines) {
    let ledgerId = line.ledgerId?.trim() || '';
    if (!ledgerId) {
      const category = line.costCategory ?? 'other';
      let cached = resolvedLedgers.get(category);
      if (!cached) {
        const resolved = await ensureDefaultExpenseLedgerInTx(tx, companyId, category);
        cached = resolved.id;
        resolvedLedgers.set(category, cached);
      }
      ledgerId = cached;
    }

    const billableStatus = normalizeBillableStatus(line.billableStatus);
    const clientId =
      billableStatus !== 'non_billable' && !line.clientId && line.projectId
        ? (projectClientMap.get(line.projectId) ?? null)
        : (line.clientId ?? null);

    lines.push({
      ...line,
      ledgerId,
      clientId,
    });
  }

  return {
    ...input,
    dueDate: input.dueDate || input.invoiceDate,
    lines,
  };
}

export async function createDraftBillInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  billId?: string,
): Promise<Bill> {
  const allowedTdsSections = await listAllowedTdsSectionsInTx(tx);
  const { input: rawInput, allowDuplicate } = validatedBill(body, allowedTdsSections);
  const input = await resolveBillDefaultsInTx(tx, companyId, rawInput);
  await checkReferences(tx, input);
  const resolved = await resolveDocumentLinesTaxInTx(tx, input.invoiceDate as IsoDate, input.lines);
  if (Object.keys(resolved.errors).length > 0) throw invalid(resolved.errors);
  const resolvedInput: BillInput = { ...input, lines: resolved.lines };
  const note = await checkDuplicates(tx, resolvedInput, allowDuplicate);
  const id = await insertDraftBill(tx, companyId, resolvedInput, actor.id, undefined, billId);
  const created = (await loadBill(tx, id))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, auditView(created), BILL_FIELDS),
    summary: note,
  });
  return created;
}

async function assertBillHasNoSettlementsInTx(
  tx: Transaction,
  billId: string,
  action: 'edit' | 'delete',
): Promise<void> {
  const [alloc, dn, netting, rel] = await Promise.all([
    tx
      .select({ id: paymentAllocations.id })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.billId, billId))
      .limit(1),
    tx.select({ id: debitNotes.id }).from(debitNotes).where(eq(debitNotes.billId, billId)).limit(1),
    tx
      .select({ id: partyNettings.id })
      .from(partyNettings)
      .where(eq(partyNettings.billId, billId))
      .limit(1),
    tx
      .select({ id: payableRetentionReleases.id })
      .from(payableRetentionReleases)
      .where(eq(payableRetentionReleases.billId, billId))
      .limit(1),
  ]);
  if (alloc.length > 0 || dn.length > 0 || netting.length > 0 || rel.length > 0) {
    throw new BillError(409, {
      code: 'CONFLICT',
      message: `This bill has payments, debit notes, nettings, or retention releases recorded against it. Remove them before trying to ${action} this bill.`,
    });
  }
}

async function resolveExistingBillPostingAccountsInTx(
  tx: Transaction,
  companyId: string,
  current: typeof bills.$inferSelect,
  updatedBill: Bill,
): Promise<BillPostingAccounts> {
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

  let payableLedgerId =
    existingLines.find(
      (l) =>
        l.partyId === current.partyId &&
        l.nature === 'liability' &&
        l.creditPaise > 0 &&
        l.ledgerId !== current.retentionLedgerId,
    )?.ledgerId ??
    existingLines.find(
      (l) =>
        l.nature === 'liability' && l.creditPaise > 0 && l.ledgerId !== current.retentionLedgerId,
    )?.ledgerId ??
    null;
  if (!payableLedgerId) {
    payableLedgerId = (await ensureStarterLedgerInTx(tx, companyId, 'Trade Payables')).id;
  }

  let taxLedgerId: string | null = null;
  if (updatedBill.taxPaise > 0) {
    taxLedgerId =
      existingLines.find(
        (l) =>
          l.debitPaise > 0 &&
          (l.name.toLowerCase().includes('gst') || l.name.toLowerCase().includes('tax')),
      )?.ledgerId ?? null;
    if (!taxLedgerId) {
      const [gst] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(
          sql`lower(${ledgers.name}) like '%input%gst%' or lower(${ledgers.name}) like '%gst%'`,
        )
        .limit(1);
      taxLedgerId = gst?.id ?? null;
    }
  }

  let tdsLedgerId: string | null = null;
  if (updatedBill.tdsPaise > 0) {
    tdsLedgerId =
      existingLines.find(
        (l) =>
          l.nature === 'liability' && l.creditPaise > 0 && l.name.toLowerCase().includes('tds'),
      )?.ledgerId ?? null;
    if (!tdsLedgerId) {
      const [tds] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(and(eq(ledgers.nature, 'liability'), sql`lower(${ledgers.name}) like '%tds%'`))
        .limit(1);
      tdsLedgerId = tds?.id ?? null;
    }
  }

  let retentionLedgerId: string | null = null;
  if ((updatedBill.deductions?.retentionPaise ?? 0) > 0) {
    retentionLedgerId = current.retentionLedgerId ?? null;
    if (!retentionLedgerId) {
      const [ret] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(and(eq(ledgers.nature, 'liability'), sql`lower(${ledgers.name}) like '%retention%'`))
        .limit(1);
      retentionLedgerId = ret?.id ?? null;
    }
  }

  let advanceLedgerId: string | null = null;
  if ((updatedBill.deductions?.advanceRecoveryPaise ?? 0) > 0) {
    advanceLedgerId =
      existingLines.find(
        (l) =>
          l.nature === 'asset' && l.creditPaise > 0 && l.name.toLowerCase().includes('advance'),
      )?.ledgerId ?? null;
    if (!advanceLedgerId) {
      const [adv] = await tx
        .select({ id: ledgers.id })
        .from(ledgers)
        .where(and(eq(ledgers.nature, 'asset'), sql`lower(${ledgers.name}) like '%advance%'`))
        .limit(1);
      advanceLedgerId = adv?.id ?? null;
    }
  }

  return {
    payableLedgerId,
    taxLedgerId,
    tdsLedgerId,
    retentionLedgerId,
    advanceLedgerId,
  };
}

export async function deleteBillInTx(
  tx: Transaction,
  companyId: string,
  billId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string }> {
  const [current] = await tx.select().from(bills).where(eq(bills.id, billId)).for('update');
  if (!current) throw new BillError(404, NOT_FOUND);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw new BillError(409, {
      code: 'CONFLICT',
      message: 'This bill cannot be deleted.',
    });
  }
  await assertBillNotPeriodLockedInTx(tx, actor, current.id, 'delete this bill');
  const billedLines = await tx
    .select({ id: billLines.id })
    .from(billLines)
    .where(and(eq(billLines.billId, current.id), isNotNull(billLines.billedInvoiceId)));
  if (billedLines.length > 0) {
    throw new BillError(409, {
      code: 'CONFLICT',
      message: 'This bill has lines linked to a client invoice and cannot be deleted.',
    });
  }
  if (current.status === 'posted') {
    await assertBillHasNoSettlementsInTx(tx, current.id, 'delete');
    if (current.voucherId) {
      await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
    }
  }
  await tx
    .update(labourAttendance)
    .set({ billedBillId: null, billedBillLineId: null, billedOtBillLineId: null })
    .where(eq(labourAttendance.billedBillId, current.id));
  await tx
    .update(equipmentHires)
    .set({ billId: null })
    .where(eq(equipmentHires.billId, current.id));
  await tx
    .update(materialMovements)
    .set({ billId: null })
    .where(eq(materialMovements.billId, current.id));
  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted ${current.status} bill ${current.supplierInvoiceNumber} (${formatPaise(current.totalPaise)})`,
  });
  await tx.delete(bills).where(eq(bills.id, current.id));
  if (current.voucherId) {
    await deleteLinkedVoucherInTx(tx, current.voucherId);
  }
  return { deleted: true, id: current.id };
}

export const deleteDraftBillInTx = deleteBillInTx;

export async function updateBillInTx(
  tx: Transaction,
  companyId: string,
  billId: string,
  actor: AuthUser,
  body: unknown,
): Promise<Bill> {
  const [current] = await tx.select().from(bills).where(eq(bills.id, billId)).for('update');
  if (!current) throw new BillError(404, NOT_FOUND);
  const allowedTdsSections = await listAllowedTdsSectionsInTx(tx, current.tdsSection);
  const { input: rawInput, allowDuplicate } = validatedBill(body, allowedTdsSections);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw new BillError(409, {
      code: 'CONFLICT',
      message: 'This bill cannot be edited.',
    });
  }
  await assertBillNotPeriodLockedInTx(tx, actor, current.id, 'edit this bill');
  const billedLines = await tx
    .select({ id: billLines.id })
    .from(billLines)
    .where(and(eq(billLines.billId, current.id), isNotNull(billLines.billedInvoiceId)));
  if (billedLines.length > 0) {
    throw new BillError(409, {
      code: 'CONFLICT',
      message: 'This bill has lines already billed on a client invoice and cannot be edited.',
    });
  }
  if (current.status === 'posted') {
    await assertBillHasNoSettlementsInTx(tx, current.id, 'edit');
    if (current.voucherId) {
      await assertLinkedVoucherEditableInTx(tx, current.voucherId, rawInput.invoiceDate);
    }
  }
  const input = await resolveBillDefaultsInTx(tx, companyId, rawInput);
  await checkReferences(tx, input);
  const existingTaxCodeRows = await tx
    .select({ taxCodeId: billLines.taxCodeId })
    .from(billLines)
    .where(eq(billLines.billId, current.id));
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
  const resolvedInput: BillInput = { ...input, lines: resolved.lines };
  const note = await checkDuplicates(tx, resolvedInput, allowDuplicate, current.id);
  const before = auditView((await loadBill(tx, current.id))!);
  const gstAndTotals = await resolveBillHeaderAmountsAndGst(tx, companyId, resolvedInput);
  await tx
    .update(bills)
    .set({
      partyId: resolvedInput.partyId,
      supplierInvoiceNumber: resolvedInput.supplierInvoiceNumber,
      invoiceDate: resolvedInput.invoiceDate,
      dueDate: resolvedInput.dueDate || resolvedInput.invoiceDate,
      narration: resolvedInput.narration,
      ...gstAndTotals,
      ...deductionColumns(resolvedInput.deductions),
      tdsSection: resolvedInput.tdsSection,
      tdsRateBp: resolvedInput.tdsRateBp,
      status: current.status,
      updatedAt: new Date(),
    })
    .where(eq(bills.id, current.id));
  await tx.delete(billLines).where(eq(billLines.billId, current.id));
  await writeLines(tx, companyId, current.id, resolvedInput);
  let updated = (await loadBill(tx, current.id))!;

  if (current.status === 'posted' && current.voucherId) {
    const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, current.voucherId));
    if (voucher) {
      await validatePeriodAndYearForPosting(
        tx,
        { ...voucher, voucherDate: resolvedInput.invoiceDate },
        { system: true },
      );
      const postingAccounts = await resolveExistingBillPostingAccountsInTx(
        tx,
        companyId,
        current,
        updated,
      );
      const lines = billPostingLines(updated, postingAccounts);
      await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
      await tx
        .update(vouchers)
        .set({
          voucherDate: resolvedInput.invoiceDate,
          narration: `Bill ${updated.supplierInvoiceNumber} from ${updated.partyName}`,
          updatedAt: new Date(),
        })
        .where(eq(vouchers.id, voucher.id));
      await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
      await insertLines(tx, companyId, voucher.id, lines);
      await validateLinesAndDimensionsForPosting(tx, {
        ...voucher,
        voucherDate: resolvedInput.invoiceDate,
      });
      if ((updated.deductions?.retentionPaise ?? 0) > 0 && postingAccounts.retentionLedgerId) {
        await tx
          .update(bills)
          .set({ retentionLedgerId: postingAccounts.retentionLedgerId })
          .where(eq(bills.id, current.id));
      } else if ((updated.deductions?.retentionPaise ?? 0) === 0 && current.retentionLedgerId) {
        await tx.update(bills).set({ retentionLedgerId: null }).where(eq(bills.id, current.id));
      }
      updated = (await loadBill(tx, current.id))!;
    }
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: current.id,
    action: 'edit',
    actor,
    changes: diffRecords(before, auditView(updated), BILL_FIELDS),
    summary:
      note ??
      (current.status === 'posted'
        ? `Edited posted bill ${updated.supplierInvoiceNumber}`
        : undefined),
  });
  return updated;
}

export const updateDraftBillInTx = updateBillInTx;

export async function deleteDebitNoteInTx(
  tx: Transaction,
  companyId: string,
  debitNoteId: string,
  actor: AuthUser,
  expectedBillId?: string,
): Promise<{ deleted: true; id: string; billId: string } | null> {
  const [note] = await tx
    .select()
    .from(debitNotes)
    .where(
      expectedBillId
        ? and(eq(debitNotes.id, debitNoteId), eq(debitNotes.billId, expectedBillId))
        : eq(debitNotes.id, debitNoteId),
    )
    .for('update');
  if (!note) return null;
  await assertBillNotPeriodLockedInTx(tx, actor, note.billId, 'delete a debit note on this bill');
  await assertLinkedVoucherDeletableInTx(tx, note.voucherId);
  await tx.delete(debitNotes).where(eq(debitNotes.id, note.id));
  await deleteLinkedVoucherInTx(tx, note.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'debit_note',
    entityId: note.id,
    action: 'delete',
    actor,
    summary: `Deleted debit note (${formatPaise(note.totalPaise)}): ${note.reason}`,
  });
  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: note.billId,
    action: 'adjust',
    actor,
    summary: `Removed debit note (${formatPaise(note.totalPaise)}): ${note.reason}`,
  });
  return { deleted: true, id: note.id, billId: note.billId };
}

export async function deletePayableRetentionReleaseInTx(
  tx: Transaction,
  companyId: string,
  releaseId: string,
  actor: AuthUser,
  expectedBillId?: string,
): Promise<{ deleted: true; id: string; billId: string } | null> {
  const [rel] = await tx
    .select()
    .from(payableRetentionReleases)
    .where(
      expectedBillId
        ? and(
            eq(payableRetentionReleases.id, releaseId),
            eq(payableRetentionReleases.billId, expectedBillId),
          )
        : eq(payableRetentionReleases.id, releaseId),
    )
    .for('update');
  if (!rel) return null;
  await assertBillNotPeriodLockedInTx(
    tx,
    actor,
    rel.billId,
    'delete a retention release on this bill',
  );
  await assertLinkedVoucherDeletableInTx(tx, rel.voucherId);
  await tx.delete(payableRetentionReleases).where(eq(payableRetentionReleases.id, rel.id));
  await deleteLinkedVoucherInTx(tx, rel.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: rel.billId,
    action: 'adjust',
    actor,
    summary: `Deleted retention release dated ${rel.releaseDate} (${formatPaise(rel.amountPaise)})`,
  });
  return { deleted: true, id: rel.id, billId: rel.billId };
}

export function registerBillRoutes(app: FastifyInstance, options: BillRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof BillError) return reply.code(error.status).send(error.body);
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

  const billListQuery = z.object({
    limit: z.coerce.number().int().min(1).max(2000).optional(),
  });

  app.get('/c/:companyId/bills', allowed('view'), async (request) => {
    const parsedQuery = billListQuery.safeParse(request.query);
    const limit = parsedQuery.success && parsedQuery.data.limit ? parsedQuery.data.limit : 1000;
    return withCompany(db, request.company!.id, async (tx) => {
      let scopeWhere;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (assigned.size === 0) return [];
        const assignedSql = sql.join(
          [...assigned].map((id) => sql`${id}::uuid`),
          sql`, `,
        );
        scopeWhere = sql`exists (
          select 1 from bill_lines bl
          where bl.bill_id = ${bills.id} and bl.project_id in (${assignedSql})
        ) and not exists (
          select 1 from bill_lines bl
          where bl.bill_id = ${bills.id}
            and bl.project_id is not null
            and bl.project_id not in (${assignedSql})
        )`;
      }
      const summaries = (
        await tx
          .select(summaryColumns)
          .from(bills)
          .innerJoin(parties, eq(parties.id, bills.partyId))
          .where(scopeWhere)
          .orderBy(desc(bills.invoiceDate), desc(bills.createdAt))
          .limit(limit)
      ).map(toSummary);

      if (summaries.length === 0) return summaries;
      const billIds = summaries.map((summary) => summary.id);
      const [labourRows, equipRows, matRows] = await Promise.all([
        tx
          .select({
            billId: labourAttendance.billedBillId,
            projectId: labourAttendance.projectId,
          })
          .from(labourAttendance)
          .where(inArray(labourAttendance.billedBillId, billIds)),
        tx
          .select({
            billId: equipmentHires.billId,
            projectId: equipmentHires.projectId,
          })
          .from(equipmentHires)
          .where(inArray(equipmentHires.billId, billIds)),
        tx
          .select({
            billId: materialMovements.billId,
            projectId: materialMovements.projectId,
          })
          .from(materialMovements)
          .where(inArray(materialMovements.billId, billIds)),
      ]);

      const sourceByBillId = new Map<
        string,
        { sourceKind: 'labour' | 'material' | 'equipment'; sourceProjectId: string }
      >();
      // Priority: labour -> equipment -> material
      for (const row of matRows) {
        if (row.billId && !sourceByBillId.has(row.billId)) {
          sourceByBillId.set(row.billId, {
            sourceKind: 'material',
            sourceProjectId: row.projectId,
          });
        }
      }
      for (const row of equipRows) {
        if (row.billId) {
          sourceByBillId.set(row.billId, {
            sourceKind: 'equipment',
            sourceProjectId: row.projectId,
          });
        }
      }
      for (const row of labourRows) {
        if (row.billId) {
          sourceByBillId.set(row.billId, {
            sourceKind: 'labour',
            sourceProjectId: row.projectId,
          });
        }
      }

      return summaries.map((summary) => {
        const source = sourceByBillId.get(summary.id);
        return source
          ? {
              ...summary,
              sourceKind: source.sourceKind,
              sourceProjectId: source.sourceProjectId,
            }
          : summary;
      });
    });
  });

  app.get('/c/:companyId/bills/defaults', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const comp = await companyProfile(tx, request.company!.id);
      return {
        companyStateCode: comp.stateCode,
        companyGstin: comp.gstin,
      };
    }),
  );

  app.post('/c/:companyId/bills', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const bill = await withCompany(db, companyId, (tx) =>
        createDraftBillInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(bill);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/bills/:billId', allowed('view'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const bill = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadBill(tx, params.data.billId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isBillInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return bill ?? reply.code(404).send(NOT_FOUND);
  });

  app.put('/c/:companyId/bills/:billId', allowed('edit'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateDraftBillInTx(tx, companyId, params.data.billId, request.auth!.user, request.body),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/c/:companyId/bills/:billId', allowed('edit'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        deleteDraftBillInTx(tx, companyId, params.data.billId, request.auth!.user),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/bills/:billId/history', allowed('view'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, async (tx) => {
      if (isProjectScoped(request.company!.role)) {
        const loaded = await loadBill(tx, params.data.billId);
        if (!loaded) return [];
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isBillInProjectScope(loaded, assigned)) return [];
      }
      return listAudit(tx, 'bill', params.data.billId);
    });
  });

  /** Posts a draft bill as a journal voucher: expenses and GST debited, the payable credited. */
  app.post('/c/:companyId/bills/:billId/post', allowed('post'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = postBody.safeParse(request.body);
    const accounts = parsed.success
      ? {
          payableLedgerId: parsed.data.payableLedgerId,
          taxLedgerId: parsed.data.taxLedgerId || null,
          tdsLedgerId: parsed.data.tdsLedgerId || null,
          advanceLedgerId: parsed.data.advanceLedgerId || null,
          retentionLedgerId: parsed.data.retentionLedgerId || null,
          recoveryLedgerId: parsed.data.recoveryLedgerId || null,
          otherDeductionLedgerId: parsed.data.otherDeductionLedgerId || null,
        }
      : { payableLedgerId: '', taxLedgerId: null, tdsLedgerId: null };
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };
    try {
      return await withCompany(db, companyId, (tx) =>
        postBillInTx(tx, companyId, params.data.billId, accounts, actor, attempt),
      );
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  /** Raises a debit note against a posted bill and posts it as a journal voucher. */
  app.post('/c/:companyId/bills/:billId/debit-notes', allowed('post'), async (request, reply) => {
    const params = billParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = debitNoteBody.safeParse(request.body);
    const input: DebitNoteInput = parsed.success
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
      const bill = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bills)
          .where(eq(bills.id, params.data.billId))
          .for('update');
        if (!current) throw new BillError(404, NOT_FOUND);
        if (current.status !== 'posted') {
          throw new BillError(409, {
            code: 'CONFLICT',
            message: 'Debit notes can only be raised against posted bills.',
          });
        }
        await assertBillNotPeriodLockedInTx(
          tx,
          actor,
          current.id,
          'raise a debit note on this bill',
        );
        const before = (await loadBill(tx, current.id))!;
        const outstandingPaise = billOutstanding(before);
        const errors = validateDebitNote(input, {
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
        if (!errors.returnLedgerId && (!returnLedger || returnLedger.nature === 'liability')) {
          errors.returnLedgerId = 'Choose an expense, income or asset ledger to credit.';
        }
        if (input.taxLedgerId && !found.some((ledger) => ledger.id === input.taxLedgerId)) {
          errors.taxLedgerId = 'Choose the input GST ledger from this company.';
        }
        if (Object.keys(errors).length > 0) {
          throw new BillError(400, {
            code: 'VALIDATION_FAILED',
            message: errors.amountPaise ?? 'Check the highlighted fields.',
            fieldErrors: errors,
          });
        }

        const [payable] = await tx
          .select({ ledgerId: voucherLines.ledgerId })
          .from(voucherLines)
          .where(
            and(
              eq(voucherLines.voucherId, current.voucherId!),
              gt(voucherLines.creditPaise, 0),
              eq(voucherLines.partyId, current.partyId),
            ),
          );
        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: input.noteDate,
          narration: `Debit note against bill ${before.supplierInvoiceNumber}: ${input.reason}`,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          debitNotePostingLines(input, {
            partyId: current.partyId,
            payableLedgerId: payable!.ledgerId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });
        const totals = debitNoteTotals(input.amountPaise, input.taxRate);
        const id = uuidv7();
        await tx.insert(debitNotes).values({
          id,
          companyId,
          billId: current.id,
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
          entityType: 'debit_note',
          entityId: id,
          action: 'create',
          actor,
          summary: `Debit note ${number} for ${formatPaise(totals.totalPaise)} against bill ${before.supplierInvoiceNumber}`,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: current.id,
          action: 'adjust',
          actor,
          summary: `Debit note ${number} for ${formatPaise(totals.totalPaise)}: ${input.reason}; ${
            remaining > 0 ? `${formatPaise(remaining)} still payable` : 'nothing left to pay'
          }`,
        });
        return (await loadBill(tx, current.id))!;
      });
      return reply.code(201).send(bill);
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  /** Retention held on posted bills, per contractor and project, with what has been released. */
  app.get('/c/:companyId/payable-retention', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx): Promise<PayableRetentionRow[]> => {
      const rows = await tx
        .select({
          billId: bills.id,
          partyId: bills.partyId,
          partyCode: parties.code,
          partyName: parties.name,
          supplierInvoiceNumber: bills.supplierInvoiceNumber,
          invoiceDate: bills.invoiceDate,
          heldPaise: bills.retentionPaise,
          releasedPaise: billRetentionReleasedPaise,
        })
        .from(bills)
        .innerJoin(parties, eq(parties.id, bills.partyId))
        .where(and(eq(bills.status, 'posted'), gt(bills.retentionPaise, 0)))
        .orderBy(asc(parties.name), asc(bills.invoiceDate));
      if (rows.length === 0) return [];
      const projectRows = await tx
        .selectDistinct({ billId: billLines.billId, name: projects.name })
        .from(billLines)
        .innerJoin(projects, eq(projects.id, billLines.projectId))
        .where(
          inArray(
            billLines.billId,
            rows.map((row) => row.billId),
          ),
        );
      return rows.map((row) => ({
        billId: row.billId,
        partyId: row.partyId,
        partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
        supplierInvoiceNumber: row.supplierInvoiceNumber,
        invoiceDate: row.invoiceDate,
        projectNames: projectRows
          .filter((entry) => entry.billId === row.billId)
          .map((entry) => entry.name)
          .sort(),
        heldPaise: row.heldPaise,
        releasedPaise: row.releasedPaise,
        balancePaise: row.heldPaise - row.releasedPaise,
      }));
    }),
  );

  /** Releases retention held on a posted bill back to the contractor's payable. */
  app.post(
    '/c/:companyId/bills/:billId/retention-releases',
    allowed('post'),
    async (request, reply) => {
      const params = billParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const parsed = retentionReleaseBody.safeParse(request.body);
      const input = parsed.success
        ? { ...parsed.data, notes: parsed.data.notes.trim() }
        : { releaseDate: '', amountPaise: Number.NaN, notes: '' };
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const bill = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(bills)
            .where(eq(bills.id, params.data.billId))
            .for('update');
          if (!current) throw new BillError(404, NOT_FOUND);
          if (current.status !== 'posted' || current.retentionPaise === 0) {
            throw new BillError(409, {
              code: 'CONFLICT',
              message: 'Retention can only be released on posted bills that hold retention.',
            });
          }
          await assertBillNotPeriodLockedInTx(
            tx,
            actor,
            current.id,
            'release retention on this bill',
          );
          const before = (await loadBill(tx, current.id))!;
          const balancePaise = retentionBalance(before);
          const errors = validatePayableRetentionRelease(input, {
            invoiceDate: current.invoiceDate,
            balancePaise,
          });
          if (Object.keys(errors).length > 0) {
            throw new BillError(400, {
              code: 'VALIDATION_FAILED',
              message: errors.amountPaise ?? 'Check the highlighted fields.',
              fieldErrors: errors,
            });
          }
          const [payable] = await tx
            .select({ ledgerId: voucherLines.ledgerId })
            .from(voucherLines)
            .where(
              and(
                eq(voucherLines.voucherId, current.voucherId!),
                gt(voucherLines.creditPaise, 0),
                eq(voucherLines.partyId, current.partyId),
              ),
            );
          if (!payable || !current.retentionLedgerId) {
            throw new BillError(409, {
              code: 'CONFLICT',
              message: 'The ledgers this bill was posted to could not be found.',
            });
          }
          const voucherId = uuidv7();
          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'journal',
            status: 'draft',
            voucherDate: input.releaseDate,
            narration: `Retention released on bill ${before.supplierInvoiceNumber} from ${before.partyName}${
              input.notes ? `: ${input.notes}` : ''
            }`,
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            retentionReleaseLines(current.partyId, input.amountPaise, {
              retentionLedgerId: current.retentionLedgerId,
              payableLedgerId: payable.ledgerId,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const number = await postDraft(tx, draft!, actor, { number: '' });
          const id = uuidv7();
          await tx.insert(payableRetentionReleases).values({
            id,
            companyId,
            billId: current.id,
            releaseDate: input.releaseDate,
            amountPaise: input.amountPaise,
            notes: input.notes,
            voucherId,
            createdBy: actor.id,
          });
          const remaining = balancePaise - input.amountPaise;
          await recordAudit(tx, {
            companyId,
            entityType: 'bill',
            entityId: current.id,
            action: 'adjust',
            actor,
            summary: `Retention of ${formatPaise(input.amountPaise)} released as voucher ${number}; ${
              remaining > 0 ? `${formatPaise(remaining)} still held` : 'no retention left'
            }`,
          });
          return (await loadBill(tx, current.id))!;
        });
        return reply.code(201).send(bill);
      } catch (error) {
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/bills/:billId/debit-notes/:debitNoteId',
    allowed('edit'),
    async (request, reply) => {
      const { billId, debitNoteId } = request.params as { billId: string; debitNoteId: string };
      if (!z.uuid().safeParse(billId).success || !z.uuid().safeParse(debitNoteId).success) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Debit note not found.' } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const result = await withCompany(db, companyId, (tx) =>
          deleteDebitNoteInTx(tx, companyId, debitNoteId, actor, billId),
        );
        return (
          result ??
          reply
            .code(404)
            .send({ code: 'NOT_FOUND', message: 'Debit note not found.' } satisfies ApiErrorBody)
        );
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/bills/:billId/retention-releases/:releaseId',
    allowed('edit'),
    async (request, reply) => {
      const { billId, releaseId } = request.params as { billId: string; releaseId: string };
      if (!z.uuid().safeParse(billId).success || !z.uuid().safeParse(releaseId).success) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Retention release not found.',
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const result = await withCompany(db, companyId, (tx) =>
          deletePayableRetentionReleaseInTx(tx, companyId, releaseId, actor, billId),
        );
        return (
          result ??
          reply.code(404).send({
            code: 'NOT_FOUND',
            message: 'Retention release not found.',
          } satisfies ApiErrorBody)
        );
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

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
