import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { and, between, eq, lt, lte, sql } from 'drizzle-orm';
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
import { requirePermission, withCompany } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';

export interface ReportRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const query = z.object({ year: z.uuid().optional(), period: z.uuid().optional() });

const NATURE_ORDER: LedgerNature[] = ['asset', 'liability', 'equity', 'income', 'expense'];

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
      const result = await withCompany(db, request.company!.id, async (tx) => {
        const years = await listFinancialYears(tx);
        const requested = params.success ? params.data.year : undefined;
        const year = requested
          ? years.find((candidate) => candidate.id === requested)
          : (currentPeriod(years, todayInIndia())?.year ?? years[0]);
        if (!year) return null;
        const period =
          (params.success && year.periods.find((option) => option.id === params.data.period)) ||
          null;
        const from = period?.startDate ?? year.startDate;
        const to = period?.endDate ?? year.endDate;

        const signed = sql<string>`sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise})`;
        const broughtForward = await tx
          .select({ ledgerId: voucherLines.ledgerId, amount: signed })
          .from(voucherLines)
          .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
          .where(and(eq(vouchers.status, 'posted'), lt(vouchers.voucherDate, from)))
          .groupBy(voucherLines.ledgerId);
        const opening = await tx
          .select({
            ledgerId: openingBalances.ledgerId,
            amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
          })
          .from(openingBalances)
          .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
          .where(lte(financialYears.startDate, year.startDate))
          .groupBy(openingBalances.ledgerId);
        const movement = await tx
          .select({
            ledgerId: voucherLines.ledgerId,
            debit: sql<string>`sum(${voucherLines.debitPaise})`,
            credit: sql<string>`sum(${voucherLines.creditPaise})`,
          })
          .from(voucherLines)
          .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
          .where(and(eq(vouchers.status, 'posted'), between(vouchers.voucherDate, from, to)))
          .groupBy(voucherLines.ledgerId);

        const openingBy = new Map<string, number>();
        for (const row of [...opening, ...broughtForward]) {
          openingBy.set(row.ledgerId, (openingBy.get(row.ledgerId) ?? 0) + Number(row.amount));
        }
        const movementBy = new Map(
          movement.map((row) => [
            row.ledgerId,
            { debit: Number(row.debit), credit: Number(row.credit) },
          ]),
        );
        const all = await tx
          .select({
            id: ledgers.id,
            name: ledgers.name,
            nature: ledgers.nature,
            groupName: ledgerGroups.name,
          })
          .from(ledgers)
          .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId));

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
        return { year, period, from, to, rows } satisfies TrialBalance;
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
