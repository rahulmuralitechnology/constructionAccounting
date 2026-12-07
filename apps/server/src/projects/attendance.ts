import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { dimensionValues, labourAttendance, ledgers, parties, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  attendanceApprovalError,
  buildLabourBillLines,
  validateLabourBillRequest,
  isProjectScoped,
  normalizeLabourAttendanceInput,
  validateLabourAttendance,
  formatHoursCenti,
  formatPaise,
  labourWages,
  type CompanySummary,
  type IsoDate,
  type LabourAttendance,
  type LabourAttendanceInput,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { findCreditedBillBlockInTx, findWorkBillLockInTx } from '../client-bills/lock';
import { recordAudit } from '../audit/audit';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';
import { createDraftBillInTx } from '../bills/routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AttendanceError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

/** Loads attendance rows for the given projects, newest first. */
export async function loadAttendanceByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, LabourAttendance[]>> {
  const result = new Map<string, LabourAttendance[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: labourAttendance,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      partyCode: parties.code,
      partyName: parties.name,
    })
    .from(labourAttendance)
    .innerJoin(dimensionValues, eq(dimensionValues.id, labourAttendance.siteId))
    .innerJoin(parties, eq(parties.id, labourAttendance.contractorId))
    .where(inArray(labourAttendance.projectId, [...projectIds]))
    .orderBy(
      desc(labourAttendance.workDate),
      desc(labourAttendance.createdAt),
      asc(labourAttendance.id),
    );
  for (const { row, siteCode, siteName, partyCode, partyName } of rows) {
    const list = result.get(row.projectId) ?? [];
    list.push({
      id: row.id,
      projectId: row.projectId,
      siteId: row.siteId,
      siteCode,
      siteName,
      contractorId: row.contractorId,
      contractorCode: partyCode,
      contractorName: partyName,
      workDate: row.workDate as IsoDate,
      activity: row.activity,
      workers: row.workers,
      hoursCenti: row.hoursCenti,
      notes: row.notes,
      ratePaise: row.ratePaise,
      otWorkers: row.otWorkers,
      otHoursCenti: row.otHoursCenti,
      otRatePaise: row.otRatePaise,
      amountPaise: row.amountPaise,
      createdAt: row.createdAt.toISOString(),
      status: 'approved',
      isBillable: Boolean(row.isBillable),
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      billedBillId: row.billedBillId,
    });
    result.set(row.projectId, list);
  }
  return result;
}

/**
 * Records attendance for a project. Used by the online route and by sync replay of
 * offline `attendance.create` commands (with the device-assigned id). Returns the updated project.
 */
