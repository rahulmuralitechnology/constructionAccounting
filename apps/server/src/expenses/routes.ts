import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  attachments,
  companies,
  dimensionValues,
  expenseCategories,
  invoices,
  ledgers,
  officeExpenses,
  parties,
  projects,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  BILLABLE_STATUS_LABELS,
  BUILT_IN_EXPENSE_CATEGORIES,
  diffRecords,
  evaluateOfficeExpensePolicy,
  EXPENSE_CATEGORY_AUDIT_FIELDS,
  expenseCategoryAuditView,
  expensePayeeLabel,
  expenseTotals,
  formatPaise,
  formatTaxRateBp,
  inactivePartyMessage,
  isExpenseInProjectScope,
  isInterState,
  isInvoiceableParty,
  isProjectScoped,
  nextExpenseNumber,
  normalizeBillableStatus,
  normalizeGstin,
  officeExpensePostingLines,
  officeExpenseVoucherNarration,
  officeExpenseVoucherType,
  partyLabel,
  resolvePlaceOfSupply,
  resolveStoredGstSplit,
  sortExpenseCategories,
  stateName,
  validateExpenseCategory,
  validateExpenseCategoryUpdate,
  validateOfficeExpense,
  validateOfficeExpensePosting,
  type BillableStatus,
  type ExpenseCategory,
  type ExpenseCategoryInput,
  type ExpenseCategoryUpdateInput,
  type IsoDate,
  type OfficeExpense,
  type OfficeExpenseInput,
  type OfficeExpensePostingAccounts,
  type OfficeExpenseStatus,
  type OfficeExpenseSummary,
  type PermissionAction,
  type PolicyFlag,
  type ProjectCostCategory,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listExpensePoliciesInTx } from './policy-routes';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { listAudit, recordAudit } from '../audit/audit';
