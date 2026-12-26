import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  billLines,
  bills,
  companies,
  debitNotes,
  dimensionValues,
  equipmentHires,
  invoices,
  parties,
  partyNettings,
  payableRetentionReleases,
  paymentAllocations,
  projects,
  users,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  dueDateFor,
  equipmentHireAmountPaise,
  equipmentHireToBillableCostItem,
  equipmentReadingDurationMilli,
  EQUIPMENT_DURATION_UNITS,
  formatPaise,
  formatQuantity,
  isEquipmentRateBasis,
  validateEquipmentHire,
  type Bill,
  type BillableCostItem,
  type CompanySummary,
  type EquipmentHire,
  type EquipmentHireInput,
  type EquipmentRateBasis,
  type IsoDate,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { BillError, createDraftBillInTx, postBillInTx } from '../bills/routes';
import { ensureDefaultExpenseLedgerInTx, ensureStarterLedgerInTx } from '../chart/chart';
import {
  insertLines,
  PostingError,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';
import {
  assertLinkedVoucherDeletableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
import { assertBilledInvoiceNotPeriodLockedInTx } from './period-lock';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BILLABLE_SUPPLIER_TYPES = new Set<string>([
  'supplier',
  'subcontractor',
  'labour_contractor',
  'other',
]);

interface SupplierRef {
  id: string;
  code: string;
  name: string;
  type: string;
  active: boolean;
  paymentTermsDays: number | null;
}

function wrapAccountingError(error: unknown): never {
  if (error instanceof BillError) {
    throw new EquipmentHireError(error.status, error.body);
  }
  if (error instanceof LinkedVoucherDeleteError) {
    throw new EquipmentHireError(error.status, {
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof PostingError) {
    throw new EquipmentHireError(error.status, {
      code: error.code,
      message: error.message,
    });
  }
  throw error;
}

async function resolveEquipmentHireBillNumberInTx(
  tx: Transaction,
  supplierId: string,
  startDate: string,
  hireId: string,
  reference: string,
  excludeBillId?: string,
): Promise<string> {
  const trimmedRef = reference.trim().slice(0, 60);
  if (trimmedRef) {
    const conds = [eq(bills.partyId, supplierId), eq(bills.supplierInvoiceNumber, trimmedRef)];
    if (excludeBillId) conds.push(ne(bills.id, excludeBillId));
    const [existing] = await tx
      .select({ id: bills.id })
      .from(bills)
      .where(and(...conds))
      .limit(1);
    if (!existing) return trimmedRef;
  }
  return `EQH-${startDate.replace(/-/g, '')}-${hireId.slice(-6).toUpperCase()}`;
}

function buildEquipmentHireBillText(params: {
  equipment: string;
  durationMilli: number;
  rateBasis: EquipmentRateBasis;
  ratePaise: number;
  projectName: string;
  startReadingMilli?: number | null;
  endReadingMilli?: number | null;
}) {
  const unit = EQUIPMENT_DURATION_UNITS[params.rateBasis];
  const basisShort = params.rateBasis === 'day' ? 'day' : 'hr';
  const readingNote =
    params.startReadingMilli != null && params.endReadingMilli != null
      ? `, reading ${formatQuantity(params.startReadingMilli)} → ${formatQuantity(params.endReadingMilli)}`
      : '';
  const description = `${params.equipment} (${formatQuantity(params.durationMilli)} ${unit}${readingNote} @ ${formatPaise(params.ratePaise)}/${basisShort})`;
  const narration = `Equipment hire: ${params.equipment} (${formatQuantity(params.durationMilli)} ${unit}${readingNote} × ${formatPaise(params.ratePaise)}) — ${params.projectName}`;
  return { description, narration };
}

async function createAndPostEquipmentHireBillInTx(
  tx: Transaction,
  params: {
    companyId: string;
    actor: AuthUser;
    projectId: string;
    projectName: string;
    siteId: string;
    hireId: string;
    supplier: SupplierRef;
    equipment: string;
    startDate: string;
    rateBasis: EquipmentRateBasis;
    ratePaise: number;
    durationMilli: number;
    startReadingMilli?: number | null;
    endReadingMilli?: number | null;
    reference: string;
  },
): Promise<Bill> {
  try {
    const [expenseLedger, payableLedger, supplierInvoiceNumber] = await Promise.all([
      ensureDefaultExpenseLedgerInTx(tx, params.companyId, 'equipment'),
      ensureStarterLedgerInTx(tx, params.companyId, 'Trade Payables'),
      resolveEquipmentHireBillNumberInTx(
        tx,
        params.supplier.id,
        params.startDate,
        params.hireId,
        params.reference,
      ),
    ]);
    const dueDate = dueDateFor(
      params.startDate as IsoDate,
      params.supplier.paymentTermsDays ?? null,
    );
    const { description, narration } = buildEquipmentHireBillText(params);

    const draft = await createDraftBillInTx(tx, params.companyId, params.actor, {
      partyId: params.supplier.id,
      supplierInvoiceNumber,
      invoiceDate: params.startDate,
      dueDate,
      narration,
      tdsSection: '',
      tdsRateBp: 0,
      allowDuplicate: true,
      lines: [
        {
          description,
          ledgerId: expenseLedger.id,
          quantityMilli: params.durationMilli,
          ratePaise: params.ratePaise,
          taxRate: 0,
          projectId: params.projectId,
          siteId: params.siteId,
          costCategory: 'equipment',
          billableStatus: 'non_billable',
          clientId: null,
        },
      ],
    });
    return await postBillInTx(
      tx,
      params.companyId,
      draft.id,
      {
        payableLedgerId: payableLedger.id,
        taxLedgerId: null,
        tdsLedgerId: null,
      },
      params.actor,
      { number: '' },
      { system: true, voucherNarration: narration },
    );
  } catch (error) {
    wrapAccountingError(error);
  }
}

async function findLinkedBillBlockReasonInTx(
  tx: Transaction,
  billId: string,
  currentHireId: string,
): Promise<'shared' | 'settled' | null> {
  const [otherHire] = await tx
    .select({ id: equipmentHires.id })
    .from(equipmentHires)
    .where(and(eq(equipmentHires.billId, billId), ne(equipmentHires.id, currentHireId)))
    .limit(1);
  if (otherHire) return 'shared';

  const [payment, debitNote, netting, retentionRelease] = await Promise.all([
    tx
      .select({ id: paymentAllocations.id })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.billId, billId))
      .limit(1),
    tx
      .select({ id: debitNotes.id })
      .from(debitNotes)
      .where(eq(debitNotes.billId, billId))
      .limit(1),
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

  if (
    payment.length > 0 ||
    debitNote.length > 0 ||
    netting.length > 0 ||
    retentionRelease.length > 0
  ) {
    return 'settled';
  }
  return null;
}

async function deleteLinkedEquipmentHireBillInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  billId: string,
): Promise<void> {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for('update');
  if (!bill) return;

  if (bill.voucherId) {
    try {
      await assertLinkedVoucherDeletableInTx(tx, bill.voucherId);
    } catch (error) {
      wrapAccountingError(error);
    }
  }

  await tx.delete(bills).where(eq(bills.id, bill.id));

  if (bill.voucherId) {
    try {
      await deleteLinkedVoucherInTx(tx, bill.voucherId);
    } catch (error) {
      wrapAccountingError(error);
    }
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: bill.id,
    action: 'delete',
    actor,
    summary: `Deleted auto-linked equipment hire bill ${bill.supplierInvoiceNumber}.`,
  });
}

async function syncLinkedEquipmentHireBillInTx(
  tx: Transaction,
  params: {
    companyId: string;
    actor: AuthUser;
    billId: string;
    projectId: string;
    projectName: string;
    siteId: string;
    hireId: string;
    supplier: SupplierRef;
    equipment: string;
    startDate: string;
    rateBasis: EquipmentRateBasis;
    ratePaise: number;
    durationMilli: number;
    startReadingMilli?: number | null;
    endReadingMilli?: number | null;
    amountPaise: number;
    reference: string;
  },
): Promise<{ id: string; supplierInvoiceNumber: string }> {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, params.billId)).for('update');
  if (!bill) {
    return await createAndPostEquipmentHireBillInTx(tx, params);
  }
  if (bill.status !== 'posted' || !bill.voucherId) {
    await tx.delete(bills).where(eq(bills.id, bill.id));
    return await createAndPostEquipmentHireBillInTx(tx, params);
  }

  const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, bill.voucherId));
  if (!voucher) {
    await tx.delete(bills).where(eq(bills.id, bill.id));
    return await createAndPostEquipmentHireBillInTx(tx, params);
  }

  try {
    await validatePeriodAndYearForPosting(tx, voucher, { system: true });
    await validatePeriodAndYearForPosting(
      tx,
      { ...voucher, voucherDate: params.startDate },
      { system: true },
    );
  } catch (error) {
    wrapAccountingError(error);
  }

  const [expenseLedger, payableLedger, supplierInvoiceNumber] = await Promise.all([
    ensureDefaultExpenseLedgerInTx(tx, params.companyId, 'equipment'),
    ensureStarterLedgerInTx(tx, params.companyId, 'Trade Payables'),
    resolveEquipmentHireBillNumberInTx(
      tx,
      params.supplier.id,
      params.startDate,
      params.hireId,
      params.reference,
      bill.id,
    ),
  ]);
  const dueDate = dueDateFor(
    params.startDate as IsoDate,
    params.supplier.paymentTermsDays ?? null,
  );
  const { description, narration } = buildEquipmentHireBillText(params);
  const now = new Date();

  await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);

  await tx
    .update(bills)
    .set({
      partyId: params.supplier.id,
      supplierInvoiceNumber,
      invoiceDate: params.startDate,
      dueDate,
      narration,
      subtotalPaise: params.amountPaise,
      taxPaise: 0,
      totalPaise: params.amountPaise,
      updatedAt: now,
    })
    .where(eq(bills.id, bill.id));

  await tx.delete(billLines).where(eq(billLines.billId, bill.id));
  await tx.insert(billLines).values({
    id: uuidv7(),
    companyId: params.companyId,
    billId: bill.id,
    lineNo: 1,
    description,
    ledgerId: expenseLedger.id,
    quantityMilli: params.durationMilli,
    ratePaise: params.ratePaise,
    taxRate: 0,
    amountPaise: params.amountPaise,
    taxPaise: 0,
    projectId: params.projectId,
    siteId: params.siteId,
    costCategory: 'equipment',
    billableStatus: 'non_billable',
    clientId: null,
  });

  await tx
    .update(vouchers)
    .set({
      voucherDate: params.startDate,
      narration,
      updatedAt: now,
    })
    .where(eq(vouchers.id, voucher.id));

  await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
  await insertLines(tx, params.companyId, voucher.id, [
    {
      ledgerId: expenseLedger.id,
      debitPaise: params.amountPaise,
      creditPaise: 0,
      dimensions: { project: params.projectId, site: params.siteId },
      partyId: null,
    },
    {
      ledgerId: payableLedger.id,
      debitPaise: 0,
      creditPaise: params.amountPaise,
      partyId: params.supplier.id,
    },
  ]);

  await recordAudit(tx, {
    companyId: params.companyId,
    entityType: 'bill',
    entityId: bill.id,
    action: 'edit',
    actor: params.actor,
    summary: `Synced equipment hire bill ${supplierInvoiceNumber} (${formatPaise(params.amountPaise)}).`,
  });

  return { id: bill.id, supplierInvoiceNumber };
}