export async function createAttendanceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id' | 'role'>,
  actor: AuthUser,
  rawPayload: unknown,
  entityId?: string,
): Promise<ProjectDetail> {
  const payload = (rawPayload ?? {}) as Partial<LabourAttendanceInput> & { projectId?: string };
  const projectId = typeof payload.projectId === 'string' ? payload.projectId : '';
  const [project] = UUID_RE.test(projectId) ? await loadProjectDetailsInTx(tx, [projectId]) : [];
  if (!project) {
    throw new AttendanceError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }
  if (isProjectScoped(company.role) && !project.members.some((m) => m.userId === actor.id)) {
    throw new AttendanceError(403, {
      code: 'FORBIDDEN',
      message: 'You are not assigned to this project.',
    });
  }
  if (project.status === 'closed') {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.code} · ${project.name} is closed and cannot record attendance.`,
    });
  }

  if (entityId && UUID_RE.test(entityId)) {
    const [existing] = await tx
      .select({ id: labourAttendance.id })
      .from(labourAttendance)
      .where(eq(labourAttendance.id, entityId));
    if (existing) return project;
  }

  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(payload.siteId ?? ''),
  );
  const input = normalizeLabourAttendanceInput({
    siteId: resolvedSite.siteId,
    contractorId: String(payload.contractorId ?? ''),
    workDate: String(payload.workDate ?? ''),
    activity: String(payload.activity ?? ''),
    workers: Number(payload.workers),
    hoursCenti: Number(payload.hoursCenti),
    notes: typeof payload.notes === 'string' ? payload.notes : '',
    isBillable: Boolean(payload.isBillable),
    ratePaise: Number(payload.ratePaise ?? 0),
    otWorkers: Number(payload.otWorkers ?? 0),
    otHoursCenti: Number(payload.otHoursCenti ?? 0),
    otRatePaise: Number(payload.otRatePaise ?? 0),
  });
  const partyRows = UUID_RE.test(input.contractorId)
    ? await tx
        .select({
          id: parties.id,
          code: parties.code,
          name: parties.name,
          type: parties.type,
          active: parties.active,
        })
        .from(parties)
        .where(eq(parties.id, input.contractorId))
    : [];
  const fieldErrors = validateLabourAttendance(input, resolvedSite.sites, partyRows);
  if (Object.keys(fieldErrors).length > 0) {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }
  const lock = await findWorkBillLockInTx(tx, company.role, project.id, input.workDate);
  if (lock) throw new AttendanceError(409, lock);
  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const party = partyRows[0]!;
  const id = entityId ?? uuidv7();
  const wages = labourWages(input);
  await tx.insert(labourAttendance).values({
    id,
    companyId: company.id,
    projectId: project.id,
    siteId: site.id,
    contractorId: party.id,
    workDate: input.workDate,
    activity: input.activity,
    workers: input.workers,
    hoursCenti: input.hoursCenti,
    notes: input.notes ?? '',
    isBillable: Boolean(input.isBillable),
    ratePaise: input.ratePaise ?? 0,
    otWorkers: input.otWorkers ?? 0,
    otHoursCenti: input.otHoursCenti ?? 0,
    otRatePaise: input.otRatePaise ?? 0,
    amountPaise: wages.totalPaise,
    status: 'approved',
    approvedBy: actor.id,
    approvedAt: new Date(),
    createdBy: actor.id,
  });
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Recorded attendance on ${input.workDate}: ${party.code} · ${party.name} at ${site.code}, ${input.activity}, ${input.workers} workers, ${formatHoursCenti(input.hoursCenti)} hours${wages.totalPaise ? `, wages ${formatPaise(wages.totalPaise)}` : ''}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function attendanceExistsInTx(tx: Transaction, id: string): Promise<boolean> {
  const rows = await tx
    .select({ id: labourAttendance.id })
    .from(labourAttendance)
    .where(and(eq(labourAttendance.id, id)));
  return rows.length > 0;
}

/** Removes an attendance entry, or replaces it with corrected details when a body is given. */
export async function changeAttendanceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id' | 'role'>,
  actor: AuthUser,
  project: ProjectDetail,
  attendanceId: string,
  rawBody?: unknown,
): Promise<ProjectDetail> {
  const [row] = UUID_RE.test(attendanceId)
    ? await tx
        .select()
        .from(labourAttendance)
        .where(
          and(eq(labourAttendance.id, attendanceId), eq(labourAttendance.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) throw new AttendanceError(404, { code: 'NOT_FOUND', message: 'Attendance not found.' });
  const block =
    (await findWorkBillLockInTx(tx, company.role, project.id, row.workDate)) ??
    (await findCreditedBillBlockInTx(tx, row.billedBillId));
  if (block) throw new AttendanceError(409, block);
  await tx.delete(labourAttendance).where(eq(labourAttendance.id, row.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `${rawBody ? 'Corrected' : 'Removed'} attendance on ${row.workDate}: ${row.activity}, ${row.workers} workers, wages ${formatPaise(row.amountPaise)}.`,
  });
  if (rawBody) {
    return createAttendanceInTx(
      tx,
      company,
      actor,
      { notes: row.notes, ...(rawBody as object), projectId: project.id },
      row.id,
    );
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Toggles whether a daily labour activity is billable to the client (F5.14). */
export async function toggleAttendanceBillableInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  attendanceId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  const body = (rawBody ?? {}) as { isBillable?: unknown };
  if (typeof body.isBillable !== 'boolean') {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Specify whether this labour activity is billable.',
      fieldErrors: { isBillable: 'Specify whether this labour activity is billable.' },
    });
  }
  const [row] = UUID_RE.test(attendanceId)
    ? await tx
        .select()
        .from(labourAttendance)
        .where(
          and(eq(labourAttendance.id, attendanceId), eq(labourAttendance.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) {
    throw new AttendanceError(404, { code: 'NOT_FOUND', message: 'Attendance not found.' });
  }
  if (Boolean(row.isBillable) !== body.isBillable) {
    await tx
      .update(labourAttendance)
      .set({ isBillable: body.isBillable })
      .where(eq(labourAttendance.id, row.id));
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Marked labour activity "${row.activity}" on ${row.workDate} as ${body.isBillable ? 'Billable' : 'Non-billable'}.`,
    });
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/** Approves a pending attendance entry so it can be billed (F5.04). Audited on the project. */
export async function approveAttendanceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  attendanceId: string,
): Promise<ProjectDetail> {
  const [row] = UUID_RE.test(attendanceId)
    ? await tx
        .select()
        .from(labourAttendance)
        .where(
          and(eq(labourAttendance.id, attendanceId), eq(labourAttendance.projectId, project.id)),
        )
        .for('update')
    : [];
  if (!row) throw new AttendanceError(404, { code: 'NOT_FOUND', message: 'Attendance not found.' });
  const problem = attendanceApprovalError({
    status: row.status === 'approved' ? 'approved' : 'pending',
    billedBillId: row.billedBillId,
  });
  if (problem) throw new AttendanceError(409, { code: 'CONFLICT', message: problem });
  await tx
    .update(labourAttendance)
    .set({ status: 'approved', approvedBy: actor.id, approvedAt: new Date() })
    .where(eq(labourAttendance.id, row.id));
  const entry = project.attendance.find((a) => a.id === row.id);
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'approve',
    actor,
    summary: `Approved attendance on ${row.workDate}: ${entry?.contractorCode ?? ''} · ${entry?.contractorName ?? ''}, ${row.activity}, ${row.workers} man-days.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/**
 * Creates a draft labour contractor bill from approved, unbilled attendance (F5.04). Quantities
 * are man-days at the agreed rate, charged to Labour Charges with cost category `labour`; the
 * attendance is then linked to the bill so it cannot be billed again.
 */
export async function createLabourBillInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
) {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  const request = {
    contractorId: String(body.contractorId ?? ''),
    attendanceIds: Array.isArray(body.attendanceIds)
      ? body.attendanceIds.filter((id): id is string => typeof id === 'string')
      : [],
    ratePaise: Number(body.ratePaise),
    supplierInvoiceNumber: String(body.supplierInvoiceNumber ?? '').trim(),
    invoiceDate: String(body.invoiceDate ?? ''),
    dueDate: String(body.dueDate ?? ''),
  };
  // Lock the rows so concurrent requests cannot bill the same attendance twice.
  const locked = request.attendanceIds.filter((id) => UUID_RE.test(id));
  if (locked.length) {
    await tx
      .select({ id: labourAttendance.id })
      .from(labourAttendance)
      .where(inArray(labourAttendance.id, locked))
      .for('update');
  }
  const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
  const records = fresh!.attendance;
  const fieldErrors = validateLabourBillRequest(request, records);
  if (Object.keys(fieldErrors).length > 0) {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: fieldErrors.attendanceIds ?? 'Check the highlighted fields.',
      fieldErrors,
    });
  }
  // Charge to the expense ledger tagged with the labour cost category, else "Labour Charges".
  const labourLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name, costCategory: ledgers.costCategory })
    .from(ledgers)
    .where(eq(ledgers.nature, 'expense'));
  const ledger =
    labourLedgers.find((l) => l.costCategory === 'labour') ??
    labourLedgers.find((l) => l.name === 'Labour Charges');
  if (!ledger) {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message:
        'Create an expense ledger with the Labour cost category (or "Labour Charges") first.',
    });
  }
  const selected = records.filter((r) => request.attendanceIds.includes(r.id));
  const lines = buildLabourBillLines(selected, request.ratePaise);
  const days = selected.reduce((sum, r) => sum + r.workers, 0);
  try {
    const bill = await createDraftBillInTx(tx, company.id, actor, {
      partyId: request.contractorId,
      supplierInvoiceNumber: request.supplierInvoiceNumber,
      invoiceDate: request.invoiceDate,
      dueDate: request.dueDate,
      narration: `Labour bill from approved attendance: ${project.code} · ${days} man-days.`,
      tdsSection: '',
      tdsRateBp: 0,
      lines: lines.map((line) => ({
        description: line.description,
        ledgerId: ledger.id,
        quantityMilli: line.quantityMilli,
        ratePaise: line.ratePaise,
        taxRate: 0,
        projectId: project.id,
        siteId: line.siteId,
        costCategory: 'labour',
      })),
    });
    await tx
      .update(labourAttendance)
      .set({ billedBillId: bill.id })
      .where(inArray(labourAttendance.id, request.attendanceIds));
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Billed ${selected.length} approved attendance entries (${days} man-days) on labour bill ${bill.supplierInvoiceNumber}.`,
    });
    return bill;
  } catch (error) {
    if (error instanceof AttendanceError) throw error;
    const body = (error as { body?: ApiErrorBody; status?: number }).body;
    const status = (error as { status?: number }).status;
    if (body && status) throw new AttendanceError(status, body);
    throw error;
  }
}