import {
  assertBilledInvoiceNotPeriodLockedInTx,
  findPeriodBillLockForInvoiceIdsInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
import {
  insertLines,
  postDraft,
  PostingError,
  validateLinesAndDimensionsForPosting,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';
import {
  assertLinkedVoucherDeletableInTx,
  assertLinkedVoucherEditableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
import { checkDefaultTaxCodeRefInTx, resolveSingleDocumentTaxInTx } from '../tax/tax-codes';

export interface ExpenseRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const categoryBody = z.object({
  name: z.string().max(200).default(''),
  defaultLedgerId: z.string().max(100).nullable().optional(),
  defaultDepartmentId: z.string().max(100).nullable().optional(),
  defaultProjectId: z.string().max(100).nullable().optional(),
  defaultSiteId: z.string().max(100).nullable().optional(),
  defaultTaxCodeId: z.string().max(100).nullable().optional(),
});

const categoryUpdateBody = z.object({
  name: z.string().max(200).optional(),
  defaultLedgerId: z.string().max(100).nullable().optional(),
  defaultDepartmentId: z.string().max(100).nullable().optional(),
  defaultProjectId: z.string().max(100).nullable().optional(),
  defaultSiteId: z.string().max(100).nullable().optional(),
  defaultTaxCodeId: z.string().max(100).nullable().optional(),
  active: z.boolean().optional(),
});

const expenseBody = z.object({
  expenseDate: z.string().max(30).default(''),
  categoryId: z.string().max(100).default(''),
  expenseLedgerId: z.string().max(100).default(''),
  partyId: z.string().max(100).nullable().optional(),
  vendorName: z.string().max(500).default(''),
  reference: z.string().max(200).default(''),
  description: z.string().max(1000).default(''),
  narration: z.string().max(2000).default(''),
  amountPaise: z.number().default(Number.NaN),
  taxRate: z.number().default(0),
  taxCodeId: z.string().max(100).nullable().optional(),
  taxRateBp: z.number().nullable().optional(),
  vendorGstin: z.string().max(30).optional(),
  placeOfSupply: z.string().max(10).optional(),
  inputTaxEligible: z.boolean().optional(),
  inputTaxIneligibleReason: z.string().max(1000).optional(),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  costCategory: z.string().max(40).nullable().optional(),
  billableStatus: z.string().max(40).optional(),
  clientId: z.string().max(100).nullable().optional(),
});

const postBody = z.object({
  paidFromLedgerId: z.string().max(100).default(''),
  taxLedgerId: z.string().max(100).nullable().optional(),
});

const listQuery = z.object({
  categoryId: z.string().max(100).optional(),
  status: z.enum(['draft', 'posted']).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});

const categoryParams = z.object({ categoryId: z.uuid() });
const expenseParams = z.object({ expenseId: z.uuid() });
const attachmentParams = z.object({ expenseId: z.uuid(), attachmentId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Office expense not found.' };
const CATEGORY_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Expense category not found.',
};

export class ExpenseError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new ExpenseError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.expenseLedgerId ??
      errors.defaultLedgerId ??
      errors.defaultDepartmentId ??
      errors.defaultProjectId ??
      errors.defaultSiteId ??
      errors.categoryId ??
      errors.amountPaise ??
      errors.description ??
      errors.billableStatus ??
      errors.clientId ??
      errors.projectId ??
      errors.costCategory ??
      errors.vendorGstin ??
      errors.placeOfSupply ??
      errors.inputTaxIneligibleReason ??
      errors.name ??
      errors.active ??
      fallback,
    fieldErrors: errors,
  });

const EXPENSE_FIELDS = {
  expenseDate: 'Date',
  categoryName: 'Category',
  expenseLedgerName: 'Expense ledger',
  payee: 'Vendor / Payee',
  vendorGstin: 'Vendor GSTIN',
  placeOfSupply: 'Place of supply',
  inputTaxEligible: 'Input tax (ITC)',
  inputTaxIneligibleReason: 'Ineligible ITC reason',
  reference: 'Reference',
  description: 'Description',
  narration: 'Narration',
  amount: 'Amount',
  tax: 'GST',
  total: 'Total',
  departmentName: 'Department',
  projectName: 'Project',
  siteName: 'Site',
  billableStatus: 'Billable status',
  clientName: 'Client',
} as const;

const auditView = (expense: OfficeExpense) => ({
  expenseDate: expense.expenseDate,
  categoryName: expense.categoryName,
  expenseLedgerName: expense.expenseLedgerName,
  payee: expense.payeeLabel || null,
  vendorGstin: expense.vendorGstin || null,
  placeOfSupply: expense.placeOfSupply
    ? (stateName(expense.placeOfSupply) ?? expense.placeOfSupply)
    : null,
  inputTaxEligible: expense.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC',
  inputTaxIneligibleReason: expense.inputTaxIneligibleReason || null,
  reference: expense.reference || null,
  description: expense.description,
  narration: expense.narration || null,
  amount: formatPaise(expense.amountPaise),
  tax:
    expense.taxCodeCode != null
      ? `${expense.taxCodeCode} · ${formatTaxRateBp(expense.taxRateBp ?? expense.taxRate * 100)} (${formatPaise(expense.taxPaise)})`
      : expense.taxRate > 0
        ? `${expense.taxRate}% (${formatPaise(expense.taxPaise)})`
        : '0%',
  total: formatPaise(expense.totalPaise),
  departmentName: expense.departmentName,
  projectName: expense.projectName,
  siteName: expense.siteName,
  billableStatus: BILLABLE_STATUS_LABELS[expense.billableStatus],
  clientName: expense.clientName,
});

/** Seeds the 10 built-in expense categories idempotently for a company. */
export async function seedExpenseCategories(
  tx: Transaction,
  companyId: string,
  defaults?: { defaultLedgerId?: string | null; defaultTaxCodeId?: string | null },
): Promise<void> {
  await tx
    .insert(expenseCategories)
    .values(
      BUILT_IN_EXPENSE_CATEGORIES.map((name) => ({
        id: uuidv7(),
        companyId,
        name,
        isSystem: true,
        active: true,
        defaultLedgerId: defaults?.defaultLedgerId ?? null,
        defaultTaxCodeId: defaults?.defaultTaxCodeId ?? null,
      })),
    )
    .onConflictDoNothing();
}

export async function ensureDefaultExpenseCategories(
  tx: Transaction,
  companyId: string,
): Promise<void> {
  const existing = await tx
    .select({ name: expenseCategories.name })
    .from(expenseCategories)
    .where(eq(expenseCategories.isSystem, true));
  const haveLower = new Set(existing.map((row) => row.name.toLowerCase()));
  const missing = BUILT_IN_EXPENSE_CATEGORIES.filter((name) => !haveLower.has(name.toLowerCase()));
  if (missing.length === 0) return;
  await tx
    .insert(expenseCategories)
    .values(
      missing.map((name) => ({
        id: uuidv7(),
        companyId,
        name,
        isSystem: true,
        active: true,
      })),
    )
    .onConflictDoNothing();
}

const defaultLedgerAlias = alias(ledgers, 'cat_default_ledger');
const catDeptAlias = alias(dimensionValues, 'cat_default_dept');
const catProjAlias = alias(projects, 'cat_default_proj');
const catSiteAlias = alias(dimensionValues, 'cat_default_site');
const catTaxCodeAlias = alias(taxCodes, 'cat_default_tax_code');

const categorySelectColumns = {
  category: expenseCategories,
  defaultLedgerName: defaultLedgerAlias.name,
  deptCode: catDeptAlias.code,
  deptName: catDeptAlias.name,
  projCode: catProjAlias.code,
  projName: catProjAlias.name,
  siteCode: catSiteAlias.code,
  siteName: catSiteAlias.name,
  defaultTaxCodeCode: catTaxCodeAlias.code,
  defaultTaxCodeName: catTaxCodeAlias.name,
};

function toExpenseCategory(row: {
  category: typeof expenseCategories.$inferSelect;
  defaultLedgerName: string | null;
  deptCode: string | null;
  deptName: string | null;
  projCode: string | null;
  projName: string | null;
  siteCode: string | null;
  siteName: string | null;
  defaultTaxCodeCode: string | null;
  defaultTaxCodeName: string | null;
}): ExpenseCategory {
  return {
    id: row.category.id,
    name: row.category.name,
    isSystem: row.category.isSystem,
    active: row.category.active,
    defaultLedgerId: row.category.defaultLedgerId,
    defaultLedgerName: row.defaultLedgerName ?? null,
    defaultDepartmentId: row.category.defaultDepartmentId,
    defaultDepartmentName:
      row.deptCode && row.deptName ? `${row.deptCode} · ${row.deptName}` : null,
    defaultProjectId: row.category.defaultProjectId,
    defaultProjectName: row.projCode && row.projName ? `${row.projCode} · ${row.projName}` : null,
    defaultSiteId: row.category.defaultSiteId,
    defaultSiteName: row.siteCode && row.siteName ? `${row.siteCode} · ${row.siteName}` : null,
    defaultTaxCodeId: row.category.defaultTaxCodeId,
    defaultTaxCodeCode: row.defaultTaxCodeCode ?? null,
    defaultTaxCodeName: row.defaultTaxCodeName ?? null,
    createdAt: row.category.createdAt.toISOString(),
    updatedAt: row.category.updatedAt.toISOString(),
  };
}

export async function loadExpenseCategory(
  tx: Transaction,
  categoryId: string,
): Promise<ExpenseCategory | null> {
  const [row] = await tx
    .select(categorySelectColumns)
    .from(expenseCategories)
    .leftJoin(defaultLedgerAlias, eq(defaultLedgerAlias.id, expenseCategories.defaultLedgerId))
    .leftJoin(catDeptAlias, eq(catDeptAlias.id, expenseCategories.defaultDepartmentId))
    .leftJoin(catProjAlias, eq(catProjAlias.id, expenseCategories.defaultProjectId))
    .leftJoin(catSiteAlias, eq(catSiteAlias.id, expenseCategories.defaultSiteId))
    .leftJoin(catTaxCodeAlias, eq(catTaxCodeAlias.id, expenseCategories.defaultTaxCodeId))
    .where(eq(expenseCategories.id, categoryId));
  return row ? toExpenseCategory(row) : null;
}

export async function listExpenseCategoriesInTx(
  tx: Transaction,
  companyId: string,
): Promise<ExpenseCategory[]> {
  await ensureDefaultExpenseCategories(tx, companyId);
  const rows = await tx
    .select(categorySelectColumns)
    .from(expenseCategories)
    .leftJoin(defaultLedgerAlias, eq(defaultLedgerAlias.id, expenseCategories.defaultLedgerId))
    .leftJoin(catDeptAlias, eq(catDeptAlias.id, expenseCategories.defaultDepartmentId))
    .leftJoin(catProjAlias, eq(catProjAlias.id, expenseCategories.defaultProjectId))
    .leftJoin(catSiteAlias, eq(catSiteAlias.id, expenseCategories.defaultSiteId))
    .leftJoin(catTaxCodeAlias, eq(catTaxCodeAlias.id, expenseCategories.defaultTaxCodeId))
    .orderBy(asc(expenseCategories.name));
  return sortExpenseCategories(rows.map(toExpenseCategory));
}

async function checkCategoryReferences(
  tx: Transaction,
  refs: {
    defaultLedgerId?: string | null;
    defaultDepartmentId?: string | null;
    defaultProjectId?: string | null;
    defaultSiteId?: string | null;
    defaultTaxCodeId?: string | null;
  },
  currentDefaultTaxCodeId?: string | null,
): Promise<void> {
  const uuid = z.uuid();
  if (refs.defaultLedgerId) {
    if (!uuid.safeParse(refs.defaultLedgerId).success) {
      throw invalid({ defaultLedgerId: 'Choose an expense ledger from this company.' });
    }
    const [ledger] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, refs.defaultLedgerId));
    if (!ledger || ledger.nature !== 'expense') {
      throw invalid({ defaultLedgerId: 'Choose an expense ledger.' });
    }
  }
  if (refs.defaultDepartmentId) {
    if (!uuid.safeParse(refs.defaultDepartmentId).success) {
      throw invalid({ defaultDepartmentId: 'Choose a department from this company.' });
    }
    const [dept] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(
        and(
          eq(dimensionValues.id, refs.defaultDepartmentId),
          eq(dimensionValues.kind, 'department'),
        ),
      );
    if (!dept) throw invalid({ defaultDepartmentId: 'Choose a department from this company.' });
  }
  if (refs.defaultProjectId) {
    if (!uuid.safeParse(refs.defaultProjectId).success) {
      throw invalid({ defaultProjectId: 'Choose a project from this company.' });
    }
    const [proj] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, refs.defaultProjectId));
    if (!proj) throw invalid({ defaultProjectId: 'Choose a project from this company.' });
  }
  if (refs.defaultSiteId) {
    if (!uuid.safeParse(refs.defaultSiteId).success) {
      throw invalid({ defaultSiteId: 'Choose a site from this company.' });
    }
    const [site] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(and(eq(dimensionValues.id, refs.defaultSiteId), eq(dimensionValues.kind, 'site')));
    if (!site) throw invalid({ defaultSiteId: 'Choose a site from this company.' });
  }
  if (refs.defaultTaxCodeId) {
    const { error } = await checkDefaultTaxCodeRefInTx(
      tx,
      refs.defaultTaxCodeId,
      currentDefaultTaxCodeId,
    );
    if (error) throw invalid({ defaultTaxCodeId: error });
  }
}

