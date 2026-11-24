import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { employeeGrades, expenseCategories, expensePolicyRules, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  diffRecords,
  EXPENSE_POLICY_AUDIT_FIELDS,
  expensePolicyAuditView,
  expensePolicyGradeLabel,
  expensePolicyTargetLabel,
  normalizeExpensePolicyInput,
  sortExpensePolicies,
  validateExpensePolicyInput,
  validateExpensePolicyUpdate,
  type ActualExpenseLineType,
  type ExpensePolicyInput,
  type ExpensePolicyRule,
  type ExpensePolicyScopeType,
  type ExpensePolicyUpdateInput,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { ensureDefaultExpenseCategories } from './routes';

export interface ExpensePolicyRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const policyBody = z.object({
  scopeType: z.string().max(40).default(''),
  claimLineType: z.string().max(40).nullable().optional(),
  gradeId: z.string().max(100).nullable().optional(),
  categoryId: z.string().max(100).nullable().optional(),
  limitPaise: z.number().nullable().optional(),
  receiptRequired: z.boolean().default(false),
  receiptThresholdPaise: z.number().default(0),
});

const policyUpdateBody = z.object({
  scopeType: z.string().max(40).optional(),
  claimLineType: z.string().max(40).nullable().optional(),
  gradeId: z.string().max(100).nullable().optional(),
  categoryId: z.string().max(100).nullable().optional(),
  limitPaise: z.number().nullable().optional(),
  receiptRequired: z.boolean().optional(),
  receiptThresholdPaise: z.number().optional(),
  active: z.boolean().optional(),
});

const policyParams = z.object({ policyId: z.uuid() });

const NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Expense policy rule not found.',
};

export class ExpensePolicyError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function firstPolicyErrorMessage(errors: Record<string, string>, fallback: string): string {
  const priorityKeys = [
    'scopeType',
    'claimLineType',
    'gradeId',
    'categoryId',
    'target',
    'limitPaise',
    'receiptThresholdPaise',
    'controls',
  ];
  for (const key of priorityKeys) {
    if (errors[key]) return errors[key]!;
  }
  return Object.values(errors)[0] ?? fallback;
}

const invalid = (errors: Record<string, string>, fallback = 'Check the highlighted fields.') =>
  new ExpensePolicyError(400, {
    code: 'VALIDATION_FAILED',
    message: firstPolicyErrorMessage(errors, fallback),
    fieldErrors: errors,
  });

const policyColumns = {
  rule: expensePolicyRules,
  gradeCode: employeeGrades.code,
  gradeName: employeeGrades.name,
  categoryName: expenseCategories.name,
};

function toPolicyRule(row: {
  rule: typeof expensePolicyRules.$inferSelect;
  gradeCode: string | null;
  gradeName: string | null;
  categoryName: string | null;
}): ExpensePolicyRule {
  return {
    id: row.rule.id,
    scopeType: row.rule.scopeType,
    claimLineType: (row.rule.claimLineType as ActualExpenseLineType | null) ?? null,
    gradeId: row.rule.gradeId,
    gradeCode: row.gradeCode ?? null,
    gradeName: row.gradeName ?? null,
    categoryId: row.rule.categoryId,
    categoryName: row.categoryName ?? null,
    limitPaise: row.rule.limitPaise,
    receiptRequired: row.rule.receiptRequired,
    receiptThresholdPaise: row.rule.receiptThresholdPaise,
    active: row.rule.active,
    createdAt: row.rule.createdAt.toISOString(),
    updatedAt: row.rule.updatedAt.toISOString(),
  };
}

export async function loadExpensePolicy(
  tx: Transaction,
  policyId: string,
): Promise<ExpensePolicyRule | null> {
  const [row] = await tx
    .select(policyColumns)
    .from(expensePolicyRules)
    .leftJoin(employeeGrades, eq(employeeGrades.id, expensePolicyRules.gradeId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, expensePolicyRules.categoryId))
    .where(eq(expensePolicyRules.id, policyId));
  return row ? toPolicyRule(row) : null;
}

export async function listExpensePoliciesInTx(tx: Transaction): Promise<ExpensePolicyRule[]> {
  const rows = await tx
    .select(policyColumns)
    .from(expensePolicyRules)
    .leftJoin(employeeGrades, eq(employeeGrades.id, expensePolicyRules.gradeId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, expensePolicyRules.categoryId));
  return sortExpensePolicies(rows.map(toPolicyRule));
}

