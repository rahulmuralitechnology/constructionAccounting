import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import {
  billLines,
  bills,
  dimensionValues,
  labourAttendance,
  ledgers,
  parties,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  buildAttendanceBillLine,
  buildAttendanceOtBillLine,
  buildLabourBillLines,
  validateAttendanceWithBillsRequest,
  validateLabourBillRequest,
  isInvoiceableParty,
  isProjectScoped,
  normalizeLabourAttendanceInput,
  validateLabourAttendance,
  formatHoursCenti,
  formatPaise,
  type AttendanceBillPricingMode,
  type AttendanceWithBillsRequest,
  type AttendanceWithBillsResponse,
  type Bill,
  type BillableStatus,
  type CompanySummary,
  type IsoDate,
  type LabourAttendance,
  type LabourAttendanceInput,
  type PartyType,
  type ProjectCostCategory,
  type ProjectDetail,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import {
  assertAttendanceNotPeriodLockedInTx,
  assertBilledInvoiceNotPeriodLockedInTx,
} from './period-lock';
import { ensureDefaultExpenseLedgerInTx, ensureStarterLedgerInTx } from '../chart/chart';
import { resolveOptionalProjectSiteInTx } from './default-site';
import { loadProjectDetailsInTx } from './routes';
import { BillError, createDraftBillInTx, postBillInTx } from '../bills/routes';
import { PostingError } from '../vouchers/routes';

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
      otRatePaise: row.otRatePaise ?? 0,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      isBillable: Boolean(row.isBillable),
      billedBillId: row.billedBillId,
      billedBillLineId: row.billedBillLineId,
      billedOtBillLineId: row.billedOtBillLineId ?? null,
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
      message: `Project ${project.name} is closed and cannot record attendance.`,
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
    hoursCenti:
      payload.hoursCenti === undefined || payload.hoursCenti === null ? 0 : Number(payload.hoursCenti),
    otRatePaise:
      payload.otRatePaise === undefined || payload.otRatePaise === null
        ? 0
        : Number(payload.otRatePaise),
    notes: typeof payload.notes === 'string' ? payload.notes : '',
    isBillable: Boolean(payload.isBillable),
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
  const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
  const party = partyRows[0]!;
  const id = entityId ?? uuidv7();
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
    otRatePaise: input.otRatePaise ?? 0,
    notes: input.notes ?? '',
    isBillable: Boolean(input.isBillable),
    createdBy: actor.id,
  });
  const otAuditSuffix =
    (input.otRatePaise ?? 0) > 0 ? ` @ ${formatPaise(input.otRatePaise ?? 0)}/hr` : '';
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Recorded attendance on ${input.workDate}: ${party.name} at ${site.code}, ${input.activity}, ${input.workers} workers, ${formatHoursCenti(input.hoursCenti)} OT hours${otAuditSuffix}.`,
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

async function resolveProjectBillableLineFieldsInTx(
  tx: Transaction,
  project: Pick<ProjectDetail, 'clientId'>,
  isBillable: boolean,
): Promise<{ billableStatus: BillableStatus; clientId: string | null }> {
  if (!isBillable) {
    return { billableStatus: 'non_billable', clientId: null };
  }
  if (project.clientId) {
    const [client] = await tx
      .select({ id: parties.id, type: parties.type, active: parties.active })
      .from(parties)
      .where(eq(parties.id, project.clientId));
    if (client && client.active && isInvoiceableParty(client.type)) {
      return { billableStatus: 'billable', clientId: client.id };
    }
  }
  return { billableStatus: 'pending_review', clientId: null };
}

/** Edits an unbilled attendance entry on a project. */
export async function updateAttendanceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  attendanceId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and attendance cannot be edited.`,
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
  if (row.billedBillId) {
    throw new AttendanceError(409, {
      code: 'CONFLICT',
      message:
        'This attendance entry is already linked to a labour bill. Delete or cancel the bill before editing.',
    });
  }
  await assertAttendanceNotPeriodLockedInTx(tx, actor, row, 'edit this attendance entry');

  const body = (rawBody ?? {}) as Partial<LabourAttendanceInput>;
  const resolvedSite = await resolveOptionalProjectSiteInTx(
    tx,
    company.id,
    project,
    String(body.siteId ?? row.siteId),
  );
  const input = normalizeLabourAttendanceInput({
    siteId: resolvedSite.siteId,
    contractorId: String(body.contractorId ?? row.contractorId),
    workDate: String(body.workDate ?? row.workDate),
    activity: String(body.activity ?? row.activity),
    workers: Number(body.workers ?? row.workers),
    hoursCenti: Number(body.hoursCenti ?? row.hoursCenti),
    otRatePaise: Number(body.otRatePaise ?? row.otRatePaise ?? 0),
    notes: body.notes !== undefined ? String(body.notes) : row.notes,
    isBillable: body.isBillable !== undefined ? Boolean(body.isBillable) : Boolean(row.isBillable),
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
  if (input.isBillable && !project.clientId) {
    fieldErrors.isBillable = 'Link a client to this project before marking labour billable.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the attendance details.',
      fieldErrors,
    });
  }
  const contractor = partyRows[0]!;

  await tx
    .update(labourAttendance)
    .set({
      siteId: input.siteId,
      contractorId: contractor.id,
      workDate: input.workDate,
      activity: input.activity,
      workers: input.workers,
      hoursCenti: input.hoursCenti,
      otRatePaise: input.otRatePaise ?? 0,
      notes: input.notes,
      isBillable: Boolean(input.isBillable),
    })
    .where(eq(labourAttendance.id, row.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated attendance on ${input.workDate}: ${contractor.name} · ${input.activity} (${input.workers} workers, ${formatHoursCenti(input.hoursCenti)} OT hrs)`,
  });

  const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
  return fresh!;
}

/** Deletes an unbilled attendance entry on a project. */
export async function deleteAttendanceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  attendanceId: string,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and attendance cannot be deleted.`,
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
  if (row.billedBillId) {
    throw new AttendanceError(409, {
      code: 'CONFLICT',
      message:
        'This attendance entry is already linked to a labour bill. Delete the draft bill first.',
    });
  }
  await assertAttendanceNotPeriodLockedInTx(tx, actor, row, 'delete this attendance entry');

  await tx.delete(labourAttendance).where(eq(labourAttendance.id, row.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'delete',
    actor,
    summary: `Deleted attendance on ${row.workDate}: ${row.activity} (${row.workers} workers)`,
  });

  const [fresh] = await loadProjectDetailsInTx(tx, [project.id]);
  return fresh!;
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
  await assertAttendanceNotPeriodLockedInTx(
    tx,
    actor,
    row,
    'change billable status of this labour activity',
  );
  if (Boolean(row.isBillable) !== body.isBillable) {
    let resolvedBilledBillLineId: string | null = row.billedBillLineId ?? null;

    if (row.billedBillId) {
      const [parentBill] = await tx
        .select({ id: bills.id, status: bills.status })
        .from(bills)
        .where(eq(bills.id, row.billedBillId));
      if (parentBill) {
        const linkedLineIds = [row.billedBillLineId, row.billedOtBillLineId].filter(
          (id): id is string => Boolean(id),
        );
        const matchedLines =
          linkedLineIds.length > 0
            ? await tx
                .select()
                .from(billLines)
                .where(inArray(billLines.id, linkedLineIds))
                .for('update')
            : await (async () => {
                const allLines = await tx
                  .select()
                  .from(billLines)
                  .where(eq(billLines.billId, row.billedBillId!))
                  .orderBy(asc(billLines.lineNo))
                  .for('update');
                if (allLines.length === 1) return allLines;
                const prefix = `${row.activity.toLowerCase()} · `;
                return allLines.filter(
                  (l) =>
                    l.siteId === row.siteId && l.description.toLowerCase().startsWith(prefix),
                );
              })();

        if (matchedLines.some((l) => l.billedInvoiceId)) {
          await assertBilledInvoiceNotPeriodLockedInTx(
            tx,
            actor,
            matchedLines.map((l) => l.billedInvoiceId),
            'change billable status of this labour activity',
          );
          throw new AttendanceError(409, {
            code: 'CONFLICT',
            message:
              'This labour activity has already been billed on a client invoice and its billable status cannot be changed.',
          });
        }

        if (matchedLines.length > 0) {
          if (!row.billedBillLineId && matchedLines.length === 1) {
            resolvedBilledBillLineId = matchedLines[0]!.id;
          }
          const desired = await resolveProjectBillableLineFieldsInTx(
            tx,
            project,
            body.isBillable,
          );
          let updatedAnyLine = false;
          for (const line of matchedLines) {
            if (!body.isBillable) {
              const siblings = await tx
                .select({
                  id: labourAttendance.id,
                  billedBillLineId: labourAttendance.billedBillLineId,
                  billedOtBillLineId: labourAttendance.billedOtBillLineId,
                  siteId: labourAttendance.siteId,
                  activity: labourAttendance.activity,
                })
                .from(labourAttendance)
                .where(
                  and(
                    eq(labourAttendance.billedBillId, row.billedBillId),
                    eq(labourAttendance.isBillable, true),
                    ne(labourAttendance.id, row.id),
                  ),
                );
              const hasOtherBillableSibling = siblings.some((s) =>
                s.billedBillLineId || s.billedOtBillLineId
                  ? s.billedBillLineId === line.id || s.billedOtBillLineId === line.id
                  : s.siteId === line.siteId &&
                    line.description
                      .toLowerCase()
                      .startsWith(`${s.activity.toLowerCase()} · `),
              );
              if (hasOtherBillableSibling) continue;
            }
            await tx
              .update(billLines)
              .set({
                billableStatus: desired.billableStatus,
                clientId: desired.clientId,
              })
              .where(eq(billLines.id, line.id));
            updatedAnyLine = true;
          }
          if (updatedAnyLine) {
            await tx
              .update(bills)
              .set({ updatedAt: new Date() })
              .where(eq(bills.id, row.billedBillId));
          }
        }
      }
    }

    await tx
      .update(labourAttendance)
      .set({
        isBillable: body.isBillable,
        ...(resolvedBilledBillLineId !== (row.billedBillLineId ?? null)
          ? { billedBillLineId: resolvedBilledBillLineId }
          : {}),
      })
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

async function maybePostLabourBillInTx(
  tx: Transaction,
  companyId: string,
  bill: Bill,
  actor: AuthUser,
  autoPost: boolean,
): Promise<Bill> {
  if (!autoPost) return bill;
  try {
    const payableLedger = await ensureStarterLedgerInTx(tx, companyId, 'Trade Payables');
    return await postBillInTx(
      tx,
      companyId,
      bill.id,
      {
        payableLedgerId: payableLedger.id,
        taxLedgerId: null,
        tdsLedgerId: null,
      },
      actor,
      { number: '' },
      { system: true },
    );
  } catch (error) {
    if (error instanceof BillError) throw new AttendanceError(error.status, error.body);
    if (error instanceof PostingError) {
      throw new AttendanceError(error.status, { code: error.code, message: error.message });
    }
    throw error;
  }
}

/**
 * Creates a draft (or auto-posted) labour contractor bill from unbilled attendance (F5.04).
 * Quantities are man-days at the agreed rate, charged to Labour Charges with cost category
 * `labour`; the attendance is then linked to the bill so it cannot be billed again.
 */
export async function createLabourBillInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
) {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  const autoPost = Boolean(body.autoPost);
  const request = {
    contractorId: String(body.contractorId ?? ''),
    attendanceIds: Array.isArray(body.attendanceIds)
      ? body.attendanceIds.filter((id): id is string => typeof id === 'string')
      : [],
    ratePaise: Number(body.ratePaise),
    otRatePaise:
      body.otRatePaise === undefined || body.otRatePaise === null ? 0 : Number(body.otRatePaise),
    supplierInvoiceNumber: String(body.supplierInvoiceNumber ?? '').trim(),
    invoiceDate: String(body.invoiceDate ?? ''),
    dueDate: String(body.dueDate ?? ''),
    ledgerId: typeof body.ledgerId === 'string' ? body.ledgerId.trim() : '',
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
  const [contractorRow] = UUID_RE.test(request.contractorId)
    ? await tx
        .select({ type: parties.type })
        .from(parties)
        .where(eq(parties.id, request.contractorId))
    : [];
  const partyType = (contractorRow?.type as PartyType | undefined) ?? 'labour_contractor';
  const defaultCategory = PRIMARY_CATEGORY_BY_PARTY[partyType] ?? 'labour';
  // Charge to the chosen or default expense ledger for this party type, auto-creating it if absent.
  const ledger = await resolveAttendanceExpenseLedgerInTx(
    tx,
    company.id,
    partyType,
    request.ledgerId,
  );
  const lineCostCategory =
    (ledger.costCategory as ProjectCostCategory | null) ?? defaultCategory;
  const selected = records.filter((r) => request.attendanceIds.includes(r.id));
  const lines = buildLabourBillLines(selected, request.ratePaise, request.otRatePaise);
  const days = selected.reduce((sum, r) => sum + r.workers, 0);
  const billableDefaults = lines.some((l) => l.isBillable)
    ? await resolveProjectBillableLineFieldsInTx(tx, project, true)
    : { billableStatus: 'non_billable' as const, clientId: null };
  try {
    const bill = await createDraftBillInTx(tx, company.id, actor, {
      partyId: request.contractorId,
      supplierInvoiceNumber: request.supplierInvoiceNumber,
      invoiceDate: request.invoiceDate,
      dueDate: request.dueDate,
      narration: `Labour bill from attendance: ${project.name} · ${days} man-days.`,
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
        costCategory: lineCostCategory,
        ...(line.isBillable
          ? billableDefaults
          : { billableStatus: 'non_billable' as const, clientId: null }),
      })),
    });
    let linkedAttendance = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const ids = line?.attendanceIds ?? [];
      if (ids.length === 0) continue;
      linkedAttendance = true;
      if (line?.isOt) {
        await tx
          .update(labourAttendance)
          .set({
            billedBillId: bill.id,
            billedOtBillLineId: bill.lines[i]?.id ?? null,
            otRatePaise: request.otRatePaise,
          })
          .where(inArray(labourAttendance.id, ids));
      } else {
        await tx
          .update(labourAttendance)
          .set({
            billedBillId: bill.id,
            billedBillLineId: bill.lines[i]?.id ?? null,
          })
          .where(inArray(labourAttendance.id, ids));
      }
    }
    if (!linkedAttendance && request.attendanceIds.length > 0) {
      await tx
        .update(labourAttendance)
        .set({ billedBillId: bill.id })
        .where(inArray(labourAttendance.id, request.attendanceIds));
    }
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Billed ${selected.length} attendance entries (${days} man-days) on labour bill ${bill.supplierInvoiceNumber}${autoPost ? ' (auto-posted)' : ''}.`,
    });
    return await maybePostLabourBillInTx(tx, company.id, bill, actor, autoPost);
  } catch (error) {
    if (error instanceof AttendanceError) throw error;
    const body = (error as { body?: ApiErrorBody; status?: number }).body;
    const status = (error as { status?: number }).status;
    if (body && status) throw new AttendanceError(status, body);
    throw error;
  }
}

const PRIMARY_CATEGORY_BY_PARTY: Record<PartyType, ProjectCostCategory> = {
  labour_contractor: 'labour',
  employee: 'labour',
  subcontractor: 'subcontractor',
  supplier: 'material',
  other: 'other',
  customer: 'other',
};

async function resolveAttendanceExpenseLedgerInTx(
  tx: Transaction,
  companyId: string,
  partyType: PartyType,
  requestedLedgerId?: string,
): Promise<{ id: string; name: string; costCategory: string | null }> {
  if (requestedLedgerId && UUID_RE.test(requestedLedgerId)) {
    const [requested] = await tx
      .select({ id: ledgers.id, name: ledgers.name, costCategory: ledgers.costCategory })
      .from(ledgers)
      .where(and(eq(ledgers.id, requestedLedgerId), eq(ledgers.nature, 'expense')));
    if (requested) return requested;
  }

  return ensureDefaultExpenseLedgerInTx(
    tx,
    companyId,
    PRIMARY_CATEGORY_BY_PARTY[partyType] ?? 'labour',
  );
}

/**
 * Atomically records attendance entries and generates draft bills grouped by party
 * and bill number (so multiple entries for the same contractor can form one bill, or different
 * parties/bill numbers produce separate bills).
 */
export async function createAttendanceWithBillsInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id' | 'role'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<AttendanceWithBillsResponse> {
  if (isProjectScoped(company.role) && !project.members.some((m) => m.userId === actor.id)) {
    throw new AttendanceError(403, {
      code: 'FORBIDDEN',
      message: 'You are not assigned to this project.',
    });
  }
  if (project.status === 'closed') {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot record attendance.`,
    });
  }

  const body = (rawBody ?? {}) as Partial<AttendanceWithBillsRequest>;
  const autoPost = Boolean(body.autoPost);
  const rawEntries: unknown[] = Array.isArray(body.entries) ? body.entries : [];
  const request: AttendanceWithBillsRequest = {
    entries: rawEntries.map((item) => {
      const e = (item ?? {}) as Record<string, unknown>;
      return {
        siteId: String(e.siteId ?? ''),
        contractorId: String(e.contractorId ?? ''),
        workDate: String(e.workDate ?? ''),
        activity: String(e.activity ?? ''),
        workers: Number(e.workers),
        hoursCenti: e.hoursCenti === undefined || e.hoursCenti === null ? 0 : Number(e.hoursCenti),
        otRatePaise:
          e.otRatePaise === undefined || e.otRatePaise === null ? 0 : Number(e.otRatePaise),
        notes: typeof e.notes === 'string' ? e.notes : '',
        isBillable: Boolean(e.isBillable),
        pricingMode: e.pricingMode === 'fixed' ? 'fixed' : ('per_day' as AttendanceBillPricingMode),
        ratePaise: Number(e.ratePaise),
        supplierInvoiceNumber:
          typeof e.supplierInvoiceNumber === 'string' ? e.supplierInvoiceNumber.trim() : '',
        ledgerId: typeof e.ledgerId === 'string' ? e.ledgerId.trim() : '',
      };
    }),
    supplierInvoiceNumber:
      typeof body.supplierInvoiceNumber === 'string' ? body.supplierInvoiceNumber.trim() : '',
    invoiceDate: String(body.invoiceDate ?? ''),
    dueDate: String(body.dueDate ?? ''),
  };

  const batchErrors = validateAttendanceWithBillsRequest(request);
  if (Object.keys(batchErrors).length > 0) {
    throw new AttendanceError(400, {
      code: 'VALIDATION_FAILED',
      message: Object.values(batchErrors)[0] ?? 'Check the highlighted bill fields.',
      fieldErrors: batchErrors,
    });
  }

  const contractorIds = [
    ...new Set(request.entries.map((e) => e.contractorId).filter((id) => UUID_RE.test(id))),
  ];
  const partyRows = contractorIds.length
    ? await tx
        .select({
          id: parties.id,
          code: parties.code,
          name: parties.name,
          type: parties.type,
          active: parties.active,
        })
        .from(parties)
        .where(inArray(parties.id, contractorIds))
    : [];

  interface PreparedEntry {
    id: string;
    siteId: string;
    siteCode: string;
    party: (typeof partyRows)[number];
    input: LabourAttendanceInput;
    pricingMode: AttendanceBillPricingMode;
    ratePaise: number;
    otRatePaise: number;
    explicitBillNumber: string;
    ledgerId: string;
  }

  const prepared: PreparedEntry[] = [];
  for (let i = 0; i < request.entries.length; i += 1) {
    const entry = request.entries[i]!;
    const resolvedSite = await resolveOptionalProjectSiteInTx(tx, company.id, project, entry.siteId);
    const input = normalizeLabourAttendanceInput({
      siteId: resolvedSite.siteId,
      contractorId: entry.contractorId,
      workDate: entry.workDate,
      activity: entry.activity,
      workers: entry.workers,
      hoursCenti: entry.hoursCenti,
      otRatePaise: entry.otRatePaise ?? 0,
      notes: entry.notes,
      isBillable: entry.isBillable,
    });
    const fieldErrors = validateLabourAttendance(input, resolvedSite.sites, partyRows);
    if (Object.keys(fieldErrors).length > 0) {
      throw new AttendanceError(400, {
        code: 'VALIDATION_FAILED',
        message: `Row ${i + 1}: ${Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.'}`,
        fieldErrors,
      });
    }
    const site = resolvedSite.sites.find((s) => s.id === input.siteId)!;
    const party = partyRows.find((p) => p.id === input.contractorId)!;
    prepared.push({
      id: uuidv7(),
      siteId: site.id,
      siteCode: site.code,
      party,
      input,
      pricingMode: entry.pricingMode ?? 'per_day',
      ratePaise: entry.ratePaise,
      otRatePaise: input.otRatePaise ?? 0,
      explicitBillNumber: entry.supplierInvoiceNumber || request.supplierInvoiceNumber || '',
      ledgerId: entry.ledgerId ?? '',
    });
  }

  for (const item of prepared) {
    await tx.insert(labourAttendance).values({
      id: item.id,
      companyId: company.id,
      projectId: project.id,
      siteId: item.siteId,
      contractorId: item.party.id,
      workDate: item.input.workDate,
      activity: item.input.activity,
      workers: item.input.workers,
      hoursCenti: item.input.hoursCenti,
      otRatePaise: item.otRatePaise,
      notes: item.input.notes ?? '',
      isBillable: Boolean(item.input.isBillable),
      createdBy: actor.id,
    });
  }

  // Group entries by party + explicit bill number so rows for the same party share one bill.
  const groups = new Map<string, PreparedEntry[]>();
  for (const item of prepared) {
    const key = `${item.party.id}::${item.explicitBillNumber}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  const usedBillNumbers = new Set<string>();
  const createdBills: Bill[] = [];
  const billableDefaults = prepared.some((item) => item.input.isBillable)
    ? await resolveProjectBillableLineFieldsInTx(tx, project, true)
    : { billableStatus: 'non_billable' as const, clientId: null };

  try {
    for (const group of groups.values()) {
      const party = group[0]!.party;
      const baseNum = group[0]!.explicitBillNumber;
      let supplierInvoiceNumber: string;
      if (baseNum) {
        supplierInvoiceNumber = usedBillNumbers.has(baseNum)
          ? `${baseNum}-${party.code}`
          : baseNum;
      } else {
        const shortId = group[0]!.id.slice(-4).toUpperCase();
        supplierInvoiceNumber = `ATT-${request.invoiceDate.replace(/-/g, '')}-${party.code}-${shortId}`;
      }
      usedBillNumbers.add(supplierInvoiceNumber);

      const billLinesPayload = [];
      const lineLinks: Array<{ attendanceId: string; baseLineIdx: number; otLineIdx: number | null }> =
        [];
      for (const item of group) {
        const ledger = await resolveAttendanceExpenseLedgerInTx(
          tx,
          company.id,
          party.type as PartyType,
          item.ledgerId,
        );
        const lineBillableDefaults = item.input.isBillable
          ? billableDefaults
          : { billableStatus: 'non_billable' as const, clientId: null };
        const lineCostCategory = (ledger.costCategory as ProjectCostCategory | null) ?? 'labour';
        const line = buildAttendanceBillLine({
          activity: item.input.activity,
          siteCode: item.siteCode,
          siteId: item.siteId,
          workers: item.input.workers,
          pricingMode: item.pricingMode,
          ratePaise: item.ratePaise,
          isBillable: Boolean(item.input.isBillable),
        });
        const baseLineIdx = billLinesPayload.length;
        billLinesPayload.push({
          description: line.description,
          ledgerId: ledger.id,
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: 0,
          projectId: project.id,
          siteId: line.siteId,
          costCategory: lineCostCategory,
          ...lineBillableDefaults,
        });

        let otLineIdx: number | null = null;
        const otLine = buildAttendanceOtBillLine({
          activity: item.input.activity,
          siteCode: item.siteCode,
          siteId: item.siteId,
          hoursCenti: item.input.hoursCenti,
          otRatePaise: item.otRatePaise,
          isBillable: Boolean(item.input.isBillable),
        });
        if (otLine) {
          otLineIdx = billLinesPayload.length;
          billLinesPayload.push({
            description: otLine.description,
            ledgerId: ledger.id,
            quantityMilli: otLine.quantityMilli,
            ratePaise: otLine.ratePaise,
            taxRate: 0,
            projectId: project.id,
            siteId: otLine.siteId,
            costCategory: lineCostCategory,
            ...lineBillableDefaults,
          });
        }
        lineLinks.push({ attendanceId: item.id, baseLineIdx, otLineIdx });
      }

      const totalWorkers = group.reduce((sum, item) => sum + item.input.workers, 0);
      const bill = await createDraftBillInTx(tx, company.id, actor, {
        partyId: party.id,
        supplierInvoiceNumber,
        invoiceDate: request.invoiceDate,
        dueDate: request.dueDate,
        narration: `Attendance bill (${project.name} · ${group.length} ${group.length === 1 ? 'entry' : 'entries'}, ${totalWorkers} workers).`,
        tdsSection: '',
        tdsRateBp: 0,
        lines: billLinesPayload,
      });

      for (const link of lineLinks) {
        await tx
          .update(labourAttendance)
          .set({
            billedBillId: bill.id,
            billedBillLineId: bill.lines[link.baseLineIdx]?.id ?? null,
            billedOtBillLineId:
              link.otLineIdx !== null ? (bill.lines[link.otLineIdx]?.id ?? null) : null,
          })
          .where(eq(labourAttendance.id, link.attendanceId));
      }
      createdBills.push(await maybePostLabourBillInTx(tx, company.id, bill, actor, autoPost));
    }
  } catch (error) {
    if (error instanceof AttendanceError) throw error;
    const errBody = (error as { body?: ApiErrorBody; status?: number }).body;
    const status = (error as { status?: number }).status;
    if (errBody && status) throw new AttendanceError(status, errBody);
    throw error;
  }

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Recorded ${prepared.length} attendance ${prepared.length === 1 ? 'entry' : 'entries'} with ${createdBills.length} ${createdBills.length === 1 ? 'bill' : 'bills'} (${createdBills.map((b) => b.supplierInvoiceNumber).join(', ')}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return { project: detail!, bills: createdBills };
}
