import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray, lte, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  bankAccounts,
  companies,
  financialYears,
  groupLedgerMappings,
  groupReportLines,
  ledgerGroups,
  ledgers,
  openingBalances,
  pettyCashFunds,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildCompanyCashFlow,
  buildConsolidatedCashFlow,
  computeGroupPathNames,
  resolveCashFlowDateRange,
  todayInIndia,
  type CashFlowCompanyInfo,
  type CompanyCashFlowReport,
  type ConsolidatedCashFlowReport,
  type IsoDate,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { mapWithConcurrency, requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import { parseCompanyIdsFilter } from '../group/account-mapping';

export interface CashFlowRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
  companyAccess: preHandlerHookHandler[];
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });

const companyQuerySchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

const consolidatedQuerySchema = z.object({
  companyIds: z.union([z.string(), z.array(z.string())]).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});

/** Loads indirect-method cash flow statement for a single company inside an RLS-scoped transaction. */
export async function loadCompanyCashFlowInTx(
  tx: Transaction,
  company: CashFlowCompanyInfo,
  options: {
    fromDate: IsoDate;
    toDate: IsoDate;
    groupLineCodeByLedgerId?: ReadonlyMap<string, string>;
  },
): Promise<CompanyCashFlowReport> {
  const { fromDate, toDate } = options;

  const [groupRows, ledgerRows, bankRows, pettyRows, fyRows] = await Promise.all([
    tx
      .select({
        id: ledgerGroups.id,
        name: ledgerGroups.name,
        parentId: ledgerGroups.parentId,
      })
      .from(ledgerGroups),
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        groupId: ledgers.groupId,
      })
      .from(ledgers)
      .orderBy(asc(ledgers.name)),
    tx
      .select({ ledgerId: bankAccounts.ledgerId, active: bankAccounts.active })
      .from(bankAccounts),
    tx
      .select({ ledgerId: pettyCashFunds.ledgerId, active: pettyCashFunds.active })
      .from(pettyCashFunds),
    tx
      .select({
        id: financialYears.id,
        startDate: financialYears.startDate,
        closingVoucherId: financialYears.closingVoucherId,
      })
      .from(financialYears),
  ]);

  let groupLineCodeByLedgerId = options.groupLineCodeByLedgerId;
  if (!groupLineCodeByLedgerId) {
    const mappedRows = await tx
      .select({
        ledgerId: groupLedgerMappings.ledgerId,
        code: groupReportLines.code,
      })
      .from(groupLedgerMappings)
      .innerJoin(groupReportLines, eq(groupReportLines.id, groupLedgerMappings.groupLineId))
      .where(eq(groupLedgerMappings.companyId, company.id));
    groupLineCodeByLedgerId = new Map(mappedRows.map((row) => [row.ledgerId, row.code]));
  }

  const closingVoucherIds = fyRows
    .map((year) => year.closingVoucherId)
    .filter((id): id is string => Boolean(id));

  const notClosingCond =
    closingVoucherIds.length > 0 ? notInArray(vouchers.id, closingVoucherIds) : sql`true`;

  const [openingRows, voucherAggRows] = await Promise.all([
    tx
      .select({
        ledgerId: openingBalances.ledgerId,
        startDate: financialYears.startDate,
        amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
      })
      .from(openingBalances)
      .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
      .where(lte(financialYears.startDate, toDate))
      .groupBy(openingBalances.ledgerId, financialYears.startDate),
    tx
      .select({
        ledgerId: voucherLines.ledgerId,
        beforeFrom: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} < ${fromDate}), 0)`,
        upToTo: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
        periodDebit: sql<string>`coalesce(sum(${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} >= ${fromDate} and ${notClosingCond}), 0)`,
        periodCredit: sql<string>`coalesce(sum(${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} >= ${fromDate} and ${notClosingCond}), 0)`,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .where(and(eq(vouchers.status, 'posted'), lte(vouchers.voucherDate, toDate)))
      .groupBy(voucherLines.ledgerId),
  ]);

  const openingMap = new Map<string, number>();
  const closingMap = new Map<string, number>();
  const midPeriodOpeningDates = new Set<string>();

  for (const row of openingRows) {
    const amount = Number(row.amount);
    if (row.startDate <= fromDate) {
      openingMap.set(row.ledgerId, (openingMap.get(row.ledgerId) ?? 0) + amount);
    }
    if (row.startDate <= toDate) {
      closingMap.set(row.ledgerId, (closingMap.get(row.ledgerId) ?? 0) + amount);
    }
    if (row.startDate > fromDate && row.startDate <= toDate && amount !== 0) {
      midPeriodOpeningDates.add(row.startDate);
    }
  }

  const periodMovementMap = new Map<string, { debitPaise: number; creditPaise: number }>();
  for (const row of voucherAggRows) {
    const bf = Number(row.beforeFrom);
    if (bf !== 0) {
      openingMap.set(row.ledgerId, (openingMap.get(row.ledgerId) ?? 0) + bf);
    }
    const ut = Number(row.upToTo);
    if (ut !== 0) {
      closingMap.set(row.ledgerId, (closingMap.get(row.ledgerId) ?? 0) + ut);
    }
    const debitPaise = Number(row.periodDebit);
    const creditPaise = Number(row.periodCredit);
    if (debitPaise !== 0 || creditPaise !== 0) {
      periodMovementMap.set(row.ledgerId, { debitPaise, creditPaise });
    }
  }

  const groupById = new Map(groupRows.map((group) => [group.id, group]));
  const groupPaths = computeGroupPathNames(groupRows);
  const bankByLedger = new Map(bankRows.map((row) => [row.ledgerId, row.active]));
  const pettyByLedger = new Map(pettyRows.map((row) => [row.ledgerId, row.active]));

  const warnings = [...midPeriodOpeningDates].sort().map(
    (date) =>
      `Opening balances dated ${date} fall inside the selected range; start the report on or after ${date} for an exact movement match.`,
  );

  return buildCompanyCashFlow({
    company,
    fromDate,
    toDate,
    warnings,
    ledgers: ledgerRows.map((ledger) => {
      const movement = periodMovementMap.get(ledger.id);
      const isBankAccount = bankByLedger.has(ledger.id);
      const isPettyCashFund = pettyByLedger.has(ledger.id);
      const isActiveCashAccount = isBankAccount
        ? bankByLedger.get(ledger.id)!
        : isPettyCashFund
          ? pettyByLedger.get(ledger.id)!
          : true;

      return {
        id: ledger.id,
        name: ledger.name,
        nature: ledger.nature,
        groupId: ledger.groupId,
        groupName: groupById.get(ledger.groupId)?.name ?? '',
        groupPathNames: groupPaths.get(ledger.groupId),
        groupLineCode: groupLineCodeByLedgerId.get(ledger.id) ?? null,
        isBankAccount,
        isPettyCashFund,
        isActiveCashAccount,
        openingPaise: openingMap.get(ledger.id) ?? 0,
        closingPaise: closingMap.get(ledger.id) ?? 0,
        periodDebitPaise: movement?.debitPaise ?? 0,
        periodCreditPaise: movement?.creditPaise ?? 0,
      };
    }),
  });
}

export function registerCashFlowRoutes(app: FastifyInstance, options: CashFlowRouteOptions) {
  const { db, requireSession, companyAccess } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the group owner can view consolidated cash flow.',
      } satisfies ApiErrorBody);
    }
  }

  /** Per-company indirect-method cash flow statement. */
  app.get(
    '/c/:companyId/cash-flow',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = companyQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter dates as YYYY-MM-DD.',
        } satisfies ApiErrorBody);
      }

      const { from, to } = parsed.data;
      if (from && to && from > to) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'From date must be on or before To date.',
        } satisfies ApiErrorBody);
      }

      const company = request.company!;
      const outcome = await withCompany(db, company.id, async (tx) => {
        const years = await listFinancialYears(tx);
        const range = resolveCashFlowDateRange(years, { from, to }, todayInIndia());
        if (range.kind === 'invalid-range') {
          return range;
        }
        const report = await loadCompanyCashFlowInTx(
          tx,
          {
            id: company.id,
            code: company.code,
            legalName: company.legalName,
            status: company.status,
          },
          { fromDate: range.fromDate, toDate: range.toDate },
        );
        return { kind: 'ok' as const, report };
      });

      if (outcome.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: outcome.message,
        } satisfies ApiErrorBody);
      }
      return outcome.report satisfies CompanyCashFlowReport;
    },
  );

  /** Owner-only consolidated cash flow across selected active companies. */
  app.get(
    '/group/cash-flow',
    { preHandler: [requireSession, requireOwner] },
    async (request, reply) => {
      const parsed = consolidatedQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the company and date filter parameters (use YYYY-MM-DD).',
        } satisfies ApiErrorBody);
      }

      const idFilter = parseCompanyIdsFilter(parsed.data.companyIds);
      if (!idFilter) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose valid companies.',
        } satisfies ApiErrorBody);
      }

      const { from, to } = parsed.data;
      if (from && to && from > to) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'From date must be on or before To date.',
        } satisfies ApiErrorBody);
      }

      const includeInactive = parsed.data.includeInactive === 'true';
      const allCompanies: CashFlowCompanyInfo[] = await db
        .select({
          id: companies.id,
          code: companies.code,
          legalName: companies.legalName,
          status: companies.status,
        })
        .from(companies)
        .orderBy(asc(companies.legalName));

      const availableCompanies = allCompanies.filter(
        (company) => includeInactive || company.status === 'active',
      );
      const availableById = new Map(availableCompanies.map((company) => [company.id, company]));

      if (idFilter.kind === 'selected') {
        for (const id of idFilter.ids) {
          if (!availableById.has(id)) {
            return reply.code(400).send({
              code: 'VALIDATION_FAILED',
              message: 'Choose valid active companies.',
            } satisfies ApiErrorBody);
          }
        }
      }

      const selectedSet = idFilter.kind === 'selected' ? new Set(idFilter.ids) : null;
      const targetCompanies = selectedSet
        ? availableCompanies.filter((company) => selectedSet.has(company.id))
        : availableCompanies;

      const fySampleCompany = targetCompanies[0] ?? availableCompanies[0];
      const sampleYears = fySampleCompany
        ? await withCompany(db, fySampleCompany.id, (tx) => listFinancialYears(tx))
        : [];
      const range = resolveCashFlowDateRange(sampleYears, { from, to }, todayInIndia());
      if (range.kind === 'invalid-range') {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: range.message,
        } satisfies ApiErrorBody);
      }

      const targetIds = targetCompanies.map((company) => company.id);
      const mappingRows =
        targetIds.length > 0
          ? await db
              .select({
                companyId: groupLedgerMappings.companyId,
                ledgerId: groupLedgerMappings.ledgerId,
                code: groupReportLines.code,
              })
              .from(groupLedgerMappings)
              .innerJoin(groupReportLines, eq(groupReportLines.id, groupLedgerMappings.groupLineId))
              .where(inArray(groupLedgerMappings.companyId, targetIds))
          : [];

      const mappingsByCompany = new Map<string, Map<string, string>>();
      for (const row of mappingRows) {
        let map = mappingsByCompany.get(row.companyId);
        if (!map) {
          map = new Map();
          mappingsByCompany.set(row.companyId, map);
        }
        map.set(row.ledgerId, row.code);
      }

      // Query up to 4 companies concurrently, each in its own RLS-isolated withCompany transaction.
      const companyCashFlows = await mapWithConcurrency(
        targetCompanies,
        8,
        (company) =>
          withCompany(db, company.id, (tx) =>
            loadCompanyCashFlowInTx(tx, company, {
              fromDate: range.fromDate,
              toDate: range.toDate,
              groupLineCodeByLedgerId: mappingsByCompany.get(company.id) ?? new Map(),
            }),
          ),
      );

      return buildConsolidatedCashFlow({
        companies: availableCompanies,
        selectedCompanyIds: targetIds,
        companyCashFlows,
        fromDate: range.fromDate,
        toDate: range.toDate,
      }) satisfies ConsolidatedCashFlowReport;
    },
  );
}
