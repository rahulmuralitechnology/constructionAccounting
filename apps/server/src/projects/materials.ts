import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  bills,
  dimensionValues,
  invoices,
  materialMovements,
  materials,
  parties,
  projects,
  taxCodes,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  formatPaise,
  formatQuantity,
  materialIssueToBillableCostItem,
  materialLabel,
  normalizeMaterialInput,
  receiptValuePaise,
  validateMaterial,
  validateMaterialReceipt,
  type BillableCostItem,
  type CompanySummary,
  type IsoDate,
  type Material,
  type MaterialInput,
  type MaterialMovement,
  type MaterialReceiptInput,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { findCreditedBillBlockInTx, findWorkBillLockInTx } from '../client-bills/lock';
import { recordAudit } from '../audit/audit';
import { checkDefaultTaxCodeRefInTx } from '../tax/tax-codes';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(materialMovements)
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .leftJoin(parties, eq(parties.id, materialMovements.supplierId))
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
      receiptId: r.row.receiptId,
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
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(materialMovements)
    .innerJoin(projects, eq(projects.id, materialMovements.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .leftJoin(parties, eq(parties.id, materialMovements.supplierId))
    .leftJoin(materialClientAlias, eq(materialClientAlias.id, projects.clientId))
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
      receiptId: r.row.receiptId,
      reference: r.row.reference,
      activity: r.row.activity,
      notes: r.row.notes,
      isBillable: Boolean(r.row.isBillable),
      billedInvoiceId: r.row.billedInvoiceId ?? null,
      billedInvoiceNumber: r.billedInvoiceNumber ?? null,
      createdAt: r.row.createdAt.toISOString(),
    };
    const item = materialIssueToBillableCostItem(movement, {
      name: `${r.projectCode} · ${r.projectName}`,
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
      message: `Project ${project.code} · ${project.name} is closed and cannot record material movements.`,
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

/** Records material received (GRN) and used at site: a receipt plus its paired issue (the cost). */
export async function recordMaterialReceiptInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id' | 'role'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
  entityId?: string,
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
    isBillable: Boolean(body.isBillable),
  };
  const materialRows = UUID_RE.test(input.materialId)
    ? await tx.select().from(materials).where(eq(materials.id, input.materialId))
    : [];
  const fieldErrors = validateMaterialReceipt(input, resolvedSite.sites, materialRows);
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking materials billable.';
  }

  let supplier: { id: string; code: string; name: string } | null = null;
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
          .select({ id: parties.id, code: parties.code, name: parties.name })
          .from(parties)
          .where(eq(parties.id, input.supplierId))
      : [];
    if (!row) fieldErrors.supplierId = 'Supplier not found.';
    else supplier = row;
  }
  if (Object.keys(fieldErrors).length > 0) validationFailed(fieldErrors);

  const lock = await findWorkBillLockInTx(tx, company.role, project.id, input.movementDate);
  if (lock) throw new MaterialError(409, lock);
  const material = materialRows[0]!;
  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const valuePaise = receiptValuePaise(input.quantityMilli, input.ratePaise);
  const receipt = {
    id: entityId ?? uuidv7(),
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
    billId: bill?.id ?? null,
    reference: input.reference,
    notes: input.notes ?? '',
    createdBy: actor.id,
  };
  await tx.insert(materialMovements).values(receipt);
  await tx.insert(materialMovements).values({
    ...receipt,
    id: uuidv7(),
    kind: 'issue',
    billId: null,
    receiptId: receipt.id,
    isBillable: Boolean(input.isBillable),
  });
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Received ${formatQuantity(input.quantityMilli)} ${material.unit} of ${materialLabel(material)} at ${site.code} (GRN ${input.reference}) worth ${formatPaise(valuePaise)}${supplier ? ` from ${supplier.code} · ${supplier.name}` : ''}${bill ? ` against bill ${bill.supplierInvoiceNumber}` : ''}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Removes a material movement, or replaces it with corrected details when a body is given. */
export async function changeMaterialMovementInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id' | 'role'>,
  actor: AuthUser,
  project: ProjectDetail,
  movementId: string,
  rawBody?: unknown,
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
  if (row.receiptId || (row.kind === 'issue' && rawBody)) {
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'Change the material received entry instead.',
    });
  }
  const [pairedIssue] = await tx
    .select()
    .from(materialMovements)
    .where(eq(materialMovements.receiptId, row.id))
    .for('update');
  await tx
    .select({ id: materials.id })
    .from(materials)
    .where(eq(materials.id, row.materialId))
    .for('update');
  const block =
    row.kind === 'receipt'
      ? ((await findWorkBillLockInTx(tx, company.role, project.id, row.movementDate)) ??
        (await findCreditedBillBlockInTx(tx, row.billId)))
      : null;
  if (block) throw new MaterialError(409, block);
  if (row.billedInvoiceId || pairedIssue?.billedInvoiceId) {
    throw new MaterialError(409, {
      code: 'CONFLICT',
      message: 'This material is already billed on a client invoice.',
    });
  }
  // The paired issue goes with its receipt (on delete cascade).
  await tx.delete(materialMovements).where(eq(materialMovements.id, row.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `${rawBody ? 'Corrected' : 'Removed'} material ${row.kind} on ${row.movementDate}: ${formatQuantity(row.quantityMilli)} worth ${formatPaise(row.valuePaise)}${row.reference ? ` (GRN ${row.reference})` : ''}.`,
  });
  if (rawBody) {
    const body = {
      notes: row.notes,
      isBillable: pairedIssue?.isBillable ?? false,
      ...(rawBody as object),
    };
    await recordMaterialReceiptInTx(tx, company, actor, project, body, row.id);
  }
  // Older standalone issues already count part of what was received as cost; never exceed it.
  if (row.kind === 'receipt') {
    const [stock] = await tx
      .select({
        onHand: sql<string>`coalesce(sum(case when ${materialMovements.kind} = 'receipt' then ${materialMovements.quantityMilli} else -${materialMovements.quantityMilli} end), 0)`,
      })
      .from(materialMovements)
      .where(
        and(
          eq(materialMovements.siteId, row.siteId),
          eq(materialMovements.materialId, row.materialId),
        ),
      );
    if (Number(stock?.onHand ?? 0) < 0) {
      throw new MaterialError(409, {
        code: 'CONFLICT',
        message:
          'This material also has older “Used at site” entries. Delete those first, then change this entry.',
      });
    }
  }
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
      summary: `Marked material ${row.reference || row.activity} on ${row.movementDate} as ${body.isBillable ? 'Billable' : 'Non-billable'}.`,
    });
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}
