import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ledgers, openingBalances, projects, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode } from '@ledgerworks/core';
import {
  formatPaise,
  openingMismatch,
  validateOpeningBalances,
  voucherTotals,
  type FinancialYear,
  type OpeningBalanceLine,
  type OpeningBalanceLineInput,
  type OpeningBalances,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { listFinancialYears } from '../financial-years/years';

export interface OpeningBalanceRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const body = z.object({
  lines: z
    .array(
      z.object({
        ledgerId: z.string().max(100).default(''),
        projectId: z.string().max(100).nullable().default(null),
        debitPaise: z.number().default(0),
        creditPaise: z.number().default(0),
      }),
    )
    .max(5000)
    .default([]),
});

const send = (reply: FastifyReply, status: number, code: ApiErrorCode, message: string) =>
  reply.code(status).send({ code, message } satisfies ApiErrorBody);

/** The year holding the openings: where they were saved, else the company's first year. */
export async function openingYear(tx: Transaction): Promise<FinancialYear | null> {
  const years = await listFinancialYears(tx);
  const [saved] = await tx
    .select({ yearId: openingBalances.financialYearId })
    .from(openingBalances)
    .limit(1);
  return (saved && years.find((year) => year.id === saved.yearId)) ?? years.at(-1) ?? null;
}

export async function loadOpeningBalances(tx: Transaction): Promise<OpeningBalances> {
  const year = await openingYear(tx);
  if (!year) return { year: null, lines: [] };
  const lines: OpeningBalanceLine[] = await tx
    .select({
      ledgerId: openingBalances.ledgerId,
      ledgerName: ledgers.name,
      projectId: openingBalances.projectId,
      projectCode: projects.code,
      debitPaise: openingBalances.debitPaise,
      creditPaise: openingBalances.creditPaise,
    })
    .from(openingBalances)
    .innerJoin(ledgers, eq(ledgers.id, openingBalances.ledgerId))
    .leftJoin(projects, eq(projects.id, openingBalances.projectId))
    .where(eq(openingBalances.financialYearId, year.id))
    .orderBy(asc(openingBalances.lineNo));
  return { year, lines };
}

export function registerOpeningBalanceRoutes(
  app: FastifyInstance,
  options: OpeningBalanceRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'post') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/opening-balances', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, loadOpeningBalances),
  );

  /** Replaces the whole set; it is only saved when debits equal credits. */
  app.put('/c/:companyId/opening-balances', allowed('post'), async (request, reply) => {
    const parsed = body.safeParse(request.body);
    const lines: OpeningBalanceLineInput[] = parsed.success
      ? parsed.data.lines.map((line) => ({ ...line, projectId: line.projectId || null }))
      : [];
    const invalid = (fieldErrors: Record<string, string>, message?: string) =>
      reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: message ?? fieldErrors.lines ?? 'Check the highlighted rows.',
        fieldErrors,
      } satisfies ApiErrorBody);
    if (!parsed.success) return invalid({}, 'Send the opening balance rows.');
    const fieldErrors = validateOpeningBalances(lines);
    if (Object.keys(fieldErrors).length > 0) return invalid(fieldErrors);
    const mismatch = openingMismatch(lines, formatPaise);
    if (mismatch) return send(reply, 422, 'OPENING_UNBALANCED', mismatch);
    const uuid = z.uuid();
    const foreign = { lines: 'Choose ledgers and projects from this company.' };
    if (
      lines.some(
        (line) =>
          !uuid.safeParse(line.ledgerId).success ||
          (line.projectId !== null && !uuid.safeParse(line.projectId).success),
      )
    ) {
      return invalid(foreign);
    }

    const companyId = request.company!.id;
    const saved = await withCompany(db, companyId, async (tx) => {
      const year = await openingYear(tx);
      if (!year) return 'no-year' as const;
      if (year.status === 'closed') return { closed: year.label };
      // Foreign keys ignore row-level security, so check the references belong to this company.
      const ledgerIds = [...new Set(lines.map((line) => line.ledgerId))];
      const projectIds = [
        ...new Set(lines.flatMap((line) => (line.projectId ? [line.projectId] : []))),
      ];
      const foundLedgers = ledgerIds.length
        ? await tx.select({ id: ledgers.id }).from(ledgers).where(inArray(ledgers.id, ledgerIds))
        : [];
      const foundProjects = projectIds.length
        ? await tx
            .select({ id: projects.id })
            .from(projects)
            .where(inArray(projects.id, projectIds))
        : [];
      if (foundLedgers.length !== ledgerIds.length || foundProjects.length !== projectIds.length) {
        return 'foreign' as const;
      }

      const before = await loadOpeningBalances(tx);
      await tx.delete(openingBalances);
      if (lines.length > 0) {
        await tx.insert(openingBalances).values(
          lines.map((line, index) => ({
            id: uuidv7(),
            companyId,
            financialYearId: year.id,
            ledgerId: line.ledgerId,
            projectId: line.projectId,
            lineNo: index + 1,
            debitPaise: line.debitPaise,
            creditPaise: line.creditPaise,
          })),
        );
      }
      const describe = (set: Pick<OpeningBalanceLineInput, 'debitPaise' | 'creditPaise'>[]) =>
        set.length === 0
          ? null
          : `${set.length} ${set.length === 1 ? 'row' : 'rows'}, ${formatPaise(voucherTotals(set).debit)} each side`;
      await recordAudit(tx, {
        companyId,
        entityType: 'opening_balances',
        entityId: year.id,
        action: 'edit',
        actor: request.auth!.user,
        summary: `Opening balances as at ${year.startDate}`,
        changes: [
          {
            field: 'lines',
            label: 'Opening balances',
            before: describe(before.lines),
            after: describe(lines),
          },
        ],
      });
      return loadOpeningBalances(tx);
    });
    if (saved === 'no-year') {
      return send(
        reply,
        409,
        'NOT_FOUND',
        'Create a financial year before entering opening balances.',
      );
    }
    if (saved === 'foreign') return invalid(foreign);
    if ('closed' in saved) {
      return send(
        reply,
        409,
        'YEAR_CLOSED',
        `Opening balances belong to ${saved.closed}, which is closed. The owner must reopen it first.`,
      );
    }
    return saved;
  });

  app.get('/c/:companyId/opening-balances/history', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) => {
      const year = await openingYear(tx);
      return year ? listAudit(tx, 'opening_balances', year.id) : [];
    }),
  );
}
