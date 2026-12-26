import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  companies,
  dimensionValues,
  invoices,
  ledgers,
  projectRateSchedules,
  projectWorkEntries,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  agreedRateAmountPaise,
  formatPaise,
  formatQuantity,
  isInterState,
  normalizeRateScheduleInput,
  normalizeWorkEntryInput,
  validateAgreedRateBilling,
  validateRateSchedule,
  validateWorkEntry,
  diffRecords,
  type AgreedRateBillingInput,
  type CompanySummary,
  type Invoice,
  type IsoDate,
  type ProjectDetail,
  type ProjectRateSchedule,
  type ProjectRateScheduleInput,
  type ProjectWorkEntry,
  type ProjectWorkEntryInput,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { assertBilledInvoiceNotPeriodLockedInTx } from './period-lock';
import { ensureDefaultIncomeLedgerInTx } from '../chart/chart';
import {
  checkInvoiceReferences,
  INVOICE_AUDIT_FIELDS,
  insertDraftInvoice,
  invoiceAuditView,
  InvoiceError,
  loadInvoice,
} from '../invoices/routes';
import { findClosedCostBlockInTx, loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AgreedRateError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function invalid(fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') {
  const firstMessage =
    fieldErrors.form ??
    fieldErrors.workEntryIds ??
    fieldErrors.partyId ??
    fieldErrors.incomeLedgerId ??
    fieldErrors.itemName ??
    fieldErrors.rateScheduleId ??
    Object.values(fieldErrors)[0] ??
    fallback;
  return new AgreedRateError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors,
  });
}

const rateScheduleBody = z.object({
  itemName: z.string().max(500).default(''),
  unit: z.string().max(100).default(''),
  ratePaise: z.number().default(Number.NaN),
  ledgerId: z.string().max(100).nullable().optional(),
  taxRate: z.number().optional(),
  active: z.boolean().optional(),
});

const workEntryBody = z.object({
  rateScheduleId: z.string().max(100).default(''),
  siteId: z.string().max(100).nullable().optional(),
  workDate: z.string().max(30).default(''),
  description: z.string().max(1000).optional(),
  quantityMilli: z.number().default(Number.NaN),
  isBillable: z.boolean().optional(),
});

const toggleBillableBody = z.object({
  isBillable: z.boolean(),
});

const agreedRateInvoiceBody = z.object({
  workEntryIds: z.array(z.string().max(100)).max(500).default([]),
  partyId: z.string().max(100).nullable().optional(),
  incomeLedgerId: z.string().max(100).nullable().optional(),
  taxRate: z.number().nullable().optional(),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  placeOfSupply: z.string().max(10).default(''),
  narration: z.string().max(2000).default(''),
  siteId: z.string().max(100).nullable().optional(),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().optional(),
});

