import type { FastifyInstance } from 'fastify';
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
import { buildBalanceSheet, todayInIndia, type BalanceSheet } from '@ledgerworks/domain';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import type { ReportRouteOptions } from './trial-balance';

const query = z.object({
  asAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** Loads the Balance Sheet as at a given date inside an RLS-scoped transaction. */
export async function loadBalanceSheetInTx(
  tx: Transaction,
  asAt: string,
): Promise<BalanceSheet> {
  const years = await listFinancialYears(tx);
  const year = years.find((option) => option.startDate <= asAt && asAt <= option.endDate);

  const [posted, opening, all] = await Promise.all([
    tx
      .select({
        ledgerId: voucherLines.ledgerId,
        nature: ledgers.nature,
        amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
        yearNet: year
          ? sql<string>`coalesce(sum(${voucherLines.creditPaise} - ${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} >= ${year.startDate}), 0)`
          : sql<string>`'0'`,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
      .where(and(eq(vouchers.status, 'posted'), lte(vouchers.voucherDate, asAt)))
      .groupBy(voucherLines.ledgerId, ledgers.nature),
    tx
      .select({
        ledgerId: openingBalances.ledgerId,
        amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
      })
      .from(openingBalances)
      .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
      .where(lte(financialYears.startDate, asAt))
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

  const balances = new Map<string, number>();
  for (const row of opening) {
    balances.set(row.ledgerId, (balances.get(row.ledgerId) ?? 0) + Number(row.amount));
  }
  let currentYearNet = 0;
  for (const row of posted) {
    const amount = Number(row.amount);
    if (amount !== 0) {
      balances.set(row.ledgerId, (balances.get(row.ledgerId) ?? 0) + amount);
    }
    if (year && (row.nature === 'income' || row.nature === 'expense')) {
      currentYearNet += Number(row.yearNet);
    }
  }

  return buildBalanceSheet(
    asAt,
    year ?? null,
    all.map((ledger) => ({ ...ledger, balancePaise: balances.get(ledger.id) ?? 0 })),
    currentYearNet,
  );
}

export function registerBalanceSheetRoutes(app: FastifyInstance, options: ReportRouteOptions) {
  const { db, companyAccess } = options;

  /** Assets, liabilities and equity as at a date, with income and expenses as profit. */
  app.get(
    '/c/:companyId/balance-sheet',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const params = query.safeParse(request.query);
      if (!params.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter the date as YYYY-MM-DD.',
        } satisfies ApiErrorBody);
      }
      const asAt = params.data.asAt ?? todayInIndia();
      return withCompany(db, request.company!.id, (tx) => loadBalanceSheetInTx(tx, asAt));
    },
  );
}