export async function createExpenseCategoryInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  categoryId?: string,
): Promise<ExpenseCategory> {
  await ensureDefaultExpenseCategories(tx, companyId);
  const parsed = categoryBody.safeParse(body);
  const input: ExpenseCategoryInput = parsed.success
    ? {
        name: parsed.data.name.trim(),
        defaultLedgerId: parsed.data.defaultLedgerId?.trim() || null,
        defaultDepartmentId: parsed.data.defaultDepartmentId?.trim() || null,
        defaultProjectId: parsed.data.defaultProjectId?.trim() || null,
        defaultSiteId: parsed.data.defaultSiteId?.trim() || null,
        defaultTaxCodeId: parsed.data.defaultTaxCodeId?.trim() || null,
      }
    : { name: '' };

  const existingRows = await tx.select({ name: expenseCategories.name }).from(expenseCategories);
  const errors = validateExpenseCategory(
    input,
    existingRows.map((row) => row.name),
  );
  if (Object.keys(errors).length > 0) {
    if (errors.name === 'A category with this name already exists.') {
      throw new ExpenseError(409, {
        code: 'CONFLICT',
        message: errors.name,
        fieldErrors: errors,
      });
    }
    throw invalid(errors);
  }

  await checkCategoryReferences(tx, input);

  const id = categoryId ?? uuidv7();
  try {
    await tx.insert(expenseCategories).values({
      id,
      companyId,
      name: input.name.trim(),
      isSystem: false,
      active: true,
      defaultLedgerId: input.defaultLedgerId ?? null,
      defaultDepartmentId: input.defaultDepartmentId ?? null,
      defaultProjectId: input.defaultProjectId ?? null,
      defaultSiteId: input.defaultSiteId ?? null,
      defaultTaxCodeId: input.defaultTaxCodeId ?? null,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg = 'A category with this name already exists.';
      throw new ExpenseError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { name: msg },
      });
    }
    throw error;
  }

  const created = (await loadExpenseCategory(tx, id))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'expense_category',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, expenseCategoryAuditView(created), EXPENSE_CATEGORY_AUDIT_FIELDS),
    summary: `Custom expense category "${created.name}" created`,
  });

  return created;
}

/**
 * Updates an expense category's default ledger / dimension mapping (and, for custom categories,
 * name or active flag). Updates `expense_categories` ONLY — existing expenses retain their own
 * recorded ledger and dimensions (Req 8.2).
 */
export async function updateExpenseCategoryInTx(
  tx: Transaction,
  companyId: string,
  categoryId: string,
  actor: AuthUser,
  body: unknown,
): Promise<ExpenseCategory> {
  await ensureDefaultExpenseCategories(tx, companyId);
  const parsed = categoryUpdateBody.safeParse(body);
  if (!parsed.success) {
    throw invalid({}, 'Check the expense category fields.');
  }

  const [current] = await tx
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.id, categoryId))
    .for('update');
  if (!current) throw new ExpenseError(404, CATEGORY_NOT_FOUND);

  const updateInput: ExpenseCategoryUpdateInput = {
    ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
    ...(parsed.data.defaultLedgerId !== undefined
      ? { defaultLedgerId: parsed.data.defaultLedgerId?.trim() || null }
      : {}),
    ...(parsed.data.defaultDepartmentId !== undefined
      ? { defaultDepartmentId: parsed.data.defaultDepartmentId?.trim() || null }
      : {}),
    ...(parsed.data.defaultProjectId !== undefined
      ? { defaultProjectId: parsed.data.defaultProjectId?.trim() || null }
      : {}),
    ...(parsed.data.defaultSiteId !== undefined
      ? { defaultSiteId: parsed.data.defaultSiteId?.trim() || null }
      : {}),
    ...(parsed.data.defaultTaxCodeId !== undefined
      ? { defaultTaxCodeId: parsed.data.defaultTaxCodeId?.trim() || null }
      : {}),
    ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
  };

  const otherRows = await tx
    .select({ id: expenseCategories.id, name: expenseCategories.name })
    .from(expenseCategories);
  const otherNames = otherRows.filter((row) => row.id !== current.id).map((row) => row.name);
  const errors = validateExpenseCategoryUpdate(current, updateInput, otherNames);
  if (Object.keys(errors).length > 0) {
    if (errors.name === 'A category with this name already exists.') {
      throw new ExpenseError(409, {
        code: 'CONFLICT',
        message: errors.name,
        fieldErrors: errors,
      });
    }
    throw invalid(errors);
  }

  const nextDefaultLedgerId =
    updateInput.defaultLedgerId !== undefined
      ? updateInput.defaultLedgerId
      : current.defaultLedgerId;
  const nextDefaultDepartmentId =
    updateInput.defaultDepartmentId !== undefined
      ? updateInput.defaultDepartmentId
      : current.defaultDepartmentId;
  const nextDefaultProjectId =
    updateInput.defaultProjectId !== undefined
      ? updateInput.defaultProjectId
      : current.defaultProjectId;
  const nextDefaultSiteId =
    updateInput.defaultSiteId !== undefined ? updateInput.defaultSiteId : current.defaultSiteId;
  const nextDefaultTaxCodeId =
    updateInput.defaultTaxCodeId !== undefined
      ? updateInput.defaultTaxCodeId
      : current.defaultTaxCodeId;

  await checkCategoryReferences(
    tx,
    {
      defaultLedgerId: nextDefaultLedgerId,
      defaultDepartmentId: nextDefaultDepartmentId,
      defaultProjectId: nextDefaultProjectId,
      defaultSiteId: nextDefaultSiteId,
      defaultTaxCodeId: nextDefaultTaxCodeId,
    },
    current.defaultTaxCodeId,
  );

  const before = (await loadExpenseCategory(tx, current.id))!;
  const nextName = updateInput.name !== undefined ? updateInput.name : current.name;
  const nextActive = updateInput.active !== undefined ? updateInput.active : current.active;

  try {
    await tx
      .update(expenseCategories)
      .set({
        name: nextName,
        active: nextActive,
        defaultLedgerId: nextDefaultLedgerId,
        defaultDepartmentId: nextDefaultDepartmentId,
        defaultProjectId: nextDefaultProjectId,
        defaultSiteId: nextDefaultSiteId,
        defaultTaxCodeId: nextDefaultTaxCodeId,
        updatedAt: new Date(),
      })
      .where(eq(expenseCategories.id, current.id));
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg = 'A category with this name already exists.';
      throw new ExpenseError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { name: msg },
      });
    }
    throw error;
  }

  const updated = (await loadExpenseCategory(tx, current.id))!;
  const changes = diffRecords(
    expenseCategoryAuditView(before),
    expenseCategoryAuditView(updated),
    EXPENSE_CATEGORY_AUDIT_FIELDS,
  );
  const action =
    before.active !== updated.active ? (updated.active ? 'reactivate' : 'deactivate') : 'edit';
  await recordAudit(tx, {
    companyId,
    entityType: 'expense_category',
    entityId: current.id,
    action,
    actor,
    changes,
    summary: `Updated mapping for "${updated.name}"`,
  });

  return updated;
}