/** Loads contract rate schedules for the given projects, active first then alphabetical. */
export async function loadRateSchedulesByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectRateSchedule[]>> {
  const result = new Map<string, ProjectRateSchedule[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: projectRateSchedules,
      ledgerName: ledgers.name,
    })
    .from(projectRateSchedules)
    .leftJoin(ledgers, eq(ledgers.id, projectRateSchedules.ledgerId))
    .where(inArray(projectRateSchedules.projectId, [...projectIds]))
    .orderBy(
      desc(projectRateSchedules.active),
      asc(projectRateSchedules.itemName),
      asc(projectRateSchedules.id),
    );
  for (const { row, ledgerName } of rows) {
    const list = result.get(row.projectId) ?? [];
    list.push({
      id: row.id,
      companyId: row.companyId,
      projectId: row.projectId,
      itemName: row.itemName,
      unit: row.unit,
      ratePaise: row.ratePaise,
      ledgerId: row.ledgerId,
      ledgerName: ledgerName ?? null,
      taxRate: row.taxRate,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
    result.set(row.projectId, list);
  }
  return result;
}

/** Loads work entries (quantities, days, hours) for the given projects, newest first. */
export async function loadWorkEntriesByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectWorkEntry[]>> {
  const result = new Map<string, ProjectWorkEntry[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: projectWorkEntries,
      itemName: projectRateSchedules.itemName,
      unit: projectRateSchedules.unit,
      ratePaise: projectRateSchedules.ratePaise,
      defaultLedgerId: projectRateSchedules.ledgerId,
      defaultTaxRate: projectRateSchedules.taxRate,
      siteCode: dimensionValues.code,
      siteName: dimensionValues.name,
      billedInvoiceNumber: invoices.invoiceNumber,
    })
    .from(projectWorkEntries)
    .innerJoin(
      projectRateSchedules,
      eq(projectRateSchedules.id, projectWorkEntries.rateScheduleId),
    )
    .leftJoin(dimensionValues, eq(dimensionValues.id, projectWorkEntries.siteId))
    .leftJoin(invoices, eq(invoices.id, projectWorkEntries.billedInvoiceId))
    .where(inArray(projectWorkEntries.projectId, [...projectIds]))
    .orderBy(
      desc(projectWorkEntries.workDate),
      desc(projectWorkEntries.createdAt),
      desc(projectWorkEntries.id),
    );
  for (const r of rows) {
    const list = result.get(r.row.projectId) ?? [];
    list.push({
      id: r.row.id,
      companyId: r.row.companyId,
      projectId: r.row.projectId,
      siteId: r.row.siteId,
      siteCode: r.siteCode ?? null,
      siteName: r.siteName ?? null,
      rateScheduleId: r.row.rateScheduleId,
      itemName: r.itemName,
      unit: r.unit,
      ratePaise: r.ratePaise,
      defaultLedgerId: r.defaultLedgerId,
      defaultTaxRate: r.defaultTaxRate,
      workDate: r.row.workDate as IsoDate,
      description: r.row.description,
      quantityMilli: r.row.quantityMilli,
      amountPaise: agreedRateAmountPaise(r.row.quantityMilli, r.ratePaise),
      isBillable: r.row.isBillable,
      billedInvoiceId: r.row.billedInvoiceId,
      billedInvoiceNumber: r.billedInvoiceNumber ?? null,
      createdAt: r.row.createdAt.toISOString(),
      updatedAt: r.row.updatedAt.toISOString(),
    });
    result.set(r.row.projectId, list);
  }
  return result;
}

async function resolveIncomeLedgerId(tx: Transaction, ledgerId: string | null) {
  if (!ledgerId) return null;
  if (!UUID_RE.test(ledgerId)) {
    throw invalid({ ledgerId: 'Choose an income ledger from this company.' });
  }
  const [ledger] = await tx
    .select({ id: ledgers.id, nature: ledgers.nature })
    .from(ledgers)
    .where(eq(ledgers.id, ledgerId));
  if (!ledger || ledger.nature !== 'income') {
    throw invalid({ ledgerId: 'Choose an income ledger.' });
  }
  return ledger.id;
}