async function checkPolicyReferences(
  tx: Transaction,
  companyId: string,
  refs: {
    scopeType: ExpensePolicyScopeType;
    gradeId: string | null;
    categoryId: string | null;
  },
): Promise<void> {
  const uuid = z.uuid();
  if (refs.scopeType === 'claim_line' && refs.gradeId) {
    if (!uuid.safeParse(refs.gradeId).success) {
      throw invalid({ gradeId: 'Choose a TA/DA grade from this company.' });
    }
    const [grade] = await tx
      .select({ id: employeeGrades.id })
      .from(employeeGrades)
      .where(eq(employeeGrades.id, refs.gradeId));
    if (!grade) {
      throw invalid({ gradeId: 'Choose a TA/DA grade from this company.' });
    }
  }

  if (refs.scopeType === 'expense_category' && refs.categoryId) {
    await ensureDefaultExpenseCategories(tx, companyId);
    if (!uuid.safeParse(refs.categoryId).success) {
      throw invalid({ categoryId: 'Choose an expense category from this company.' });
    }
    const [cat] = await tx
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(eq(expenseCategories.id, refs.categoryId));
    if (!cat) {
      throw invalid({ categoryId: 'Choose an expense category from this company.' });
    }
  }
}

function parsePolicyInput(body: unknown): ExpensePolicyInput {
  const parsed = policyBody.safeParse(body);
  if (!parsed.success) {
    return {
      scopeType: '' as ExpensePolicyScopeType,
    };
  }
  return {
    scopeType: parsed.data.scopeType.trim() as ExpensePolicyScopeType,
    claimLineType: (parsed.data.claimLineType?.trim() || null) as ActualExpenseLineType | null,
    gradeId: parsed.data.gradeId?.trim() || null,
    categoryId: parsed.data.categoryId?.trim() || null,
    limitPaise: parsed.data.limitPaise ?? null,
    receiptRequired: parsed.data.receiptRequired,
    receiptThresholdPaise: parsed.data.receiptThresholdPaise,
  };
}

export async function createExpensePolicyInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  policyId?: string,
): Promise<ExpensePolicyRule> {
  const rawInput = parsePolicyInput(body);
  const existing = await listExpensePoliciesInTx(tx);
  const errors = validateExpensePolicyInput(rawInput, existing);
  if (Object.keys(errors).length > 0) {
    if (errors.target) {
      throw new ExpensePolicyError(409, {
        code: 'CONFLICT',
        message: errors.target,
        fieldErrors: errors,
      });
    }
    throw invalid(errors);
  }

  const normalized = normalizeExpensePolicyInput(rawInput);
  await checkPolicyReferences(tx, companyId, normalized);

  const id = policyId ?? uuidv7();
  try {
    await tx.insert(expensePolicyRules).values({
      id,
      companyId,
      scopeType: normalized.scopeType,
      claimLineType: normalized.claimLineType,
      gradeId: normalized.gradeId,
      categoryId: normalized.categoryId,
      limitPaise: normalized.limitPaise,
      receiptRequired: normalized.receiptRequired,
      receiptThresholdPaise: normalized.receiptThresholdPaise,
      active: true,
      createdBy: actor.id,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg =
        normalized.scopeType === 'claim_line'
          ? 'A policy rule already exists for this claim line type and employee grade.'
          : 'A policy rule already exists for this office expense category.';
      throw new ExpensePolicyError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { target: msg },
      });
    }
    throw error;
  }

  const created = (await loadExpensePolicy(tx, id))!;
  const summaryTarget =
    created.scopeType === 'claim_line' && created.gradeId
      ? `${expensePolicyTargetLabel(created)} (${expensePolicyGradeLabel(created)})`
      : expensePolicyTargetLabel(created);
  await recordAudit(tx, {
    companyId,
    entityType: 'expense_policy',
    entityId: id,
    action: 'create',
    actor,
    changes: diffRecords(null, expensePolicyAuditView(created), EXPENSE_POLICY_AUDIT_FIELDS),
    summary: `Expense policy rule for ${summaryTarget} created`,
  });

  return created;
}