const expLedgerAlias = alias(ledgers, 'exp_ledger');
const paidLedgerAlias = alias(ledgers, 'paid_ledger');
const taxLedgerAlias = alias(ledgers, 'tax_ledger');
const deptDimAlias = alias(dimensionValues, 'exp_dept_dim');
const siteDimAlias = alias(dimensionValues, 'exp_site_dim');
const clientPartyAlias = alias(parties, 'exp_client_party');
const billedInvoiceAlias = alias(invoices, 'exp_billed_invoice');
const expTaxCodeAlias = alias(taxCodes, 'exp_tax_code');

const summaryColumns = {
  expense: officeExpenses,
  categoryName: expenseCategories.name,
  expenseLedgerName: expLedgerAlias.name,
  partyCode: parties.code,
  partyName: parties.name,
  departmentCode: deptDimAlias.code,
  departmentName: deptDimAlias.name,
  projectCode: projects.code,
  projectName: projects.name,
  siteCode: siteDimAlias.code,
  siteName: siteDimAlias.name,
  clientCode: clientPartyAlias.code,
  clientName: clientPartyAlias.name,
  billedInvoiceNumber: billedInvoiceAlias.invoiceNumber,
  voucherNumber: vouchers.number,
  taxCodeCode: expTaxCodeAlias.code,
  taxCodeName: expTaxCodeAlias.name,
};

function toSummaryRow(
  row: {
    expense: typeof officeExpenses.$inferSelect;
    categoryName: string;
    expenseLedgerName: string;
    partyCode: string | null;
    partyName: string | null;
    departmentCode: string | null;
    departmentName: string | null;
    projectCode: string | null;
    projectName: string | null;
    siteCode: string | null;
    siteName: string | null;
    clientCode: string | null;
    clientName: string | null;
    billedInvoiceNumber: string | null;
    voucherNumber: string | null;
    taxCodeCode: string | null;
    taxCodeName: string | null;
  },
  attachmentCount = 0,
  policyFlags: PolicyFlag[] = [],
): OfficeExpenseSummary {
  const { expense } = row;
  const formattedParty =
    row.partyCode && row.partyName
      ? partyLabel({ code: row.partyCode, name: row.partyName })
      : null;
  const formattedClient =
    row.clientCode && row.clientName
      ? partyLabel({ code: row.clientCode, name: row.clientName })
      : null;
  return {
    id: expense.id,
    expenseNumber: expense.expenseNumber,
    expenseDate: expense.expenseDate,
    categoryId: expense.categoryId,
    categoryName: row.categoryName,
    expenseLedgerId: expense.expenseLedgerId,
    expenseLedgerName: row.expenseLedgerName,
    partyId: expense.partyId,
    partyName: formattedParty,
    vendorName: expense.vendorName,
    payeeLabel: expensePayeeLabel({ partyName: formattedParty, vendorName: expense.vendorName }),
    reference: expense.reference,
    description: expense.description,
    status: expense.status,
    amountPaise: expense.amountPaise,
    taxCodeId: expense.taxCodeId ?? null,
    taxCodeCode: row.taxCodeCode ?? null,
    taxCodeName: row.taxCodeName ?? null,
    taxRateBp: expense.taxRateBp ?? null,
    taxRate: expense.taxRate,
    taxPaise: expense.taxPaise,
    vendorGstin: expense.vendorGstin,
    placeOfSupply: expense.placeOfSupply,
    interState: expense.interState,
    ...resolveStoredGstSplit(expense.taxPaise, expense.interState, expense),
    inputTaxEligible: expense.inputTaxEligible,
    inputTaxIneligibleReason: expense.inputTaxIneligibleReason,
    eligibleInputTaxPaise: expense.inputTaxEligible ? expense.taxPaise : 0,
    ineligibleInputTaxPaise: expense.inputTaxEligible ? 0 : expense.taxPaise,
    totalPaise: expense.totalPaise,
    departmentId: expense.departmentId,
    departmentName:
      row.departmentCode && row.departmentName
        ? `${row.departmentCode} · ${row.departmentName}`
        : null,
    projectId: expense.projectId,
    projectName: row.projectName ?? null,
    siteId: expense.siteId,
    siteName: row.siteCode && row.siteName ? `${row.siteCode} · ${row.siteName}` : null,
    costCategory: expense.costCategory ?? null,
    billableStatus: expense.billableStatus,
    clientId: expense.clientId,
    clientName: formattedClient,
    billedInvoiceId: expense.billedInvoiceId,
    billedInvoiceNumber: row.billedInvoiceNumber ?? null,
    attachmentCount,
    policyFlags,
    voucher: expense.voucherId ? { id: expense.voucherId, number: row.voucherNumber } : null,
  };
}

async function loadExpenseAttachmentCounts(
  tx: Transaction,
  expenseIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (expenseIds.length === 0) return counts;
  const rows = await tx
    .select({ entityId: attachments.entityId })
    .from(attachments)
    .where(
      and(eq(attachments.entityType, 'expense'), inArray(attachments.entityId, [...expenseIds])),
    );
  for (const row of rows) {
    counts.set(row.entityId, (counts.get(row.entityId) ?? 0) + 1);
  }
  return counts;
}

export async function loadOfficeExpense(
  tx: Transaction,
  expenseId: string,
): Promise<OfficeExpense | null> {
  const [row] = await tx
    .select({
      ...summaryColumns,
      paidFromLedgerName: paidLedgerAlias.name,
      taxLedgerName: taxLedgerAlias.name,
    })
    .from(officeExpenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, officeExpenses.categoryId))
    .innerJoin(expLedgerAlias, eq(expLedgerAlias.id, officeExpenses.expenseLedgerId))
    .leftJoin(parties, eq(parties.id, officeExpenses.partyId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, officeExpenses.departmentId))
    .leftJoin(projects, eq(projects.id, officeExpenses.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, officeExpenses.siteId))
    .leftJoin(clientPartyAlias, eq(clientPartyAlias.id, officeExpenses.clientId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, officeExpenses.billedInvoiceId))
    .leftJoin(vouchers, eq(vouchers.id, officeExpenses.voucherId))
    .leftJoin(paidLedgerAlias, eq(paidLedgerAlias.id, officeExpenses.paidFromLedgerId))
    .leftJoin(taxLedgerAlias, eq(taxLedgerAlias.id, officeExpenses.taxLedgerId))
    .leftJoin(expTaxCodeAlias, eq(expTaxCodeAlias.id, officeExpenses.taxCodeId))
    .where(eq(officeExpenses.id, expenseId));
  if (!row) return null;

  const [attachmentCounts, policyRules, periodBillLock] = await Promise.all([
    loadExpenseAttachmentCounts(tx, [row.expense.id]),
    listExpensePoliciesInTx(tx),
    findPeriodBillLockForInvoiceIdsInTx(tx, [row.expense.billedInvoiceId]),
  ]);
  const attachmentCount = attachmentCounts.get(row.expense.id) ?? 0;
  const policyFlags = evaluateOfficeExpensePolicy(
    {
      categoryId: row.expense.categoryId,
      categoryName: row.categoryName,
      amountPaise: row.expense.amountPaise,
    },
    policyRules,
    attachmentCount,
  ).flags;
  const comp = await companyProfile(tx, row.expense.companyId);
  const summary = toSummaryRow(row, attachmentCount, policyFlags);
  return {
    ...summary,
    companyGstin: comp.gstin,
    narration: row.expense.narration,
    periodBillLock,
    paidFromLedgerId: row.expense.paidFromLedgerId,
    paidFromLedgerName: row.paidFromLedgerName ?? null,
    taxLedgerId: row.expense.taxLedgerId,
    taxLedgerName: row.taxLedgerName ?? null,
    createdAt: row.expense.createdAt.toISOString(),
    updatedAt: row.expense.updatedAt.toISOString(),
  };
}

