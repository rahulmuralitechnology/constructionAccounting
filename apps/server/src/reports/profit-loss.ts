import type { FastifyInstance } from 'fastify';
import { and, between, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ledgerGroups, ledgers, voucherLines, vouchers } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildProfitLoss,
  currentPeriod,
  previousFinancialYear,
  previousMonth,
  todayInIndia,
  type Movement,
  type ProfitLoss,
  type ReportRange,
} from '@ledgerworks/domain';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import type { ReportRouteOptions } from './trial-balance';

const query = z.object({
  year: z.uuid().optional(),
  period: z.uuid().optional(),
  compare: z.enum(['previous']).optional(),
});

/** Posted debits and credits per income and expense ledger in a date range. */
async function movements(tx: Transaction, ledgerIds: string[], range: ReportRange) {
  if (ledgerIds.length === 0) return new Map<string, Movement>();
  const rows = await tx
    .select({
      ledgerId: voucherLines.ledgerId,
      debit: sql<string>`sum(${voucherLines.debitPaise})`,
      credit: sql<string>`sum(${voucherLines.creditPaise})`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(vouchers.status, 'posted'),
        between(vouchers.voucherDate, range.from, range.to),
        inArray(voucherLines.ledgerId, ledgerIds),
      ),
    )
    .groupBy(voucherLines.ledgerId);
  return new Map(
    rows.map((row) => [
      row.ledgerId,
      { debitPaise: Number(row.debit), creditPaise: Number(row.credit) },
    ]),
  );
}

export function registerProfitLossRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /** Income and expenses for a year or one of its months, optionally against the one before. */
  app.get(
    '/c/:companyId/profit-and-loss',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const params = query.safeParse(request.query);
      const options = params.success ? params.data : {};
      const result = await withCompany(db, request.company!.id, async (tx) => {
        const years = await listFinancialYears(tx);
        const year = options.year
          ? years.find((candidate) => candidate.id === options.year)
          : (currentPeriod(years, todayInIndia())?.year ?? years[0]);
        if (!year) return null;
        const period = year.periods.find((option) => option.id === options.period) ?? null;
        const range: ReportRange = period
          ? { label: period.label, from: period.startDate, to: period.endDate }
          : { label: year.label, from: year.startDate, to: year.endDate };
        const comparison =
          options.compare === 'previous'
            ? period
              ? previousMonth(period.startDate)
              : previousFinancialYear(year.startDate)
            : null;

        const all = await tx
          .select({
            id: ledgers.id,
            name: ledgers.name,
            nature: ledgers.nature,
            groupName: ledgerGroups.name,
          })
          .from(ledgers)
          .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId))
          .where(inArray(ledgers.nature, ['income', 'expense']));
        const ids = all.map((ledger) => ledger.id);
        const statement = buildProfitLoss(
          all,
          await movements(tx, ids, range),
          comparison ? await movements(tx, ids, comparison) : null,
        );
        return { year, period, range, comparison, ...statement } satisfies ProfitLoss;
      });
      return (
        result ??
        reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Financial year not found.',
        } satisfies ApiErrorBody)
      );
    },
  );
}