export async function createRateScheduleInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new AgreedRateError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot modify rate schedules.`,
    });
  }
  const parsed = rateScheduleBody.safeParse(rawBody);
  const rawInput: ProjectRateScheduleInput = parsed.success
    ? parsed.data
    : { itemName: '', unit: '', ratePaise: Number.NaN };
  const input = normalizeRateScheduleInput(rawInput);
  const errors = validateRateSchedule(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const ledgerId = await resolveIncomeLedgerId(tx, input.ledgerId);
  try {
    await tx.insert(projectRateSchedules).values({
      id: uuidv7(),
      companyId: company.id,
      projectId: project.id,
      itemName: input.itemName,
      unit: input.unit,
      ratePaise: input.ratePaise,
      ledgerId,
      taxRate: input.taxRate,
      active: input.active,
      createdBy: actor.id,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
    const message = `A rate schedule for "${input.itemName}" already exists on this project.`;
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message,
      fieldErrors: { itemName: message },
    });
  }

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Added rate schedule "${input.itemName}" (${formatPaise(input.ratePaise)} per ${input.unit}, GST ${input.taxRate}%).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function updateRateScheduleInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  scheduleId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(scheduleId)) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Rate schedule not found.' });
  }
  if (project.status === 'closed') {
    throw new AgreedRateError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot modify rate schedules.`,
    });
  }
  const [existing] = await tx
    .select()
    .from(projectRateSchedules)
    .where(
      and(eq(projectRateSchedules.id, scheduleId), eq(projectRateSchedules.projectId, project.id)),
    )
    .for('update');
  if (!existing) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Rate schedule not found.' });
  }

  const parsed = rateScheduleBody.safeParse(rawBody);
  const rawInput: ProjectRateScheduleInput = parsed.success
    ? {
        itemName: parsed.data.itemName,
        unit: parsed.data.unit,
        ratePaise: parsed.data.ratePaise,
        ledgerId: parsed.data.ledgerId !== undefined ? parsed.data.ledgerId : existing.ledgerId,
        taxRate: parsed.data.taxRate !== undefined ? parsed.data.taxRate : existing.taxRate,
        active: parsed.data.active !== undefined ? parsed.data.active : existing.active,
      }
    : { itemName: '', unit: '', ratePaise: Number.NaN };
  const input = normalizeRateScheduleInput(rawInput);
  const errors = validateRateSchedule(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const ledgerId = await resolveIncomeLedgerId(tx, input.ledgerId);
  try {
    await tx
      .update(projectRateSchedules)
      .set({
        itemName: input.itemName,
        unit: input.unit,
        ratePaise: input.ratePaise,
        ledgerId,
        taxRate: input.taxRate,
        active: input.active,
        updatedAt: new Date(),
      })
      .where(eq(projectRateSchedules.id, existing.id));
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
    const message = `A rate schedule for "${input.itemName}" already exists on this project.`;
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message,
      fieldErrors: { itemName: message },
    });
  }

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated rate schedule "${input.itemName}" (${formatPaise(input.ratePaise)} per ${input.unit}, ${input.active ? 'Active' : 'Inactive'}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function createWorkEntryInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new AgreedRateError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot record new work entries.`,
    });
  }

  const parsed = workEntryBody.safeParse(rawBody);
  const rawInput: ProjectWorkEntryInput = parsed.success
    ? parsed.data
    : { rateScheduleId: '', workDate: '', quantityMilli: Number.NaN };
  const input = normalizeWorkEntryInput(rawInput);

  const schedules = project.rateSchedules ?? [];
  const errors = validateWorkEntry(input, schedules, project.sites, {
    projectStatus: project.status,
  });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  if (input.siteId) {
    const block = await findClosedCostBlockInTx(tx, {
      pairs: [{ projectId: project.id, siteId: input.siteId, siteField: 'siteId' }],
    });
    if (block) {
      throw new AgreedRateError(block.code === 'PROJECT_CLOSED' ? 409 : 400, {
        code: block.code,
        message: block.message,
        fieldErrors: { siteId: block.message },
      });
    }
  }

  const schedule = schedules.find((s) => s.id === input.rateScheduleId)!;
  const amount = agreedRateAmountPaise(input.quantityMilli, schedule.ratePaise);
  await tx.insert(projectWorkEntries).values({
    id: uuidv7(),
    companyId: company.id,
    projectId: project.id,
    siteId: input.siteId,
    rateScheduleId: schedule.id,
    workDate: input.workDate,
    description: input.description,
    quantityMilli: input.quantityMilli,
    isBillable: input.isBillable,
    createdBy: actor.id,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Recorded work entry on ${input.workDate}: ${schedule.itemName} — ${formatQuantity(input.quantityMilli)} ${schedule.unit} × ${formatPaise(schedule.ratePaise)} = ${formatPaise(amount)}${input.isBillable ? '' : ' (Non-billable)'}.`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function updateWorkEntryInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  entryId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(entryId)) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  if (project.status === 'closed') {
    throw new AgreedRateError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot modify work entries.`,
    });
  }

  const [existing] = await tx
    .select()
    .from(projectWorkEntries)
    .where(and(eq(projectWorkEntries.id, entryId), eq(projectWorkEntries.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  if (existing.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [existing.billedInvoiceId],
      'edit this work entry',
    );
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message: 'This work entry is already billed and cannot be edited.',
    });
  }

  const parsed = workEntryBody.safeParse(rawBody);
  const rawInput: ProjectWorkEntryInput = parsed.success
    ? parsed.data
    : { rateScheduleId: '', workDate: '', quantityMilli: Number.NaN };
  const input = normalizeWorkEntryInput(rawInput);

  const schedules = project.rateSchedules ?? [];
  const errors = validateWorkEntry(input, schedules, project.sites, {
    projectStatus: project.status,
  });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  if (input.siteId) {
    const block = await findClosedCostBlockInTx(tx, {
      pairs: [{ projectId: project.id, siteId: input.siteId, siteField: 'siteId' }],
    });
    if (block) {
      throw new AgreedRateError(block.code === 'PROJECT_CLOSED' ? 409 : 400, {
        code: block.code,
        message: block.message,
        fieldErrors: { siteId: block.message },
      });
    }
  }

  const schedule = schedules.find((s) => s.id === input.rateScheduleId)!;
  await tx
    .update(projectWorkEntries)
    .set({
      siteId: input.siteId,
      rateScheduleId: schedule.id,
      workDate: input.workDate,
      description: input.description,
      quantityMilli: input.quantityMilli,
      isBillable: input.isBillable,
      updatedAt: new Date(),
    })
    .where(eq(projectWorkEntries.id, existing.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated draft work entry on ${input.workDate}: ${schedule.itemName} — ${formatQuantity(input.quantityMilli)} ${schedule.unit}.`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function deleteWorkEntryInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  entryId: string,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(entryId)) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  if (project.status === 'closed') {
    throw new AgreedRateError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and work entries cannot be deleted.`,
    });
  }
  const [existing] = await tx
    .select()
    .from(projectWorkEntries)
    .where(and(eq(projectWorkEntries.id, entryId), eq(projectWorkEntries.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  if (existing.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [existing.billedInvoiceId],
      'delete this work entry',
    );
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message: 'This work entry is already billed and cannot be deleted.',
    });
  }
  await tx.delete(projectWorkEntries).where(eq(projectWorkEntries.id, existing.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'delete',
    actor,
    summary: `Deleted work entry on ${existing.workDate}: ${existing.description}`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function toggleWorkEntryBillableInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  entryId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(entryId)) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  const parsed = toggleBillableBody.safeParse(rawBody);
  if (!parsed.success) {
    throw invalid({ isBillable: 'Specify whether the work entry is billable.' });
  }
  const [existing] = await tx
    .select()
    .from(projectWorkEntries)
    .where(and(eq(projectWorkEntries.id, entryId), eq(projectWorkEntries.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new AgreedRateError(404, { code: 'NOT_FOUND', message: 'Work entry not found.' });
  }
  if (existing.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [existing.billedInvoiceId],
      'change billable status of this work entry',
    );
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message: 'This work entry is already billed and its billable flag cannot be changed.',
    });
  }
  if (existing.isBillable !== parsed.data.isBillable) {
    await tx
      .update(projectWorkEntries)
      .set({ isBillable: parsed.data.isBillable, updatedAt: new Date() })
      .where(eq(projectWorkEntries.id, existing.id));
    const entry = (project.workEntries ?? []).find((item) => item.id === existing.id);
    await recordAudit(tx, {
      companyId: company.id,
      entityType: 'project',
      entityId: project.id,
      action: 'edit',
      actor,
      summary: `Marked work entry ${entry?.itemName ?? existing.workDate} as ${parsed.data.isBillable ? 'Billable' : 'Non-billable'}.`,
    });
  }
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function createAgreedRateInvoiceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<Invoice> {
  const parsed = agreedRateInvoiceBody.safeParse(rawBody);
  if (!parsed.success) {
    throw invalid({ workEntryIds: 'Check the agreed-rate billing inputs.' });
  }
  const data = parsed.data;
  const rawIds = data.workEntryIds.map((id) => id.trim()).filter(Boolean);
  if (rawIds.length === 0) {
    throw invalid({ workEntryIds: 'Select at least one work entry to invoice.' });
  }
  if (rawIds.some((id) => !UUID_RE.test(id))) {
    throw invalid({ workEntryIds: 'Select valid work entries.' });
  }

  const uniqueIds = [...new Set(rawIds)];
  // Lock selected work entry rows before reading so concurrent billing requests cannot double-bill.
  await tx
    .select({ id: projectWorkEntries.id })
    .from(projectWorkEntries)
    .where(
      and(
        eq(projectWorkEntries.projectId, project.id),
        inArray(projectWorkEntries.id, uniqueIds),
      ),
    )
    .for('update');

  const workEntriesMap = await loadWorkEntriesByProjectInTx(tx, [project.id]);
  const entries = workEntriesMap.get(project.id) ?? [];

  const [companyRow] = await tx
    .select({ stateCode: companies.stateCode })
    .from(companies)
    .where(eq(companies.id, company.id));
  const interState = isInterState(companyRow?.stateCode ?? '', data.placeOfSupply.trim());

  const requestedIncomeLedgerId = data.incomeLedgerId?.trim() ?? '';
  const incomeLedgerId =
    requestedIncomeLedgerId || (await ensureDefaultIncomeLedgerInTx(tx, company.id)).id;

  const billingInput: AgreedRateBillingInput = {
    workEntryIds: rawIds,
    partyId: data.partyId ?? null,
    incomeLedgerId,
    taxRate: data.taxRate ?? null,
    invoiceDate: data.invoiceDate.trim(),
    dueDate: data.dueDate.trim(),
    placeOfSupply: data.placeOfSupply.trim(),
    narration: data.narration.trim(),
    ...(data.siteId !== undefined ? { siteId: data.siteId } : {}),
    retentionRateBp: data.retentionRateBp,
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
  };

  const validation = validateAgreedRateBilling(
    entries,
    billingInput,
    { id: project.id, clientId: project.clientId },
    { interState },
  );

  if (validation.conflictMessage) {
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message: validation.conflictMessage,
      fieldErrors: validation.fieldErrors,
    });
  }
  if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
    throw invalid(validation.fieldErrors);
  }

  try {
    await checkInvoiceReferences(tx, validation.invoiceInput);
  } catch (error) {
    if (error instanceof InvoiceError) {
      throw new AgreedRateError(error.status, error.body);
    }
    throw error;
  }

  const invoiceId = await insertDraftInvoice(
    tx,
    company.id,
    validation.invoiceInput,
    actor.id,
    undefined,
    {
      billingMode: 'agreed_rate',
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      markupPaise: 0,
    },
  );

  const now = new Date();
  const locked = await tx
    .update(projectWorkEntries)
    .set({ billedInvoiceId: invoiceId, updatedAt: now })
    .where(
      and(
        inArray(projectWorkEntries.id, uniqueIds),
        eq(projectWorkEntries.projectId, project.id),
        isNull(projectWorkEntries.billedInvoiceId),
        eq(projectWorkEntries.isBillable, true),
      ),
    )
    .returning({ id: projectWorkEntries.id });

  if (locked.length !== uniqueIds.length) {
    throw new AgreedRateError(409, {
      code: 'CONFLICT',
      message: 'One or more work entries are no longer eligible or were already billed.',
    });
  }

  const created = (await loadInvoice(tx, invoiceId))!;
  const noun = uniqueIds.length === 1 ? 'work entry' : 'work entries';

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'create',
    actor,
    changes: diffRecords(null, invoiceAuditView(created), INVOICE_AUDIT_FIELDS),
    summary: `Invoice ${created.invoiceNumber} created from ${uniqueIds.length} agreed-rate ${noun} (${formatPaise(created.subtotalPaise)})`,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Billed ${uniqueIds.length} ${noun} on agreed-rate invoice ${created.invoiceNumber} (${formatPaise(created.subtotalPaise)}).`,
  });

  return created;
}
