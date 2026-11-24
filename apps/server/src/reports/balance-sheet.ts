import type { FastifyInstance } from 'fastify';
import { and, between, eq, inArray, lte, sql } from 'drizzle-orm';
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
import { requirePermission, withCompany } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import type { ReportRouteOptions } from './trial-balance';

const query = z.object({
  asAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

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
      return withCompany(db, request.company!.id, async (tx) => {
        const years = await listFinancialYears(tx);
        const year = years.find((option) => option.startDate <= asAt && asAt <= option.endDate);

        const signed = sql<string>`sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise})`;
        const posted = await tx
          .select({ ledgerId: voucherLines.ledgerId, amount: signed })
          .from(voucherLines)
          .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
          .where(and(eq(vouchers.status, 'posted'), lte(vouchers.voucherDate, asAt)))
          .groupBy(voucherLines.ledgerId);
        const opening = await tx
          .select({
            ledgerId: openingBalances.ledgerId,
            amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
          })
          .from(openingBalances)
          .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
          .where(lte(financialYears.startDate, asAt))
          .groupBy(openingBalances.ledgerId);
        const balances = new Map<string, number>();
        for (const row of [...opening, ...posted]) {
          balances.set(row.ledgerId, (balances.get(row.ledgerId) ?? 0) + Number(row.amount));
        }

        const all = await tx
          .select({
            id: ledgers.id,
            name: ledgers.name,
            nature: ledgers.nature,
            groupName: ledgerGroups.name,
          })
          .from(ledgers)
          .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId));

        let currentYearNet = 0;
        if (year) {
          const [row] = await tx
            .select({
              net: sql<string>`coalesce(sum(${voucherLines.creditPaise} - ${voucherLines.debitPaise}), 0)`,
            })
            .from(voucherLines)
            .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
            .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
            .where(
              and(
                eq(vouchers.status, 'posted'),
                between(vouchers.voucherDate, year.startDate, asAt),
                inArray(ledgers.nature, ['income', 'expense']),
              ),
            );
          currentYearNet = Number(row?.net ?? 0);
        }

        return buildBalanceSheet(
          asAt,
          year ?? null,
          all.map((ledger) => ({ ...ledger, balancePaise: balances.get(ledger.id) ?? 0 })),
          currentYearNet,
        ) satisfies BalanceSheet;
      });
    },
  );
}
