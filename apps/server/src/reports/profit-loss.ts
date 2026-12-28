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

/** Posted debits and credits per ledger in one or two date ranges. */
async function loadProfitLossMovements(
  tx: Transaction,
  range: ReportRange,
  comparison: ReportRange | null,
) {
  if (!comparison) {
    const rows = await tx
      .select({
        ledgerId: voucherLines.ledgerId,
        debit: sql<string>`sum(${voucherLines.debitPaise})`,
        credit: sql<string>`sum(${voucherLines.creditPaise})`,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .where(
        and(eq(vouchers.status, 'posted'), between(vouchers.voucherDate, range.from, range.to)),
      )
      .groupBy(voucherLines.ledgerId);
    return {
      current: new Map(
        rows.map((row) => [
          row.ledgerId,
          { debitPaise: Number(row.debit), creditPaise: Number(row.credit) },
        ]),
      ),
      previous: null,
    };
  }

  const minFrom = comparison.from < range.from ? comparison.from : range.from;
  const maxTo = comparison.to > range.to ? comparison.to : range.to;
  const rows = await tx
    .select({
      ledgerId: voucherLines.ledgerId,
      curDebit: sql<string>`coalesce(sum(${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} between ${range.from} and ${range.to}), 0)`,
      curCredit: sql<string>`coalesce(sum(${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} between ${range.from} and ${range.to}), 0)`,
      prevDebit: sql<string>`coalesce(sum(${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} between ${comparison.from} and ${comparison.to}), 0)`,
      prevCredit: sql<string>`coalesce(sum(${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} between ${comparison.from} and ${comparison.to}), 0)`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(and(eq(vouchers.status, 'posted'), between(vouchers.voucherDate, minFrom, maxTo)))
    .groupBy(voucherLines.ledgerId);

  const current = new Map<string, Movement>();
  const previous = new Map<string, Movement>();
  for (const row of rows) {
    const curDebit = Number(row.curDebit);
    const curCredit = Number(row.curCredit);
    if (curDebit !== 0 || curCredit !== 0) {
      current.set(row.ledgerId, { debitPaise: curDebit, creditPaise: curCredit });
    }
    const prevDebit = Number(row.prevDebit);
    const prevCredit = Number(row.prevCredit);
    if (prevDebit !== 0 || prevCredit !== 0) {
      previous.set(row.ledgerId, { debitPaise: prevDebit, creditPaise: prevCredit });
    }
  }
  return { current, previous };
}

/** Loads Profit & Loss statement for a financial year or period inside an RLS-scoped transaction. */
export async function loadProfitLossInTx(
  tx: Transaction,
  options: { year?: string; period?: string; compare?: 'previous' } = {},
): Promise<ProfitLoss | null> {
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

  const [all, { current, previous }] = await Promise.all([
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        groupName: ledgerGroups.name,
      })
      .from(ledgers)
      .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId))
      .where(inArray(ledgers.nature, ['income', 'expense'])),
    loadProfitLossMovements(tx, range, comparison),
  ]);
  const statement = buildProfitLoss(all, current, previous);
  return { year, period, range, comparison, ...statement };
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
      const result = await withCompany(db, request.company!.id, (tx) =>
        loadProfitLossInTx(tx, options),
      );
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