export class EquipmentHireError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

/** Loads equipment hires for the given projects, newest first. */
export async function loadEquipmentHiresByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, EquipmentHire[]>> {
  const result = new Map<string, EquipmentHire[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: equipmentHires,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      supplierCode: parties.code,
      supplierName: parties.name,
      billNumber: bills.supplierInvoiceNumber,
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(equipmentHires)
    .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
    .leftJoin(parties, eq(parties.id, equipmentHires.supplierId))
    .leftJoin(bills, eq(bills.id, equipmentHires.billId))
    .leftJoin(invoices, eq(invoices.id, equipmentHires.billedInvoiceId))
    .where(inArray(equipmentHires.projectId, [...projectIds]))
    .orderBy(
      desc(equipmentHires.startDate),
      desc(equipmentHires.createdAt),
      desc(equipmentHires.id),
    );
  for (const r of rows) {
    const list = result.get(r.row.projectId) ?? [];
    list.push({
      id: r.row.id,
      projectId: r.row.projectId,
      siteId: r.row.siteId,
      siteCode: r.siteCode,
      siteName: r.siteName,
      equipment: r.row.equipment,
      supplierId: r.row.supplierId,
      supplierName:
        r.supplierCode && r.supplierName ? `${r.supplierCode} · ${r.supplierName}` : null,
      billId: r.row.billId,
      billNumber: r.billNumber ?? null,
      startDate: r.row.startDate as IsoDate,
      endDate: (r.row.endDate as IsoDate | null) ?? null,
      rateBasis: r.row.rateBasis === 'hour' ? 'hour' : 'day',
      ratePaise: r.row.ratePaise,
      durationMilli: r.row.durationMilli,
      startReadingMilli: r.row.startReadingMilli ?? null,
      endReadingMilli: r.row.endReadingMilli ?? null,
      amountPaise: r.row.amountPaise,
      reference: r.row.reference,
      notes: r.row.notes,
      isBillable: Boolean(r.row.isBillable),
      billedInvoiceId: r.row.billedInvoiceId ?? null,
      billedInvoiceNumber: r.billedInvoiceNumber ?? null,
      createdAt: r.row.createdAt.toISOString(),
    });
    result.set(r.row.projectId, list);
  }
  return result;
}

const equipmentClientAlias = alias(parties, 'equipment_project_client');

/** Lists equipment hire items mapped for BillableCosts / Exact-cost / Cost-plus selection (F5.14). */
export async function listBillableEquipmentHireItemsInTx(
  tx: Transaction,
  options?: { hireIds?: readonly string[]; assignedProjects?: ReadonlySet<string> | null },
): Promise<BillableCostItem[]> {
  if (options?.hireIds && options.hireIds.length === 0) return [];
  const conditions = [];
  if (options?.hireIds) {
    conditions.push(inArray(equipmentHires.id, [...options.hireIds]));
  }
  if (options?.assignedProjects) {
    const allowedIds = [...options.assignedProjects];
    if (allowedIds.length === 0) return [];
    conditions.push(inArray(equipmentHires.projectId, allowedIds));
  }
  const baseQuery = tx
    .select({
      row: equipmentHires,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      supplierCode: parties.code,
      supplierName: parties.name,
      projectCode: projects.code,
      projectName: projects.name,
      clientId: projects.clientId,
      clientCode: equipmentClientAlias.code,
      clientName: equipmentClientAlias.name,
      billNumber: bills.supplierInvoiceNumber,
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(equipmentHires)
    .innerJoin(projects, eq(projects.id, equipmentHires.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
    .leftJoin(parties, eq(parties.id, equipmentHires.supplierId))
    .leftJoin(equipmentClientAlias, eq(equipmentClientAlias.id, projects.clientId))
    .leftJoin(bills, eq(bills.id, equipmentHires.billId))
    .leftJoin(invoices, eq(invoices.id, equipmentHires.billedInvoiceId));

  const rows = conditions.length > 0 ? await baseQuery.where(and(...conditions)) : await baseQuery;

  const items: BillableCostItem[] = [];
  for (const r of rows) {
    const hire: EquipmentHire = {
      id: r.row.id,
      projectId: r.row.projectId,
      siteId: r.row.siteId,
      siteCode: r.siteCode,
      siteName: r.siteName,
      equipment: r.row.equipment,
      supplierId: r.row.supplierId,
      supplierName:
        r.supplierCode && r.supplierName ? `${r.supplierCode} · ${r.supplierName}` : null,
      billId: r.row.billId,
      billNumber: r.billNumber ?? null,
      startDate: r.row.startDate as IsoDate,
      endDate: (r.row.endDate as IsoDate | null) ?? null,
      rateBasis: r.row.rateBasis === 'hour' ? 'hour' : 'day',
      ratePaise: r.row.ratePaise,
      durationMilli: r.row.durationMilli,
      startReadingMilli: r.row.startReadingMilli ?? null,
      endReadingMilli: r.row.endReadingMilli ?? null,
      amountPaise: r.row.amountPaise,
      reference: r.row.reference,
      notes: r.row.notes,
      isBillable: Boolean(r.row.isBillable),
      billedInvoiceId: r.row.billedInvoiceId ?? null,
      billedInvoiceNumber: r.billedInvoiceNumber ?? null,
      createdAt: r.row.createdAt.toISOString(),
    };
    const item = equipmentHireToBillableCostItem(hire, {
      name: r.projectName,
      clientId: r.clientId,
      clientName:
        r.clientCode && r.clientName ? `${r.clientCode} · ${r.clientName}` : null,
    });
    if (item) items.push(item);
  }
  return items;
}

/** Records an equipment hire and posts its amount to the project as equipment cost. */
export async function recordEquipmentHireInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot record equipment hire.`,
    });
  }
  const body = (rawBody ?? {}) as Partial<EquipmentHireInput>;
  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(body.siteId ?? ''),
  );
  const rawStartReading =
    body.startReadingMilli === null || body.startReadingMilli === undefined
      ? null
      : Number(body.startReadingMilli);
  const rawEndReading =
    body.endReadingMilli === null || body.endReadingMilli === undefined
      ? null
      : Number(body.endReadingMilli);
  const derivedDuration = equipmentReadingDurationMilli(rawStartReading, rawEndReading);
  const input: EquipmentHireInput = {
    siteId: resolvedSite.siteId,
    equipment: String(body.equipment ?? '').trim(),
    supplierId: typeof body.supplierId === 'string' && body.supplierId ? body.supplierId : null,
    billId: typeof body.billId === 'string' && body.billId ? body.billId : null,
    startDate: String(body.startDate ?? ''),
    endDate: typeof body.endDate === 'string' && body.endDate ? body.endDate : null,
    rateBasis: String(body.rateBasis ?? ''),
    ratePaise: Number(body.ratePaise),
    durationMilli:
      derivedDuration !== null ? derivedDuration : Number(body.durationMilli),
    startReadingMilli: rawStartReading,
    endReadingMilli: rawEndReading,
    reference: String(body.reference ?? '').trim(),
    notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    isBillable: Boolean(body.isBillable),
  };
  const fieldErrors = validateEquipmentHire(input, resolvedSite.sites);
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking equipment hire billable.';
  }

  let supplier: SupplierRef | null = null;
  let bill: { id: string; partyId: string; supplierInvoiceNumber: string } | null = null;
  if (input.billId) {
    const [row] = UUID_RE.test(input.billId)
      ? await tx
          .select({
            id: bills.id,
            partyId: bills.partyId,
            supplierInvoiceNumber: bills.supplierInvoiceNumber,
          })
          .from(bills)
          .where(eq(bills.id, input.billId))
      : [];
    if (!row) fieldErrors.billId = 'Supplier bill not found.';
    else {
      bill = row;
      if (input.supplierId && input.supplierId !== row.partyId) {
        fieldErrors.billId = 'The bill is from a different supplier.';
      }
      input.supplierId = row.partyId;
    }
  }
  if (input.supplierId) {
    const [row] = UUID_RE.test(input.supplierId)
      ? await tx
          .select({
            id: parties.id,
            code: parties.code,
            name: parties.name,
            type: parties.type,
            active: parties.active,
            paymentTermsDays: parties.paymentTermsDays,
          })
          .from(parties)
          .where(eq(parties.id, input.supplierId))
      : [];
    if (!row) fieldErrors.supplierId = 'Supplier not found.';
    else supplier = row;
  }
  if (Object.keys(fieldErrors).length > 0 || !isEquipmentRateBasis(input.rateBasis)) {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const amountPaise = equipmentHireAmountPaise(input.durationMilli, input.ratePaise);
  const hireId = uuidv7();
  let linkedBill: { id: string; supplierInvoiceNumber: string } | null = bill;
  if (!linkedBill && supplier && supplier.active && BILLABLE_SUPPLIER_TYPES.has(supplier.type)) {
    linkedBill = await createAndPostEquipmentHireBillInTx(tx, {
      companyId: company.id,
      actor,
      projectId: project.id,
      projectName: project.name,
      siteId: site.id,
      hireId,
      supplier,
      equipment: input.equipment,
      startDate: input.startDate,
      rateBasis: input.rateBasis,
      ratePaise: input.ratePaise,
      durationMilli: input.durationMilli,
      startReadingMilli: input.startReadingMilli ?? null,
      endReadingMilli: input.endReadingMilli ?? null,
      reference: input.reference ?? '',
    });
  }
  await tx.insert(equipmentHires).values({
    id: hireId,
    companyId: company.id,
    projectId: project.id,
    siteId: site.id,
    equipment: input.equipment,
    supplierId: supplier?.id ?? null,
    billId: linkedBill?.id ?? null,
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    rateBasis: input.rateBasis,
    ratePaise: input.ratePaise,
    durationMilli: input.durationMilli,
    startReadingMilli: input.startReadingMilli ?? null,
    endReadingMilli: input.endReadingMilli ?? null,
    amountPaise,
    reference: input.reference ?? '',
    notes: input.notes ?? '',
    isBillable: Boolean(input.isBillable),
    createdBy: actor.id,
  });
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Hired ${input.equipment} at ${site.code} for ${formatQuantity(input.durationMilli)} ${EQUIPMENT_DURATION_UNITS[input.rateBasis]} × ${formatPaise(input.ratePaise)} = ${formatPaise(amountPaise)}${supplier ? ` from ${supplier.name}` : ''}${linkedBill ? ` against bill ${linkedBill.supplierInvoiceNumber}` : ''}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Edits an unbilled equipment hire entry on a project. */
export async function updateEquipmentHireInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  hireId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and equipment hire cannot be edited.`,
    });
  }
  const [row] = UUID_RE.test(hireId)
    ? await tx
        .select()
        .from(equipmentHires)
        .where(and(eq(equipmentHires.id, hireId), eq(equipmentHires.projectId, project.id)))
        .for('update')
    : [];
  if (!row) {
    throw new EquipmentHireError(404, { code: 'NOT_FOUND', message: 'Equipment hire not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'edit this equipment hire',
    );
    throw new EquipmentHireError(409, {
      code: 'CONFLICT',
      message: 'This equipment hire has already been billed to a client invoice.',
    });
  }

  const body = (rawBody ?? {}) as Partial<EquipmentHireInput>;
  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(body.siteId ?? row.siteId),
  );
  const nextStartReading =
    body.startReadingMilli !== undefined
      ? body.startReadingMilli === null
        ? null
        : Number(body.startReadingMilli)
      : row.startReadingMilli ?? null;
  const nextEndReading =
    body.endReadingMilli !== undefined
      ? body.endReadingMilli === null
        ? null
        : Number(body.endReadingMilli)
      : row.endReadingMilli ?? null;
  const derivedDuration = equipmentReadingDurationMilli(nextStartReading, nextEndReading);
  const input: EquipmentHireInput = {
    siteId: resolvedSite.siteId,
    equipment: String(body.equipment ?? row.equipment).trim(),
    supplierId:
      body.supplierId !== undefined
        ? typeof body.supplierId === 'string' && body.supplierId
          ? body.supplierId
          : null
        : row.supplierId,
    billId:
      body.billId !== undefined
        ? typeof body.billId === 'string' && body.billId
          ? body.billId
          : null
        : row.billId,
    startDate: String(body.startDate ?? row.startDate),
    endDate:
      body.endDate !== undefined
        ? typeof body.endDate === 'string' && body.endDate
          ? body.endDate
          : null
        : row.endDate,
    rateBasis: String(body.rateBasis ?? row.rateBasis),
    ratePaise: Number(body.ratePaise ?? row.ratePaise),
    durationMilli:
      derivedDuration !== null ? derivedDuration : Number(body.durationMilli ?? row.durationMilli),
    startReadingMilli: nextStartReading,
    endReadingMilli: nextEndReading,
    reference: body.reference !== undefined ? String(body.reference).trim() : row.reference,
    notes: body.notes !== undefined ? String(body.notes).trim() : row.notes,
    isBillable: body.isBillable !== undefined ? Boolean(body.isBillable) : Boolean(row.isBillable),
  };
  const fieldErrors = validateEquipmentHire(input, resolvedSite.sites);
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking equipment hire billable.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the equipment hire details.',
      fieldErrors,
    });
  }

  let supplier: SupplierRef | null = null;
  if (input.supplierId) {
    const [sup] = UUID_RE.test(input.supplierId)
      ? await tx
          .select({
            id: parties.id,
            code: parties.code,
            name: parties.name,
            type: parties.type,
            active: parties.active,
            paymentTermsDays: parties.paymentTermsDays,
          })
          .from(parties)
          .where(eq(parties.id, input.supplierId))
      : [];
    if (!sup) {
      throw new EquipmentHireError(400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the equipment hire details.',
        fieldErrors: { supplierId: 'Choose a valid supplier.' },
      });
    }
    supplier = sup;
  }

  const amountPaise = equipmentHireAmountPaise(input.durationMilli, input.ratePaise);
  const accountingChanged =
    input.siteId !== row.siteId ||
    input.equipment !== row.equipment ||
    input.supplierId !== row.supplierId ||
    input.startDate !== row.startDate ||
    input.endDate !== row.endDate ||
    input.rateBasis !== row.rateBasis ||
    input.ratePaise !== row.ratePaise ||
    input.durationMilli !== row.durationMilli ||
    (input.startReadingMilli ?? null) !== (row.startReadingMilli ?? null) ||
    (input.endReadingMilli ?? null) !== (row.endReadingMilli ?? null) ||
    (input.reference ?? '') !== row.reference;

  let nextBillId: string | null = input.billId ?? null;
  let billIdToDelete: string | null = null;

  if (row.billId && input.billId === row.billId) {
    const blockReason = await findLinkedBillBlockReasonInTx(tx, row.billId, row.id);
    if (blockReason === 'settled' && accountingChanged) {
      throw new EquipmentHireError(409, {
        code: 'CONFLICT',
        message:
          "This equipment hire's supplier bill already has payments or adjustments recorded against it and cannot be changed.",
      });
    }
    if (blockReason === null) {
      if (!input.supplierId) {
        nextBillId = null;
        billIdToDelete = row.billId;
      } else if (
        accountingChanged &&
        supplier &&
        supplier.active &&
        BILLABLE_SUPPLIER_TYPES.has(supplier.type)
      ) {
        const synced = await syncLinkedEquipmentHireBillInTx(tx, {
          companyId: company.id,
          actor,
          billId: row.billId,
          projectId: project.id,
          projectName: project.name,
          siteId: input.siteId,
          hireId: row.id,
          supplier,
          equipment: input.equipment,
          startDate: input.startDate,
          rateBasis: input.rateBasis as EquipmentRateBasis,
          ratePaise: input.ratePaise,
          durationMilli: input.durationMilli,
          startReadingMilli: input.startReadingMilli ?? null,
          endReadingMilli: input.endReadingMilli ?? null,
          amountPaise,
          reference: input.reference ?? '',
        });
        nextBillId = synced.id;
      }
    }
  } else if (
    !row.billId &&
    !input.billId &&
    supplier &&
    supplier.active &&
    BILLABLE_SUPPLIER_TYPES.has(supplier.type)
  ) {
    const postedBill = await createAndPostEquipmentHireBillInTx(tx, {
      companyId: company.id,
      actor,
      projectId: project.id,
      projectName: project.name,
      siteId: input.siteId,
      hireId: row.id,
      supplier,
      equipment: input.equipment,
      startDate: input.startDate,
      rateBasis: input.rateBasis as EquipmentRateBasis,
      ratePaise: input.ratePaise,
      durationMilli: input.durationMilli,
      startReadingMilli: input.startReadingMilli ?? null,
      endReadingMilli: input.endReadingMilli ?? null,
      reference: input.reference ?? '',
    });
    nextBillId = postedBill.id;
  }

  await tx
    .update(equipmentHires)
    .set({
      siteId: input.siteId,
      equipment: input.equipment,
      supplierId: input.supplierId,
      billId: nextBillId,
      startDate: input.startDate,
      endDate: input.endDate,
      rateBasis: input.rateBasis as typeof row.rateBasis,
      ratePaise: input.ratePaise,
      durationMilli: input.durationMilli,
      startReadingMilli: input.startReadingMilli ?? null,
      endReadingMilli: input.endReadingMilli ?? null,
      amountPaise,
      reference: input.reference,
      notes: input.notes,
      isBillable: Boolean(input.isBillable),
    })
    .where(eq(equipmentHires.id, row.id));

  if (billIdToDelete) {
    await deleteLinkedEquipmentHireBillInTx(tx, company.id, actor, billIdToDelete);
  }

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated equipment hire ${input.equipment} (${formatQuantity(input.durationMilli)} ${EQUIPMENT_DURATION_UNITS[input.rateBasis as keyof typeof EQUIPMENT_DURATION_UNITS] ?? ''}, ${formatPaise(amountPaise)})`,
  });

  const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
  return fresh!;
}

/** Deletes an unbilled equipment hire entry on a project. */
export async function deleteEquipmentHireInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  hireId: string,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and equipment hire cannot be deleted.`,
    });
  }
  const [row] = UUID_RE.test(hireId)
    ? await tx
        .select()
        .from(equipmentHires)
        .where(and(eq(equipmentHires.id, hireId), eq(equipmentHires.projectId, project.id)))
        .for('update')
    : [];
  if (!row) {
    throw new EquipmentHireError(404, { code: 'NOT_FOUND', message: 'Equipment hire not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'delete this equipment hire',
    );
    throw new EquipmentHireError(409, {
      code: 'CONFLICT',
      message: 'This equipment hire has already been billed to a client invoice.',
    });
  }

  let billIdToDelete: string | null = null;
  if (row.billId) {
    const blockReason = await findLinkedBillBlockReasonInTx(tx, row.billId, row.id);
    if (blockReason === 'settled') {
      throw new EquipmentHireError(409, {
        code: 'CONFLICT',
        message:
          "This equipment hire's supplier bill already has payments or adjustments recorded against it. Remove them before deleting this equipment hire.",
      });
    }
    if (blockReason === null) {
      billIdToDelete = row.billId;
    }
  }

  await tx.delete(equipmentHires).where(eq(equipmentHires.id, row.id));
  if (billIdToDelete) {
    await deleteLinkedEquipmentHireBillInTx(tx, company.id, actor, billIdToDelete);
  }
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'delete',
    actor,
    summary: `Deleted equipment hire ${row.equipment} (${formatPaise(row.amountPaise)})`,
  });

  const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
  return fresh!;
}

