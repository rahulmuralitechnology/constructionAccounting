import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  equipmentHires,
  expenseClaims,
  labourAttendance,
  ledgers,
  materialMovements,
  officeExpenses,
  parties,
  pettyCashEntries,
  pettyCashFunds,
  projects,
  supplierPayments,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  BILLABLE_COST_SOURCE_TYPES,
  BILLABLE_COST_VIEWS,
  BILLABLE_STATUS_LABELS,
  billableCostKey,
  buildBillableCostsResponse,
  diffRecords,
  expenseClaimToBillableCostItem,
  forbiddenMessage,
  formatPaise,
  inactivePartyMessage,
  isClaimInProjectScope,
  isExpenseInProjectScope,
  isInvoiceableParty,
  isProjectScoped,
  normalizeBillableStatus,
  officeExpenseToBillableCostItem,
  pettyCashEntryToBillableCostItem,
  validateBillableFields,
  validateCostPlusBilling,
  validateExactCostBilling,
  validateExactCostSelection,
  type BillableCostItem,
  type BillableCostRef,
  type BillableCostSourceType,
  type BillableCostsResponse,
  type BillableCostView,
  type BillableStatus,
  type CompanyRole,
  type CostPlusBreakdown,
  type Invoice,
  type PermissionAction,
  type ProjectBillingMarkupType,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { ensureDefaultIncomeLedgerInTx } from '../chart/chart';
import { listBillableBillLineItemsInTx } from '../bills/routes';
import { listExpenseClaimsInTx, loadExpenseClaim } from '../claims/routes';
import { listOfficeExpensesInTx, loadOfficeExpense } from '../expenses/routes';
import { listBillableEquipmentHireItemsInTx } from '../projects/equipment-hires';
import { listBillableMaterialIssueItemsInTx } from '../projects/materials';
import {
  checkInvoiceReferences,
  INVOICE_AUDIT_FIELDS,
  insertDraftInvoice,
  invoiceAuditView,
  InvoiceError,
  loadInvoice,
} from '../invoices/routes';
import { listPettyCashFundsInTx, loadPettyCashFund } from '../petty-cash/routes';
import { listBillableSupplierPaymentItemsInTx } from '../payments/routes';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
import {
  assertBilledInvoiceNotPeriodLockedInTx,
  PeriodBillLockError,
} from '../projects/period-lock';

export interface BillableCostRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const listQuery = z.object({
  view: z.enum(BILLABLE_COST_VIEWS).optional(),
  clientId: z.string().max(100).optional(),
  projectId: z.string().max(100).optional(),
  sourceType: z.enum(BILLABLE_COST_SOURCE_TYPES).optional(),
  readyOnly: z.enum(['true', 'false']).optional(),
});

const classifyParams = z.object({
  sourceType: z.enum(BILLABLE_COST_SOURCE_TYPES),
  sourceId: z.uuid(),
});

const classifyBody = z.object({
  billableStatus: z.string().max(40).default(''),
  clientId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
});

const exactCostInvoiceBody = z.object({
  items: z
    .array(
      z.object({
        sourceType: z.enum(BILLABLE_COST_SOURCE_TYPES),
        sourceId: z.string().max(100),
      }),
    )
    .max(500)
    .default([]),
  incomeLedgerId: z.string().max(100).default(''),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  placeOfSupply: z.string().max(10).default(''),
  taxRate: z.number().default(0),
  narration: z.string().max(2000).default(''),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().optional(),
  billingMarkupType: z.string().max(30).optional(),
  billingMarkupRateBp: z.number().optional(),
  billingMarkupFixedPaise: z.number().optional(),
  markupLedgerId: z.string().max(100).nullable().optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Cost item not found.' };

class BillableCostError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function invalid(errors: Record<string, string>): BillableCostError {
  const firstMessage =
    errors.items ??
    errors.incomeLedgerId ??
    errors.billingMarkupType ??
    errors.billingMarkupRateBp ??
    errors.billingMarkupFixedPaise ??
    errors.billableStatus ??
    errors.clientId ??
    errors.projectId ??
    Object.values(errors)[0] ??
    'Check the highlighted fields.';
  return new BillableCostError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors: errors,
  });
}

const CLASSIFY_AUDIT_FIELDS = {
  billableStatus: 'Billable status',
  clientName: 'Client',
  projectName: 'Project',
} as const;

function classifyAuditView(item: {
  billableStatus: BillableStatus;
  clientName: string | null;
  projectName: string | null;
}) {
  return {
    billableStatus: BILLABLE_STATUS_LABELS[item.billableStatus],
    clientName: item.clientName,
    projectName: item.projectName,
  };
}