export async function updateExpensePolicyInTx(
  tx: Transaction,
  companyId: string,
  policyId: string,
  actor: AuthUser,
  body: unknown,
): Promise<ExpensePolicyRule> {
  const parsed = policyUpdateBody.safeParse(body);
  if (!parsed.success) {
    throw invalid({}, 'Check the expense policy fields.');
  }

  const [locked] = await tx
    .select()
    .from(expensePolicyRules)
    .where(eq(expensePolicyRules.id, policyId))
    .for('update');
  if (!locked) throw new ExpensePolicyError(404, NOT_FOUND);

  const current = (await loadExpensePolicy(tx, policyId))!;
  const updateInput: ExpensePolicyUpdateInput = {
    ...(parsed.data.scopeType !== undefined
      ? { scopeType: parsed.data.scopeType.trim() as ExpensePolicyScopeType }
      : {}),
    ...(parsed.data.claimLineType !== undefined
      ? {
          claimLineType: (parsed.data.claimLineType?.trim() ||
            null) as ActualExpenseLineType | null,
        }
      : {}),
    ...(parsed.data.gradeId !== undefined ? { gradeId: parsed.data.gradeId?.trim() || null } : {}),
    ...(parsed.data.categoryId !== undefined
      ? { categoryId: parsed.data.categoryId?.trim() || null }
      : {}),
    ...(parsed.data.limitPaise !== undefined ? { limitPaise: parsed.data.limitPaise } : {}),
    ...(parsed.data.receiptRequired !== undefined
      ? { receiptRequired: parsed.data.receiptRequired }
      : {}),
    ...(parsed.data.receiptThresholdPaise !== undefined
      ? { receiptThresholdPaise: parsed.data.receiptThresholdPaise }
      : {}),
    ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
  };

  const existing = await listExpensePoliciesInTx(tx);
  const errors = validateExpensePolicyUpdate(current, updateInput, existing);
  if (Object.keys(errors).length > 0) {
    if (errors.target) {
      throw new ExpensePolicyError(409, {
        code: 'CONFLICT',
        message: errors.target,
        fieldErrors: errors,
      });
    }
    throw invalid(errors);
  }

  const nextScopeType = updateInput.scopeType ?? current.scopeType;
  const normalized = normalizeExpensePolicyInput({
    scopeType: nextScopeType,
    claimLineType:
      nextScopeType === 'claim_line'
        ? updateInput.claimLineType !== undefined
          ? updateInput.claimLineType
          : current.scopeType === 'claim_line'
            ? current.claimLineType
            : null
        : null,
    gradeId:
      nextScopeType === 'claim_line'
        ? updateInput.gradeId !== undefined
          ? updateInput.gradeId
          : current.scopeType === 'claim_line'
            ? current.gradeId
            : null
        : null,
    categoryId:
      nextScopeType === 'expense_category'
        ? updateInput.categoryId !== undefined
          ? updateInput.categoryId
          : current.scopeType === 'expense_category'
            ? current.categoryId
            : null
        : null,
    limitPaise: updateInput.limitPaise !== undefined ? updateInput.limitPaise : current.limitPaise,
    receiptRequired:
      updateInput.receiptRequired !== undefined
        ? updateInput.receiptRequired
        : current.receiptRequired,
    receiptThresholdPaise:
      updateInput.receiptThresholdPaise !== undefined
        ? updateInput.receiptThresholdPaise
        : current.receiptThresholdPaise,
  });

  await checkPolicyReferences(tx, companyId, normalized);
  const nextActive = updateInput.active !== undefined ? updateInput.active : current.active;

  try {
    await tx
      .update(expensePolicyRules)
      .set({
        scopeType: normalized.scopeType,
        claimLineType: normalized.claimLineType,
        gradeId: normalized.gradeId,
        categoryId: normalized.categoryId,
        limitPaise: normalized.limitPaise,
        receiptRequired: normalized.receiptRequired,
        receiptThresholdPaise: normalized.receiptThresholdPaise,
        active: nextActive,
        updatedAt: new Date(),
      })
      .where(eq(expensePolicyRules.id, policyId));
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
      const msg =
        normalized.scopeType === 'claim_line'
          ? 'A policy rule already exists for this claim line type and employee grade.'
          : 'A policy rule already exists for this office expense category.';
      throw new ExpensePolicyError(409, {
        code: 'CONFLICT',
        message: msg,
        fieldErrors: { target: msg },
      });
    }
    throw error;
  }

  const updated = (await loadExpensePolicy(tx, policyId))!;
  const changes = diffRecords(
    expensePolicyAuditView(current),
    expensePolicyAuditView(updated),
    EXPENSE_POLICY_AUDIT_FIELDS,
  );
  if (changes.length > 0) {
    const action =
      current.active && !updated.active
        ? 'deactivate'
        : !current.active && updated.active
          ? 'reactivate'
          : 'edit';
    await recordAudit(tx, {
      companyId,
      entityType: 'expense_policy',
      entityId: policyId,
      action,
      actor,
      changes,
    });
  }

  return updated;
}

export function registerExpensePolicyRoutes(
  app: FastifyInstance,
  options: ExpensePolicyRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ExpensePolicyError) return reply.code(error.status).send(error.body);
    throw error;
  };

  app.get('/c/:companyId/expense-policies', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      await ensureDefaultExpenseCategories(tx, request.company!.id);
      return listExpensePoliciesInTx(tx);
    }),
  );

  app.post('/c/:companyId/expense-policies', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const created = await withCompany(db, companyId, (tx) =>
        createExpensePolicyInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put('/c/:companyId/expense-policies/:policyId', allowed('edit'), async (request, reply) => {
    const params = policyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, (tx) =>
        updateExpensePolicyInTx(
          tx,
          companyId,
          params.data.policyId,
          request.auth!.user,
          request.body,
        ),
      );
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(
    '/c/:companyId/expense-policies/:policyId/history',
    allowed('view'),
    async (request, reply) => {
      const params = policyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      return withCompany(db, request.company!.id, (tx) =>
        listAudit(tx, 'expense_policy', params.data.policyId),
      );
    },
  );
}
