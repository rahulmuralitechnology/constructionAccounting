import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { companies, invoices, projectMilestones, projects, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  calculateMilestoneAmountPaise,
  diffRecords,
  formatMilestonePercentage,
  formatPaise,
  isInterState,
  milestoneApprovalError,
  milestoneClaimError,
  milestoneEditError,
  normalizeMilestoneInput,
  validateMilestone,
  validateMilestoneBilling,
  validateMilestoneClaim,
  type CompanySummary,
  type Invoice,
  type IsoDate,
  type MilestoneBillingInput,
  type MilestoneStatus,
  type ProjectDetail,
  type ProjectMilestone,
  type ProjectMilestoneInput,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import {
  checkInvoiceReferences,
  INVOICE_AUDIT_FIELDS,
  insertDraftInvoice,
  invoiceAuditView,
  InvoiceError,
  loadInvoice,
} from '../invoices/routes';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MilestoneError extends Error {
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
    fieldErrors.milestoneIds ??
    fieldErrors.contractValuePaise ??
    fieldErrors.partyId ??
    fieldErrors.incomeLedgerId ??
    fieldErrors.title ??
    fieldErrors.percentageBp ??
    Object.values(fieldErrors)[0] ??
    fallback;
  return new MilestoneError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors,
  });
}

const milestoneBody = z.object({
  sequenceNo: z.number().optional(),
  title: z.string().max(500).default(''),
  description: z.string().max(1000).optional(),
  percentageBp: z.number().default(Number.NaN),
  dueDate: z.string().max(30).nullable().optional(),
});

const claimBody = z.object({
  claimNotes: z.string().max(1000).optional(),
});

const milestoneInvoiceBody = z.object({
  milestoneIds: z.array(z.string().max(100)).max(500).default([]),
  partyId: z.string().max(100).nullable().optional(),
  incomeLedgerId: z.string().max(100).default(''),
  taxRate: z.number().default(18),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  placeOfSupply: z.string().max(10).default(''),
  narration: z.string().max(2000).default(''),
  siteId: z.string().max(100).nullable().optional(),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().optional(),
});