export async function listBillableCostsInTx(
  tx: Transaction,
  role: CompanyRole | null,
  userId: string,
  filter?: {
    view?: BillableCostView;
    clientId?: string;
    projectId?: string;
    sourceType?: BillableCostSourceType;
    readyOnly?: boolean;
  },
): Promise<BillableCostsResponse> {
  const scoped = isProjectScoped(role);
  const assigned = scoped ? await assignedProjectSet(tx, userId) : null;

  const [
    expenses,
    claims,
    funds,
    projectRows,
    billLineItems,
    materialItems,
    equipmentItems,
    paymentItems,
  ] = await Promise.all([
    listOfficeExpensesInTx(tx),
    listExpenseClaimsInTx(tx),
    listPettyCashFundsInTx(tx),
    tx.select({ id: projects.id, code: projects.code, name: projects.name }).from(projects),
    listBillableBillLineItemsInTx(tx, { assignedProjects: assigned }),
    listBillableMaterialIssueItemsInTx(tx, { assignedProjects: assigned }),
    listBillableEquipmentHireItemsInTx(tx, { assignedProjects: assigned }),
    listBillableSupplierPaymentItemsInTx(tx, { assignedProjects: assigned }),
  ]);

  const projectLabelById = new Map(projectRows.map((p) => [p.id, p.name]));

  const visibleExpenses = assigned
    ? expenses.filter((exp) => isExpenseInProjectScope(exp, assigned))
    : expenses;
  const visibleClaims = assigned
    ? claims.filter((clm) => isClaimInProjectScope(clm, assigned))
    : claims;

  const pettyCashItems: (BillableCostItem | null)[] = [];
  for (const fund of funds) {
    for (const entry of fund.entries) {
      if (entry.entryType !== 'expense') continue;
      if (assigned) {
        const entryInScope = entry.projectId !== null && assigned.has(entry.projectId);
        const fundInScope = fund.projectId !== null && assigned.has(fund.projectId);
        if (!entryInScope && !fundInScope) continue;
      }
      const formattedEntry = entry.projectId
        ? {
            ...entry,
            projectName: projectLabelById.get(entry.projectId) ?? entry.projectName,
          }
        : entry;
      pettyCashItems.push(pettyCashEntryToBillableCostItem(formattedEntry, fund));
    }
  }

  return buildBillableCostsResponse(
    [
      ...visibleExpenses.map(officeExpenseToBillableCostItem),
      ...visibleClaims.map(expenseClaimToBillableCostItem),
      ...pettyCashItems,
      ...billLineItems,
      ...materialItems,
      ...equipmentItems,
      ...paymentItems,
    ],
    filter,
  );
}

async function resolveClientAndProject(
  tx: Transaction,
  input: {
    billableStatus: BillableStatus;
    clientId: string | null;
    projectId: string | null;
    existingProjectId?: string | null;
  },
): Promise<void> {
  const uuid = z.uuid();
  if (input.clientId) {
    if (!uuid.safeParse(input.clientId).success) {
      throw invalid({ clientId: 'Choose a client from this company.' });
    }
    const [client] = await tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
        active: parties.active,
      })
      .from(parties)
      .where(eq(parties.id, input.clientId));
    if (!client) {
      throw invalid({ clientId: 'Choose a client from this company.' });
    }
    if (!client.active) {
      const msg = inactivePartyMessage(client);
      throw new BillableCostError(400, {
        code: 'VALIDATION_FAILED',
        message: msg,
        fieldErrors: { clientId: msg },
      });
    }
    if (!isInvoiceableParty(client.type)) {
      throw invalid({ clientId: 'Choose a customer party as the client.' });
    }
  }

  if (input.projectId) {
    if (!uuid.safeParse(input.projectId).success) {
      throw invalid({ projectId: 'Choose a project from this company.' });
    }
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId));
    if (!project) {
      throw invalid({ projectId: 'Choose a project from this company.' });
    }
    if (input.projectId !== input.existingProjectId) {
      const closedBlock = await findClosedCostBlockInTx(tx, { projectIds: [input.projectId] });
      if (closedBlock) {
        throw new BillableCostError(409, {
          code: closedBlock.code,
          message: closedBlock.message,
          fieldErrors: { projectId: closedBlock.message },
        });
      }
    }
  }
}

