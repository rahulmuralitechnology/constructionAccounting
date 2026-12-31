import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  companies,
  creditNotes,
  customerReceipts,
  equipmentHires,
  expenseClaims,
  invoicePeriodItems,
  invoicePeriodPayments,
  invoices,
  labourAttendance,
  ledgers,
  materialMovements,
  officeExpenses,
  parties,
  partyNettings,
  pettyCashEntries,
  pettyCashFunds,
  projectWorkEntries,
  receiptAllocations,
  supplierPayments,
  uuidv7,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  computeEffectiveProfitRateBp,
  computePeriodReceiptAvailabilityPaise,
  computePriorPeriodOpeningBalancePaise,
  diffRecords,
  formatPaise,
  formatQuantityCompact,
  isInterState,
  PROJECT_PERIOD_SOURCE_LABELS,
  PROJECT_PERIOD_SOURCE_TYPES,
  projectPeriodCandidateKey,
  todayInIndia,
  validateProjectPeriodBilling,
  type CompanyRole,
  type CompanySummary,
  type Invoice,
  type InvoicePeriodAttendanceLog,
  type IsoDate,
  type ProjectDetail,
  type ProjectPeriodBillingInput,
  type ProjectPeriodCandidateItem,
  type ProjectPeriodClientPaymentCandidate,
  type ProjectPeriodInvoiceSummary,
  type PeriodEditLockStatus,
  type ProjectPeriodPreviewResponse,
  type ProjectPeriodProfitMode,
  type ProjectPeriodSourceType,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { listBillableCostsInTx } from '../billable-costs/routes';
import { ensureDefaultIncomeLedgerInTx } from '../chart/chart';
import {
  checkInvoiceReferences,
  INVOICE_AUDIT_FIELDS,
  insertDraftInvoice,
  invoiceAuditView,
  InvoiceError,
  loadInvoice,
} from '../invoices/routes';
import { loadWorkEntriesByProjectInTx } from './agreed-rates';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class PeriodBillingError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function invalid(fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') {
  const firstMessage =
    fieldErrors.periodTo ??
    fieldErrors.periodFrom ??
    fieldErrors.clientId ??
    fieldErrors.items ??
    fieldErrors.payments ??
    fieldErrors.totalProfitRateBp ??
    fieldErrors.totalProfitAmountPaise ??
    fieldErrors.incomeLedgerId ??
    Object.values(fieldErrors)[0] ??
    fallback;
  return new PeriodBillingError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors,
  });
}

const previewQuerySchema = z.object({
  periodFrom: z.string().regex(ISO_DATE_RE).optional(),
  periodTo: z.string().regex(ISO_DATE_RE).optional(),
  includePrior: z.enum(['true', 'false']).optional(),
});

const createPeriodInvoiceBody = z.object({
  periodFrom: z.string().max(30).default(''),
  periodTo: z.string().max(30).default(''),
  includePrior: z.boolean().optional(),
  profitMode: z.enum(['per_entry', 'total']).default('total'),
  totalProfitType: z.enum(['percent', 'fixed']).optional(),
  totalProfitRateBp: z.number().int().min(0).max(100_000).optional(),
  totalProfitAmountPaise: z.number().int().min(0).max(10_000_000_000_000).optional(),
  items: z
    .array(
      z.object({
        sourceType: z.enum(PROJECT_PERIOD_SOURCE_TYPES),
        sourceId: z.string().max(100),
        action: z.enum(['bill', 'defer']),
        profitRateBp: z.number().int().min(0).max(100_000).optional(),
        deferralNote: z.string().max(300).optional(),
      }),
    )
    .max(500)
    .default([]),
  payments: z
    .array(
      z.object({
        receiptId: z.string().max(100),
        appliedPaise: z.number().int().positive(),
      }),
    )
    .max(100)
    .default([]),
  incomeLedgerId: z.string().max(100).default(''),
  markupLedgerId: z.string().max(100).nullable().optional(),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  placeOfSupply: z.string().max(10).default(''),
  taxRate: z.number().default(0),
  narration: z.string().max(2000).default(''),
  siteId: z.string().max(100).nullable().optional(),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().optional(),
});

function defaultMonthRange(): { periodFrom: IsoDate; periodTo: IsoDate } {
  const today = todayInIndia();
  const [y, m] = today.split('-');
  return {
    periodFrom: `${y}-${m}-01` as IsoDate,
    periodTo: today,
  };
}

