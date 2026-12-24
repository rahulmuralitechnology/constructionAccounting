import { and, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  bills,
  dimensionValues,
  equipmentHires,
  invoices,
  parties,
  projects,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  equipmentHireAmountPaise,
  equipmentHireToBillableCostItem,
  EQUIPMENT_DURATION_UNITS,
  formatPaise,
  formatQuantity,
  isEquipmentRateBasis,
  validateEquipmentHire,
  type BillableCostItem,
  type CompanySummary,
  type EquipmentHire,
  type EquipmentHireInput,
  type IsoDate,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { assertBilledInvoiceNotPeriodLockedInTx } from './period-lock';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(equipmentHires)
    .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
    .leftJoin(parties, eq(parties.id, equipmentHires.supplierId))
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
      startDate: r.row.startDate as IsoDate,
      endDate: (r.row.endDate as IsoDate | null) ?? null,
      rateBasis: r.row.rateBasis === 'hour' ? 'hour' : 'day',
      ratePaise: r.row.ratePaise,
      durationMilli: r.row.durationMilli,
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
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(equipmentHires)
    .innerJoin(projects, eq(projects.id, equipmentHires.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
    .leftJoin(parties, eq(parties.id, equipmentHires.supplierId))
    .leftJoin(equipmentClientAlias, eq(equipmentClientAlias.id, projects.clientId))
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
      startDate: r.row.startDate as IsoDate,
      endDate: (r.row.endDate as IsoDate | null) ?? null,
      rateBasis: r.row.rateBasis === 'hour' ? 'hour' : 'day',
      ratePaise: r.row.ratePaise,
      durationMilli: r.row.durationMilli,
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
  const input: EquipmentHireInput = {
    siteId: resolvedSite.siteId,
    equipment: String(body.equipment ?? '').trim(),
    supplierId: typeof body.supplierId === 'string' && body.supplierId ? body.supplierId : null,
    billId: typeof body.billId === 'string' && body.billId ? body.billId : null,
    startDate: String(body.startDate ?? ''),
    endDate: typeof body.endDate === 'string' && body.endDate ? body.endDate : null,
    rateBasis: String(body.rateBasis ?? ''),
    ratePaise: Number(body.ratePaise),
    durationMilli: Number(body.durationMilli),
    reference: String(body.reference ?? '').trim(),
    notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    isBillable: Boolean(body.isBillable),
  };
  const fieldErrors = validateEquipmentHire(input, resolvedSite.sites);
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking equipment hire billable.';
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
  if (Object.keys(fieldErrors).length > 0 || !isEquipmentRateBasis(input.rateBasis)) {
    throw new EquipmentHireError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const amountPaise = equipmentHireAmountPaise(input.durationMilli, input.ratePaise);
  await tx.insert(equipmentHires).values({
    id: uuidv7(),
    companyId: company.id,
    projectId: project.id,
    siteId: site.id,
    equipment: input.equipment,
    supplierId: supplier?.id ?? null,
    billId: bill?.id ?? null,
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    rateBasis: input.rateBasis,
    ratePaise: input.ratePaise,
    durationMilli: input.durationMilli,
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
    summary: `Hired ${input.equipment} at ${site.code} for ${formatQuantity(input.durationMilli)} ${EQUIPMENT_DURATION_UNITS[input.rateBasis]} × ${formatPaise(input.ratePaise)} = ${formatPaise(amountPaise)}${supplier ? ` from ${supplier.name}` : ''}${bill ? ` against bill ${bill.supplierInvoiceNumber}` : ''}.`,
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
    durationMilli: Number(body.durationMilli ?? row.durationMilli),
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

  if (input.supplierId) {
    const [sup] = UUID_RE.test(input.supplierId)
      ? await tx.select({ id: parties.id }).from(parties).where(eq(parties.id, input.supplierId))
      : [];
    if (!sup) {
      throw new EquipmentHireError(400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the equipment hire details.',
        fieldErrors: { supplierId: 'Choose a valid supplier.' },
      });
    }
  }

  const amountPaise = equipmentHireAmountPaise(input.ratePaise, input.durationMilli);
  await tx
    .update(equipmentHires)
    .set({
      siteId: input.siteId,
      equipment: input.equipment,
      supplierId: input.supplierId,
      billId: input.billId,
      startDate: input.startDate,
      endDate: input.endDate,
      rateBasis: input.rateBasis as typeof row.rateBasis,
      ratePaise: input.ratePaise,
      durationMilli: input.durationMilli,
      amountPaise,
      reference: input.reference,
      notes: input.notes,
      isBillable: Boolean(input.isBillable),
    })
    .where(eq(equipmentHires.id, row.id));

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

  await tx.delete(equipmentHires).where(eq(equipmentHires.id, row.id));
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