export async function classifyBillableCostInTx(
  tx: Transaction,
  companyId: string,
  role: CompanyRole | null,
  actor: AuthUser,
  sourceType: BillableCostSourceType,
  sourceId: string,
  body: unknown,
): Promise<BillableCostItem> {
  const parsed = classifyBody.safeParse(body);
  if (!parsed.success) {
    throw invalid({
      billableStatus: 'Choose whether this expense is billable, non-billable, or pending review.',
    });
  }

  const rawStatus = parsed.data.billableStatus.trim();
  const explicitClientId =
    parsed.data.clientId !== undefined ? parsed.data.clientId?.trim() || null : undefined;
  const explicitProjectId =
    parsed.data.projectId !== undefined ? parsed.data.projectId?.trim() || null : undefined;

  const assigned = isProjectScoped(role) ? await assignedProjectSet(tx, actor.id) : null;

  const ensureProjectAccess = (existingProjectId: string | null, nextProjectId: string | null) => {
    if (!assigned || !role) return;
    if (existingProjectId && !assigned.has(existingProjectId)) {
      throw new BillableCostError(404, NOT_FOUND);
    }
    if (nextProjectId && !assigned.has(nextProjectId)) {
      throw new BillableCostError(403, {
        code: 'FORBIDDEN',
        message: forbiddenMessage(role, 'accounting', 'edit'),
      });
    }
  };

  if (sourceType === 'expense') {
    const [locked] = await tx
      .select()
      .from(officeExpenses)
      .where(eq(officeExpenses.id, sourceId))
      .for('update');
    if (!locked) throw new BillableCostError(404, NOT_FOUND);
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this office expense',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This office expense has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }

    const nextProjectId = explicitProjectId !== undefined ? explicitProjectId : locked.projectId;
    const nextClientId =
      rawStatus === 'non_billable' && explicitClientId === undefined
        ? null
        : explicitClientId !== undefined
          ? explicitClientId
          : locked.clientId;

    const fieldErrors = validateBillableFields({
      billableStatus: rawStatus,
      projectId: nextProjectId,
      clientId: nextClientId,
    });
    if (Object.keys(fieldErrors).length > 0) throw invalid(fieldErrors);

    const nextStatus = normalizeBillableStatus(rawStatus);
    ensureProjectAccess(locked.projectId, nextProjectId);
    await resolveClientAndProject(tx, {
      billableStatus: nextStatus,
      clientId: nextClientId,
      projectId: nextProjectId,
      existingProjectId: locked.projectId,
    });

    const before = (await loadOfficeExpense(tx, locked.id))!;
    await tx
      .update(officeExpenses)
      .set({
        billableStatus: nextStatus,
        clientId: nextClientId,
        projectId: nextProjectId,
        updatedAt: new Date(),
      })
      .where(eq(officeExpenses.id, locked.id));

    const updated = (await loadOfficeExpense(tx, locked.id))!;
    const changes = diffRecords(
      classifyAuditView(before),
      classifyAuditView(updated),
      CLASSIFY_AUDIT_FIELDS,
    );
    if (changes.length > 0) {
      await recordAudit(tx, {
        companyId,
        entityType: 'expense',
        entityId: locked.id,
        action: 'edit',
        actor,
        changes,
        summary: `Marked ${updated.expenseNumber} as ${BILLABLE_STATUS_LABELS[nextStatus]}`,
      });
    }
    return officeExpenseToBillableCostItem(updated)!;
  }

  if (sourceType === 'claim') {
    const [locked] = await tx
      .select()
      .from(expenseClaims)
      .where(eq(expenseClaims.id, sourceId))
      .for('update');
    if (!locked) throw new BillableCostError(404, NOT_FOUND);
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this TA/DA claim',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This TA/DA claim has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }

    const nextProjectId = explicitProjectId !== undefined ? explicitProjectId : locked.projectId;
    const nextClientId =
      rawStatus === 'non_billable' && explicitClientId === undefined
        ? null
        : explicitClientId !== undefined
          ? explicitClientId
          : locked.clientId;

    const fieldErrors = validateBillableFields({
      billableStatus: rawStatus,
      projectId: nextProjectId,
      clientId: nextClientId,
    });
    if (Object.keys(fieldErrors).length > 0) throw invalid(fieldErrors);

    const nextStatus = normalizeBillableStatus(rawStatus);
    ensureProjectAccess(locked.projectId, nextProjectId);
    await resolveClientAndProject(tx, {
      billableStatus: nextStatus,
      clientId: nextClientId,
      projectId: nextProjectId,
      existingProjectId: locked.projectId,
    });

    const before = (await loadExpenseClaim(tx, locked.id))!;
    await tx
      .update(expenseClaims)
      .set({
        billableStatus: nextStatus,
        clientId: nextClientId,
        projectId: nextProjectId,
        updatedAt: new Date(),
      })
      .where(eq(expenseClaims.id, locked.id));

    const updated = (await loadExpenseClaim(tx, locked.id))!;
    const changes = diffRecords(
      classifyAuditView(before),
      classifyAuditView(updated),
      CLASSIFY_AUDIT_FIELDS,
    );
    if (changes.length > 0) {
      await recordAudit(tx, {
        companyId,
        entityType: 'claim',
        entityId: locked.id,
        action: 'edit',
        actor,
        changes,
        summary: `Marked ${updated.claimNumber} as ${BILLABLE_STATUS_LABELS[nextStatus]}`,
      });
    }
    return expenseClaimToBillableCostItem(updated)!;
  }

  if (sourceType === 'bill_line') {
    const [locked] = await tx
      .select()
      .from(billLines)
      .where(eq(billLines.id, sourceId))
      .for('update');
    if (!locked) throw new BillableCostError(404, NOT_FOUND);
    const [parentBill] = await tx
      .select({ status: bills.status, supplierInvoiceNumber: bills.supplierInvoiceNumber })
      .from(bills)
      .where(eq(bills.id, locked.billId));
    if (!parentBill) {
      throw new BillableCostError(404, NOT_FOUND);
    }
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this bill line',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This supplier bill line has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }

    const nextProjectId = explicitProjectId !== undefined ? explicitProjectId : locked.projectId;
    const nextClientId =
      rawStatus === 'non_billable' && explicitClientId === undefined
        ? null
        : explicitClientId !== undefined
          ? explicitClientId
          : locked.clientId;

    const fieldErrors = validateBillableFields({
      billableStatus: rawStatus,
      projectId: nextProjectId,
      clientId: nextClientId,
    });
    if (Object.keys(fieldErrors).length > 0) throw invalid(fieldErrors);

    const nextStatus = normalizeBillableStatus(rawStatus);
    ensureProjectAccess(locked.projectId, nextProjectId);
    await resolveClientAndProject(tx, {
      billableStatus: nextStatus,
      clientId: nextClientId,
      projectId: nextProjectId,
      existingProjectId: locked.projectId,
    });

    const [beforeItem] = await listBillableBillLineItemsInTx(tx, { billLineIds: [locked.id] });
    await tx
      .update(billLines)
      .set({
        billableStatus: nextStatus,
        clientId: nextClientId,
        projectId: nextProjectId,
      })
      .where(eq(billLines.id, locked.id));
    await tx
      .update(labourAttendance)
      .set({ isBillable: nextStatus === 'billable' })
      .where(eq(labourAttendance.billedBillLineId, locked.id));
    await tx.update(bills).set({ updatedAt: new Date() }).where(eq(bills.id, locked.billId));

    const [updatedItem] = await listBillableBillLineItemsInTx(tx, { billLineIds: [locked.id] });
    if (beforeItem && updatedItem) {
      const changes = diffRecords(
        classifyAuditView(beforeItem),
        classifyAuditView(updatedItem),
        CLASSIFY_AUDIT_FIELDS,
      );
      if (changes.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'bill',
          entityId: locked.billId,
          action: 'edit',
          actor,
          changes,
          summary: `Marked bill line ${updatedItem.documentNumber} as ${BILLABLE_STATUS_LABELS[nextStatus]}`,
        });
      }
    }
    return updatedItem!;
  }

  if (sourceType === 'material_issue') {
    const [locked] = await tx
      .select()
      .from(materialMovements)
      .where(eq(materialMovements.id, sourceId))
      .for('update');
    if (!locked) {
      throw new BillableCostError(404, NOT_FOUND);
    }
    ensureProjectAccess(locked.projectId, locked.projectId);
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this item',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This material entry has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }
    if (rawStatus !== 'billable' && rawStatus !== 'non_billable') {
      throw invalid({
        billableStatus: 'Choose Billable or Non-billable for material entries.',
      });
    }
    const [beforeItem] = await listBillableMaterialIssueItemsInTx(tx, {
      movementIds: [locked.id],
    });
    const nextBillable = rawStatus === 'billable';
    if (nextBillable) {
      const [proj] = await tx
        .select({ clientId: projects.clientId })
        .from(projects)
        .where(eq(projects.id, locked.projectId));
      if (!proj?.clientId) {
        throw invalid({
          clientId: 'Link a client to this project before marking material issues billable.',
        });
      }
      if (explicitClientId && explicitClientId !== proj.clientId) {
        throw invalid({
          clientId: 'Material issues are billed to the client linked on the project.',
        });
      }
    }
    await tx
      .update(materialMovements)
      .set({ isBillable: nextBillable })
      .where(eq(materialMovements.id, locked.id));
    const [updatedItem] = await listBillableMaterialIssueItemsInTx(tx, {
      movementIds: [locked.id],
    });
    if (beforeItem && updatedItem) {
      const changes = diffRecords(
        classifyAuditView(beforeItem),
        classifyAuditView(updatedItem),
        CLASSIFY_AUDIT_FIELDS,
      );
      if (changes.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: locked.projectId,
          action: 'edit',
          actor,
          changes,
          summary: `Marked material issue "${locked.activity}" as ${BILLABLE_STATUS_LABELS[rawStatus]}`,
        });
      }
    }
    return updatedItem!;
  }

  if (sourceType === 'equipment_hire') {
    const [locked] = await tx
      .select()
      .from(equipmentHires)
      .where(eq(equipmentHires.id, sourceId))
      .for('update');
    if (!locked) {
      throw new BillableCostError(404, NOT_FOUND);
    }
    ensureProjectAccess(locked.projectId, locked.projectId);
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this item',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This equipment hire has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }
    if (rawStatus !== 'billable' && rawStatus !== 'non_billable') {
      throw invalid({
        billableStatus: 'Choose Billable or Non-billable for equipment hire.',
      });
    }
    const [beforeItem] = await listBillableEquipmentHireItemsInTx(tx, {
      hireIds: [locked.id],
    });
    const nextBillable = rawStatus === 'billable';
    if (nextBillable) {
      const [proj] = await tx
        .select({ clientId: projects.clientId })
        .from(projects)
        .where(eq(projects.id, locked.projectId));
      if (!proj?.clientId) {
        throw invalid({
          clientId: 'Link a client to this project before marking equipment hire billable.',
        });
      }
      if (explicitClientId && explicitClientId !== proj.clientId) {
        throw invalid({
          clientId: 'Equipment hire is billed to the client linked on the project.',
        });
      }
    }
    await tx
      .update(equipmentHires)
      .set({ isBillable: nextBillable })
      .where(eq(equipmentHires.id, locked.id));
    const [updatedItem] = await listBillableEquipmentHireItemsInTx(tx, {
      hireIds: [locked.id],
    });
    if (beforeItem && updatedItem) {
      const changes = diffRecords(
        classifyAuditView(beforeItem),
        classifyAuditView(updatedItem),
        CLASSIFY_AUDIT_FIELDS,
      );
      if (changes.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: locked.projectId,
          action: 'edit',
          actor,
          changes,
          summary: `Marked equipment hire "${locked.equipment}" as ${BILLABLE_STATUS_LABELS[rawStatus]}`,
        });
      }
    }
    return updatedItem!;
  }

  if (sourceType === 'supplier_payment') {
    const [locked] = await tx
      .select()
      .from(supplierPayments)
      .where(eq(supplierPayments.id, sourceId))
      .for('update');
    if (!locked) {
      throw new BillableCostError(404, NOT_FOUND);
    }
    if (locked.billedInvoiceId) {
      await assertBilledInvoiceNotPeriodLockedInTx(
        tx,
        actor,
        [locked.billedInvoiceId],
        'change billable status of this supplier payment',
      );
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message:
          'This payment has already been billed on a client invoice and its billable status cannot be changed.',
      });
    }
    if (rawStatus === 'pending_review') {
      throw invalid({
        billableStatus: 'Mark supplier payments as billable or non-billable.',
      });
    }
    const nextProjectId = explicitProjectId !== undefined ? explicitProjectId : locked.projectId;
    const fieldErrors = validateBillableFields(
      {
        billableStatus: rawStatus,
        projectId: nextProjectId,
      },
      { requireClient: false },
    );
    if (Object.keys(fieldErrors).length > 0) throw invalid(fieldErrors);
    ensureProjectAccess(locked.projectId, nextProjectId);
    if (nextProjectId && nextProjectId !== locked.projectId) {
      const closedBlock = await findClosedCostBlockInTx(tx, { projectIds: [nextProjectId] });
      if (closedBlock) {
        throw new BillableCostError(409, {
          code: closedBlock.code,
          message: closedBlock.message,
          fieldErrors: { projectId: closedBlock.message },
        });
      }
    }
    const nextBillable = rawStatus === 'billable';
    const [beforeItem] = await listBillableSupplierPaymentItemsInTx(tx, {
      paymentIds: [locked.id],
    });
    await tx
      .update(supplierPayments)
      .set({ isBillable: nextBillable, projectId: nextProjectId })
      .where(eq(supplierPayments.id, locked.id));
    const [updatedItem] = await listBillableSupplierPaymentItemsInTx(tx, {
      paymentIds: [locked.id],
    });
    if (beforeItem && updatedItem) {
      const changes = diffRecords(
        classifyAuditView(beforeItem),
        classifyAuditView(updatedItem),
        CLASSIFY_AUDIT_FIELDS,
      );
      if (changes.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: locked.id,
          action: 'edit',
          actor,
          changes,
          summary: `Marked supplier payment as ${BILLABLE_STATUS_LABELS[nextBillable ? 'billable' : 'non_billable']}`,
        });
      }
    }
    return updatedItem!;
  }

  // petty_cash
  const [locked] = await tx
    .select()
    .from(pettyCashEntries)
    .where(eq(pettyCashEntries.id, sourceId))
    .for('update');
  if (!locked || locked.entryType !== 'expense') {
    throw new BillableCostError(404, NOT_FOUND);
  }
  if (locked.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [locked.billedInvoiceId],
      'change billable status of this petty cash entry',
    );
    throw new BillableCostError(409, {
      code: 'CONFLICT',
      message:
        'This petty cash voucher has already been billed on a client invoice and its billable status cannot be changed.',
    });
  }

  const nextProjectId = explicitProjectId !== undefined ? explicitProjectId : locked.projectId;
  const nextClientId =
    rawStatus === 'non_billable' && explicitClientId === undefined
      ? null
      : explicitClientId !== undefined
        ? explicitClientId
        : locked.clientId;

  const fieldErrors = validateBillableFields({
    billableStatus: rawStatus,
    projectId: nextProjectId,
    clientId: nextClientId,
  });
  if (Object.keys(fieldErrors).length > 0) throw invalid(fieldErrors);

  const nextStatus = normalizeBillableStatus(rawStatus);
  ensureProjectAccess(locked.projectId, nextProjectId);
  await resolveClientAndProject(tx, {
    billableStatus: nextStatus,
    clientId: nextClientId,
    projectId: nextProjectId,
    existingProjectId: locked.projectId,
  });

  const beforeFund = (await loadPettyCashFund(tx, locked.fundId))!;
  const beforeEntry = beforeFund.entries.find((e) => e.id === locked.id)!;

  await tx
    .update(pettyCashEntries)
    .set({
      billableStatus: nextStatus,
      clientId: nextClientId,
      projectId: nextProjectId,
    })
    .where(eq(pettyCashEntries.id, locked.id));

  await tx
    .update(pettyCashFunds)
    .set({ updatedAt: new Date() })
    .where(eq(pettyCashFunds.id, locked.fundId));

  const updatedFund = (await loadPettyCashFund(tx, locked.fundId))!;
  const updatedEntry = updatedFund.entries.find((e) => e.id === locked.id)!;
  const [projRow] = updatedEntry.projectId
    ? await tx
        .select({ code: projects.code, name: projects.name })
        .from(projects)
        .where(eq(projects.id, updatedEntry.projectId))
    : [];
  const formattedEntry = projRow ? { ...updatedEntry, projectName: projRow.name } : updatedEntry;

  const changes = diffRecords(
    classifyAuditView(beforeEntry),
    classifyAuditView(formattedEntry),
    CLASSIFY_AUDIT_FIELDS,
  );
  if (changes.length > 0) {
    await recordAudit(tx, {
      companyId,
      entityType: 'petty_cash',
      entityId: locked.fundId,
      action: 'edit',
      actor,
      changes,
      summary: `Marked petty cash voucher ${updatedEntry.entryNumber} as ${BILLABLE_STATUS_LABELS[nextStatus]}`,
    });
  }
  return pettyCashEntryToBillableCostItem(formattedEntry, updatedFund)!;
}