async function collectPeriodCandidatesInTx(
  tx: Transaction,
  role: CompanyRole | null,
  userId: string,
  project: ProjectDetail,
  periodFrom: IsoDate,
  periodTo: IsoDate,
  includePrior: boolean,
): Promise<{
  items: ProjectPeriodCandidateItem[];
}> {
  const [workEntriesMap, billableCosts] = await Promise.all([
    loadWorkEntriesByProjectInTx(tx, [project.id]),
    listBillableCostsInTx(tx, role, userId, {
      view: 'billable',
      projectId: project.id,
    }),
  ]);

  const candidates: ProjectPeriodCandidateItem[] = [];

  const workEntries = workEntriesMap.get(project.id) ?? [];
  for (const entry of workEntries) {
    if (!entry.isBillable || entry.billedInvoiceId) continue;
    if (entry.amountPaise <= 0) continue;
    if (entry.workDate > periodTo) continue;
    if (!includePrior && entry.workDate < periodFrom) continue;

    candidates.push({
      id: projectPeriodCandidateKey('work_entry', entry.id),
      sourceType: 'work_entry',
      sourceId: entry.id,
      entryDate: entry.workDate,
      carriedForward: entry.workDate < periodFrom,
      documentNumber: entry.itemName,
      categoryLabel: PROJECT_PERIOD_SOURCE_LABELS.work_entry,
      description: entry.description ? `${entry.itemName} — ${entry.description}` : entry.itemName,
      payeeOrSite: entry.siteName ?? 'Project-wide',
      quantityLabel: `${formatQuantityCompact(entry.quantityMilli)} ${entry.unit.toUpperCase()}`,
      baseAmountPaise: entry.amountPaise,
      siteId: entry.siteId,
      siteName: entry.siteName,
      statusLabel: 'Ready',
    });
  }

  for (const cost of billableCosts.items) {
    if (cost.billedInvoiceId || cost.amountPaise <= 0) continue;
    if (cost.costDate > periodTo) continue;
    if (!includePrior && cost.costDate < periodFrom) continue;
    if (!cost.readyToBill) {
      continue;
    }

    candidates.push({
      id: projectPeriodCandidateKey(cost.sourceType, cost.sourceId),
      sourceType: cost.sourceType,
      sourceId: cost.sourceId,
      entryDate: cost.costDate,
      carriedForward: cost.costDate < periodFrom,
      documentNumber: cost.documentNumber,
      categoryLabel: PROJECT_PERIOD_SOURCE_LABELS[cost.sourceType],
      description: cost.description,
      payeeOrSite: cost.siteName ?? cost.payeeLabel,
      quantityLabel: cost.quantityLabel ?? '',
      baseAmountPaise: cost.amountPaise,
      siteId: cost.siteId,
      siteName: cost.siteName,
      statusLabel: cost.statusLabel,
    });
  }

  candidates.sort(
    (a, b) =>
      a.entryDate.localeCompare(b.entryDate) ||
      a.documentNumber.localeCompare(b.documentNumber) ||
      a.id.localeCompare(b.id),
  );
  return { items: candidates };
}