/** Toggles whether an unbilled equipment hire is billable to the client (F5.14). */
export async function toggleEquipmentHireBillableInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  hireId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  const body = (rawBody ?? {}) as { isBillable?: unknown };
  if (typeof body.isBillable !== 'boolean') {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Specify whether this equipment hire is billable.',
      fieldErrors: { isBillable: 'Specify whether this equipment hire is billable.' },
    });
  }
  const [row] = UUID_RE.test(hireId)
    ? await tx
        .select()
        .from(equipmentHires)
        .where(and(eq(equipmentHires.id, hireId), eq(equipmentHires.projectId, project.id)))
        .for('update')
    : [];
  if (!row) {
    throw new EquipmentHireError(404, { code: 'NOT_FOUND', message: 'Equipment hire not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'change billable status of this equipment hire',
    );
    throw new EquipmentHireError(409, {
      code: 'CONFLICT',
      message: 'This equipment hire is already billed and its billable flag cannot be changed.',
    });
  }
  if (body.isBillable && !project.clientId) {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Link a client to this project before marking equipment hire billable.',
      fieldErrors: {
        isBillable: 'Link a client to this project before marking equipment hire billable.',
      },
    });
  }
  if (Boolean(row.isBillable) !== body.isBillable) {
    await tx
      .update(equipmentHires)
      .set({ isBillable: body.isBillable })
      .where(eq(equipmentHires.id, row.id));
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Marked equipment hire "${row.equipment}" (${row.startDate}) as ${body.isBillable ? 'Billable' : 'Non-billable'}.`,
    });
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export interface EquipmentHireBillBackfillResult {
  checked: number;
  created: number;
  skipped: number;
  failed: number;
}

/**
 * Finds existing equipment hires that have an eligible supplier selected but no linked supplier
 * bill, and creates + posts a non-billable linked bill for each so they appear in the supplier's
 * Party Ledger and Payables. Idempotent: safe to run on every server startup.
 */
export async function backfillEquipmentHireBills(
  db: Database,
  logger?: {
    info: (obj: Record<string, unknown>, msg: string) => void;
    warn: (obj: Record<string, unknown>, msg: string) => void;
  },
): Promise<EquipmentHireBillBackfillResult> {
  const result: EquipmentHireBillBackfillResult = {
    checked: 0,
    created: 0,
    skipped: 0,
    failed: 0,
  };

  const [ownerRow] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      isOwner: users.isOwner,
      mfaEnabledAt: users.mfaEnabledAt,
      mfaRequired: users.mfaRequired,
    })
    .from(users)
    .where(eq(users.isOwner, true))
    .orderBy(asc(users.createdAt))
    .limit(1);

  const fallbackActor: AuthUser | null = ownerRow
    ? {
        id: ownerRow.id,
        email: ownerRow.email,
        displayName: ownerRow.displayName,
        mfaEnabled: Boolean(ownerRow.mfaEnabledAt),
        mfaSetupRequired: ownerRow.mfaRequired && !ownerRow.mfaEnabledAt,
        isOwner: ownerRow.isOwner,
      }
    : null;

  const companyRows = await db.select({ id: companies.id }).from(companies);
  for (const company of companyRows) {
    const candidates = await withCompany(db, company.id, (tx) =>
      tx
        .select({ id: equipmentHires.id })
        .from(equipmentHires)
        .where(and(isNotNull(equipmentHires.supplierId), isNull(equipmentHires.billId)))
        .orderBy(asc(equipmentHires.startDate), asc(equipmentHires.createdAt)),
    );

    for (const candidate of candidates) {
      result.checked += 1;
      try {
        const createdBill = await withCompany(db, company.id, async (tx) => {
          const [hire] = await tx
            .select()
            .from(equipmentHires)
            .where(eq(equipmentHires.id, candidate.id))
            .for('update');
          if (!hire || hire.billId || !hire.supplierId) return null;

          const [supplier] = await tx
            .select({
              id: parties.id,
              code: parties.code,
              name: parties.name,
              type: parties.type,
              active: parties.active,
              paymentTermsDays: parties.paymentTermsDays,
            })
            .from(parties)
            .where(eq(parties.id, hire.supplierId));
          if (!supplier || !supplier.active || !BILLABLE_SUPPLIER_TYPES.has(supplier.type)) {
            return null;
          }

          const [proj] = await tx
            .select({ id: projects.id, name: projects.name })
            .from(projects)
            .where(eq(projects.id, hire.projectId));
          if (!proj) return null;

          let actor = fallbackActor;
          if (hire.createdBy) {
            const [creator] = await tx
              .select({
                id: users.id,
                email: users.email,
                displayName: users.displayName,
                isOwner: users.isOwner,
                mfaEnabledAt: users.mfaEnabledAt,
                mfaRequired: users.mfaRequired,
              })
              .from(users)
              .where(eq(users.id, hire.createdBy))
              .limit(1);
            if (creator) {
              actor = {
                id: creator.id,
                email: creator.email,
                displayName: creator.displayName,
                mfaEnabled: Boolean(creator.mfaEnabledAt),
                mfaSetupRequired: creator.mfaRequired && !creator.mfaEnabledAt,
                isOwner: creator.isOwner,
              };
            }
          }
          if (!actor) return null;

          const postedBill = await createAndPostEquipmentHireBillInTx(tx, {
            companyId: company.id,
            actor,
            projectId: proj.id,
            projectName: proj.name,
            siteId: hire.siteId,
            hireId: hire.id,
            supplier,
            equipment: hire.equipment,
            startDate: hire.startDate,
            rateBasis: hire.rateBasis === 'hour' ? 'hour' : 'day',
            ratePaise: hire.ratePaise,
            durationMilli: hire.durationMilli,
            reference: hire.reference,
          });

          await tx
            .update(equipmentHires)
            .set({ billId: postedBill.id })
            .where(eq(equipmentHires.id, hire.id));

          return postedBill;
        });

        if (createdBill) {
          result.created += 1;
        } else {
          result.skipped += 1;
        }
      } catch (err) {
        result.failed += 1;
        logger?.warn(
          { err, companyId: company.id, hireId: candidate.id },
          'Failed to backfill supplier bill for equipment hire',
        );
      }
    }
  }

  if (result.created > 0 || result.failed > 0) {
    logger?.info(
      { ...result },
      `Equipment hire bill backfill complete: ${result.created} created, ${result.skipped} skipped, ${result.failed} failed`,
    );
  }
  return result;
}