function parseExpenseInput(body: unknown): OfficeExpenseInput {
  const parsed = expenseBody.safeParse(body);
  if (!parsed.success) {
    return {
      expenseDate: '',
      categoryId: '',
      expenseLedgerId: '',
      partyId: null,
      vendorName: '',
      reference: '',
      description: '',
      narration: '',
      amountPaise: Number.NaN,
      taxRate: Number.NaN,
      departmentId: null,
      projectId: null,
      siteId: null,
    };
  }
  return {
    expenseDate: parsed.data.expenseDate.trim(),
    categoryId: parsed.data.categoryId.trim(),
    expenseLedgerId: parsed.data.expenseLedgerId.trim(),
    partyId: parsed.data.partyId?.trim() || null,
    vendorName: parsed.data.vendorName.trim(),
    reference: parsed.data.reference.trim(),
    description: parsed.data.description.trim(),
    narration: parsed.data.narration.trim(),
    amountPaise: parsed.data.amountPaise,
    taxRate: parsed.data.taxRate,
    taxCodeId: parsed.data.taxCodeId?.trim() || null,
    taxRateBp: parsed.data.taxRateBp ?? null,
    ...(parsed.data.vendorGstin !== undefined
      ? { vendorGstin: normalizeGstin(parsed.data.vendorGstin) }
      : {}),
    ...(parsed.data.placeOfSupply !== undefined
      ? { placeOfSupply: parsed.data.placeOfSupply.trim() }
      : {}),
    inputTaxEligible: parsed.data.inputTaxEligible ?? true,
    inputTaxIneligibleReason:
      (parsed.data.inputTaxEligible ?? true)
        ? ''
        : (parsed.data.inputTaxIneligibleReason ?? '').trim(),
    departmentId: parsed.data.departmentId?.trim() || null,
    projectId: parsed.data.projectId?.trim() || null,
    siteId: parsed.data.siteId?.trim() || null,
    costCategory: (parsed.data.costCategory?.trim() || null) as ProjectCostCategory | null,
    ...(parsed.data.billableStatus !== undefined
      ? { billableStatus: parsed.data.billableStatus.trim() as BillableStatus }
      : {}),
    clientId: parsed.data.clientId?.trim() || null,
  };
}

async function checkExpenseReferences(tx: Transaction, input: OfficeExpenseInput): Promise<void> {
  const uuid = z.uuid();
  if (!uuid.safeParse(input.categoryId).success) {
    throw invalid({ categoryId: 'Choose an expense category from this company.' });
  }
  if (!uuid.safeParse(input.expenseLedgerId).success) {
    throw invalid({ expenseLedgerId: 'Choose an expense ledger from this company.' });
  }

  const [category] = await tx
    .select({ id: expenseCategories.id, active: expenseCategories.active })
    .from(expenseCategories)
    .where(eq(expenseCategories.id, input.categoryId));
  if (!category || !category.active) {
    throw invalid({ categoryId: 'Choose an active expense category from this company.' });
  }

  const [ledger] = await tx
    .select({ id: ledgers.id, nature: ledgers.nature })
    .from(ledgers)
    .where(eq(ledgers.id, input.expenseLedgerId));
  if (!ledger) {
    throw invalid({ expenseLedgerId: 'Choose an expense ledger from this company.' });
  }
  if (ledger.nature !== 'expense') {
    throw invalid({
      expenseLedgerId: 'Office expenses must be recorded against an expense ledger.',
    });
  }

  if (input.partyId) {
    if (!uuid.safeParse(input.partyId).success) {
      throw invalid({ partyId: 'Choose a party from this company.' });
    }
    const [party] = await tx
      .select({ id: parties.id, code: parties.code, name: parties.name, active: parties.active })
      .from(parties)
      .where(eq(parties.id, input.partyId));
    if (!party) {
      throw invalid({ partyId: 'Choose a party from this company.' });
    }
    if (!party.active) {
      const msg = inactivePartyMessage(party);
      throw invalid({ partyId: msg }, msg);
    }
  }

  if (input.departmentId) {
    if (!uuid.safeParse(input.departmentId).success) {
      throw invalid({ departmentId: 'Choose a department from this company.' });
    }
    const [dept] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(
        and(eq(dimensionValues.id, input.departmentId), eq(dimensionValues.kind, 'department')),
      );
    if (!dept) throw invalid({ departmentId: 'Choose a department from this company.' });
  }

  if (input.projectId) {
    if (!uuid.safeParse(input.projectId).success) {
      throw invalid({ projectId: 'Choose a project from this company.' });
    }
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId));
    if (!project) throw invalid({ projectId: 'Choose a project from this company.' });
  }

  if (input.siteId) {
    if (!uuid.safeParse(input.siteId).success) {
      throw invalid({ siteId: 'Choose a site from this company.' });
    }
    const [site] = await tx
      .select({ id: dimensionValues.id })
      .from(dimensionValues)
      .where(and(eq(dimensionValues.id, input.siteId), eq(dimensionValues.kind, 'site')));
    if (!site) throw invalid({ siteId: 'Choose a site from this company.' });
  }

  const closedBlock = await findClosedCostBlockInTx(tx, {
    pairs: [
      {
        projectId: input.projectId ?? null,
        siteId: input.siteId ?? null,
        projectField: 'projectId',
        siteField: 'siteId',
      },
    ],
  });
  if (closedBlock) {
    const field = closedBlock.field ?? (closedBlock.target === 'site' ? 'siteId' : 'projectId');
    throw new ExpenseError(closedBlock.code === 'PROJECT_CLOSED' ? 409 : 400, {
      code: closedBlock.code,
      message: closedBlock.message,
      fieldErrors: { [field]: closedBlock.message },
    });
  }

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
      throw invalid({ clientId: msg }, msg);
    }
    if (!isInvoiceableParty(client.type)) {
      throw invalid({ clientId: 'Choose a customer party as the client.' });
    }
  }
}

async function companyProfile(tx: Transaction, companyId: string) {
  const [row] = await tx
    .select({ stateCode: companies.stateCode, gstin: companies.gstin })
    .from(companies)
    .where(eq(companies.id, companyId));
  return {
    stateCode: row?.stateCode ?? '',
    gstin: row?.gstin ?? '',
  };
}

