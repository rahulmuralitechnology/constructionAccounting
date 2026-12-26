import { and, asc, desc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  bills,
  companies,
  dimensionValues,
  invoices,
  materialMovements,
  materials,
  parties,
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
  normalizeMaterialInput,
  receiptValuePaise,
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
  PostingError,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';
import {
  assertLinkedVoucherEditableInTx,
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
    reference: string;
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
    const label = materialLabel(params.material);
    const description = `${label} (${formatQuantity(params.quantityMilli)} ${params.material.unit} @ ${formatPaise(params.ratePaise)}/${params.material.unit})`;
    const refText = params.reference.trim() ? ` (GRN ${params.reference.trim()})` : '';
    const narration = `Material receipt${refText}: ${label} (${formatQuantity(params.quantityMilli)} ${params.material.unit} × ${formatPaise(params.ratePaise)}) — ${params.projectName}`;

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
          quantityMilli: params.quantityMilli,
          ratePaise: params.ratePaise,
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
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(materialMovements)
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .leftJoin(parties, eq(parties.id, materialMovements.supplierId))
    .leftJoin(bills, eq(bills.id, materialMovements.billId))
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

/** Lists material issue items mapped for BillableCosts / Exact-cost / Cost-plus selection (F5.14). */
export async function listBillableMaterialIssueItemsInTx(
  tx: Transaction,
  options?: { movementIds?: readonly string[]; assignedProjects?: ReadonlySet<string> | null },
): Promise<BillableCostItem[]> {
  if (options?.movementIds && options.movementIds.length === 0) return [];
  const conditions = [eq(materialMovements.kind, 'issue')];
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
      kind: 'issue',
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
      clientName:
        r.clientCode && r.clientName ? `${r.clientCode} · ${r.clientName}` : null,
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

/** Records a goods receipt (GRN) of material into site stock. Not a project cost by itself. */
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
  const input: MaterialReceiptInput = {
    siteId: resolvedSite.siteId,
    materialId: String(body.materialId ?? ''),
    movementDate: String(body.movementDate ?? ''),
    quantityMilli: Number(body.quantityMilli),
    ratePaise: Number(body.ratePaise),
    supplierId: typeof body.supplierId === 'string' && body.supplierId ? body.supplierId : null,
    billId: typeof body.billId === 'string' && body.billId ? body.billId : null,
    reference: String(body.reference ?? '').trim(),
    notes: typeof body.notes === 'string' ? body.notes.trim() : '',
  };
  const materialRows = UUID_RE.test(input.materialId)
    ? await tx.select().from(materials).where(eq(materials.id, input.materialId))
    : [];
  const fieldErrors = validateMaterialReceipt(input, resolvedSite.sites, materialRows);

  let supplier: MaterialSupplierRef | null = null;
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
  if (Object.keys(fieldErrors).length > 0) validationFailed(fieldErrors);

  const material = materialRows[0]!;
  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const valuePaise = receiptValuePaise(input.quantityMilli, input.ratePaise);
  const movementId = uuidv7();
  let linkedBill: { id: string; supplierInvoiceNumber: string } | null = bill;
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
      quantityMilli: input.quantityMilli,
      ratePaise: input.ratePaise,
      reference: input.reference,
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
    quantityMilli: input.quantityMilli,
    ratePaise: input.ratePaise,
    valuePaise,
    supplierId: supplier?.id ?? null,
    billId: linkedBill?.id ?? null,
    reference: input.reference,
    notes: input.notes ?? '',
    createdBy: actor.id,
  });
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Received ${formatQuantity(input.quantityMilli)} ${material.unit} of ${materialLabel(material)} at ${site.code} (GRN ${input.reference}) worth ${formatPaise(valuePaise)}${supplier ? ` from ${supplier.name}` : ''}${linkedBill ? ` against bill ${linkedBill.supplierInvoiceNumber}` : ''}.`,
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
    fieldErrors.isBillable = 'Link a client to this project before marking material issues billable.';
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

/** Toggles whether an unbilled material issue is billable to the client (F5.14). */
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
    validationFailed({ isBillable: 'Specify whether this material issue is billable.' });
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
  if (row.kind !== 'issue') {
    validationFailed({ isBillable: 'Only material issues can be marked billable or non-billable.' });
  }
  if (row.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [row.billedInvoiceId],
      'change billable status of this material issue',
    );
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This material issue is already billed and its billable flag cannot be changed.',
    });
  }
  if (body.isBillable && !project.clientId) {
    validationFailed({
      isBillable: 'Link a client to this project before marking material issues billable.',
    });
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
      summary: `Marked material issue "${row.activity}" on ${row.movementDate} as ${body.isBillable ? 'Billable' : 'Non-billable'}.`,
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
    quantityMilli?: number;
    ratePaise?: number;
    supplierId?: string | null;
    reference?: string;
    activity?: string;
    notes?: string;
  };
  const nextDate = body.movementDate?.trim() || row.movementDate;
  const nextQty = Number(body.quantityMilli ?? row.quantityMilli);
  const nextRate = row.kind === 'receipt' ? Number(body.ratePaise ?? row.ratePaise) : row.ratePaise;
  const nextSupplierId =
    row.kind === 'receipt'
      ? body.supplierId !== undefined
        ? body.supplierId || null
        : row.supplierId
      : null;
  const nextRef = body.reference !== undefined ? body.reference.trim() : row.reference;
  const nextActivity = body.activity !== undefined ? body.activity.trim() : row.activity;
  const nextNotes = body.notes !== undefined ? body.notes.trim() : row.notes;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    validationFailed({ movementDate: 'Enter a valid date.' });
  }
  if (!Number.isInteger(nextQty) || nextQty <= 0) {
    validationFailed({ quantityMilli: 'Enter a quantity greater than zero.' });
  }
  if (row.kind === 'receipt' && (!Number.isInteger(nextRate) || nextRate <= 0)) {
    validationFailed({ ratePaise: 'Enter a rate greater than zero.' });
  }

  const [material] = await tx
    .select()
    .from(materials)
    .where(eq(materials.id, row.materialId))
    .for('update');
  if (!material) {
    throw new MaterialError(404, { code: 'NOT_FOUND', message: 'Material not found.' });
  }

  // Verify stock does not go negative with the new quantity.
  const otherMovements = await tx
    .select({ kind: materialMovements.kind, quantityMilli: materialMovements.quantityMilli })
    .from(materialMovements)
    .where(
      and(
        eq(materialMovements.siteId, row.siteId),
        eq(materialMovements.materialId, row.materialId),
        ne(materialMovements.id, row.id),
      ),
    );
  const balanceWithout = otherMovements.reduce(
    (sum, m) => sum + (m.kind === 'receipt' ? m.quantityMilli : -m.quantityMilli),
    0,
  );
  const nextBalance =
    row.kind === 'receipt' ? balanceWithout + nextQty : balanceWithout - nextQty;
  if (nextBalance < 0) {
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This change would make site stock negative. Check later issues of this material.',
    });
  }

  const nextValuePaise =
    row.kind === 'receipt'
      ? receiptValuePaise(nextQty, nextRate)
      : Math.round((nextQty * nextRate) / 1000);

  let nextBillId = row.billId;
  if (row.kind === 'receipt' && row.billId) {
    const [alloc, dn, netting, rel] = await Promise.all([
      tx
        .select({ id: paymentAllocations.id })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.billId, row.billId))
        .limit(1),
      tx.select({ id: debitNotes.id }).from(debitNotes).where(eq(debitNotes.billId, row.billId)).limit(1),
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
          "This material receipt's supplier bill already has payments or adjustments recorded against it and cannot be changed.",
      });
    }
    if (!nextSupplierId) {
      try {
        await deleteBillInTx(tx, company.id, row.billId, actor);
      } catch (err) {
        wrapMaterialAccountingError(err);
      }
      nextBillId = null;
    } else {
      const [sup] = UUID_RE.test(nextSupplierId)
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
            .where(eq(parties.id, nextSupplierId))
        : [];
      const [bill] = await tx.select().from(bills).where(eq(bills.id, row.billId)).for('update');
      if (sup && bill && bill.voucherId) {
        try {
          await assertLinkedVoucherEditableInTx(tx, bill.voucherId, nextDate);
          const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, bill.voucherId));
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
            const label = materialLabel(material);
            const description = `${label} (${formatQuantity(nextQty)} ${material.unit} @ ${formatPaise(nextRate)}/${material.unit})`;
            const refText = nextRef ? ` (GRN ${nextRef})` : '';
            const narration = `Material receipt${refText}: ${label} (${formatQuantity(nextQty)} ${material.unit} × ${formatPaise(nextRate)}) — ${project.name}`;
            await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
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
              quantityMilli: nextQty,
              ratePaise: nextRate,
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
    }
  } else if (row.kind === 'receipt' && !row.billId && nextSupplierId) {
    const [sup] = UUID_RE.test(nextSupplierId)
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
          .where(eq(parties.id, nextSupplierId))
      : [];
    if (sup && sup.active && BILLABLE_SUPPLIER_TYPES.has(sup.type)) {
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
        reference: nextRef,
      });
      nextBillId = posted.id;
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
      reference: nextRef,
      activity: nextActivity,
      notes: nextNotes,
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
      message: 'This material movement is already billed to a client invoice and cannot be deleted.',
    });
  }
  if (row.kind === 'receipt') {
    const otherMovements = await tx
      .select({ kind: materialMovements.kind, quantityMilli: materialMovements.quantityMilli })
      .from(materialMovements)
      .where(
        and(
          eq(materialMovements.siteId, row.siteId),
          eq(materialMovements.materialId, row.materialId),
          ne(materialMovements.id, row.id),
        ),
      );
    const remaining = otherMovements.reduce(
      (sum, m) => sum + (m.kind === 'receipt' ? m.quantityMilli : -m.quantityMilli),
      0,
    );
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