async function createBillableCostInvoiceInTx(
  tx: Transaction,
  companyId: string,
  role: CompanyRole | null,
  actor: AuthUser,
  body: unknown,
  mode: 'exact_cost' | 'cost_plus',
): Promise<Invoice> {
  const parsed = exactCostInvoiceBody.safeParse(body);
  if (!parsed.success) {
    throw invalid({
      items:
        mode === 'cost_plus'
          ? 'Check the cost-plus billing inputs.'
          : 'Check the exact-cost billing inputs.',
    });
  }
  const data = parsed.data;
  const uuid = z.uuid();
  const refs: BillableCostRef[] = [];
  for (const item of data.items) {
    if (!uuid.safeParse(item.sourceId).success) {
      throw invalid({ items: 'Select valid billable cost items.' });
    }
    refs.push({ sourceType: item.sourceType, sourceId: item.sourceId });
  }
  if (refs.length === 0) {
    throw invalid({ items: 'Select at least one billable cost to invoice.' });
  }

  const expenseIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'expense').map((r) => r.sourceId)),
  ];
  const claimIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'claim').map((r) => r.sourceId)),
  ];
  const pettyCashIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'petty_cash').map((r) => r.sourceId)),
  ];
  const billLineIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'bill_line').map((r) => r.sourceId)),
  ];
  const materialIssueIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'material_issue').map((r) => r.sourceId)),
  ];
  const equipmentHireIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'equipment_hire').map((r) => r.sourceId)),
  ];
  const supplierPaymentIds = [
    ...new Set(refs.filter((r) => r.sourceType === 'supplier_payment').map((r) => r.sourceId)),
  ];

  // Lock source rows in deterministic table order so concurrent requests cannot double-bill.
  if (expenseIds.length) {
    await tx
      .select({ id: officeExpenses.id })
      .from(officeExpenses)
      .where(inArray(officeExpenses.id, expenseIds))
      .for('update');
  }
  if (claimIds.length) {
    await tx
      .select({ id: expenseClaims.id })
      .from(expenseClaims)
      .where(inArray(expenseClaims.id, claimIds))
      .for('update');
  }
  if (pettyCashIds.length) {
    await tx
      .select({ id: pettyCashEntries.id })
      .from(pettyCashEntries)
      .where(inArray(pettyCashEntries.id, pettyCashIds))
      .for('update');
  }
  if (billLineIds.length) {
    await tx
      .select({ id: billLines.id })
      .from(billLines)
      .where(inArray(billLines.id, billLineIds))
      .for('update');
  }
  if (materialIssueIds.length) {
    await tx
      .select({ id: materialMovements.id })
      .from(materialMovements)
      .where(inArray(materialMovements.id, materialIssueIds))
      .for('update');
  }
  if (equipmentHireIds.length) {
    await tx
      .select({ id: equipmentHires.id })
      .from(equipmentHires)
      .where(inArray(equipmentHires.id, equipmentHireIds))
      .for('update');
  }
  if (supplierPaymentIds.length) {
    await tx
      .select({ id: supplierPayments.id })
      .from(supplierPayments)
      .where(inArray(supplierPayments.id, supplierPaymentIds))
      .for('update');
  }

  const scoped = isProjectScoped(role);
  const assigned = scoped ? await assignedProjectSet(tx, actor.id) : null;

  const [expenses, claims, funds, projectRows, billLineItems, materialItems, equipmentItems] =
    await Promise.all([
      expenseIds.length ? listOfficeExpensesInTx(tx) : [],
      claimIds.length ? listExpenseClaimsInTx(tx) : [],
      pettyCashIds.length ? listPettyCashFundsInTx(tx) : [],
      pettyCashIds.length
        ? tx.select({ id: projects.id, code: projects.code, name: projects.name }).from(projects)
        : [],
      billLineIds.length
        ? listBillableBillLineItemsInTx(tx, { billLineIds, assignedProjects: assigned })
        : [],
      materialIssueIds.length
        ? listBillableMaterialIssueItemsInTx(tx, {
            movementIds: materialIssueIds,
            assignedProjects: assigned,
          })
        : [],
      equipmentHireIds.length
        ? listBillableEquipmentHireItemsInTx(tx, {
            hireIds: equipmentHireIds,
            assignedProjects: assigned,
          })
        : [],
    ]);

  const itemsByKey = new Map<string, BillableCostItem>();
  const expenseSet = new Set(expenseIds);
  for (const exp of expenses) {
    if (!expenseSet.has(exp.id)) continue;
    if (assigned && !isExpenseInProjectScope(exp, assigned)) continue;
    const item = officeExpenseToBillableCostItem(exp);
    if (item) itemsByKey.set(billableCostKey(item), item);
  }
  const claimSet = new Set(claimIds);
  for (const clm of claims) {
    if (!claimSet.has(clm.id)) continue;
    if (assigned && !isClaimInProjectScope(clm, assigned)) continue;
    const item = expenseClaimToBillableCostItem(clm);
    if (item) itemsByKey.set(billableCostKey(item), item);
  }
  const pettySet = new Set(pettyCashIds);
  const projectLabelById = new Map(projectRows.map((p) => [p.id, p.name]));
  for (const fund of funds) {
    for (const entry of fund.entries) {
      if (!pettySet.has(entry.id) || entry.entryType !== 'expense') continue;
      if (assigned) {
        const entryInScope = entry.projectId !== null && assigned.has(entry.projectId);
        const fundInScope = fund.projectId !== null && assigned.has(fund.projectId);
        if (!entryInScope && !fundInScope) continue;
      }
      const formattedEntry = entry.projectId
        ? { ...entry, projectName: projectLabelById.get(entry.projectId) ?? entry.projectName }
        : entry;
      const item = pettyCashEntryToBillableCostItem(formattedEntry, fund);
      if (item) itemsByKey.set(billableCostKey(item), item);
    }
  }
  for (const item of billLineItems) {
    itemsByKey.set(billableCostKey(item), item);
  }
  for (const item of materialItems) {
    itemsByKey.set(billableCostKey(item), item);
  }
  for (const item of equipmentItems) {
    itemsByKey.set(billableCostKey(item), item);
  }

  const selection = validateExactCostSelection(refs, itemsByKey, {
    projectId: data.projectId?.trim() || null,
    siteId: data.siteId?.trim() || null,
  });
  if (selection.conflictMessage) {
    throw new BillableCostError(409, {
      code: 'CONFLICT',
      message: selection.conflictMessage,
      fieldErrors: selection.fieldErrors,
    });
  }
  if (Object.keys(selection.fieldErrors).length > 0) {
    throw invalid(selection.fieldErrors);
  }

  let incomeLedgerId = data.incomeLedgerId.trim();
  if (!incomeLedgerId) {
    incomeLedgerId = (await ensureDefaultIncomeLedgerInTx(tx, companyId)).id;
  } else {
    if (!uuid.safeParse(incomeLedgerId).success) {
      throw invalid({ incomeLedgerId: 'Choose an income ledger.' });
    }
    const [incomeLedger] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, incomeLedgerId));
    if (!incomeLedger || incomeLedger.nature !== 'income') {
      throw invalid({ incomeLedgerId: 'Choose an income ledger.' });
    }
  }

  const markupLedgerId = data.markupLedgerId?.trim() || null;
  if (markupLedgerId) {
    if (!uuid.safeParse(markupLedgerId).success) {
      throw invalid({ markupLedgerId: 'Choose an income ledger.' });
    }
    const [markupLedger] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, markupLedgerId));
    if (!markupLedger || markupLedger.nature !== 'income') {
      throw invalid({ markupLedgerId: 'Choose an income ledger.' });
    }
  }

  const commonBillingInput = {
    incomeLedgerId,
    invoiceDate: data.invoiceDate.trim(),
    dueDate: data.dueDate.trim(),
    placeOfSupply: data.placeOfSupply.trim(),
    taxRate: data.taxRate,
    narration: data.narration.trim(),
    projectId: selection.projectId,
    siteId: selection.siteId,
    retentionRateBp: data.retentionRateBp,
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
  };

  let invoiceInput;
  let breakdown: CostPlusBreakdown | null = null;

  if (mode === 'cost_plus') {
    let resolvedMarkupType = data.billingMarkupType as ProjectBillingMarkupType | undefined;
    let resolvedMarkupRateBp = data.billingMarkupRateBp;
    let resolvedMarkupFixedPaise = data.billingMarkupFixedPaise;

    if (resolvedMarkupType === undefined && selection.projectId) {
      const [projectRow] = await tx
        .select({
          billingMarkupType: projects.billingMarkupType,
          billingMarkupRateBp: projects.billingMarkupRateBp,
          billingMarkupFixedPaise: projects.billingMarkupFixedPaise,
        })
        .from(projects)
        .where(eq(projects.id, selection.projectId));
      if (projectRow) {
        resolvedMarkupType = projectRow.billingMarkupType as ProjectBillingMarkupType;
        resolvedMarkupRateBp = projectRow.billingMarkupRateBp;
        resolvedMarkupFixedPaise = projectRow.billingMarkupFixedPaise;
      }
    }

    const costPlusValidation = validateCostPlusBilling(
      selection.selectedItems,
      {
        ...commonBillingInput,
        billingMarkupType: resolvedMarkupType ?? 'none',
        billingMarkupRateBp: resolvedMarkupRateBp ?? 0,
        billingMarkupFixedPaise: resolvedMarkupFixedPaise ?? 0,
        markupLedgerId,
      },
      { refs, requireMarkup: true },
    );
    if (costPlusValidation.conflictMessage) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: costPlusValidation.conflictMessage,
        fieldErrors: costPlusValidation.fieldErrors,
      });
    }
    if (
      Object.keys(costPlusValidation.fieldErrors).length > 0 ||
      !costPlusValidation.invoiceInput
    ) {
      throw invalid(costPlusValidation.fieldErrors);
    }
    invoiceInput = costPlusValidation.invoiceInput;
    breakdown = costPlusValidation.breakdown;
  } else {
    const billingValidation = validateExactCostBilling(
      selection.selectedItems,
      commonBillingInput,
      { refs },
    );
    if (billingValidation.conflictMessage) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: billingValidation.conflictMessage,
        fieldErrors: billingValidation.fieldErrors,
      });
    }
    if (Object.keys(billingValidation.fieldErrors).length > 0 || !billingValidation.invoiceInput) {
      throw invalid(billingValidation.fieldErrors);
    }
    invoiceInput = billingValidation.invoiceInput;
  }

  try {
    await checkInvoiceReferences(tx, invoiceInput);
  } catch (error) {
    if (error instanceof InvoiceError) {
      throw new BillableCostError(error.status, error.body);
    }
    throw error;
  }

  const invoiceId = await insertDraftInvoice(
    tx,
    companyId,
    invoiceInput,
    actor.id,
    undefined,
    mode === 'cost_plus' && breakdown
      ? {
          billingMode: 'cost_plus',
          billingMarkupType: breakdown.markupType,
          billingMarkupRateBp: breakdown.markupRateBp,
          markupPaise: breakdown.markupPaise,
        }
      : {
          billingMode: 'exact_cost',
          billingMarkupType: 'none',
          billingMarkupRateBp: 0,
          markupPaise: 0,
        },
  );
  const now = new Date();

  if (expenseIds.length) {
    const updated = await tx
      .update(officeExpenses)
      .set({ billedInvoiceId: invoiceId, updatedAt: now })
      .where(and(inArray(officeExpenses.id, expenseIds), isNull(officeExpenses.billedInvoiceId)))
      .returning({ id: officeExpenses.id });
    if (updated.length !== expenseIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more office expenses were already billed by another request.',
      });
    }
  }

  if (claimIds.length) {
    const updated = await tx
      .update(expenseClaims)
      .set({ billedInvoiceId: invoiceId, updatedAt: now })
      .where(and(inArray(expenseClaims.id, claimIds), isNull(expenseClaims.billedInvoiceId)))
      .returning({ id: expenseClaims.id });
    if (updated.length !== claimIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more TA/DA claims were already billed by another request.',
      });
    }
  }

  if (pettyCashIds.length) {
    const updated = await tx
      .update(pettyCashEntries)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(inArray(pettyCashEntries.id, pettyCashIds), isNull(pettyCashEntries.billedInvoiceId)),
      )
      .returning({ id: pettyCashEntries.id, fundId: pettyCashEntries.fundId });
    if (updated.length !== pettyCashIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more petty cash vouchers were already billed by another request.',
      });
    }
    const fundIds = [...new Set(updated.map((row) => row.fundId))];
    if (fundIds.length) {
      await tx
        .update(pettyCashFunds)
        .set({ updatedAt: now })
        .where(inArray(pettyCashFunds.id, fundIds));
    }
  }

  if (billLineIds.length) {
    const updated = await tx
      .update(billLines)
      .set({ billedInvoiceId: invoiceId })
      .where(and(inArray(billLines.id, billLineIds), isNull(billLines.billedInvoiceId)))
      .returning({ id: billLines.id, billId: billLines.billId });
    if (updated.length !== billLineIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more supplier bill lines were already billed by another request.',
      });
    }
    const billIds = [...new Set(updated.map((row) => row.billId))];
    if (billIds.length) {
      await tx.update(bills).set({ updatedAt: now }).where(inArray(bills.id, billIds));
    }
  }

  if (materialIssueIds.length) {
    const updated = await tx
      .update(materialMovements)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(materialMovements.id, materialIssueIds),
          isNull(materialMovements.billedInvoiceId),
          eq(materialMovements.isBillable, true),
        ),
      )
      .returning({ id: materialMovements.id });
    if (updated.length !== materialIssueIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more material issues could not be billed or were already billed.',
      });
    }
  }

  if (equipmentHireIds.length) {
    const updated = await tx
      .update(equipmentHires)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(equipmentHires.id, equipmentHireIds),
          isNull(equipmentHires.billedInvoiceId),
          eq(equipmentHires.isBillable, true),
        ),
      )
      .returning({ id: equipmentHires.id });
    if (updated.length !== equipmentHireIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more equipment hires could not be billed or were already billed.',
      });
    }
  }

  if (supplierPaymentIds.length) {
    const updated = await tx
      .update(supplierPayments)
      .set({ billedInvoiceId: invoiceId })
      .where(
        and(
          inArray(supplierPayments.id, supplierPaymentIds),
          isNull(supplierPayments.billedInvoiceId),
          eq(supplierPayments.isBillable, true),
        ),
      )
      .returning({ id: supplierPayments.id });
    if (updated.length !== supplierPaymentIds.length) {
      throw new BillableCostError(409, {
        code: 'CONFLICT',
        message: 'One or more supplier payments could not be billed or were already billed.',
      });
    }
  }

  const created = (await loadInvoice(tx, invoiceId))!;
  const costNoun = selection.selectedItems.length === 1 ? 'cost' : 'costs';
  const invoiceAuditSummary =
    mode === 'cost_plus' && breakdown
      ? `Invoice ${created.invoiceNumber} created from ${selection.selectedItems.length} billable ${costNoun} (${formatPaise(breakdown.costSubtotalPaise)} + ${formatPaise(breakdown.markupPaise)} markup = ${formatPaise(created.subtotalPaise)})`
      : `Invoice ${created.invoiceNumber} created from ${selection.selectedItems.length} exact-cost billable ${costNoun} (${formatPaise(created.subtotalPaise)})`;

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'create',
    actor,
    changes: diffRecords(null, invoiceAuditView(created), INVOICE_AUDIT_FIELDS),
    summary: invoiceAuditSummary,
  });

  const itemAuditSuffix = mode === 'cost_plus' ? 'with cost-plus markup' : 'at exact cost';
  await Promise.all(
    selection.selectedItems.map((item) => {
      if (item.sourceType === 'expense') {
        return recordAudit(tx, {
          companyId,
          entityType: 'expense',
          entityId: item.sourceId,
          action: 'edit',
          actor,
          summary: `Billed ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
        });
      }
      if (item.sourceType === 'claim') {
        return recordAudit(tx, {
          companyId,
          entityType: 'claim',
          entityId: item.sourceId,
          action: 'edit',
          actor,
          summary: `Billed ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
        });
      }
      if (item.sourceType === 'petty_cash') {
        return recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: item.fundId!,
          action: 'edit',
          actor,
          summary: `Billed petty cash voucher ${item.documentNumber} ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
        });
      }
      if (item.sourceType === 'supplier_payment') {
        return recordAudit(tx, {
          companyId,
          entityType: 'payment',
          entityId: item.sourceId,
          action: 'edit',
          actor,
          summary: `Billed payment (${item.description}) ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
        });
      }
      if (item.sourceType === 'material_issue' || item.sourceType === 'equipment_hire') {
        return recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: item.projectId!,
          action: 'edit',
          actor,
          summary: `Billed ${item.sourceType === 'material_issue' ? 'material issue' : 'equipment hire'} (${item.description}) ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
        });
      }
      return recordAudit(tx, {
        companyId,
        entityType: 'bill',
        entityId: item.billId!,
        action: 'edit',
        actor,
        summary: `Billed ${item.documentNumber} (${item.description}) ${itemAuditSuffix} on invoice ${created.invoiceNumber} (${formatPaise(item.amountPaise)})`,
      });
    }),
  );

  return created;
}

export async function createExactCostInvoiceInTx(
  tx: Transaction,
  companyId: string,
  role: CompanyRole | null,
  actor: AuthUser,
  body: unknown,
): Promise<Invoice> {
  return createBillableCostInvoiceInTx(tx, companyId, role, actor, body, 'exact_cost');
}

export async function createCostPlusInvoiceInTx(
  tx: Transaction,
  companyId: string,
  role: CompanyRole | null,
  actor: AuthUser,
  body: unknown,
): Promise<Invoice> {
  return createBillableCostInvoiceInTx(tx, companyId, role, actor, body, 'cost_plus');
}

export function registerBillableCostRoutes(
  app: FastifyInstance,
  options: BillableCostRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof BillableCostError) {
      return reply.code(error.status).send(error.body);
    }
    if (error instanceof PeriodBillLockError) {
      return reply.code(error.status).send(error.body);
    }
    throw error;
  };

  app.get('/c/:companyId/billable-costs', allowed('view'), async (request, reply) => {
    const parsedQuery = listQuery.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the billable cost filter parameters.',
      } satisfies ApiErrorBody);
    }
    const { view, clientId, projectId, sourceType, readyOnly } = parsedQuery.data;
    if (clientId && !z.uuid().safeParse(clientId).success) {
      return buildBillableCostsResponse([], { view });
    }
    if (projectId && !z.uuid().safeParse(projectId).success) {
      return buildBillableCostsResponse([], { view });
    }

    return withCompany(db, request.company!.id, (tx) =>
      listBillableCostsInTx(tx, request.company!.role, request.auth!.user.id, {
        view,
        clientId,
        projectId,
        sourceType,
        readyOnly: readyOnly === 'true',
      }),
    );
  });

  app.patch(
    '/c/:companyId/billable-costs/:sourceType/:sourceId',
    allowed('edit'),
    async (request, reply) => {
      const params = classifyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      try {
        const item = await withCompany(db, companyId, (tx) =>
          classifyBillableCostInTx(
            tx,
            companyId,
            request.company!.role,
            request.auth!.user,
            params.data.sourceType,
            params.data.sourceId,
            request.body,
          ),
        );
        return { item };
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    '/c/:companyId/billable-costs/exact-cost-invoice',
    allowed('create'),
    async (request, reply) => {
      const companyId = request.company!.id;
      try {
        const invoice = await withCompany(db, companyId, (tx) =>
          createExactCostInvoiceInTx(
            tx,
            companyId,
            request.company!.role,
            request.auth!.user,
            request.body,
          ),
        );
        return reply.code(201).send(invoice);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(
    '/c/:companyId/billable-costs/cost-plus-invoice',
    allowed('create'),
    async (request, reply) => {
      const companyId = request.company!.id;
      try {
        const invoice = await withCompany(db, companyId, (tx) =>
          createCostPlusInvoiceInTx(
            tx,
            companyId,
            request.company!.role,
            request.auth!.user,
            request.body,
          ),
        );
        return reply.code(201).send(invoice);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );
}