async function resolveExpenseGstAndTotals(
  tx: Transaction,
  companyId: string,
  input: OfficeExpenseInput,
  taxRate: number,
  taxRateBp: number | null,
) {
  const [comp, partyRows] = await Promise.all([
    companyProfile(tx, companyId),
    input.partyId
      ? tx
          .select({ gstin: parties.gstin, stateCode: parties.stateCode })
          .from(parties)
          .where(eq(parties.id, input.partyId))
      : Promise.resolve([]),
  ]);
  const party = partyRows[0];
  const vendorGstin =
    input.vendorGstin !== undefined
      ? normalizeGstin(input.vendorGstin)
      : normalizeGstin(party?.gstin);
  const placeOfSupply =
    input.placeOfSupply !== undefined
      ? input.placeOfSupply.trim()
      : resolvePlaceOfSupply(undefined, party?.stateCode, comp.stateCode);
  const interState = isInterState(comp.stateCode, placeOfSupply);
  const inputTaxEligible = input.inputTaxEligible ?? true;
  const inputTaxIneligibleReason = inputTaxEligible
    ? ''
    : (input.inputTaxIneligibleReason ?? '').trim();
  const totals = expenseTotals(input.amountPaise, taxRate, taxRateBp, {
    interState,
    inputTaxEligible,
  });
  return {
    amountPaise: totals.amountPaise,
    taxPaise: totals.taxPaise,
    totalPaise: totals.totalPaise,
    vendorGstin,
    placeOfSupply,
    interState,
    cgstPaise: totals.cgstPaise ?? 0,
    sgstPaise: totals.sgstPaise ?? 0,
    igstPaise: totals.igstPaise ?? 0,
    inputTaxEligible,
    inputTaxIneligibleReason,
  };
}

export async function createDraftExpenseInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  expenseId?: string,
): Promise<OfficeExpense> {
  await ensureDefaultExpenseCategories(tx, companyId);
  const input = parseExpenseInput(body);
  const errors = validateOfficeExpense(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);
  await checkExpenseReferences(tx, input);
  const resolvedTax = await resolveSingleDocumentTaxInTx(
    tx,
    input.expenseDate as IsoDate,
    input.taxCodeId,
    input.taxRate,
  );
  if (resolvedTax.error) throw invalid({ taxCodeId: resolvedTax.error });

  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`office-expense-seq:${companyId}`}))`,
  );
  const existingNumbers = await tx
    .select({ expenseNumber: officeExpenses.expenseNumber })
    .from(officeExpenses);
  const expenseNumber = nextExpenseNumber(existingNumbers.map((row) => row.expenseNumber));

  const gstAndTotals = await resolveExpenseGstAndTotals(
    tx,
    companyId,
    input,
    resolvedTax.taxRate,
    resolvedTax.taxRateBp,
  );
  const id = expenseId ?? uuidv7();
  await tx.insert(officeExpenses).values({
    id,
    companyId,
    expenseNumber,
    expenseDate: input.expenseDate,
    categoryId: input.categoryId,
    expenseLedgerId: input.expenseLedgerId,
    partyId: input.partyId,
    vendorName: input.vendorName,
    reference: input.reference,
    description: input.description,
    narration: input.narration,
    taxCodeId: resolvedTax.taxCodeId,
    taxRateBp: resolvedTax.taxRateBp,
    taxRate: resolvedTax.taxRate,
    ...gstAndTotals,
    departmentId: input.departmentId,
    projectId: input.projectId,
    siteId: input.siteId,
    costCategory: input.costCategory ?? null,
    billableStatus: normalizeBillableStatus(input.billableStatus),
    clientId: input.clientId ?? null,
    status: 'draft',
    createdBy: actor.id,
  });

  const created = (await loadOfficeExpense(tx, id))!;
  await recordAudit(tx, {
    companyId,
    entityType: 'expense',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, auditView(created), EXPENSE_FIELDS),
    summary: `Office expense ${created.expenseNumber} (${created.categoryName}) recorded`,
  });
  return created;
}

export async function deleteExpenseInTx(
  tx: Transaction,
  companyId: string,
  expenseId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string }> {
  const [current] = await tx
    .select()
    .from(officeExpenses)
    .where(eq(officeExpenses.id, expenseId))
    .for('update');
  if (!current) throw new ExpenseError(404, NOT_FOUND);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw new ExpenseError(409, {
      code: 'CONFLICT',
      message: 'This office expense cannot be deleted.',
    });
  }
  if (current.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [current.billedInvoiceId],
      'delete this office expense',
    );
    throw new ExpenseError(409, {
      code: 'CONFLICT',
      message: 'This expense is linked to a client invoice and cannot be deleted.',
    });
  }
  if (current.status === 'posted' && current.voucherId) {
    await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  }
  await recordAudit(tx, {
    companyId,
    entityType: 'expense',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted ${current.status} office expense ${current.description || current.id} (${formatPaise(current.totalPaise)})`,
  });
  await tx.delete(officeExpenses).where(eq(officeExpenses.id, current.id));
  if (current.voucherId) {
    await deleteLinkedVoucherInTx(tx, current.voucherId);
  }
  return { deleted: true, id: current.id };
}

export const deleteDraftExpenseInTx = deleteExpenseInTx;

export async function updateExpenseInTx(
  tx: Transaction,
  companyId: string,
  expenseId: string,
  actor: AuthUser,
  body: unknown,
): Promise<OfficeExpense> {
  const input = parseExpenseInput(body);
  const errors = validateOfficeExpense(input);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const [current] = await tx
    .select()
    .from(officeExpenses)
    .where(eq(officeExpenses.id, expenseId))
    .for('update');
  if (!current) throw new ExpenseError(404, NOT_FOUND);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw new ExpenseError(409, {
      code: 'CONFLICT',
      message: 'This office expense cannot be edited.',
    });
  }
  if (current.billedInvoiceId) {
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      [current.billedInvoiceId],
      'edit this office expense',
    );
    throw new ExpenseError(409, {
      code: 'CONFLICT',
      message: 'This office expense has already been billed on a client invoice and cannot be edited.',
    });
  }
  if (current.status === 'posted' && current.voucherId) {
    await assertLinkedVoucherEditableInTx(tx, current.voucherId, input.expenseDate);
  }

  await checkExpenseReferences(tx, input);
  const resolvedTax = await resolveSingleDocumentTaxInTx(
    tx,
    input.expenseDate as IsoDate,
    input.taxCodeId,
    input.taxRate,
    current.taxCodeId,
  );
  if (resolvedTax.error) throw invalid({ taxCodeId: resolvedTax.error });
  const before = auditView((await loadOfficeExpense(tx, current.id))!);
  const gstAndTotals = await resolveExpenseGstAndTotals(
    tx,
    companyId,
    input,
    resolvedTax.taxRate,
    resolvedTax.taxRateBp,
  );

  await tx
    .update(officeExpenses)
    .set({
      expenseDate: input.expenseDate,
      categoryId: input.categoryId,
      expenseLedgerId: input.expenseLedgerId,
      partyId: input.partyId,
      vendorName: input.vendorName,
      reference: input.reference,
      description: input.description,
      narration: input.narration,
      taxCodeId: resolvedTax.taxCodeId,
      taxRateBp: resolvedTax.taxRateBp,
      taxRate: resolvedTax.taxRate,
      ...gstAndTotals,
      departmentId: input.departmentId,
      projectId: input.projectId,
      siteId: input.siteId,
      costCategory: input.costCategory ?? null,
      billableStatus: normalizeBillableStatus(input.billableStatus),
      clientId: input.clientId ?? null,
      status: current.status,
      updatedAt: new Date(),
    })
    .where(eq(officeExpenses.id, current.id));

  let updated = (await loadOfficeExpense(tx, current.id))!;

  if (current.status === 'posted' && current.voucherId && current.paidFromLedgerId) {
    const [voucher] = await tx
      .select()
      .from(vouchers)
      .where(eq(vouchers.id, current.voucherId));
    const [settlement] = await tx
      .select({ id: ledgers.id, nature: ledgers.nature })
      .from(ledgers)
      .where(eq(ledgers.id, current.paidFromLedgerId));
    if (voucher && settlement) {
      await validatePeriodAndYearForPosting(
        tx,
        { ...voucher, voucherDate: updated.expenseDate },
        { system: true },
      );
      const accounts: OfficeExpensePostingAccounts = {
        paidFromLedgerId: current.paidFromLedgerId,
        taxLedgerId: updated.taxPaise > 0 ? (current.taxLedgerId ?? null) : null,
      };
      const lines = officeExpensePostingLines(updated, accounts, settlement.nature);
      await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
      await tx
        .update(vouchers)
        .set({
          type: officeExpenseVoucherType(settlement.nature),
          voucherDate: updated.expenseDate,
          narration: officeExpenseVoucherNarration(updated),
          updatedAt: new Date(),
        })
        .where(eq(vouchers.id, voucher.id));
      await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
      await insertLines(tx, companyId, voucher.id, lines);
      await validateLinesAndDimensionsForPosting(tx, {
        ...voucher,
        voucherDate: updated.expenseDate,
      });
      updated = (await loadOfficeExpense(tx, current.id))!;
    }
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'expense',
    entityId: current.id,
    action: 'edit',
    actor,
    changes: diffRecords(before, auditView(updated), EXPENSE_FIELDS),
    summary:
      current.status === 'posted'
        ? `Edited posted office expense ${updated.expenseNumber}`
        : undefined,
  });
  return updated;
}

