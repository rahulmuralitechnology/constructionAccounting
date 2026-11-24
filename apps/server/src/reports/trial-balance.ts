import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { and, eq, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  financialYears,
  ledgerGroups,
  ledgers,
  openingBalances,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  currentPeriod,
  todayInIndia,
  type LedgerNature,
  type TrialBalance,
  type TrialBalanceRow,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';

export interface ReportRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const query = z.object({ year: z.uuid().optional(), period: z.uuid().optional() });

const NATURE_ORDER: LedgerNature[] = ['asset', 'liability', 'equity', 'income', 'expense'];

/** Loads the Trial Balance for a financial year or period inside an RLS-scoped transaction. */
export async function loadTrialBalanceInTx(
  tx: Transaction,
  options: { yearId?: string; periodId?: string } = {},
): Promise<TrialBalance | null> {
  const years = await listFinancialYears(tx);
  const year = options.yearId
    ? years.find((candidate) => candidate.id === options.yearId)
    : (currentPeriod(years, todayInIndia())?.year ?? years[0]);
  if (!year) return null;
  const period =
    (options.periodId && year.periods.find((option) => option.id === options.periodId)) || null;
  const from = period?.startDate ?? year.startDate;
  const to = period?.endDate ?? year.endDate;

  const [voucherAgg, opening, all] = await Promise.all([
    tx
      .select({
        ledgerId: voucherLines.ledgerId,
        bf: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} < ${from}), 0)`,
        debit: sql<string>`coalesce(sum(${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} >= ${from}), 0)`,
        credit: sql<string>`coalesce(sum(${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} >= ${from}), 0)`,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .where(and(eq(vouchers.status, 'posted'), lte(vouchers.voucherDate, to)))
      .groupBy(voucherLines.ledgerId),
    tx
      .select({
        ledgerId: openingBalances.ledgerId,
        amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
      })
      .from(openingBalances)
      .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
      .where(lte(financialYears.startDate, year.startDate))
      .groupBy(openingBalances.ledgerId),
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        groupName: ledgerGroups.name,
      })
      .from(ledgers)
      .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId)),
  ]);

  const openingBy = new Map<string, number>();
  for (const row of opening) {
    openingBy.set(row.ledgerId, (openingBy.get(row.ledgerId) ?? 0) + Number(row.amount));
  }
  const movementBy = new Map<string, { debit: number; credit: number }>();
  for (const row of voucherAgg) {
    const bf = Number(row.bf);
    if (bf !== 0) {
      openingBy.set(row.ledgerId, (openingBy.get(row.ledgerId) ?? 0) + bf);
    }
    const debit = Number(row.debit);
    const credit = Number(row.credit);
    if (debit !== 0 || credit !== 0) {
      movementBy.set(row.ledgerId, { debit, credit });
    }
  }

  const rows: TrialBalanceRow[] = all
    .map((ledger) => {
      const openingPaise = openingBy.get(ledger.id) ?? 0;
      const { debit, credit } = movementBy.get(ledger.id) ?? { debit: 0, credit: 0 };
      return {
        ledgerId: ledger.id,
        ledgerName: ledger.name,
        groupName: ledger.groupName,
        nature: ledger.nature,
        openingPaise,
        debitPaise: debit,
        creditPaise: credit,
        closingPaise: openingPaise + debit - credit,
      };
    })
    .filter((row) => row.openingPaise !== 0 || row.debitPaise !== 0 || row.creditPaise !== 0)
    .sort(
      (a, b) =>
        NATURE_ORDER.indexOf(a.nature) - NATURE_ORDER.indexOf(b.nature) ||
        a.groupName.localeCompare(b.groupName) ||
        a.ledgerName.localeCompare(b.ledgerName),
    );
  return { year, period, from, to, rows };
}

export function registerReportRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /**
   * Per ledger: balance brought forward, debits and credits in the year or one of its months, and
   * closing balance.
   */
  app.get(
    '/c/:companyId/trial-balance',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const params = query.safeParse(request.query);
      const result = await withCompany(db, request.company!.id, (tx) =>
        loadTrialBalanceInTx(tx, {
          yearId: params.success ? params.data.year : undefined,
          periodId: params.success ? params.data.period : undefined,
        }),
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
