import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  bills,
  companies,
  dimensionValues,
  invoices,
  ledgers,
  materialMovements,
  materials,
  parties,
  pettyCashEntries,
  pettyCashFunds,
  projects,
  taxCodes,
  users,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  computeSiteStock,
  dueDateFor,
  formatPaise,
  formatQuantity,
  issueValuePaise,
  materialIssueToBillableCostItem,
  materialLabel,
  nextPettyCashVoucherNumber,
  normalizeMaterialInput,
  pettyCashVoucherPostingLines,
  receiptValuePaise,
  resolveMaterialReceiptAmounts,
  validateMaterial,
  validateMaterialIssue,
  validateMaterialReceipt,
  type Bill,
  type BillableCostItem,
  type CompanySummary,
  type IsoDate,
  type Material,
  type MaterialInput,
  type MaterialIssueInput,
  type MaterialMovement,
  type MaterialReceiptInput,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { BillError, createDraftBillInTx, deleteBillInTx, postBillInTx } from '../bills/routes';
import { ensureDefaultExpenseLedgerInTx, ensureStarterLedgerInTx } from '../chart/chart';
import {
  insertLines,
  postDraft,
  PostingError,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';
import {
  assertLinkedVoucherDeletableInTx,
  assertLinkedVoucherEditableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
import {
  billLines,
  debitNotes,
  partyNettings,
  payableRetentionReleases,
  paymentAllocations,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import { sql } from 'drizzle-orm';
import { assertBilledInvoiceNotPeriodLockedInTx } from './period-lock';
import { checkDefaultTaxCodeRefInTx } from '../tax/tax-codes';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BILLABLE_SUPPLIER_TYPES = new Set<string>([
  'supplier',
  'subcontractor',
  'labour_contractor',
  'other',
]);

interface MaterialSupplierRef {
  id: string;
  code: string;
  name: string;
  type: string;
  active: boolean;
  paymentTermsDays: number | null;
}

function wrapMaterialAccountingError(error: unknown): never {
  if (error instanceof BillError) {
    throw new MaterialError(error.status, error.body);
  }
  if (error instanceof LinkedVoucherDeleteError) {
    throw new MaterialError(error.status, {
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof PostingError) {
    throw new MaterialError(error.status, {
      code: error.code,
      message: error.message,
    });
  }
  throw error;
}

async function resolveMaterialReceiptBillNumberInTx(
  tx: Transaction,
  supplierId: string,
  movementDate: string,
  movementId: string,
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
  return `GRN-${movementDate.replace(/-/g, '')}-${movementId.slice(-6).toUpperCase()}`;
}

async function createAndPostMaterialReceiptBillInTx(
  tx: Transaction,
  params: {
    companyId: string;
    actor: AuthUser;
    projectId: string;
    projectName: string;
    siteId: string;
    movementId: string;
    supplier: MaterialSupplierRef;
    material: { code: string; name: string; unit: string };
    movementDate: string;
    quantityMilli: number;
    ratePaise: number;
    valuePaise?: number;
    reference: string;
    notes?: string;
  },
): Promise<Bill> {
  try {
    const [expenseLedger, payableLedger, supplierInvoiceNumber] = await Promise.all([
      ensureDefaultExpenseLedgerInTx(tx, params.companyId, 'material'),
      ensureStarterLedgerInTx(tx, params.companyId, 'Trade Payables'),
      resolveMaterialReceiptBillNumberInTx(
        tx,
        params.supplier.id,
        params.movementDate,
        params.movementId,
        params.reference,
      ),
    ]);
    const dueDate = dueDateFor(
      params.movementDate as IsoDate,
      params.supplier.paymentTermsDays ?? null,
    );
    const exactValuePaise =
      params.valuePaise !== undefined
        ? params.valuePaise
        : receiptValuePaise(params.quantityMilli, params.ratePaise);
    const useQuantityRate =
      params.quantityMilli > 0 &&
      params.ratePaise > 0 &&
      receiptValuePaise(params.quantityMilli, params.ratePaise) === exactValuePaise;
    const lineQuantityMilli = useQuantityRate ? params.quantityMilli : 1000;
    const lineRatePaise = useQuantityRate ? params.ratePaise : exactValuePaise;

    const label = materialLabel(params.material);
    const trimmedNotes = params.notes?.trim() ?? '';
    const detailPart =
      params.quantityMilli > 0
        ? ` (${formatQuantity(params.quantityMilli)} ${params.material.unit}${useQuantityRate ? ` @ ${formatPaise(params.ratePaise)}/${params.material.unit}` : ''})`
        : '';
    const description = `${label}${trimmedNotes ? ` — ${trimmedNotes}` : ''}${detailPart}`;
    const refText = params.reference.trim() ? ` (GRN ${params.reference.trim()})` : '';
    const narration = `Material purchase${refText}: ${params.material.name}${trimmedNotes ? ` — ${trimmedNotes}` : ''}${detailPart} — ${params.projectName}`;

    const draft = await createDraftBillInTx(tx, params.companyId, params.actor, {
      partyId: params.supplier.id,
      supplierInvoiceNumber,
      invoiceDate: params.movementDate,
      dueDate,
      narration,
      tdsSection: '',
      tdsRateBp: 0,
      allowDuplicate: true,
      lines: [
        {
          description,
          ledgerId: expenseLedger.id,
          quantityMilli: lineQuantityMilli,
          ratePaise: lineRatePaise,
          taxRate: 0,
          projectId: params.projectId,
          siteId: params.siteId,
          costCategory: 'material',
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
    wrapMaterialAccountingError(error);
  }
}

async function createPostedMaterialPaymentInTx(
  tx: Transaction,
  params: {
    companyId: string;
    actor: AuthUser;
    projectId: string;
    projectName: string;
    siteId: string;
    material: { code: string; name: string; unit: string };
    movementDate: string;
    valuePaise: number;
    reference: string;
    notes: string;
    paidFromLedgerId: string | null;
    pettyCashFund: {
      id: string;
      name: string;
      ledgerId: string;
      custodianId: string;
    } | null;
  },
): Promise<{
  paidFromLedgerId: string;
  pettyCashFundId: string | null;
  pettyCashEntryId: string | null;
  voucherId: string;
  voucherNumber: string | null;
}> {
  try {
    const expenseLedger = await ensureDefaultExpenseLedgerInTx(tx, params.companyId, 'material');
    const trimmedNotes = params.notes.trim();
    const desc = trimmedNotes ? `${params.material.name} — ${trimmedNotes}` : params.material.name;
    const targetLedgerId = params.pettyCashFund
      ? params.pettyCashFund.ledgerId
      : params.paidFromLedgerId!;

    const voucherId = uuidv7();
    let entryNumber: string | null = null;
    let entryId: string | null = null;

    if (params.pettyCashFund) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-voucher-seq:${params.companyId}`}))`,
      );
      const existingNumbers = await tx
        .select({ entryNumber: pettyCashEntries.entryNumber })
        .from(pettyCashEntries)
        .where(eq(pettyCashEntries.entryType, 'expense'));
      entryNumber = nextPettyCashVoucherNumber(existingNumbers.map((r) => r.entryNumber));
    }

    const voucherNarration = params.pettyCashFund
      ? `${entryNumber} · Petty cash (${params.pettyCashFund.name}): ${desc} — ${params.projectName}`
      : `Material purchase: ${desc}${params.reference ? ` (${params.reference})` : ''} — ${params.projectName}`;

    await tx.insert(vouchers).values({
      id: voucherId,
      companyId: params.companyId,
      type: 'payment',
      status: 'draft',
      voucherDate: params.movementDate,
      narration: voucherNarration,
      createdBy: params.actor.id,
    });

    await insertLines(
      tx,
      params.companyId,
      voucherId,
      params.pettyCashFund
        ? pettyCashVoucherPostingLines({
            fundLedgerId: params.pettyCashFund.ledgerId,
            expenseLedgerId: expenseLedger.id,
            amountPaise: params.valuePaise,
            partyId: null,
            custodianId: params.pettyCashFund.custodianId,
            departmentId: null,
            projectId: params.projectId,
            siteId: params.siteId,
          })
        : [
            {
              ledgerId: expenseLedger.id,
              debitPaise: params.valuePaise,
              creditPaise: 0,
              dimensions: { project: params.projectId, site: params.siteId },
              partyId: null,
            },
            {
              ledgerId: targetLedgerId,
              debitPaise: 0,
              creditPaise: params.valuePaise,
              dimensions: {},
              partyId: null,
            },
          ],
    );

    const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
    const voucherNumber = await postDraft(
      tx,
      draft!,
      params.actor,
      { number: '' },
      { system: true },
    );

    if (params.pettyCashFund && entryNumber) {
      entryId = uuidv7();
      await tx.insert(pettyCashEntries).values({
        id: entryId,
        companyId: params.companyId,
        fundId: params.pettyCashFund.id,
        entryType: 'expense',
        spendKind: 'site_expense',
        entryNumber,
        entryDate: params.movementDate,
        amountPaise: params.valuePaise,
        reference: params.reference,
        payeeName: '',
        partyId: null,
        categoryId: null,
        expenseLedgerId: expenseLedger.id,
        description: desc,
        narration: voucherNarration,
        departmentId: null,
        projectId: params.projectId,
        siteId: params.siteId,
        costCategory: 'material',
        billableStatus: 'non_billable',
        clientId: null,
        voucherId,
        createdBy: params.actor.id,
      });
    }

    return {
      paidFromLedgerId: targetLedgerId,
      pettyCashFundId: params.pettyCashFund?.id ?? null,
      pettyCashEntryId: entryId,
      voucherId,
      voucherNumber,
    };
  } catch (error) {
    wrapMaterialAccountingError(error);
  }
}

export class MaterialError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const toMaterial = (
  row: typeof materials.$inferSelect,
  tc?: { code: string; name: string } | null,
): Material => ({
  id: row.id,
  code: row.code,
  name: row.name,
  unit: row.unit,
  defaultTaxCodeId: row.defaultTaxCodeId ?? null,
  defaultTaxCodeCode: tc?.code ?? null,
  defaultTaxCodeName: tc?.name ?? null,
  active: row.active,
});

export async function listMaterialsInTx(tx: Transaction): Promise<Material[]> {
  const rows = await tx
    .select({
      row: materials,
      tcCode: taxCodes.code,
      tcName: taxCodes.name,
    })
    .from(materials)
    .leftJoin(taxCodes, eq(materials.defaultTaxCodeId, taxCodes.id))
    .orderBy(asc(materials.code));
  return rows.map(({ row, tcCode, tcName }) =>
    toMaterial(row, tcCode && tcName ? { code: tcCode, name: tcName } : null),
  );
}

export async function createMaterialInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  rawBody: unknown,
): Promise<Material> {
  const body = (rawBody ?? {}) as Partial<MaterialInput>;
  const input = normalizeMaterialInput({
    code: String(body.code ?? ''),
    name: String(body.name ?? ''),
    unit: String(body.unit ?? ''),
    defaultTaxCodeId: body.defaultTaxCodeId ? String(body.defaultTaxCodeId) : null,
  });
  const existing = await tx
    .select({ id: materials.id, code: materials.code })
    .from(materials)
    .where(eq(materials.code, input.code));
  const fieldErrors = validateMaterial(input, existing);
  const { error: taxError, taxCode } = await checkDefaultTaxCodeRefInTx(tx, input.defaultTaxCodeId);
  if (taxError) fieldErrors.defaultTaxCodeId = taxError;
  if (Object.keys(fieldErrors).length > 0) {
    throw new MaterialError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }
  const id = uuidv7();
  const [row] = await tx
    .insert(materials)
    .values({ id, companyId: company.id, ...input })
    .returning();
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'company',
    entityId: company.id,
    action: 'create',
    actor,
    summary: `Added material ${input.code} · ${input.name} (${input.unit}).`,
  });
  return toMaterial(row!, taxCode);
}

/** Updates an existing material's name, unit, default tax code, or active status. */
export async function updateMaterialInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  materialId: string,
  rawBody: unknown,
): Promise<Material | null> {
  if (!UUID_RE.test(materialId)) return null;
  const [current] = await tx
    .select()
    .from(materials)
    .where(eq(materials.id, materialId))
    .for('update');
  if (!current) return null;

  const body = (rawBody ?? {}) as Partial<MaterialInput> & { active?: unknown };
  const input = normalizeMaterialInput({
    code: current.code,
    name: body.name !== undefined ? String(body.name) : current.name,
    unit: body.unit !== undefined ? String(body.unit) : current.unit,
    defaultTaxCodeId:
      body.defaultTaxCodeId !== undefined
        ? body.defaultTaxCodeId
          ? String(body.defaultTaxCodeId)
          : null
        : current.defaultTaxCodeId,
  });
  const nextActive = typeof body.active === 'boolean' ? body.active : current.active;

  const fieldErrors = validateMaterial(input, []);
  const { error: taxError, taxCode } = await checkDefaultTaxCodeRefInTx(
    tx,
    input.defaultTaxCodeId,
    current.defaultTaxCodeId,
  );
  if (taxError) fieldErrors.defaultTaxCodeId = taxError;
  if (Object.keys(fieldErrors).length > 0) {
    throw new MaterialError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const [updated] = await tx
    .update(materials)
    .set({
      name: input.name,
      unit: input.unit,
      defaultTaxCodeId: input.defaultTaxCodeId,
      active: nextActive,
    })
    .where(eq(materials.id, current.id))
    .returning();
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'company',
    entityId: company.id,
    action: 'edit',
    actor,
    summary: `Updated material ${current.code} · ${input.name} (${input.unit}).`,
  });
  return toMaterial(updated!, taxCode);
}

const materialPaidFromLedgerAlias = alias(ledgers, 'material_paid_from_ledger');
const materialVoucherAlias = alias(vouchers, 'material_movement_voucher');

/** Loads material movements for the given projects, newest first. */
export async function loadMaterialMovementsByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, MaterialMovement[]>> {
  const result = new Map<string, MaterialMovement[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: materialMovements,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      materialCode: materials.code,
      materialName: materials.name,
      unit: materials.unit,
      supplierCode: parties.code,
      supplierName: parties.name,
      billNumber: bills.supplierInvoiceNumber,
      paidFromLedgerName: materialPaidFromLedgerAlias.name,
      pettyCashFundName: pettyCashFunds.name,
      voucherNumber: materialVoucherAlias.number,
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(materialMovements)
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .leftJoin(parties, eq(parties.id, materialMovements.supplierId))
    .leftJoin(bills, eq(bills.id, materialMovements.billId))
    .leftJoin(
      materialPaidFromLedgerAlias,
      eq(materialPaidFromLedgerAlias.id, materialMovements.paidFromLedgerId),
    )
    .leftJoin(pettyCashFunds, eq(pettyCashFunds.id, materialMovements.pettyCashFundId))
    .leftJoin(materialVoucherAlias, eq(materialVoucherAlias.id, materialMovements.voucherId))
    .leftJoin(invoices, eq(invoices.id, materialMovements.billedInvoiceId))
    .where(inArray(materialMovements.projectId, [...projectIds]))
    .orderBy(
      desc(materialMovements.movementDate),
      desc(materialMovements.createdAt),
      desc(materialMovements.id),
    );
  for (const r of rows) {
    const list = result.get(r.row.projectId) ?? [];
    list.push({
      id: r.row.id,
      projectId: r.row.projectId,
      siteId: r.row.siteId,
      siteCode: r.siteCode,
      siteName: r.siteName,
      materialId: r.row.materialId,
      materialCode: r.materialCode,
      materialName: r.materialName,
      unit: r.unit,
      kind: r.row.kind === 'issue' ? 'issue' : 'receipt',
      movementDate: r.row.movementDate as IsoDate,
      quantityMilli: r.row.quantityMilli,
      ratePaise: r.row.ratePaise,
      valuePaise: r.row.valuePaise,
      supplierId: r.row.supplierId,
      supplierName:
        r.supplierCode && r.supplierName ? `${r.supplierCode} · ${r.supplierName}` : null,
      billId: r.row.billId,
      billNumber: r.billNumber ?? null,
      paidFromLedgerId: r.row.paidFromLedgerId ?? null,
      paidFromLedgerName: r.paidFromLedgerName ?? null,
      pettyCashFundId: r.row.pettyCashFundId ?? null,
      pettyCashFundName: r.pettyCashFundName ?? null,
      pettyCashEntryId: r.row.pettyCashEntryId ?? null,
      voucherId: r.row.voucherId ?? null,
      voucherNumber: r.voucherNumber ?? null,
      reference: r.row.reference,
      activity: r.row.activity,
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

const materialClientAlias = alias(parties, 'material_project_client');

/** Lists material issue items & billable direct receipts for BillableCosts / Period Billing. */
export async function listBillableMaterialIssueItemsInTx(
  tx: Transaction,
  options?: { movementIds?: readonly string[]; assignedProjects?: ReadonlySet<string> | null },
): Promise<BillableCostItem[]> {
  if (options?.movementIds && options.movementIds.length === 0) return [];
  const conditions = [
    or(
      eq(materialMovements.kind, 'issue'),
      and(eq(materialMovements.kind, 'receipt'), eq(materialMovements.isBillable, true)),
    ),
  ];
  if (options?.movementIds) {
    conditions.push(inArray(materialMovements.id, [...options.movementIds]));
  }
  if (options?.assignedProjects) {
    const allowedIds = [...options.assignedProjects];
    if (allowedIds.length === 0) return [];
    conditions.push(inArray(materialMovements.projectId, allowedIds));
  }
  const rows = await tx
    .select({
      row: materialMovements,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      materialCode: materials.code,
      materialName: materials.name,
      unit: materials.unit,
      supplierCode: parties.code,
      supplierName: parties.name,
      projectCode: projects.code,
      projectName: projects.name,
      clientId: projects.clientId,
      clientCode: materialClientAlias.code,
      clientName: materialClientAlias.name,
      billNumber: bills.supplierInvoiceNumber,
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(materialMovements)
    .innerJoin(projects, eq(projects.id, materialMovements.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .leftJoin(parties, eq(parties.id, materialMovements.supplierId))
    .leftJoin(materialClientAlias, eq(materialClientAlias.id, projects.clientId))
    .leftJoin(bills, eq(bills.id, materialMovements.billId))
    .leftJoin(invoices, eq(invoices.id, materialMovements.billedInvoiceId))
    .where(and(...conditions));

  const items: BillableCostItem[] = [];
  for (const r of rows) {
    const movement: MaterialMovement = {
      id: r.row.id,
      projectId: r.row.projectId,
      siteId: r.row.siteId,
      siteCode: r.siteCode,
      siteName: r.siteName,
      materialId: r.row.materialId,
      materialCode: r.materialCode,
      materialName: r.materialName,
      unit: r.unit,
      kind: r.row.kind === 'issue' ? 'issue' : 'receipt',
      movementDate: r.row.movementDate as IsoDate,
      quantityMilli: r.row.quantityMilli,
      ratePaise: r.row.ratePaise,
      valuePaise: r.row.valuePaise,
      supplierId: r.row.supplierId,
      supplierName:
        r.supplierCode && r.supplierName ? `${r.supplierCode} · ${r.supplierName}` : null,
      billId: r.row.billId,
      billNumber: r.billNumber ?? null,
      reference: r.row.reference,
      activity: r.row.activity,
      notes: r.row.notes,
      isBillable: Boolean(r.row.isBillable),
      billedInvoiceId: r.row.billedInvoiceId ?? null,
      billedInvoiceNumber: r.billedInvoiceNumber ?? null,
      createdAt: r.row.createdAt.toISOString(),
    };
    const item = materialIssueToBillableCostItem(movement, {
      name: r.projectName,
      clientId: r.clientId,
      clientName: r.clientCode && r.clientName ? `${r.clientCode} · ${r.clientName}` : null,
    });
    if (item) items.push(item);
  }
  return items;
}

function assertOpen(project: ProjectDetail) {
  if (project.status === 'closed') {
    throw new MaterialError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot record material movements.`,
    });
  }
}

function validationFailed(fieldErrors: Record<string, string>): never {
  throw new MaterialError(400, {
    code: 'VALIDATION_FAILED',
    message: 'Check the highlighted fields.',
    fieldErrors,
  });
}

/**
 * Records a material receipt or direct site purchase.
 * - With an active supplier: auto-posts a linked supplier bill.
 * - With a petty cash fund or cash/bank ledger: auto-posts a payment voucher (and petty cash entry).
 * - With `quantityMilli = 0` or `isBillable = true`: treated as direct project cost / billable item
 *   without accumulating unissued site stock.
 */
export async function recordMaterialReceiptInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  assertOpen(project);
  const body = (rawBody ?? {}) as Partial<MaterialReceiptInput>;
  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(body.siteId ?? ''),
  );
  const rawQty =
    body.quantityMilli === undefined || body.quantityMilli === null
      ? 0
      : Number(body.quantityMilli);
  const input: MaterialReceiptInput = {
    siteId: resolvedSite.siteId,
    materialId: String(body.materialId ?? ''),
    movementDate: String(body.movementDate ?? ''),
    quantityMilli: rawQty,
    ratePaise:
      body.ratePaise !== undefined && body.ratePaise !== null ? Number(body.ratePaise) : null,
    valuePaise:
      body.valuePaise !== undefined && body.valuePaise !== null ? Number(body.valuePaise) : null,
    supplierId: typeof body.supplierId === 'string' && body.supplierId ? body.supplierId : null,
    paidFromLedgerId:
      typeof body.paidFromLedgerId === 'string' && body.paidFromLedgerId
        ? body.paidFromLedgerId
        : null,
    pettyCashFundId:
      typeof body.pettyCashFundId === 'string' && body.pettyCashFundId
        ? body.pettyCashFundId
        : null,
    billId: typeof body.billId === 'string' && body.billId ? body.billId : null,
    reference: String(body.reference ?? '').trim(),
    notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    isBillable: Boolean(body.isBillable),
  };
  const materialRows = UUID_RE.test(input.materialId)
    ? await tx.select().from(materials).where(eq(materials.id, input.materialId))
    : [];
  const fieldErrors = validateMaterialReceipt(input, resolvedSite.sites, materialRows);

  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking materials billable.';
  }

  let supplier: MaterialSupplierRef | null = null;
  let bill: { id: string; partyId: string; supplierInvoiceNumber: string } | null = null;
  let pettyCashFund: {
    id: string;
    name: string;
    ledgerId: string;
    custodianId: string;
    active: boolean;
  } | null = null;
  let paidFromLedgerId: string | null = input.paidFromLedgerId ?? null;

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
  if (input.pettyCashFundId) {
    const [fund] = UUID_RE.test(input.pettyCashFundId)
      ? await tx
          .select({
            id: pettyCashFunds.id,
            name: pettyCashFunds.name,
            ledgerId: pettyCashFunds.ledgerId,
            custodianId: pettyCashFunds.custodianId,
            active: pettyCashFunds.active,
          })
          .from(pettyCashFunds)
          .where(eq(pettyCashFunds.id, input.pettyCashFundId))
      : [];
    if (!fund) fieldErrors.pettyCashFundId = 'Petty cash fund not found.';
    else if (!fund.active) fieldErrors.pettyCashFundId = 'This petty cash fund is inactive.';
    else {
      pettyCashFund = fund;
      paidFromLedgerId = fund.ledgerId;
    }
  } else if (paidFromLedgerId) {
    const [ledger] = UUID_RE.test(paidFromLedgerId)
      ? await tx
          .select({ id: ledgers.id, nature: ledgers.nature })
          .from(ledgers)
          .where(eq(ledgers.id, paidFromLedgerId))
      : [];
    if (!ledger || ledger.nature !== 'asset') {
      fieldErrors.paidFromLedgerId = 'Choose a valid cash or bank account.';
    }
  }

  if (Object.keys(fieldErrors).length > 0) validationFailed(fieldErrors);

  const material = materialRows[0]!;
  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const resolved = resolveMaterialReceiptAmounts(input);
  const movementId = uuidv7();
  let linkedBill: { id: string; supplierInvoiceNumber: string } | null = bill;
  let paymentMeta: {
    paidFromLedgerId: string;
    pettyCashFundId: string | null;
    pettyCashEntryId: string | null;
    voucherId: string;
    voucherNumber: string | null;
  } | null = null;

  if (!linkedBill && supplier && supplier.active && BILLABLE_SUPPLIER_TYPES.has(supplier.type)) {
    linkedBill = await createAndPostMaterialReceiptBillInTx(tx, {
      companyId: company.id,
      actor,
      projectId: project.id,
      projectName: project.name,
      siteId: site.id,
      movementId,
      supplier,
      material: { code: material.code, name: material.name, unit: material.unit },
      movementDate: input.movementDate,
      quantityMilli: resolved.quantityMilli,
      ratePaise: resolved.ratePaise,
      valuePaise: resolved.valuePaise,
      reference: input.reference ?? '',
      notes: input.notes ?? '',
    });
  } else if (pettyCashFund || paidFromLedgerId) {
    paymentMeta = await createPostedMaterialPaymentInTx(tx, {
      companyId: company.id,
      actor,
      projectId: project.id,
      projectName: project.name,
      siteId: site.id,
      material: { code: material.code, name: material.name, unit: material.unit },
      movementDate: input.movementDate,
      valuePaise: resolved.valuePaise,
      reference: input.reference ?? '',
      notes: input.notes ?? '',
      paidFromLedgerId,
      pettyCashFund,
    });
  }

  await tx.insert(materialMovements).values({
    id: movementId,
    companyId: company.id,
    projectId: project.id,
    siteId: site.id,
    materialId: material.id,
    kind: 'receipt',
    movementDate: input.movementDate,
    quantityMilli: resolved.quantityMilli,
    ratePaise: resolved.ratePaise,
    valuePaise: resolved.valuePaise,
    supplierId: supplier?.id ?? null,
    billId: linkedBill?.id ?? null,
    paidFromLedgerId: paymentMeta?.paidFromLedgerId ?? null,
    pettyCashFundId: paymentMeta?.pettyCashFundId ?? null,
    pettyCashEntryId: paymentMeta?.pettyCashEntryId ?? null,
    voucherId: paymentMeta?.voucherId ?? null,
    reference: input.reference ?? '',
    notes: input.notes ?? '',
    isBillable: Boolean(input.isBillable),
    createdBy: actor.id,
  });

  const qtyText =
    resolved.quantityMilli > 0
      ? `${formatQuantity(resolved.quantityMilli)} ${material.unit} of `
      : '';
  const sourceText = supplier
    ? ` from ${supplier.name}`
    : pettyCashFund
      ? ` via petty cash ${pettyCashFund.name}`
      : paymentMeta
        ? ` via voucher ${paymentMeta.voucherNumber ?? ''}`
        : '';
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Recorded ${qtyText}${materialLabel(material)} at ${site.code} worth ${formatPaise(resolved.valuePaise)}${sourceText}${linkedBill ? ` against bill ${linkedBill.supplierInvoiceNumber}` : ''}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Issues material from site stock to the project at weighted-average value (project material cost). */
export async function recordMaterialIssueInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  assertOpen(project);
  const body = (rawBody ?? {}) as Partial<MaterialIssueInput>;
  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(body.siteId ?? ''),
  );
  const input: MaterialIssueInput = {
    siteId: resolvedSite.siteId,
    materialId: String(body.materialId ?? ''),
    movementDate: String(body.movementDate ?? ''),
    quantityMilli: Number(body.quantityMilli),
    activity: String(body.activity ?? '').trim(),
    notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    isBillable: Boolean(body.isBillable),
  };
  const [material] = UUID_RE.test(input.materialId)
    ? await tx.select().from(materials).where(eq(materials.id, input.materialId)).for('update')
    : [];
  if (!material) input.materialId = '';
  // Stock is recomputed after locking the material so concurrent issues cannot overdraw it.
  const siteInProject = resolvedSite.sites.some((s) => s.id === input.siteId);
  const movementRows =
    material && siteInProject
      ? await tx
          .select()
          .from(materialMovements)
          .where(
            and(
              eq(materialMovements.siteId, input.siteId),
              eq(materialMovements.materialId, material.id),
            ),
          )
      : [];
  const stock = computeSiteStock(
    movementRows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      siteId: row.siteId,
      siteCode: '',
      siteName: '',
      materialId: row.materialId,
      materialCode: material!.code,
      materialName: material!.name,
      unit: material!.unit,
      kind: row.kind === 'issue' ? 'issue' : 'receipt',
      movementDate: row.movementDate as IsoDate,
      quantityMilli: row.quantityMilli,
      ratePaise: row.ratePaise,
      valuePaise: row.valuePaise,
      supplierId: null,
      supplierName: null,
      billId: null,
      reference: '',
      activity: '',
      notes: '',
      createdAt: row.createdAt.toISOString(),
    })),
  );
  const fieldErrors = validateMaterialIssue(input, resolvedSite.sites, stock);
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable =
      'Link a client to this project before marking material issues billable.';
  }
  if (Object.keys(fieldErrors).length > 0) validationFailed(fieldErrors);

  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const position = stock[0]!;
  const valuePaise = issueValuePaise(position, input.quantityMilli);
  await tx.insert(materialMovements).values({
    id: uuidv7(),
    companyId: company.id,
    projectId: project.id,
    siteId: site.id,
    materialId: material!.id,
    kind: 'issue',
    movementDate: input.movementDate,
    quantityMilli: input.quantityMilli,
    ratePaise: position.averageRatePaise,
    valuePaise,
    activity: input.activity,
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
    summary: `Issued ${formatQuantity(input.quantityMilli)} ${material!.unit} of ${materialLabel(material!)} at ${site.code} for ${input.activity} worth ${formatPaise(valuePaise)}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Toggles whether an unbilled material issue or receipt is billable to the client (F5.14). */
export async function toggleMaterialIssueBillableInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  movementId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  const body = (rawBody ?? {}) as { isBillable?: unknown };
  if (typeof body.isBillable !== 'boolean') {
    validationFailed({ isBillable: 'Specify whether this material entry is billable.' });
  }
  const [row] = UUID_RE.test(movementId)
    ? await tx
        .select()
        .from(materialMovements)
        .where(
          and(eq(materialMovements.id, movementId), eq(materialMovements.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) {
    throw new MaterialError(404, { code: 'NOT_FOUND', message: 'Material movement not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'change billable status of this material entry',
    );
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This material entry is already billed and its billable flag cannot be changed.',
    });
  }
  if (body.isBillable && !project.clientId) {
    validationFailed({
      isBillable: 'Link a client to this project before marking materials billable.',
    });
  }
  if (row.kind === 'receipt' && body.isBillable && !row.isBillable && row.quantityMilli > 0) {
    const others = await tx
      .select({
        kind: materialMovements.kind,
        quantityMilli: materialMovements.quantityMilli,
        isBillable: materialMovements.isBillable,
      })
      .from(materialMovements)
      .where(
        and(
          eq(materialMovements.siteId, row.siteId),
          eq(materialMovements.materialId, row.materialId),
          ne(materialMovements.id, row.id),
        ),
      );
    const remaining = others.reduce((sum, m) => {
      if (m.kind === 'receipt') {
        return sum + (m.quantityMilli > 0 && !m.isBillable ? m.quantityMilli : 0);
      }
      return sum - m.quantityMilli;
    }, 0);
    if (remaining < 0) {
      throw new MaterialError(409, {
        code: 'CONFLICT',
        message:
          'Cannot mark this receipt billable directly because some of its stock has already been issued. Mark the issued entries billable instead.',
      });
    }
  }
  if (Boolean(row.isBillable) !== body.isBillable) {
    await tx
      .update(materialMovements)
      .set({ isBillable: body.isBillable })
      .where(eq(materialMovements.id, row.id));
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Marked material ${row.kind} "${row.activity || row.notes || row.movementDate}" on ${row.movementDate} as ${body.isBillable ? 'Billable' : 'Non-billable'}.`,
    });
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Updates a material movement (receipt or issue), syncing any auto-linked GRN supplier bill. */
export async function updateMaterialMovementInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  movementId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  assertOpen(project);
  const [row] = UUID_RE.test(movementId)
    ? await tx
        .select()
        .from(materialMovements)
        .where(
          and(eq(materialMovements.id, movementId), eq(materialMovements.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) {
    throw new MaterialError(404, { code: 'NOT_FOUND', message: 'Material movement not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'edit this material movement',
    );
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This material movement is already billed to a client invoice and cannot be edited.',
    });
  }

  const body = (rawBody ?? {}) as {
    movementDate?: string;
    quantityMilli?: number | null;
    ratePaise?: number | null;
    valuePaise?: number | null;
    supplierId?: string | null;
    paidFromLedgerId?: string | null;
    pettyCashFundId?: string | null;
    reference?: string;
    activity?: string;
    notes?: string;
    isBillable?: boolean;
  };
  const nextDate = body.movementDate?.trim() || row.movementDate;
  const nextQty =
    body.quantityMilli !== undefined
      ? body.quantityMilli === null
        ? 0
        : Number(body.quantityMilli)
      : row.quantityMilli;
  const nextSupplierId =
    row.kind === 'receipt'
      ? body.supplierId !== undefined
        ? body.supplierId || null
        : row.supplierId
      : null;
  const requestedPettyCashFundId =
    row.kind === 'receipt'
      ? body.pettyCashFundId !== undefined
        ? body.pettyCashFundId || null
        : body.supplierId !== undefined && body.supplierId
          ? null
          : body.paidFromLedgerId !== undefined && body.paidFromLedgerId !== row.paidFromLedgerId
            ? null
            : row.pettyCashFundId
      : null;
  const requestedPaidFromLedgerId =
    row.kind === 'receipt'
      ? body.paidFromLedgerId !== undefined
        ? body.paidFromLedgerId || null
        : body.supplierId !== undefined && body.supplierId
          ? null
          : body.pettyCashFundId !== undefined && !body.pettyCashFundId
            ? null
            : row.paidFromLedgerId
      : null;
  const nextRef = body.reference !== undefined ? body.reference.trim() : row.reference;
  const nextActivity = body.activity !== undefined ? body.activity.trim() : row.activity;
  const nextNotes = body.notes !== undefined ? body.notes.trim() : row.notes;
  const nextIsBillable =
    typeof body.isBillable === 'boolean' ? body.isBillable : Boolean(row.isBillable);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    validationFailed({ movementDate: 'Enter a valid date.' });
  }
  if (row.kind === 'issue' && (!Number.isInteger(nextQty) || nextQty <= 0)) {
    validationFailed({ quantityMilli: 'Enter a quantity greater than zero.' });
  }
  if (row.kind === 'receipt' && (!Number.isInteger(nextQty) || nextQty < 0)) {
    validationFailed({ quantityMilli: 'Enter a valid quantity of zero or more.' });
  }
  if (
    row.kind === 'receipt' &&
    nextSupplierId &&
    (requestedPaidFromLedgerId || requestedPettyCashFundId)
  ) {
    validationFailed({
      supplierId: 'Choose either a supplier or a cash/bank account, not both.',
    });
  }
  if (nextIsBillable && !project.clientId) {
    validationFailed({
      isBillable: 'Link a client to this project before marking materials billable.',
    });
  }

  let nextRate = row.ratePaise;
  let nextValuePaise: number;
  if (row.kind === 'receipt') {
    const resolvedAmounts = resolveMaterialReceiptAmounts({
      quantityMilli: nextQty,
      ratePaise:
        body.ratePaise !== undefined
          ? body.ratePaise
          : body.valuePaise !== undefined
            ? null
            : row.ratePaise,
      valuePaise:
        body.valuePaise !== undefined
          ? body.valuePaise
          : body.ratePaise !== undefined
            ? null
            : row.valuePaise,
    });
    if (!Number.isSafeInteger(resolvedAmounts.valuePaise) || resolvedAmounts.valuePaise <= 0) {
      validationFailed({ valuePaise: 'Enter an amount greater than zero.' });
    }
    nextRate = resolvedAmounts.ratePaise;
    nextValuePaise = resolvedAmounts.valuePaise;
  } else {
    nextValuePaise = Math.round((nextQty * nextRate) / 1000);
  }

  const [material] = await tx
    .select()
    .from(materials)
    .where(eq(materials.id, row.materialId))
    .for('update');
  if (!material) {
    throw new MaterialError(404, { code: 'NOT_FOUND', message: 'Material not found.' });
  }

  // Verify stock does not go negative with the new quantity / billability.
  const otherMovements = await tx
    .select({
      kind: materialMovements.kind,
      quantityMilli: materialMovements.quantityMilli,
      isBillable: materialMovements.isBillable,
    })
    .from(materialMovements)
    .where(
      and(
        eq(materialMovements.siteId, row.siteId),
        eq(materialMovements.materialId, row.materialId),
        ne(materialMovements.id, row.id),
      ),
    );
  const balanceWithout = otherMovements.reduce((sum, m) => {
    if (m.kind === 'receipt') {
      return sum + (m.quantityMilli > 0 && !m.isBillable ? m.quantityMilli : 0);
    }
    return sum - m.quantityMilli;
  }, 0);
  const rowStockDelta =
    row.kind === 'receipt' ? (nextQty > 0 && !nextIsBillable ? nextQty : 0) : -nextQty;
  const nextBalance = balanceWithout + rowStockDelta;
  if (nextBalance < 0) {
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This change would make site stock negative. Check later issues of this material.',
    });
  }

  let nextBillId = row.billId;
  let nextPaidFromLedgerId = row.paidFromLedgerId;
  let nextPettyCashFundId = row.pettyCashFundId;
  let nextPettyCashEntryId = row.pettyCashEntryId;
  let nextVoucherId = row.voucherId;

  if (row.kind === 'receipt') {
    const wantsPayment = Boolean(requestedPettyCashFundId || requestedPaidFromLedgerId);
    const wantsSupplier = Boolean(nextSupplierId);

    // If switching away from existing bill or clearing supplier
    if (row.billId && !wantsSupplier) {
      const [alloc, dn, netting, rel] = await Promise.all([
        tx
          .select({ id: paymentAllocations.id })
          .from(paymentAllocations)
          .where(eq(paymentAllocations.billId, row.billId))
          .limit(1),
        tx
          .select({ id: debitNotes.id })
          .from(debitNotes)
          .where(eq(debitNotes.billId, row.billId))
          .limit(1),
        tx
          .select({ id: partyNettings.id })
          .from(partyNettings)
          .where(eq(partyNettings.billId, row.billId))
          .limit(1),
        tx
          .select({ id: payableRetentionReleases.id })
          .from(payableRetentionReleases)
          .where(eq(payableRetentionReleases.billId, row.billId))
          .limit(1),
      ]);
      if (alloc.length > 0 || dn.length > 0 || netting.length > 0 || rel.length > 0) {
        throw new MaterialError(409, {
          code: 'CONFLICT',
          message:
            "This material entry's supplier bill already has payments or adjustments recorded against it and cannot be removed.",
        });
      }
      try {
        await deleteBillInTx(tx, company.id, row.billId, actor);
      } catch (err) {
        wrapMaterialAccountingError(err);
      }
      nextBillId = null;
    }

    // If existing voucher/petty cash entry must be removed because source changed or cleared
    const sourcePaymentChanged =
      !wantsPayment ||
      requestedPettyCashFundId !== row.pettyCashFundId ||
      requestedPaidFromLedgerId !== row.paidFromLedgerId;
    if ((row.voucherId || row.pettyCashEntryId) && sourcePaymentChanged) {
      try {
        if (row.voucherId) {
          await assertLinkedVoucherDeletableInTx(tx, row.voucherId);
        }
        if (row.pettyCashEntryId) {
          await tx.delete(pettyCashEntries).where(eq(pettyCashEntries.id, row.pettyCashEntryId));
        }
        if (row.voucherId) {
          await deleteLinkedVoucherInTx(tx, row.voucherId);
        }
      } catch (err) {
        wrapMaterialAccountingError(err);
      }
      nextPaidFromLedgerId = null;
      nextPettyCashFundId = null;
      nextPettyCashEntryId = null;
      nextVoucherId = null;
    }

    // Update or create supplier bill
    if (wantsSupplier) {
      const [sup] = UUID_RE.test(nextSupplierId!)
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
            .where(eq(parties.id, nextSupplierId!))
        : [];
      if (nextBillId && sup) {
        const [alloc, dn, netting, rel] = await Promise.all([
          tx
            .select({ id: paymentAllocations.id })
            .from(paymentAllocations)
            .where(eq(paymentAllocations.billId, nextBillId))
            .limit(1),
          tx
            .select({ id: debitNotes.id })
            .from(debitNotes)
            .where(eq(debitNotes.billId, nextBillId))
            .limit(1),
          tx
            .select({ id: partyNettings.id })
            .from(partyNettings)
            .where(eq(partyNettings.billId, nextBillId))
            .limit(1),
          tx
            .select({ id: payableRetentionReleases.id })
            .from(payableRetentionReleases)
            .where(eq(payableRetentionReleases.billId, nextBillId))
            .limit(1),
        ]);
        if (alloc.length > 0 || dn.length > 0 || netting.length > 0 || rel.length > 0) {
          throw new MaterialError(409, {
            code: 'CONFLICT',
            message:
              "This material entry's supplier bill already has payments or adjustments recorded against it and cannot be changed.",
          });
        }
        const [bill] = await tx.select().from(bills).where(eq(bills.id, nextBillId)).for('update');
        if (bill && bill.voucherId) {
          try {
            await assertLinkedVoucherEditableInTx(tx, bill.voucherId, nextDate);
            const [voucher] = await tx
              .select()
              .from(vouchers)
              .where(eq(vouchers.id, bill.voucherId));
            if (voucher) {
              await validatePeriodAndYearForPosting(
                tx,
                { ...voucher, voucherDate: nextDate },
                { system: true },
              );
              const [expenseLedger, payableLedger, supplierInvoiceNumber] = await Promise.all([
                ensureDefaultExpenseLedgerInTx(tx, company.id, 'material'),
                ensureStarterLedgerInTx(tx, company.id, 'Trade Payables'),
                resolveMaterialReceiptBillNumberInTx(
                  tx,
                  sup.id,
                  nextDate,
                  row.id,
                  nextRef,
                  bill.id,
                ),
              ]);
              const dueDate = dueDateFor(nextDate as IsoDate, sup.paymentTermsDays ?? null);
              const useQtyRate =
                nextQty > 0 &&
                nextRate > 0 &&
                receiptValuePaise(nextQty, nextRate) === nextValuePaise;
              const lineQty = useQtyRate ? nextQty : 1000;
              const lineRate = useQtyRate ? nextRate : nextValuePaise;
              const label = materialLabel(material);
              const detailPart =
                nextQty > 0
                  ? ` (${formatQuantity(nextQty)} ${material.unit}${useQtyRate ? ` @ ${formatPaise(nextRate)}/${material.unit}` : ''})`
                  : '';
              const description = `${label}${nextNotes ? ` — ${nextNotes}` : ''}${detailPart}`;
              const refText = nextRef ? ` (GRN ${nextRef})` : '';
              const narration = `Material purchase${refText}: ${material.name}${nextNotes ? ` — ${nextNotes}` : ''}${detailPart} — ${project.name}`;
              await tx.execute(
                sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
              );
              await tx
                .update(bills)
                .set({
                  partyId: sup.id,
                  supplierInvoiceNumber,
                  invoiceDate: nextDate,
                  dueDate,
                  narration,
                  subtotalPaise: nextValuePaise,
                  taxPaise: 0,
                  totalPaise: nextValuePaise,
                  updatedAt: new Date(),
                })
                .where(eq(bills.id, bill.id));
              await tx.delete(billLines).where(eq(billLines.billId, bill.id));
              await tx.insert(billLines).values({
                id: uuidv7(),
                companyId: company.id,
                billId: bill.id,
                lineNo: 1,
                description,
                ledgerId: expenseLedger.id,
                quantityMilli: lineQty,
                ratePaise: lineRate,
                taxRate: 0,
                amountPaise: nextValuePaise,
                taxPaise: 0,
                projectId: project.id,
                siteId: row.siteId,
                costCategory: 'material',
                billableStatus: 'non_billable',
                clientId: null,
              });
              await tx
                .update(vouchers)
                .set({ voucherDate: nextDate, narration, updatedAt: new Date() })
                .where(eq(vouchers.id, voucher.id));
              await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
              await insertLines(tx, company.id, voucher.id, [
                {
                  ledgerId: expenseLedger.id,
                  debitPaise: nextValuePaise,
                  creditPaise: 0,
                  dimensions: { project: project.id, site: row.siteId },
                  partyId: null,
                },
                {
                  ledgerId: payableLedger.id,
                  debitPaise: 0,
                  creditPaise: nextValuePaise,
                  partyId: sup.id,
                },
              ]);
            }
          } catch (err) {
            wrapMaterialAccountingError(err);
          }
        }
      } else if (!nextBillId && sup && sup.active && BILLABLE_SUPPLIER_TYPES.has(sup.type)) {
        const posted = await createAndPostMaterialReceiptBillInTx(tx, {
          companyId: company.id,
          actor,
          projectId: project.id,
          projectName: project.name,
          siteId: row.siteId,
          movementId: row.id,
          supplier: sup,
          material: { code: material.code, name: material.name, unit: material.unit },
          movementDate: nextDate,
          quantityMilli: nextQty,
          ratePaise: nextRate,
          valuePaise: nextValuePaise,
          reference: nextRef,
          notes: nextNotes,
        });
        nextBillId = posted.id;
      }
    } else if (wantsPayment) {
      let fundObj: { id: string; name: string; ledgerId: string; custodianId: string } | null =
        null;
      let targetLedgerId = requestedPaidFromLedgerId;
      if (requestedPettyCashFundId) {
        const [fund] = UUID_RE.test(requestedPettyCashFundId)
          ? await tx
              .select({
                id: pettyCashFunds.id,
                name: pettyCashFunds.name,
                ledgerId: pettyCashFunds.ledgerId,
                custodianId: pettyCashFunds.custodianId,
                active: pettyCashFunds.active,
              })
              .from(pettyCashFunds)
              .where(eq(pettyCashFunds.id, requestedPettyCashFundId))
          : [];
        if (!fund || (!fund.active && fund.id !== row.pettyCashFundId)) {
          validationFailed({ pettyCashFundId: 'Choose an active petty cash fund.' });
        }
        fundObj = fund;
        targetLedgerId = fund.ledgerId;
      } else if (targetLedgerId) {
        const [ledger] = UUID_RE.test(targetLedgerId)
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(eq(ledgers.id, targetLedgerId))
          : [];
        if (!ledger || ledger.nature !== 'asset') {
          validationFailed({ paidFromLedgerId: 'Choose a valid cash or bank account.' });
        }
      }

      if (nextVoucherId && !sourcePaymentChanged) {
        try {
          await assertLinkedVoucherEditableInTx(tx, nextVoucherId, nextDate);
          const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, nextVoucherId));
          if (voucher) {
            await validatePeriodAndYearForPosting(
              tx,
              { ...voucher, voucherDate: nextDate },
              { system: true },
            );
            const expenseLedger = await ensureDefaultExpenseLedgerInTx(tx, company.id, 'material');
            const desc = nextNotes ? `${material.name} — ${nextNotes}` : material.name;
            const voucherNarration = fundObj
              ? `Petty cash (${fundObj.name}): ${desc} — ${project.name}`
              : `Material purchase: ${desc}${nextRef ? ` (${nextRef})` : ''} — ${project.name}`;
            await tx.execute(
              sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
            );
            await tx
              .update(vouchers)
              .set({ voucherDate: nextDate, narration: voucherNarration, updatedAt: new Date() })
              .where(eq(vouchers.id, voucher.id));
            await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
            await insertLines(
              tx,
              company.id,
              voucher.id,
              fundObj
                ? pettyCashVoucherPostingLines({
                    fundLedgerId: fundObj.ledgerId,
                    expenseLedgerId: expenseLedger.id,
                    amountPaise: nextValuePaise,
                    partyId: null,
                    custodianId: fundObj.custodianId,
                    departmentId: null,
                    projectId: project.id,
                    siteId: row.siteId,
                  })
                : [
                    {
                      ledgerId: expenseLedger.id,
                      debitPaise: nextValuePaise,
                      creditPaise: 0,
                      dimensions: { project: project.id, site: row.siteId },
                      partyId: null,
                    },
                    {
                      ledgerId: targetLedgerId!,
                      debitPaise: 0,
                      creditPaise: nextValuePaise,
                      dimensions: {},
                      partyId: null,
                    },
                  ],
            );
            if (nextPettyCashEntryId) {
              await tx
                .update(pettyCashEntries)
                .set({
                  entryDate: nextDate,
                  amountPaise: nextValuePaise,
                  reference: nextRef,
                  description: desc,
                  narration: voucherNarration,
                })
                .where(eq(pettyCashEntries.id, nextPettyCashEntryId));
            }
          }
        } catch (err) {
          wrapMaterialAccountingError(err);
        }
      } else {
        const paymentMeta = await createPostedMaterialPaymentInTx(tx, {
          companyId: company.id,
          actor,
          projectId: project.id,
          projectName: project.name,
          siteId: row.siteId,
          material: { code: material.code, name: material.name, unit: material.unit },
          movementDate: nextDate,
          valuePaise: nextValuePaise,
          reference: nextRef,
          notes: nextNotes,
          paidFromLedgerId: targetLedgerId,
          pettyCashFund: fundObj,
        });
        nextPaidFromLedgerId = paymentMeta.paidFromLedgerId;
        nextPettyCashFundId = paymentMeta.pettyCashFundId;
        nextPettyCashEntryId = paymentMeta.pettyCashEntryId;
        nextVoucherId = paymentMeta.voucherId;
      }
    }
  }

  await tx
    .update(materialMovements)
    .set({
      movementDate: nextDate,
      quantityMilli: nextQty,
      ratePaise: nextRate,
      valuePaise: nextValuePaise,
      supplierId: nextSupplierId,
      billId: nextBillId,
      paidFromLedgerId: nextPaidFromLedgerId,
      pettyCashFundId: nextPettyCashFundId,
      pettyCashEntryId: nextPettyCashEntryId,
      voucherId: nextVoucherId,
      reference: nextRef,
      activity: nextActivity,
      notes: nextNotes,
      isBillable: nextIsBillable,
    })
    .where(eq(materialMovements.id, row.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated material ${row.kind} of ${materialLabel(material)} (${formatQuantity(nextQty)} ${material.unit}, ${formatPaise(nextValuePaise)}).`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Deletes a material movement (receipt or issue) and any un-settled auto-linked GRN bill. */
export async function deleteMaterialMovementInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  movementId: string,
): Promise<ProjectDetail> {
  assertOpen(project);
  const [row] = UUID_RE.test(movementId)
    ? await tx
        .select()
        .from(materialMovements)
        .where(
          and(eq(materialMovements.id, movementId), eq(materialMovements.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) {
    throw new MaterialError(404, { code: 'NOT_FOUND', message: 'Material movement not found.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'delete this material movement',
    );
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message:
        'This material movement is already billed to a client invoice and cannot be deleted.',
    });
  }
  if (row.kind === 'receipt' && row.quantityMilli > 0 && !row.isBillable) {
    const otherMovements = await tx
      .select({
        kind: materialMovements.kind,
        quantityMilli: materialMovements.quantityMilli,
        isBillable: materialMovements.isBillable,
      })
      .from(materialMovements)
      .where(
        and(
          eq(materialMovements.siteId, row.siteId),
          eq(materialMovements.materialId, row.materialId),
          ne(materialMovements.id, row.id),
        ),
      );
    const remaining = otherMovements.reduce((sum, m) => {
      if (m.kind === 'receipt') {
        return sum + (m.quantityMilli > 0 && !m.isBillable ? m.quantityMilli : 0);
      }
      return sum - m.quantityMilli;
    }, 0);
    if (remaining < 0) {
      throw new MaterialError(409, {
        code: 'CONFLICT',
        message: 'Cannot delete this receipt because later material issues depend on its stock.',
      });
    }
  }
  const linkedBillId = row.billId;
  if (linkedBillId) {
    try {
      await deleteBillInTx(tx, company.id, linkedBillId, actor);
    } catch (err) {
      wrapMaterialAccountingError(err);
    }
  }
  if (row.voucherId || row.pettyCashEntryId) {
    try {
      if (row.voucherId) {
        await assertLinkedVoucherDeletableInTx(tx, row.voucherId);
      }
      if (row.pettyCashEntryId) {
        await tx.delete(pettyCashEntries).where(eq(pettyCashEntries.id, row.pettyCashEntryId));
      }
      if (row.voucherId) {
        await deleteLinkedVoucherInTx(tx, row.voucherId);
      }
    } catch (err) {
      wrapMaterialAccountingError(err);
    }
  }
  await tx.delete(materialMovements).where(eq(materialMovements.id, row.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'delete',
    actor,
    summary: `Deleted material ${row.kind} on ${row.movementDate} (${formatQuantity(row.quantityMilli)} units, ${formatPaise(row.valuePaise)}).`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export interface MaterialReceiptBillBackfillResult {
  checked: number;
  created: number;
  skipped: number;
  failed: number;
}

/**
 * Finds existing material receipts (GRNs) that have an eligible supplier selected but no linked
 * supplier bill, and creates + posts a non-billable linked bill for each so they appear in the
 * supplier's Party Ledger and Payables. Idempotent: safe to run on every server startup.
 */
export async function backfillMaterialReceiptBills(
  db: Database,
  logger?: {
    info: (obj: Record<string, unknown>, msg: string) => void;
    warn: (obj: Record<string, unknown>, msg: string) => void;
  },
): Promise<MaterialReceiptBillBackfillResult> {
  const result: MaterialReceiptBillBackfillResult = {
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
        .select({ id: materialMovements.id })
        .from(materialMovements)
        .where(
          and(
            eq(materialMovements.kind, 'receipt'),
            isNotNull(materialMovements.supplierId),
            isNull(materialMovements.billId),
          ),
        )
        .orderBy(asc(materialMovements.movementDate), asc(materialMovements.createdAt)),
    );

    for (const candidate of candidates) {
      result.checked += 1;
      try {
        const createdBill = await withCompany(db, company.id, async (tx) => {
          const [movement] = await tx
            .select()
            .from(materialMovements)
            .where(eq(materialMovements.id, candidate.id))
            .for('update');
          if (!movement || movement.kind !== 'receipt' || movement.billId || !movement.supplierId) {
            return null;
          }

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
            .where(eq(parties.id, movement.supplierId));
          if (!supplier || !supplier.active || !BILLABLE_SUPPLIER_TYPES.has(supplier.type)) {
            return null;
          }

          const [[proj], [mat]] = await Promise.all([
            tx
              .select({ id: projects.id, name: projects.name })
              .from(projects)
              .where(eq(projects.id, movement.projectId)),
            tx
              .select({ code: materials.code, name: materials.name, unit: materials.unit })
              .from(materials)
              .where(eq(materials.id, movement.materialId)),
          ]);
          if (!proj || !mat) return null;

          let actor = fallbackActor;
          if (movement.createdBy) {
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
              .where(eq(users.id, movement.createdBy))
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

          const postedBill = await createAndPostMaterialReceiptBillInTx(tx, {
            companyId: company.id,
            actor,
            projectId: proj.id,
            projectName: proj.name,
            siteId: movement.siteId,
            movementId: movement.id,
            supplier,
            material: mat,
            movementDate: movement.movementDate,
            quantityMilli: movement.quantityMilli,
            ratePaise: movement.ratePaise,
            reference: movement.reference,
          });

          await tx
            .update(materialMovements)
            .set({ billId: postedBill.id })
            .where(eq(materialMovements.id, movement.id));

          return postedBill;
        });

        if (createdBill) result.created += 1;
        else result.skipped += 1;
      } catch (err) {
        result.failed += 1;
        logger?.warn(
          { err, companyId: company.id, movementId: candidate.id },
          'Failed to backfill supplier bill for material receipt',
        );
      }
    }
  }

  if (result.created > 0 || result.failed > 0) {
    logger?.info(
      { ...result },
      `Material receipt bill backfill complete: ${result.created} created, ${result.skipped} skipped, ${result.failed} failed`,
    );
  }
  return result;
}