export const updateDraftExpenseInTx = updateExpenseInTx;

export async function listOfficeExpensesInTx(
  tx: Transaction,
  filter?: { categoryId?: string; status?: OfficeExpenseStatus; limit?: number },
): Promise<OfficeExpenseSummary[]> {
  const conditions: SQL[] = [];
  if (filter?.categoryId) {
    if (!z.uuid().safeParse(filter.categoryId).success) return [];
    conditions.push(eq(officeExpenses.categoryId, filter.categoryId));
  }
  if (filter?.status) {
    conditions.push(eq(officeExpenses.status, filter.status));
  }

  const baseQuery = tx
    .select(summaryColumns)
    .from(officeExpenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, officeExpenses.categoryId))
    .innerJoin(expLedgerAlias, eq(expLedgerAlias.id, officeExpenses.expenseLedgerId))
    .leftJoin(parties, eq(parties.id, officeExpenses.partyId))
    .leftJoin(deptDimAlias, eq(deptDimAlias.id, officeExpenses.departmentId))
    .leftJoin(projects, eq(projects.id, officeExpenses.projectId))
    .leftJoin(siteDimAlias, eq(siteDimAlias.id, officeExpenses.siteId))
    .leftJoin(clientPartyAlias, eq(clientPartyAlias.id, officeExpenses.clientId))
    .leftJoin(billedInvoiceAlias, eq(billedInvoiceAlias.id, officeExpenses.billedInvoiceId))
    .leftJoin(vouchers, eq(vouchers.id, officeExpenses.voucherId))
    .leftJoin(expTaxCodeAlias, eq(expTaxCodeAlias.id, officeExpenses.taxCodeId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(officeExpenses.expenseDate), desc(officeExpenses.expenseNumber));

  const rows = filter?.limit ? await baseQuery.limit(filter.limit) : await baseQuery;

  if (rows.length === 0) return [];
  const expenseIds = rows.map((row) => row.expense.id);
  const [attachmentCounts, policyRules] = await Promise.all([
    loadExpenseAttachmentCounts(tx, expenseIds),
    listExpensePoliciesInTx(tx),
  ]);

  return rows.map((row) => {
    const attachmentCount = attachmentCounts.get(row.expense.id) ?? 0;
    const policyFlags = evaluateOfficeExpensePolicy(
      {
        categoryId: row.expense.categoryId,
        categoryName: row.categoryName,
        amountPaise: row.expense.amountPaise,
      },
      policyRules,
      attachmentCount,
    ).flags;
    return toSummaryRow(row, attachmentCount, policyFlags);
  });
}