async function loadAvailableClientPaymentsInTx(
  tx: Transaction,
  project: ProjectDetail,
  periodFrom: IsoDate,
  periodTo: IsoDate,
): Promise<ProjectPeriodClientPaymentCandidate[]> {
  if (!project.clientId) return [];

  const receipts = await tx
    .select({
      receipt: customerReceipts,
      voucherNumber: vouchers.number,
    })
    .from(customerReceipts)
    .innerJoin(vouchers, eq(vouchers.id, customerReceipts.voucherId))
    .where(
      and(
        eq(customerReceipts.partyId, project.clientId),
        or(isNull(customerReceipts.projectId), eq(customerReceipts.projectId, project.id)),
      ),
    )
    .orderBy(desc(customerReceipts.receiptDate), desc(customerReceipts.createdAt));

  if (receipts.length === 0) return [];
  const receiptIds = receipts.map((r) => r.receipt.id);

  const [nonPeriodAllocRows, periodAllocRows, reservedRows] = await Promise.all([
    tx
      .select({
        receiptId: receiptAllocations.receiptId,
        allocatedPaise: sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(receiptAllocations)
      .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
      .where(
        and(
          inArray(receiptAllocations.receiptId, receiptIds),
          ne(invoices.billingMode, 'project_period'),
        ),
      )
      .groupBy(receiptAllocations.receiptId),
    tx
      .select({
        receiptId: receiptAllocations.receiptId,
        allocatedPaise: sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(receiptAllocations)
      .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
      .where(
        and(
          inArray(receiptAllocations.receiptId, receiptIds),
          eq(invoices.billingMode, 'project_period'),
        ),
      )
      .groupBy(receiptAllocations.receiptId),
    tx
      .select({
        receiptId: invoicePeriodPayments.receiptId,
        reservedPaise: sql<number>`coalesce(sum(${invoicePeriodPayments.appliedPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(invoicePeriodPayments)
      .innerJoin(invoices, eq(invoices.id, invoicePeriodPayments.invoiceId))
      .where(inArray(invoicePeriodPayments.receiptId, receiptIds))
      .groupBy(invoicePeriodPayments.receiptId),
  ]);

  const nonPeriodAllocMap = new Map(nonPeriodAllocRows.map((r) => [r.receiptId, r.allocatedPaise]));
  const periodAllocMap = new Map(periodAllocRows.map((r) => [r.receiptId, r.allocatedPaise]));
  const reservedMap = new Map(reservedRows.map((r) => [r.receiptId, r.reservedPaise]));

  const result: ProjectPeriodClientPaymentCandidate[] = [];
  for (const { receipt, voucherNumber } of receipts) {
    const { allocatedPaise, reservedPaise, availablePaise } = computePeriodReceiptAvailabilityPaise(
      {
        receiptAmountPaise: receipt.amountPaise,
        nonPeriodAllocatedPaise: nonPeriodAllocMap.get(receipt.id) ?? 0,
        periodAllocatedPaise: periodAllocMap.get(receipt.id) ?? 0,
        periodReservedPaise: reservedMap.get(receipt.id) ?? 0,
      },
    );
    if (availablePaise <= 0) continue;

    result.push({
      receiptId: receipt.id,
      receiptDate: receipt.receiptDate as IsoDate,
      voucherNumber: voucherNumber ?? '',
      mode: receipt.mode,
      reference: receipt.reference,
      amountPaise: receipt.amountPaise,
      allocatedPaise,
      reservedPaise,
      availablePaise,
      projectId: receipt.projectId ?? null,
      inPeriod: receipt.receiptDate >= periodFrom && receipt.receiptDate <= periodTo,
    });
  }

  return result;
}

async function computeProjectOpeningBalanceInTx(
  tx: Transaction,
  projectId: string,
): Promise<{ openingBalancePaise: number; previousInvoiceNumber: string | null }> {
  const priorInvoices = await tx
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      totalPaise: invoices.totalPaise,
    })
    .from(invoices)
    .where(and(eq(invoices.projectId, projectId), eq(invoices.billingMode, 'project_period')))
    .orderBy(asc(invoices.billingPeriodTo), asc(invoices.invoiceDate), asc(invoices.createdAt));

  if (priorInvoices.length === 0) {
    return { openingBalancePaise: 0, previousInvoiceNumber: null };
  }

  const latest = priorInvoices.at(-1)!;
  const priorIds = priorInvoices.map((inv) => inv.id);

  const [periodPaymentRows, allocRows, creditRows, nettingRows] = await Promise.all([
    tx
      .select({
        receiptId: invoicePeriodPayments.receiptId,
        appliedPaise: sql<number>`coalesce(sum(${invoicePeriodPayments.appliedPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(invoicePeriodPayments)
      .where(inArray(invoicePeriodPayments.invoiceId, priorIds))
      .groupBy(invoicePeriodPayments.receiptId),
    tx
      .select({
        receiptId: receiptAllocations.receiptId,
        allocatedPaise: sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(
          Number,
        ),
      })
      .from(receiptAllocations)
      .where(inArray(receiptAllocations.invoiceId, priorIds))
      .groupBy(receiptAllocations.receiptId),
    tx
      .select({
        totalPaise: sql<number>`coalesce(sum(${creditNotes.totalPaise}), 0)`.mapWith(Number),
      })
      .from(creditNotes)
      .where(inArray(creditNotes.invoiceId, priorIds)),
    tx
      .select({
        totalPaise: sql<number>`coalesce(sum(${partyNettings.amountPaise}), 0)`.mapWith(Number),
      })
      .from(partyNettings)
      .where(and(inArray(partyNettings.invoiceId, priorIds), eq(partyNettings.status, 'posted'))),
  ]);

  const periodMap = new Map(periodPaymentRows.map((r) => [r.receiptId, r.appliedPaise]));
  const allocMap = new Map(allocRows.map((r) => [r.receiptId, r.allocatedPaise]));

  return {
    openingBalancePaise: computePriorPeriodOpeningBalancePaise({
      billedTotalPaise: priorInvoices.reduce((sum, inv) => sum + inv.totalPaise, 0),
      periodPaymentsByReceipt: periodMap,
      allocationsByReceipt: allocMap,
      creditNotesTotalPaise: creditRows[0]?.totalPaise ?? 0,
      nettingsTotalPaise: nettingRows[0]?.totalPaise ?? 0,
    }),
    previousInvoiceNumber: latest.invoiceNumber,
  };
}

export async function loadUnbilledAttendanceForPeriodInTx(
  tx: Transaction,
  projectId: string,
  periodFrom: IsoDate,
  periodTo: IsoDate,
): Promise<InvoicePeriodAttendanceLog[]> {
  const rows = await tx
    .select({
      att: labourAttendance,
      contractorName: parties.name,
      billedInvoiceId: billLines.billedInvoiceId,
    })
    .from(labourAttendance)
    .innerJoin(parties, eq(parties.id, labourAttendance.contractorId))
    .leftJoin(billLines, eq(billLines.id, labourAttendance.billedBillLineId))
    .where(
      and(
        eq(labourAttendance.projectId, projectId),
        eq(labourAttendance.isBillable, true),
        gte(labourAttendance.workDate, periodFrom),
        lte(labourAttendance.workDate, periodTo),
      ),
    )
    .orderBy(asc(labourAttendance.workDate), asc(labourAttendance.createdAt));

  return rows
    .filter(
      (r) =>
        r.att.billedBillId === null ||
        (r.att.billedBillLineId !== null && r.billedInvoiceId === null),
    )
    .map((r) => ({
      id: r.att.id,
      workDate: r.att.workDate as IsoDate,
      activity: r.att.activity,
      contractorName: r.contractorName,
      workers: r.att.workers,
      hoursCenti: r.att.hoursCenti,
      quantityLabel: `${r.att.workers} NOS`,
      notes: r.att.notes,
    }));
}

async function loadExistingPeriodInvoicesInTx(
  tx: Transaction,
  projectId: string,
): Promise<ProjectPeriodInvoiceSummary[]> {
  const rows = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.projectId, projectId), eq(invoices.billingMode, 'project_period')))
    .orderBy(desc(invoices.billingPeriodTo), desc(invoices.invoiceDate), desc(invoices.createdAt));

  const chronological = rows
    .slice()
    .sort(
      (a, b) =>
        (a.billingPeriodTo ?? a.invoiceDate).localeCompare(b.billingPeriodTo ?? b.invoiceDate) ||
        a.invoiceDate.localeCompare(b.invoiceDate) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  const billNoById = new Map(chronological.map((r, idx) => [r.id, idx + 1]));

  return rows.map((row) => {
    const baseSubtotal = Math.max(0, row.subtotalPaise - row.markupPaise);
    const totalProfitType = row.billingMarkupType === 'fixed' ? 'fixed' : 'percent';
    return {
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      periodBillNo: billNoById.get(row.id),
      invoiceDate: row.invoiceDate as IsoDate,
      billingPeriodFrom: (row.billingPeriodFrom as IsoDate | null) ?? null,
      billingPeriodTo: (row.billingPeriodTo as IsoDate | null) ?? null,
      status: row.status,
      profitMode: (row.profitMode as 'none' | 'per_entry' | 'total') ?? 'none',
      totalProfitType,
      effectiveProfitRateBp:
        row.profitMode === 'total' && row.billingMarkupType !== 'fixed' && baseSubtotal > 0
          ? row.billingMarkupRateBp
          : computeEffectiveProfitRateBp(baseSubtotal, row.markupPaise),
      markupPaise: row.markupPaise,
      subtotalPaise: row.subtotalPaise,
      taxPaise: row.taxPaise,
      totalPaise: row.totalPaise,
      amountNotBilledPaise: row.amountNotBilledPaise,
      advanceAdjustedPaise: row.advanceAdjustedPaise,
      openingBalancePaise: row.openingBalancePaise,
      totalAmountWithOpeningPaise: row.totalPaise + row.openingBalancePaise,
      closingBalancePaise: row.closingBalancePaise,
      netBalancePaise: row.closingBalancePaise,
      editLockStatus: (row.periodEditLockStatus as PeriodEditLockStatus) || 'locked',
    };
  });
}

export async function loadProjectPeriodPreviewInTx(
  tx: Transaction,
  role: CompanyRole | null,
  actor: AuthUser,
  project: ProjectDetail,
  rawQuery: unknown,
): Promise<ProjectPeriodPreviewResponse> {
  const parsed = previewQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw invalid({ periodFrom: 'Enter valid YYYY-MM-DD period dates.' });
  }
  const defaults = defaultMonthRange();
  const periodFrom = (parsed.data.periodFrom ?? defaults.periodFrom) as IsoDate;
  const periodTo = (parsed.data.periodTo ?? defaults.periodTo) as IsoDate;
  if (periodTo < periodFrom) {
    throw invalid({ periodTo: 'Period end date cannot be before start date.' });
  }
  const includePrior = parsed.data.includePrior !== 'false';

  const [collected, clientPayments, existingPeriodInvoices, opening, unbilledAttendance] =
    await Promise.all([
      collectPeriodCandidatesInTx(tx, role, actor.id, project, periodFrom, periodTo, includePrior),
      loadAvailableClientPaymentsInTx(tx, project, periodFrom, periodTo),
      loadExistingPeriodInvoicesInTx(tx, project.id),
      computeProjectOpeningBalanceInTx(tx, project.id),
      loadUnbilledAttendanceForPeriodInTx(tx, project.id, periodFrom, periodTo),
    ]);

  const nextBillNo = existingPeriodInvoices.length + 1;

  return {
    projectId: project.id,
    projectName: project.name,
    projectLocation: project.location || null,
    clientId: project.clientId,
    clientName: project.clientName,
    periodFrom,
    periodTo,
    includePrior,
    nextBillNo,
    defaultProfitRateBp:
      project.billingMarkupType === 'percent' ? (project.billingMarkupRateBp ?? 0) : 0,
    openingBalancePaise: opening.openingBalancePaise,
    previousInvoiceNumber: opening.previousInvoiceNumber,
    currentClosingBalancePaise: opening.openingBalancePaise,
    items: collected.items,
    clientPayments,
    existingPeriodInvoices,
    unbilledAttendance,
  };
}

export async function createProjectPeriodInvoiceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  role: CompanyRole | null,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<Invoice> {
  const parsed = createPeriodInvoiceBody.safeParse(rawBody);
  if (!parsed.success) {
    throw invalid({ items: 'Check the period billing inputs.' });
  }
  const data = parsed.data;
  const periodFrom = data.periodFrom.trim() as IsoDate;
  const periodTo = data.periodTo.trim() as IsoDate;
  const includePrior = data.includePrior !== false;

  for (const item of data.items) {
    if (!UUID_RE.test(item.sourceId)) {
      throw invalid({ items: 'Select valid entries to bill or move to next period.' });
    }
  }
  for (const pay of data.payments) {
    if (!UUID_RE.test(pay.receiptId)) {
      throw invalid({ payments: 'Select valid client payments.' });
    }
  }

  const billedRefs = data.items.filter((i) => i.action === 'bill');
  const idsByType = (sourceType: ProjectPeriodSourceType) => [
    ...new Set(billedRefs.filter((r) => r.sourceType === sourceType).map((r) => r.sourceId)),
  ];

  const expenseIds = idsByType('expense');
  const claimIds = idsByType('claim');
  const pettyCashIds = idsByType('petty_cash');
  const billLineIds = idsByType('bill_line');
  const materialIssueIds = idsByType('material_issue');
  const equipmentHireIds = idsByType('equipment_hire');
  const supplierPaymentIds = idsByType('supplier_payment');
  const workEntryIds = idsByType('work_entry');
  const receiptIds = [...new Set(data.payments.map((p) => p.receiptId))];

  // Lock source records and receipts in deterministic table order before reading availability.
  if (expenseIds.length) {
    await tx
      .select({ id: officeExpenses.id })
      .from(officeExpenses)
      .where(inArray(officeExpenses.id, expenseIds))
      .for('update');
  }
  if (claimIds.length) {
    await tx
      .select({ id: expenseClaims.id })
      .from(expenseClaims)
      .where(inArray(expenseClaims.id, claimIds))
      .for('update');
  }
  if (pettyCashIds.length) {
    await tx
      .select({ id: pettyCashEntries.id })
      .from(pettyCashEntries)
      .where(inArray(pettyCashEntries.id, pettyCashIds))
      .for('update');
  }
  if (billLineIds.length) {
    await tx
      .select({ id: billLines.id })
      .from(billLines)
      .where(inArray(billLines.id, billLineIds))
      .for('update');
  }
  if (materialIssueIds.length) {
    await tx
      .select({ id: materialMovements.id })
      .from(materialMovements)
      .where(inArray(materialMovements.id, materialIssueIds))
      .for('update');
  }
  if (equipmentHireIds.length) {
    await tx
      .select({ id: equipmentHires.id })
      .from(equipmentHires)
      .where(inArray(equipmentHires.id, equipmentHireIds))
      .for('update');
  }
  if (supplierPaymentIds.length) {
    await tx
      .select({ id: supplierPayments.id })
      .from(supplierPayments)
      .where(inArray(supplierPayments.id, supplierPaymentIds))
      .for('update');
  }
  if (workEntryIds.length) {
    await tx
      .select({ id: projectWorkEntries.id })
      .from(projectWorkEntries)
      .where(inArray(projectWorkEntries.id, workEntryIds))
      .for('update');
  }
  if (receiptIds.length) {
    await tx
      .select({ id: customerReceipts.id })
      .from(customerReceipts)
      .where(inArray(customerReceipts.id, receiptIds))
      .for('update');
  }

  let incomeLedgerId = data.incomeLedgerId.trim();
  if (!incomeLedgerId) {
    incomeLedgerId = (await ensureDefaultIncomeLedgerInTx(tx, company.id)).id;
  } else {
    if (!UUID_RE.test(incomeLedgerId)) {
      throw invalid({ incomeLedgerId: 'Choose an income ledger.' });
    }
    const [ledger] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, incomeLedgerId));
    if (!ledger || ledger.nature !== 'income') {
      throw invalid({ incomeLedgerId: 'Choose an income ledger.' });
    }
  }

  const markupLedgerId = data.markupLedgerId?.trim() || null;
  if (markupLedgerId) {
    if (!UUID_RE.test(markupLedgerId)) {
      throw invalid({ markupLedgerId: 'Choose an income ledger.' });
    }
    const [ledger] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, markupLedgerId));
    if (!ledger || ledger.nature !== 'income') {
      throw invalid({ markupLedgerId: 'Choose an income ledger.' });
    }
  }

  const [collected, paymentCandidates, companyRows, opening] = await Promise.all([
    collectPeriodCandidatesInTx(tx, role, actor.id, project, periodFrom, periodTo, includePrior),
    loadAvailableClientPaymentsInTx(tx, project, periodFrom, periodTo),
    tx
      .select({ stateCode: companies.stateCode })
      .from(companies)
      .where(eq(companies.id, company.id)),
    computeProjectOpeningBalanceInTx(tx, project.id),
  ]);
  const candidates = collected.items;

  const interState = isInterState(companyRows[0]?.stateCode ?? '', data.placeOfSupply.trim());
  const billingInput: ProjectPeriodBillingInput = {
    periodFrom,
    periodTo,
    includePrior,
    profitMode: data.profitMode as ProjectPeriodProfitMode,
    totalProfitType: data.totalProfitType ?? 'percent',
    totalProfitRateBp: data.totalProfitRateBp ?? 0,
    totalProfitAmountPaise: data.totalProfitAmountPaise ?? 0,
    items: data.items,
    payments: data.payments,
    incomeLedgerId,
    markupLedgerId,
    invoiceDate: data.invoiceDate.trim() as IsoDate,
    dueDate: data.dueDate.trim() as IsoDate,
    placeOfSupply: data.placeOfSupply.trim(),
    taxRate: data.taxRate,
    narration: data.narration.trim(),
    siteId: data.siteId ?? null,
    retentionRateBp: data.retentionRateBp,
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
  };

  const validation = validateProjectPeriodBilling(
    candidates,
    paymentCandidates,
    billingInput,
    { clientId: project.clientId, projectId: project.id, siteId: data.siteId ?? null },
    interState,
    opening.openingBalancePaise,
  );
  if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
    throw invalid(validation.fieldErrors);
  }

  try {
    await checkInvoiceReferences(tx, validation.invoiceInput);
  } catch (error) {
    if (error instanceof InvoiceError) {
      throw new PeriodBillingError(error.status, error.body);
    }
    throw error;
  }

  const { calculation } = validation;
  const totalProfitRateBp =
    billingInput.profitMode === 'total' && calculation.totalProfitType === 'percent'
      ? (billingInput.totalProfitRateBp ?? 0)
      : 0;

  const invoiceId = await insertDraftInvoice(
    tx,
    company.id,
    validation.invoiceInput,
    actor.id,
    undefined,
    {
      billingMode: 'project_period',
      billingMarkupType:
        calculation.totalProfitPaise > 0 && billingInput.profitMode === 'total'
          ? calculation.totalProfitType === 'fixed'
            ? 'fixed'
            : 'percent'
          : 'none',
      billingMarkupRateBp: totalProfitRateBp,
      markupPaise: calculation.totalProfitPaise,
      billingPeriodFrom: periodFrom,
      billingPeriodTo: periodTo,
      profitMode: billingInput.profitMode,
      amountNotBilledPaise: calculation.amountNotBilledPaise,
      advanceAdjustedPaise: calculation.clientPaymentsPaise,
      openingBalancePaise: calculation.openingBalancePaise,
      closingBalancePaise: calculation.closingBalancePaise,
    },
  );

  const now = new Date();

  if (expenseIds.length) {
    const updated = await tx
      .update(officeExpenses)
      .set({ billedInvoiceId: invoiceId, updatedAt: now })
      .where(and(inArray(officeExpenses.id, expenseIds), isNull(officeExpenses.billedInvoiceId)))
      .returning({ id: officeExpenses.id });
    if (updated.length !== expenseIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more project expenses were already billed by another request.',
      });
    }
  }
  if (claimIds.length) {
    const updated = await tx
      .update(expenseClaims)
      .set({ billedInvoiceId: invoiceId, updatedAt: now })
      .where(and(inArray(expenseClaims.id, claimIds), isNull(expenseClaims.billedInvoiceId)))
      .returning({ id: expenseClaims.id });
    if (updated.length !== claimIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more TA/DA claims were already billed by another request.',
      });
    }
  }
  if (pettyCashIds.length) {
    const updated = await tx
      .update(pettyCashEntries)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(inArray(pettyCashEntries.id, pettyCashIds), isNull(pettyCashEntries.billedInvoiceId)),
      )
      .returning({ id: pettyCashEntries.id, fundId: pettyCashEntries.fundId });
    if (updated.length !== pettyCashIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more petty cash entries were already billed by another request.',
      });
    }
    const fundIds = [...new Set(updated.map((r) => r.fundId))];
    if (fundIds.length) {
      await tx
        .update(pettyCashFunds)
        .set({ updatedAt: now })
        .where(inArray(pettyCashFunds.id, fundIds));
    }
  }
  if (billLineIds.length) {
    const updated = await tx
      .update(billLines)
      .set({ billedInvoiceId: invoiceId })
      .where(and(inArray(billLines.id, billLineIds), isNull(billLines.billedInvoiceId)))
      .returning({ id: billLines.id, billId: billLines.billId });
    if (updated.length !== billLineIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message:
          'One or more supplier/contractor bill lines were already billed by another request.',
      });
    }
    const billIds = [...new Set(updated.map((r) => r.billId))];
    if (billIds.length) {
      await tx.update(bills).set({ updatedAt: now }).where(inArray(bills.id, billIds));
    }
  }
  if (materialIssueIds.length) {
    const updated = await tx
      .update(materialMovements)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(materialMovements.id, materialIssueIds),
          isNull(materialMovements.billedInvoiceId),
          or(eq(materialMovements.kind, 'issue'), eq(materialMovements.kind, 'receipt')),
          eq(materialMovements.isBillable, true),
        ),
      )
      .returning({ id: materialMovements.id });
    if (updated.length !== materialIssueIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more material issues could not be billed or were already billed.',
      });
    }
  }
  if (equipmentHireIds.length) {
    const updated = await tx
      .update(equipmentHires)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(equipmentHires.id, equipmentHireIds),
          isNull(equipmentHires.billedInvoiceId),
          eq(equipmentHires.isBillable, true),
        ),
      )
      .returning({ id: equipmentHires.id });
    if (updated.length !== equipmentHireIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more equipment hires could not be billed or were already billed.',
      });
    }
  }
  if (supplierPaymentIds.length) {
    const updated = await tx
      .update(supplierPayments)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(supplierPayments.id, supplierPaymentIds),
          isNull(supplierPayments.billedInvoiceId),
          eq(supplierPayments.isBillable, true),
        ),
      )
      .returning({ id: supplierPayments.id });
    if (updated.length !== supplierPaymentIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more supplier/advance payments could not be billed or were already billed.',
      });
    }
  }
  if (workEntryIds.length) {
    const updated = await tx
      .update(projectWorkEntries)
      .set({ billedInvoiceId: invoiceId, updatedAt: now })
      .where(
        and(
          inArray(projectWorkEntries.id, workEntryIds),
          eq(projectWorkEntries.projectId, project.id),
          isNull(projectWorkEntries.billedInvoiceId),
          eq(projectWorkEntries.isBillable, true),
        ),
      )
      .returning({ id: projectWorkEntries.id });
    if (updated.length !== workEntryIds.length) {
      throw new PeriodBillingError(409, {
        code: 'CONFLICT',
        message: 'One or more work entries were already billed or are no longer eligible.',
      });
    }
  }

  const itemSnapshots = [...calculation.billedItems, ...calculation.deferredItems];
  if (itemSnapshots.length > 0) {
    await tx.insert(invoicePeriodItems).values(
      itemSnapshots.map((entry, idx) => ({
        id: uuidv7(),
        companyId: company.id,
        invoiceId,
        sequenceNo: idx + 1,
        status: entry.action === 'bill' ? 'billed' : 'deferred',
        sourceType: entry.candidate.sourceType,
        sourceId: entry.candidate.sourceId,
        entryDate: entry.candidate.entryDate,
        carriedForward: entry.candidate.carriedForward,
        documentNumber: entry.candidate.documentNumber,
        categoryLabel: entry.candidate.categoryLabel,
        description: entry.candidate.description,
        quantityLabel: entry.candidate.quantityLabel,
        baseAmountPaise: entry.candidate.baseAmountPaise,
        profitRateBp: entry.profitRateBp,
        profitPaise: entry.profitPaise,
        billedAmountPaise: entry.billedAmountPaise,
        deferralNote: entry.deferralNote,
      })),
    );
  }

  if (calculation.selectedPayments.length > 0) {
    await tx.insert(invoicePeriodPayments).values(
      calculation.selectedPayments.map((pay) => ({
        id: uuidv7(),
        companyId: company.id,
        invoiceId,
        receiptId: pay.candidate.receiptId,
        receiptDate: pay.candidate.receiptDate,
        voucherNumber: pay.candidate.voucherNumber,
        mode: pay.candidate.mode,
        reference: pay.candidate.reference,
        appliedPaise: pay.appliedPaise,
        allocatedAtPosting: false,
      })),
    );
  }

  const created = (await loadInvoice(tx, invoiceId))!;
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'create',
    actor,
    changes: diffRecords(null, invoiceAuditView(created), INVOICE_AUDIT_FIELDS),
    summary: `Project period bill ${created.invoiceNumber} (${periodFrom} to ${periodTo}) created: ${formatPaise(created.totalPaise)} billed, ${formatPaise(calculation.amountNotBilledPaise)} moved to next period, ${formatPaise(calculation.clientPaymentsPaise)} client payments`,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Generated project period bill ${created.invoiceNumber} (${periodFrom} to ${periodTo}): ${calculation.billedItems.length} billed (${formatPaise(created.totalPaise)}), ${calculation.deferredItems.length} deferred (${formatPaise(calculation.amountNotBilledPaise)}).`,
  });

  return created;
}