/** Loads contract milestones and progress claims for the given projects, ordered by sequence. */
export async function loadMilestonesByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectMilestone[]>> {
  const result = new Map<string, ProjectMilestone[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: projectMilestones,
      contractValuePaise: projects.contractValuePaise,
      billedInvoiceNumber: invoices.invoiceNumber,
      approvedByName: users.displayName,
    })
    .from(projectMilestones)
    .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
    .leftJoin(invoices, eq(invoices.id, projectMilestones.billedInvoiceId))
    .leftJoin(users, eq(users.id, projectMilestones.approvedBy))
    .where(inArray(projectMilestones.projectId, [...projectIds]))
    .orderBy(
      asc(projectMilestones.sequenceNo),
      asc(projectMilestones.createdAt),
      asc(projectMilestones.id),
    );

  for (const { row, contractValuePaise, billedInvoiceNumber, approvedByName } of rows) {
    const list = result.get(row.projectId) ?? [];
    list.push({
      id: row.id,
      companyId: row.companyId,
      projectId: row.projectId,
      sequenceNo: row.sequenceNo,
      title: row.title,
      description: row.description,
      percentageBp: row.percentageBp,
      amountPaise: calculateMilestoneAmountPaise(contractValuePaise, row.percentageBp),
      dueDate: (row.dueDate as IsoDate | null) ?? null,
      claimSubmittedAt: row.claimSubmittedAt ? row.claimSubmittedAt.toISOString() : null,
      claimNotes: row.claimNotes,
      status: row.status as MilestoneStatus,
      approvedBy: row.approvedBy,
      approvedByName: approvedByName ?? null,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      billedInvoiceId: row.billedInvoiceId,
      billedInvoiceNumber: billedInvoiceNumber ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
    result.set(row.projectId, list);
  }
  return result;
}

export async function createMilestoneInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new MilestoneError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.code} · ${project.name} is closed and cannot add milestones.`,
    });
  }

  // Lock the project row so concurrent milestone inserts cannot exceed 100% or collide on sequence_no.
  const [lockedProject] = await tx
    .select({ id: projects.id, contractValuePaise: projects.contractValuePaise })
    .from(projects)
    .where(eq(projects.id, project.id))
    .for('update');
  if (!lockedProject) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }

  const parsed = milestoneBody.safeParse(rawBody);
  const rawInput: ProjectMilestoneInput = parsed.success
    ? parsed.data
    : { title: '', percentageBp: Number.NaN };
  const input = normalizeMilestoneInput(rawInput);

  const milestonesMap = await loadMilestonesByProjectInTx(tx, [project.id]);
  const existingMilestones = milestonesMap.get(project.id) ?? [];

  const errors = validateMilestone(input, existingMilestones, { projectStatus: project.status });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const nextSequenceNo =
    input.sequenceNo ??
    existingMilestones.reduce((max, item) => Math.max(max, item.sequenceNo), 0) + 1;

  try {
    await tx.insert(projectMilestones).values({
      id: uuidv7(),
      companyId: company.id,
      projectId: project.id,
      sequenceNo: nextSequenceNo,
      title: input.title,
      description: input.description,
      percentageBp: input.percentageBp,
      dueDate: input.dueDate,
      status: 'pending',
      createdBy: actor.id,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
    const message = `Milestone #${nextSequenceNo} already exists on this project.`;
    throw new MilestoneError(409, {
      code: 'CONFLICT',
      message,
      fieldErrors: { sequenceNo: message },
    });
  }

  const amount = calculateMilestoneAmountPaise(
    lockedProject.contractValuePaise,
    input.percentageBp,
  );
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Added milestone #${nextSequenceNo} "${input.title}" (${formatMilestonePercentage(input.percentageBp)} = ${formatPaise(amount)}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function updateMilestoneInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  milestoneId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(milestoneId)) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }
  if (project.status === 'closed') {
    throw new MilestoneError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.code} · ${project.name} is closed and cannot modify milestones.`,
    });
  }

  const [lockedProject] = await tx
    .select({ id: projects.id, contractValuePaise: projects.contractValuePaise })
    .from(projects)
    .where(eq(projects.id, project.id))
    .for('update');
  if (!lockedProject) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }

  const [existing] = await tx
    .select()
    .from(projectMilestones)
    .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }

  const editErr = milestoneEditError({
    status: existing.status as MilestoneStatus,
    billedInvoiceId: existing.billedInvoiceId,
  });
  if (editErr) {
    throw new MilestoneError(409, { code: 'CONFLICT', message: editErr });
  }

  const parsed = milestoneBody.safeParse(rawBody);
  const rawInput: ProjectMilestoneInput = parsed.success
    ? {
        sequenceNo:
          parsed.data.sequenceNo !== undefined ? parsed.data.sequenceNo : existing.sequenceNo,
        title: parsed.data.title,
        description:
          parsed.data.description !== undefined ? parsed.data.description : existing.description,
        percentageBp: parsed.data.percentageBp,
        dueDate: parsed.data.dueDate !== undefined ? parsed.data.dueDate : existing.dueDate,
      }
    : { title: '', percentageBp: Number.NaN };
  const input = normalizeMilestoneInput(rawInput);

  const milestonesMap = await loadMilestonesByProjectInTx(tx, [project.id]);
  const existingMilestones = milestonesMap.get(project.id) ?? [];

  const errors = validateMilestone(input, existingMilestones, {
    editingId: existing.id,
    projectStatus: project.status,
  });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const nextSequenceNo = input.sequenceNo ?? existing.sequenceNo;
  try {
    await tx
      .update(projectMilestones)
      .set({
        sequenceNo: nextSequenceNo,
        title: input.title,
        description: input.description,
        percentageBp: input.percentageBp,
        dueDate: input.dueDate,
        updatedAt: new Date(),
      })
      .where(eq(projectMilestones.id, existing.id));
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
    const message = `Milestone #${nextSequenceNo} already exists on this project.`;
    throw new MilestoneError(409, {
      code: 'CONFLICT',
      message,
      fieldErrors: { sequenceNo: message },
    });
  }

  const amount = calculateMilestoneAmountPaise(
    lockedProject.contractValuePaise,
    input.percentageBp,
  );
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated milestone #${nextSequenceNo} "${input.title}" (${formatMilestonePercentage(input.percentageBp)} = ${formatPaise(amount)}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function submitMilestoneClaimInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  milestoneId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(milestoneId)) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }
  if (project.status === 'closed') {
    throw new MilestoneError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.code} · ${project.name} is closed and cannot submit progress claims.`,
    });
  }

  const [row] = await tx
    .select()
    .from(projectMilestones)
    .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, project.id)))
    .for('update');
  if (!row) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }

  const claimErr = milestoneClaimError({
    status: row.status as MilestoneStatus,
    billedInvoiceId: row.billedInvoiceId,
  });
  if (claimErr) {
    throw new MilestoneError(409, { code: 'CONFLICT', message: claimErr });
  }

  const parsed = claimBody.safeParse(rawBody ?? {});
  const claimNotes = parsed.success ? (parsed.data.claimNotes ?? '').trim() : '';
  const errors = validateMilestoneClaim({ claimNotes });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const now = new Date();
  await tx
    .update(projectMilestones)
    .set({
      status: 'claim_submitted',
      claimSubmittedAt: now,
      claimNotes,
      updatedAt: now,
    })
    .where(eq(projectMilestones.id, row.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'submit',
    actor,
    summary: `Submitted progress claim for milestone #${row.sequenceNo} "${row.title}" (${formatMilestonePercentage(row.percentageBp)})${claimNotes ? `: ${claimNotes}` : ''}.`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function approveMilestoneInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  milestoneId: string,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(milestoneId)) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }

  const [row] = await tx
    .select()
    .from(projectMilestones)
    .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, project.id)))
    .for('update');
  if (!row) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Milestone not found.' });
  }

  const problem = milestoneApprovalError({
    status: row.status as MilestoneStatus,
    billedInvoiceId: row.billedInvoiceId,
  });
  if (problem) {
    throw new MilestoneError(409, { code: 'CONFLICT', message: problem });
  }

  const now = new Date();
  await tx
    .update(projectMilestones)
    .set({
      status: 'approved',
      approvedBy: actor.id,
      approvedAt: now,
      updatedAt: now,
    })
    .where(eq(projectMilestones.id, row.id));

  const amount = calculateMilestoneAmountPaise(project.contractValuePaise, row.percentageBp);
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'approve',
    actor,
    summary: `Approved milestone #${row.sequenceNo} "${row.title}" (${formatMilestonePercentage(row.percentageBp)} = ${formatPaise(amount)}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function createMilestoneInvoiceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<Invoice> {
  const parsed = milestoneInvoiceBody.safeParse(rawBody);
  if (!parsed.success) {
    throw invalid({ milestoneIds: 'Check the milestone billing inputs.' });
  }
  const data = parsed.data;
  const rawIds = data.milestoneIds.map((id) => id.trim()).filter(Boolean);
  if (rawIds.length === 0) {
    throw invalid({ milestoneIds: 'Select at least one approved milestone to invoice.' });
  }
  if (rawIds.some((id) => !UUID_RE.test(id))) {
    throw invalid({ milestoneIds: 'Select valid milestones.' });
  }

  const uniqueIds = [...new Set(rawIds)];
  // Lock selected milestone rows before reading so concurrent billing requests cannot double-bill.
  await tx
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(
      and(eq(projectMilestones.projectId, project.id), inArray(projectMilestones.id, uniqueIds)),
    )
    .for('update');

  const [freshProject] = await tx
    .select({
      id: projects.id,
      clientId: projects.clientId,
      contractValuePaise: projects.contractValuePaise,
    })
    .from(projects)
    .where(eq(projects.id, project.id));
  if (!freshProject) {
    throw new MilestoneError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }

  const milestonesMap = await loadMilestonesByProjectInTx(tx, [project.id]);
  const milestones = milestonesMap.get(project.id) ?? [];

  const [companyRow] = await tx
    .select({ stateCode: companies.stateCode })
    .from(companies)
    .where(eq(companies.id, company.id));
  const interState = isInterState(companyRow?.stateCode ?? '', data.placeOfSupply.trim());

  const billingInput: MilestoneBillingInput = {
    milestoneIds: rawIds,
    partyId: data.partyId ?? null,
    incomeLedgerId: data.incomeLedgerId.trim(),
    taxRate: data.taxRate,
    invoiceDate: data.invoiceDate.trim(),
    dueDate: data.dueDate.trim(),
    placeOfSupply: data.placeOfSupply.trim(),
    narration: data.narration.trim(),
    ...(data.siteId !== undefined ? { siteId: data.siteId } : {}),
    retentionRateBp: data.retentionRateBp,
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
  };

  const validation = validateMilestoneBilling(
    freshProject.contractValuePaise,
    milestones,
    billingInput,
    { id: freshProject.id, clientId: freshProject.clientId },
    { interState },
  );

  if (validation.conflictMessage) {
    throw new MilestoneError(409, {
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
      throw new MilestoneError(error.status, error.body);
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
      billingMode: 'milestone',
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      markupPaise: 0,
    },
  );

  const now = new Date();
  const locked = await tx
    .update(projectMilestones)
    .set({ status: 'billed', billedInvoiceId: invoiceId, updatedAt: now })
    .where(
      and(
        inArray(projectMilestones.id, uniqueIds),
        eq(projectMilestones.projectId, project.id),
        eq(projectMilestones.status, 'approved'),
        isNull(projectMilestones.billedInvoiceId),
      ),
    )
    .returning({ id: projectMilestones.id });

  if (locked.length !== uniqueIds.length) {
    throw new MilestoneError(409, {
      code: 'CONFLICT',
      message: 'One or more milestones are no longer approved or were already billed.',
    });
  }

  const created = (await loadInvoice(tx, invoiceId))!;
  const noun = uniqueIds.length === 1 ? 'milestone' : 'milestones';

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'create',
    actor,
    changes: diffRecords(null, invoiceAuditView(created), INVOICE_AUDIT_FIELDS),
    summary: `Milestone invoice ${created.invoiceNumber} created from ${uniqueIds.length} approved ${noun} (${formatPaise(created.subtotalPaise)})`,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Billed ${uniqueIds.length} approved ${noun} on milestone invoice ${created.invoiceNumber} (${formatPaise(created.subtotalPaise)}).`,
  });

  return created;
}