export function registerExpenseRoutes(app: FastifyInstance, options: ExpenseRouteOptions) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ExpenseError) return reply.code(error.status).send(error.body);
    if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
    if (error instanceof LinkedVoucherDeleteError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get('/c/:companyId/expense-categories', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) =>
      listExpenseCategoriesInTx(tx, request.company!.id),
    ),
  );

  app.post('/c/:companyId/expense-categories', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const category = await withCompany(db, companyId, (tx) =>
        createExpenseCategoryInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(category);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put(
    '/c/:companyId/expense-categories/:categoryId',
    allowed('edit'),
    async (request, reply) => {
      const params = categoryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(CATEGORY_NOT_FOUND);
      const companyId = request.company!.id;
      try {
        return await withCompany(db, companyId, (tx) =>
          updateExpenseCategoryInTx(
            tx,
            companyId,
            params.data.categoryId,
            request.auth!.user,
            request.body,
          ),
        );
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.get(
    '/c/:companyId/expense-categories/:categoryId/history',
    allowed('view'),
    async (request, reply) => {
      const params = categoryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(CATEGORY_NOT_FOUND);
      const history = await withCompany(db, request.company!.id, async (tx) => {
        const exists = await loadExpenseCategory(tx, params.data.categoryId);
        if (!exists) return null;
        return listAudit(tx, 'expense_category', params.data.categoryId);
      });
      return history ?? reply.code(404).send(CATEGORY_NOT_FOUND);
    },
  );

  app.get('/c/:companyId/expenses/defaults', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const comp = await companyProfile(tx, request.company!.id);
      return {
        companyStateCode: comp.stateCode,
        companyGstin: comp.gstin,
      };
    }),
  );

  app.delete(
    '/c/:companyId/expense-categories/:categoryId',
    allowed('edit'),
    async (request, reply) => {
      const params = categoryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(CATEGORY_NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(expenseCategories)
            .where(eq(expenseCategories.id, params.data.categoryId))
            .for('update');
          if (!current) return null;
          try {
            await tx.delete(expenseCategories).where(eq(expenseCategories.id, current.id));
          } catch (err) {
            const pgCode =
              (err as { code?: string; cause?: { code?: string } })?.code ??
              (err as { cause?: { code?: string } })?.cause?.code;
            if (pgCode === '23503') {
              throw new ExpenseError(409, {
                code: 'CONFLICT',
                message: 'This expense category is already used by expenses and cannot be deleted.',
              });
            }
            throw err;
          }
          await recordAudit(tx, {
            companyId,
            entityType: 'expense_category',
            entityId: current.id,
            action: 'delete',
            actor,
            summary: `Deleted expense category ${current.name}`,
          });
          return { deleted: true as const, id: current.id };
        });
        return deleted ?? reply.code(404).send(CATEGORY_NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.get('/c/:companyId/expenses', allowed('view'), async (request, reply) => {
    const parsedQuery = listQuery.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the expense filter parameters.',
      } satisfies ApiErrorBody);
    }
    const { categoryId, status, limit } = parsedQuery.data;
    const effectiveLimit = limit ?? 1000;
    const scoped = isProjectScoped(request.company!.role);

    return withCompany(db, request.company!.id, async (tx) => {
      const rows = await listOfficeExpensesInTx(tx, {
        categoryId,
        status: status as OfficeExpenseStatus | undefined,
        limit: scoped ? undefined : effectiveLimit,
      });

      if (!scoped || rows.length === 0) return rows;
      const assigned = await assignedProjectSet(tx, request.auth!.user.id);
      return rows.filter((row) => isExpenseInProjectScope(row, assigned)).slice(0, effectiveLimit);
    });
  });

  app.post('/c/:companyId/expenses', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const expense = await withCompany(db, companyId, (tx) =>
        createDraftExpenseInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(expense);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/expenses/:expenseId', allowed('view'), async (request, reply) => {
    const params = expenseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const expense = await withCompany(db, request.company!.id, async (tx) => {
      const loaded = await loadOfficeExpense(tx, params.data.expenseId);
      if (!loaded) return null;
      if (isProjectScoped(request.company!.role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isExpenseInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });
    return expense ?? reply.code(404).send(NOT_FOUND);
  });

  app.put('/c/:companyId/expenses/:expenseId', allowed('edit'), async (request, reply) => {
    const params = expenseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateDraftExpenseInTx(
          tx,
          companyId,
          params.data.expenseId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/c/:companyId/expenses/:expenseId', allowed('edit'), async (request, reply) => {
    const params = expenseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        deleteDraftExpenseInTx(tx, companyId, params.data.expenseId, request.auth!.user),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/c/:companyId/expenses/:expenseId/history', allowed('view'), async (request, reply) => {
    const params = expenseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, async (tx) => {
      if (isProjectScoped(request.company!.role)) {
        const loaded = await loadOfficeExpense(tx, params.data.expenseId);
        if (!loaded) return [];
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isExpenseInProjectScope(loaded, assigned)) return [];
      }
      return listAudit(tx, 'expense', params.data.expenseId);
    });
  });

  /**
   * Posts a draft office expense to its expense ledger:
   * creates and posts a balanced `payment` voucher (when paid from a Cash/Bank asset ledger) or
   * `journal` voucher (when credited to a Payable liability ledger).
   */
  app.post('/c/:companyId/expenses/:expenseId/post', allowed('post'), async (request, reply) => {
    const params = expenseParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const parsed = postBody.safeParse(request.body);
    const accounts: OfficeExpensePostingAccounts = parsed.success
      ? {
          paidFromLedgerId: parsed.data.paidFromLedgerId.trim(),
          taxLedgerId: parsed.data.taxLedgerId?.trim() || null,
        }
      : { paidFromLedgerId: '', taxLedgerId: null };

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };

    try {
      return await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(officeExpenses)
          .where(eq(officeExpenses.id, params.data.expenseId))
          .for('update');
        if (!current) throw new ExpenseError(404, NOT_FOUND);
        if (current.status !== 'draft') {
          throw new ExpenseError(409, {
            code: 'CONFLICT',
            message:
              current.status === 'posted'
                ? 'This office expense is already posted.'
                : 'Only draft office expenses can be posted.',
          });
        }

        const expense = (await loadOfficeExpense(tx, current.id))!;
        const closedBlock = await findClosedCostBlockInTx(tx, {
          pairs: [{ projectId: expense.projectId, siteId: expense.siteId }],
        });
        if (closedBlock) {
          throw new ExpenseError(409, { code: closedBlock.code, message: closedBlock.message });
        }
        const policyRules = await listExpensePoliciesInTx(tx);
        const policyEval = evaluateOfficeExpensePolicy(
          expense,
          policyRules,
          expense.attachmentCount ?? 0,
        );
        if (!policyEval.canPost) {
          throw new ExpenseError(400, {
            code: 'POLICY_VIOLATION',
            message: policyEval.blockingReasons[0]!,
            fieldErrors: {
              policy: policyEval.blockingReasons.join(' '),
            },
          });
        }
        const uuid = z.uuid();
        const candidateIds = [accounts.paidFromLedgerId, accounts.taxLedgerId].filter(
          (id): id is string => Boolean(id) && uuid.safeParse(id).success,
        );
        const foundRows = candidateIds.length
          ? await tx
              .select({ id: ledgers.id, nature: ledgers.nature })
              .from(ledgers)
              .where(inArray(ledgers.id, candidateIds))
          : [];
        const ledgersById = new Map(foundRows.map((row) => [row.id, row]));

        const { statusError, fieldErrors } = validateOfficeExpensePosting(
          expense,
          accounts,
          ledgersById,
        );
        if (statusError) {
          throw new ExpenseError(409, { code: 'CONFLICT', message: statusError });
        }
        if (Object.keys(fieldErrors).length > 0) {
          throw new ExpenseError(400, {
            code: 'VALIDATION_FAILED',
            message: 'Choose the ledgers to post the office expense to.',
            fieldErrors,
          });
        }

        const settlement = ledgersById.get(accounts.paidFromLedgerId)!;
        const voucherType = officeExpenseVoucherType(settlement.nature);
        const voucherId = uuidv7();

        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: voucherType,
          status: 'draft',
          voucherDate: expense.expenseDate,
          narration: officeExpenseVoucherNarration(expense),
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          officeExpensePostingLines(expense, accounts, settlement.nature),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, attempt);

        await tx
          .update(officeExpenses)
          .set({
            status: 'posted',
            paidFromLedgerId: accounts.paidFromLedgerId,
            taxLedgerId: expense.taxPaise > 0 ? accounts.taxLedgerId : null,
            voucherId,
            updatedAt: new Date(),
          })
          .where(eq(officeExpenses.id, expense.id));

        await recordAudit(tx, {
          companyId,
          entityType: 'expense',
          entityId: expense.id,
          action: 'post',
          actor,
          summary: `Posted as voucher ${number}`,
        });

        return (await loadOfficeExpense(tx, expense.id))!;
      });
    } catch (error) {
      if (error instanceof PostingError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attempt.number) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attempt.number} is already used. Change the next number in Voucher numbering, then post again.`,
        } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  if (!files) return;

  const expenseExists = async (tx: Transaction, expenseId: string) =>
    (
      await tx
        .select({ id: officeExpenses.id })
        .from(officeExpenses)
        .where(eq(officeExpenses.id, expenseId))
    ).length > 0;

  app.get(
    '/c/:companyId/expenses/:expenseId/attachments',
    allowed('view'),
    async (request, reply) => {
      const params = expenseParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const list = await withCompany(db, request.company!.id, async (tx) =>
        (await expenseExists(tx, params.data.expenseId))
          ? listAttachments(tx, 'expense', params.data.expenseId)
          : null,
      );
      return list ?? reply.code(404).send(NOT_FOUND);
    },
  );

  app.post(
    '/c/:companyId/expenses/:expenseId/attachments',
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = expenseParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const expenseId = params.data.expenseId;
      const stored = await withCompany(db, companyId, async (tx) => {
        if (!(await expenseExists(tx, expenseId))) return null;
        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'expense', entityId: expenseId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'expense',
          entityId: expenseId,
          action: 'upload',
          actor,
          summary: `Attached ${upload.fileName}`,
        });
        return attachment;
      });
      return stored ? reply.code(201).send(stored) : reply.code(404).send(NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/expenses/:expenseId/attachments/:attachmentId/content',
    allowed('view'),
    async (request, reply) => {
      const params = attachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'expense', params.data.expenseId, params.data.attachmentId),
      );
      if (!content) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return reply.header('cache-control', 'no-store').send(content);
    },
  );
}
