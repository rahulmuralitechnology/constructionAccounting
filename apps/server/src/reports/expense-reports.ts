import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { dimensionValues, projects } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildExpenseReport,
  EXPENSE_REPORT_STATUSES,
  isProjectScoped,
  resolveExpenseReportDateRange,
  scopeExpenseReportInputsToProjects,
  type CompanyRole,
  type ExpenseReport,
  type ExpenseReportInputs,
  type ExpenseReportStatus,
  type IsoDate,
} from '@ledgerworks/domain';
import { listEmployeeAdvancesInTx } from '../advances/routes';
import { listExpenseClaimsInTx } from '../claims/routes';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listOfficeExpensesInTx } from '../expenses/routes';
import { listFinancialYears } from '../financial-years/years';
import { listPettyCashFundsInTx } from '../petty-cash/routes';
import { assignedProjectSet } from '../projects/routes';
import {
  listEmployeeReimbursementsWithClaimsInTx,
  listPayableClaimsInTx,
} from '../reimbursements/routes';
import type { ReportRouteOptions } from './trial-balance';

const isoDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

const querySchema = z.object({
  periodId: z.uuid().optional(),
  fromDate: isoDateField.optional(),
  toDate: isoDateField.optional(),
  employeeId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  siteId: z.uuid().optional(),
  status: z.enum(EXPENSE_REPORT_STATUSES).optional(),
});

const PROJECT_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project not found.' };
const PERIOD_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Accounting period not found.',
};
const NOT_ASSIGNED: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You are not assigned to this project.',
};

/** Loads the Expense and Advance report inside an RLS-scoped transaction. */
export async function loadExpenseReportInTx(
  tx: Transaction,
  options: {
    userId: string;
    role: CompanyRole | null;
    periodId?: string;
    fromDate?: IsoDate;
    toDate?: IsoDate;
    employeeId?: string;
    categoryId?: string;
    projectId?: string;
    siteId?: string;
    status?: ExpenseReportStatus;
  },
): Promise<
  | { kind: 'ok'; report: ExpenseReport }
  | { kind: 'not-found'; body: ApiErrorBody }
  | { kind: 'forbidden' }
  | { kind: 'invalid-range'; message: string }
> {
  const { periodId, fromDate, toDate, employeeId, categoryId, projectId, siteId, status } = options;
  const scoped = isProjectScoped(options.role);
  const [companyProjects, siteRows, years, assigned] = await Promise.all([
    tx.select({ id: projects.id, code: projects.code, name: projects.name }).from(projects),
    tx
      .select({
        id: dimensionValues.id,
        code: dimensionValues.code,
        name: dimensionValues.name,
      })
      .from(dimensionValues)
      .where(eq(dimensionValues.kind, 'site')),
    listFinancialYears(tx),
    scoped ? assignedProjectSet(tx, options.userId) : Promise.resolve(null),
  ]);

  const projectLabels = new Map(
    companyProjects.map((project) => [project.id, `${project.code} · ${project.name}`]),
  );

  if (projectId) {
    if (!projectLabels.has(projectId)) {
      return { kind: 'not-found', body: PROJECT_NOT_FOUND };
    }
    if (assigned && !assigned.has(projectId)) {
      return { kind: 'forbidden' };
    }
  }

  const range = resolveExpenseReportDateRange({ periodId, fromDate, toDate }, years);
  if (range.kind === 'period-not-found') {
    return { kind: 'not-found', body: PERIOD_NOT_FOUND };
  }
  if (range.kind === 'invalid-range') {
    return { kind: 'invalid-range', message: range.message };
  }

  const [
    officeExpenses,
    tadaClaims,
    advances,
    reimbursements,
    payableClaims,
    pettyCashFunds,
  ] = await Promise.all([
    listOfficeExpensesInTx(tx),
    listExpenseClaimsInTx(tx),
    listEmployeeAdvancesInTx(tx),
    listEmployeeReimbursementsWithClaimsInTx(tx),
    listPayableClaimsInTx(tx),
    listPettyCashFundsInTx(tx),
  ]);

  const siteLabels = new Map(
    siteRows.map((row) => [row.id, row.code ? `${row.code} · ${row.name}` : row.name]),
  );

  const rawInputs: ExpenseReportInputs = {
    officeExpenses,
    tadaClaims,
    advances,
    reimbursements,
    payableClaims,
    pettyCashFunds,
    projectLabels,
    siteLabels,
    periodLabel: range.periodLabel,
  };

  const scopedInputs = assigned
    ? scopeExpenseReportInputsToProjects(rawInputs, assigned)
    : rawInputs;

  const report = buildExpenseReport(scopedInputs, {
    periodId: range.periodId,
    fromDate: range.fromDate,
    toDate: range.toDate,
    employeeId: employeeId ?? null,
    categoryId: categoryId ?? null,
    projectId: projectId ?? null,
    siteId: siteId ?? null,
    status: status ?? null,
  });

  return { kind: 'ok', report };
}

export function registerExpenseReportRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /**
   * Consolidated expense and advance report across office expenses, TA/DA claims,
   * employee advances, reimbursements, and petty cash, filtered by period/date range,
   * employee, category, project, site, and status (Req 8.15, 12.8).
   */
  app.get(
    '/c/:companyId/expense-reports',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD and choose valid report filters.',
        } satisfies ApiErrorBody);
      }

      const company = request.company!;
      const userId = request.auth!.user.id;
      const outcome = await withCompany(db, company.id, (tx) =>
        loadExpenseReportInTx(tx, {
          userId,
          role: company.role,
          ...parsed.data,
        }),
      );

      if (outcome.kind === 'not-found') return reply.code(404).send(outcome.body);
      if (outcome.kind === 'forbidden') return reply.code(403).send(NOT_ASSIGNED);
      if (outcome.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: outcome.message,
        } satisfies ApiErrorBody);
      }
      return outcome.report;
    },
  );
}
