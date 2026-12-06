import { and, eq, inArray } from 'drizzle-orm';
import {
  dimensionValues,
  equipmentHires,
  labourAttendance,
  ledgers,
  materialMovements,
  materials,
  parties,
  projects,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  EQUIPMENT_DURATION_UNITS,
  formatHoursCenti,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  groupWorkCredit,
  isEquipmentRateBasis,
  summarizeWorkStatement,
  validateWorkCreditRequest,
  workCreditReference,
  type IsoDate,
  type WorkCreditRequest,
  type WorkEntryKind,
  type WorkStatement,
  type WorkStatementEntry,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { createDraftBillInTx } from '../bills/routes';

export class WorkStatementError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Contact not found.' };

/** Every labour entry, material receipt and equipment hire recorded against the party. */
export async function loadWorkStatementInTx(
  tx: Transaction,
  partyId: string,
): Promise<WorkStatement | null> {
  const [party] = await tx.select({ id: parties.id }).from(parties).where(eq(parties.id, partyId));
  if (!party) return null;
  const site = {
    siteCode: dimensionValues.code,
    siteName: dimensionValues.name,
    projectCode: projects.code,
    projectName: projects.name,
  };

  const labourRows = await tx
    .select({ row: labourAttendance, ...site })
    .from(labourAttendance)
    .innerJoin(projects, eq(projects.id, labourAttendance.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, labourAttendance.siteId))
    .where(eq(labourAttendance.contractorId, partyId));
  const materialRows = await tx
    .select({ row: materialMovements, materialName: materials.name, unit: materials.unit, ...site })
    .from(materialMovements)
    .innerJoin(materials, eq(materials.id, materialMovements.materialId))
    .innerJoin(projects, eq(projects.id, materialMovements.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, materialMovements.siteId))
    .where(and(eq(materialMovements.supplierId, partyId), eq(materialMovements.kind, 'receipt')));
  const equipmentRows = await tx
    .select({ row: equipmentHires, ...site })
    .from(equipmentHires)
    .innerJoin(projects, eq(projects.id, equipmentHires.projectId))
    .innerJoin(dimensionValues, eq(dimensionValues.id, equipmentHires.siteId))
    .where(eq(equipmentHires.supplierId, partyId));

  const entries: WorkStatementEntry[] = [];
  for (const { row, ...s } of labourRows) {
    const otPaise = row.amountPaise - row.workers * row.ratePaise;
    const ot = row.otWorkers
      ? ` · OT ${row.otWorkers} × ${formatHoursCenti(row.otHoursCenti)} hrs @ ${formatPaise(row.otRatePaise)}/hr`
      : '';
    entries.push({
      kind: 'labour',
      id: row.id,
      date: row.workDate,
      projectId: row.projectId,
      siteId: row.siteId,
      ...s,
      work: row.activity,
      detail: `${row.workers} ${row.workers === 1 ? 'worker' : 'workers'}${row.ratePaise ? ` @ ${formatPaise(row.ratePaise)}/day` : ''}${ot}`,
      workers: row.workers,
      ratePaise: row.ratePaise,
      otPaise: Math.max(0, otPaise),
      amountPaise: row.amountPaise,
      creditedBillId: row.billedBillId,
    });
  }
  for (const { row, materialName, unit, ...s } of materialRows) {
    entries.push({
      kind: 'material',
      id: row.id,
      date: row.movementDate,
      projectId: row.projectId,
      siteId: row.siteId,
      ...s,
      work: materialName,
      detail: `${formatQuantity(row.quantityMilli)} ${unit} @ ${formatPaise(row.ratePaise)}${row.reference ? ` · ${row.reference}` : ''}`,
      workers: null,
      ratePaise: row.ratePaise,
      otPaise: 0,
      amountPaise: row.valuePaise,
      creditedBillId: row.billId,
    });
  }
  for (const { row, ...s } of equipmentRows) {
    const basis = isEquipmentRateBasis(row.rateBasis) ? row.rateBasis : 'day';
    entries.push({
      kind: 'equipment',
      id: row.id,
      date: row.startDate,
      projectId: row.projectId,
      siteId: row.siteId,
      ...s,
      work: row.equipment,
      detail: `${formatQuantity(row.durationMilli)} ${EQUIPMENT_DURATION_UNITS[basis]} @ ${formatPaise(row.ratePaise)}`,
      workers: null,
      ratePaise: row.ratePaise,
      otPaise: 0,
      amountPaise: row.amountPaise,
      creditedBillId: row.billId,
    });
  }
  return summarizeWorkStatement(partyId, entries);
}

const CATEGORY: Record<WorkEntryKind, 'labour' | 'material' | 'equipment'> = {
  labour: 'labour',
  material: 'material',
  equipment: 'equipment',
};
const FALLBACK_LEDGER: Record<WorkEntryKind, string> = {
  labour: 'Labour Charges',
  material: 'Material Purchases',
  equipment: 'Equipment Hire',
};

/**
 * Credits selected work to the party as draft purchase bills: one per site (site-wise) or one
 * for everything (total). Each entry becomes a bill line at its own amount (wages incl. OT,
 * material value or hire amount), and is linked to the bill so it cannot be credited again.
 * Pending labour entries are approved as part of crediting.
 */
export async function creditWorkInTx(
  tx: Transaction,
  company: { id: string },
  actor: AuthUser,
  partyId: string,
  rawBody: unknown,
) {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  const request: WorkCreditRequest = {
    entries: Array.isArray(body.entries)
      ? body.entries
          .filter(
            (e): e is { kind: WorkEntryKind; id: string } =>
              typeof e === 'object' &&
              e !== null &&
              ['labour', 'material', 'equipment'].includes(
                String((e as { kind?: unknown }).kind),
              ) &&
              typeof (e as { id?: unknown }).id === 'string',
          )
          .map((e) => ({ kind: e.kind, id: e.id }))
      : [],
    mode: body.mode === 'site' ? 'site' : body.mode === 'total' ? 'total' : ('' as 'total'),
    invoiceDate: String(body.invoiceDate ?? ''),
    reference: typeof body.reference === 'string' ? body.reference.trim() : '',
  };

  // Lock the selected rows so two people cannot credit the same work at once.
  const idsOf = (kind: WorkEntryKind) =>
    request.entries.filter((e) => e.kind === kind).map((e) => e.id);
  const uuid = /^[0-9a-f-]{36}$/i;
  const lock = async (kind: WorkEntryKind) => {
    const ids = idsOf(kind).filter((id) => uuid.test(id));
    if (ids.length === 0) return;
    if (kind === 'labour') {
      await tx
        .select({ id: labourAttendance.id })
        .from(labourAttendance)
        .where(inArray(labourAttendance.id, ids))
        .for('update');
    } else if (kind === 'material') {
      await tx
        .select({ id: materialMovements.id })
        .from(materialMovements)
        .where(inArray(materialMovements.id, ids))
        .for('update');
    } else {
      await tx
        .select({ id: equipmentHires.id })
        .from(equipmentHires)
        .where(inArray(equipmentHires.id, ids))
        .for('update');
    }
  };
  for (const kind of ['labour', 'material', 'equipment'] as const) await lock(kind);

  const statement = await loadWorkStatementInTx(tx, partyId);
  if (!statement) throw new WorkStatementError(404, NOT_FOUND);
  const fieldErrors = validateWorkCreditRequest(request, statement.entries);
  if (Object.keys(fieldErrors).length > 0) {
    throw new WorkStatementError(400, {
      code: 'VALIDATION_FAILED',
      message: fieldErrors.entries ?? 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const expenseLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name, costCategory: ledgers.costCategory })
    .from(ledgers)
    .where(eq(ledgers.nature, 'expense'));
  const ledgerFor = (kind: WorkEntryKind) => {
    const ledger =
      expenseLedgers.find((l) => l.costCategory === CATEGORY[kind]) ??
      expenseLedgers.find((l) => l.name === FALLBACK_LEDGER[kind]);
    if (!ledger) {
      throw new WorkStatementError(400, {
        code: 'VALIDATION_FAILED',
        message: `Create an expense ledger with the ${CATEGORY[kind]} cost category first.`,
      });
    }
    return ledger.id;
  };

  const wanted = new Set(request.entries.map((e) => `${e.kind}:${e.id}`));
  const selected = statement.entries.filter((e) => wanted.has(`${e.kind}:${e.id}`));
  const groups = groupWorkCredit(selected, request.mode);
  const created = [];
  for (const group of groups) {
    const baseRef = request.reference || workCreditReference(request.invoiceDate, group.siteCode);
    const reference =
      groups.length > 1 && request.reference ? `${baseRef}-${group.siteCode}` : baseRef;
    let bill;
    try {
      bill = await createDraftBillInTx(tx, company.id, actor, {
        partyId,
        supplierInvoiceNumber: reference,
        invoiceDate: request.invoiceDate,
        dueDate: request.invoiceDate,
        narration: `Work credited from site records${group.siteCode ? ` · site ${group.siteCode}` : ''}: ${group.entries.length} entries.`,
        tdsSection: '',
        tdsRateBp: 0,
        lines: group.entries.map((e) => ({
          description:
            `${formatIsoDate(e.date as IsoDate)} · ${e.siteCode} · ${e.work} · ${e.detail}`.slice(
              0,
              500,
            ),
          ledgerId: ledgerFor(e.kind),
          quantityMilli: 1000,
          ratePaise: e.amountPaise,
          taxRate: 0,
          projectId: e.projectId,
          siteId: e.siteId,
          costCategory: CATEGORY[e.kind],
        })),
      });
    } catch (error) {
      if (error instanceof WorkStatementError) throw error;
      const b = (error as { body?: ApiErrorBody; status?: number }).body;
      const status = (error as { status?: number }).status;
      if (b && status) throw new WorkStatementError(status, b);
      throw error;
    }
    const ids = (kind: WorkEntryKind) =>
      group.entries.filter((e) => e.kind === kind).map((e) => e.id);
    if (ids('labour').length) {
      // Billed attendance must be approved; crediting approves any still pending.
      await tx
        .update(labourAttendance)
        .set({ status: 'approved', approvedBy: actor.id, approvedAt: new Date() })
        .where(
          and(inArray(labourAttendance.id, ids('labour')), eq(labourAttendance.status, 'pending')),
        );
      await tx
        .update(labourAttendance)
        .set({ billedBillId: bill.id })
        .where(inArray(labourAttendance.id, ids('labour')));
    }
    if (ids('material').length) {
      await tx
        .update(materialMovements)
        .set({ billId: bill.id })
        .where(inArray(materialMovements.id, ids('material')));
    }
    if (ids('equipment').length) {
      await tx
        .update(equipmentHires)
        .set({ billId: bill.id })
        .where(inArray(equipmentHires.id, ids('equipment')));
    }
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'bill',
      entityId: bill.id,
      action: 'edit',
      actor,
      summary: `Credited ${group.entries.length} site work entries (${formatPaise(group.amountPaise)}) on bill ${bill.supplierInvoiceNumber}.`,
    });
    created.push({
      id: bill.id,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      amountPaise: group.amountPaise,
      siteCode: group.siteCode,
    });
  }
  return { bills: created };
}
