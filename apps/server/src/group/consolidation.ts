import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  financialYears,
  groupLedgerMappings,
  intercompanyTransactions,
  openingBalances,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildConsolidatedReport,
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  todayInIndia,
  type ConsolidatedCompanyLedgerInput,
  type ConsolidatedIntercompanyPairInput,
  type ConsolidatedReportResponse,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { mapCompaniesWithConcurrency, withCompany } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import {
  GroupMappingError,
  loadGroupMappingState,
  parseCompanyIdsFilter,
} from './account-mapping';

export interface ConsolidationRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });

const consolidationQuerySchema = z.object({
  companyIds: z.union([z.string(), z.array(z.string())]).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  asAt: isoDateSchema.optional(),
});

interface SideVoucherSummary {
  voucherNumber: string | null;
  voucherStatus: string | null;
  reversed: boolean;
  postedAmountPaise: number;
}

export function registerConsolidationRoutes(
  app: FastifyInstance,
  options: ConsolidationRouteOptions,
) {
  const { db, requireSession } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the group owner can view consolidated reports.',
      } satisfies ApiErrorBody);
    }
  }

  app.get(
    '/group/consolidation',
    { preHandler: [requireSession, requireOwner] },
    async (request, reply) => {
      const parsed = consolidationQuerySchema.safeParse(request.query);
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

      if (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'From date must be on or before To date.',
        } satisfies ApiErrorBody);
      }

      const includeInactive = parsed.data.includeInactive === 'true';

      try {
        const state = await loadGroupMappingState({
          db,
          idFilter,
          includeInactive,
          includeBalances: false,
        });
        if (state.selectedCompanyIds.length === 0) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'Select at least one company before running consolidated reports.',
          } satisfies ApiErrorBody);
        }

        if (!state.readiness.ready) {
          return reply.code(409).send({
            code: 'UNMAPPED_LEDGERS',
            message: 'Map every company ledger before running consolidated reports.',
            unmappedLedgers: state.readiness.unmappedLedgers,
          });
        }

        const selectedSet = new Set(state.selectedCompanyIds);
        const selectedCompanies = state.companies.filter((company) => selectedSet.has(company.id));

        let fromDate = parsed.data.from;
        let toDate = parsed.data.to;
        if (!fromDate || !toDate) {
          const today = todayInIndia();
          const firstYears = await withCompany(db, selectedCompanies[0]!.id, (tx) =>
            listFinancialYears(tx),
          );
          const activeFy = currentPeriod(firstYears, today)?.year ?? firstYears[0] ?? null;
          const fallbackFy = financialYearDates(financialYearStartFor(today, 4), 4);
          fromDate = fromDate ?? activeFy?.startDate ?? fallbackFy.startDate;
          toDate = toDate ?? activeFy?.endDate ?? today;
        }

        if (fromDate > toDate) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'From date must be on or before To date.',
          } satisfies ApiErrorBody);
        }

        const asAtDate = parsed.data.asAt ?? toDate;

        const [mappingRows, icRows] = await Promise.all([
          db
            .select({
              companyId: groupLedgerMappings.companyId,
              ledgerId: groupLedgerMappings.ledgerId,
              groupLineId: groupLedgerMappings.groupLineId,
            })
            .from(groupLedgerMappings)
            .where(inArray(groupLedgerMappings.companyId, state.selectedCompanyIds)),
          db
            .select({
              id: intercompanyTransactions.id,
              documentNumber: intercompanyTransactions.documentNumber,
              txnDate: intercompanyTransactions.txnDate,
              txnType: intercompanyTransactions.txnType,
              sourceCompanyId: intercompanyTransactions.sourceCompanyId,
              targetCompanyId: intercompanyTransactions.targetCompanyId,
              allocatedAmountPaise: intercompanyTransactions.allocatedAmountPaise,
              sourceIntercompanyLedgerId: intercompanyTransactions.sourceIntercompanyLedgerId,
              targetIntercompanyLedgerId: intercompanyTransactions.targetIntercompanyLedgerId,
              sourceVoucherId: intercompanyTransactions.sourceVoucherId,
              targetVoucherId: intercompanyTransactions.targetVoucherId,
            })
            .from(intercompanyTransactions)
            .where(
              and(
                eq(intercompanyTransactions.status, 'posted'),
                inArray(intercompanyTransactions.sourceCompanyId, state.selectedCompanyIds),
                inArray(intercompanyTransactions.targetCompanyId, state.selectedCompanyIds),
                lte(intercompanyTransactions.txnDate, asAtDate),
              ),
            ),
        ]);

        const companyLedgers: ConsolidatedCompanyLedgerInput[] = [];
        const currentYearNetProfitByCompany: Record<string, number> = {};
        const sourceSides = new Map<string, SideVoucherSummary>();
        const targetSides = new Map<string, SideVoucherSummary>();

        const ledgersByCompanyId = new Map<string, typeof state.companyLedgers>();
        for (const row of state.companyLedgers) {
          const list = ledgersByCompanyId.get(row.companyId) ?? [];
          list.push(row);
          ledgersByCompanyId.set(row.companyId, list);
        }

        const maxVoucherDate = toDate > asAtDate ? toDate : asAtDate;
        const companyOutputs = await mapCompaniesWithConcurrency(
          db,
          selectedCompanies,
          4,
          async (tx, company) => {
            const sourceIcForCompany = icRows.filter((row) => row.sourceCompanyId === company.id);
            const targetIcForCompany = icRows.filter((row) => row.targetCompanyId === company.id);
            const ledgerRows = ledgersByCompanyId.get(company.id) ?? [];
            const natureByLedgerId = new Map(ledgerRows.map((row) => [row.ledgerId, row.nature]));

            const years = await listFinancialYears(tx);
            const asAtYear =
              years.find((year) => year.startDate <= asAtDate && asAtDate <= year.endDate) ?? null;

            const [voucherAgg, openingBs] = await Promise.all([
              tx
                .select({
                  ledgerId: voucherLines.ledgerId,
                  pnlDebit: sql<string>`coalesce(sum(${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} between ${fromDate} and ${toDate}), 0)`,
                  pnlCredit: sql<string>`coalesce(sum(${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} between ${fromDate} and ${toDate}), 0)`,
                  bsAmount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}) filter (where ${vouchers.voucherDate} <= ${asAtDate}), 0)`,
                  yearNet: asAtYear
                    ? sql<string>`coalesce(sum(${voucherLines.creditPaise} - ${voucherLines.debitPaise}) filter (where ${vouchers.voucherDate} between ${asAtYear.startDate} and ${asAtDate}), 0)`
                    : sql<string>`'0'`,
                })
                .from(voucherLines)
                .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
                .where(
                  and(eq(vouchers.status, 'posted'), lte(vouchers.voucherDate, maxVoucherDate)),
                )
                .groupBy(voucherLines.ledgerId),
              tx
                .select({
                  ledgerId: openingBalances.ledgerId,
                  amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
                })
                .from(openingBalances)
                .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
                .where(lte(financialYears.startDate, asAtDate))
                .groupBy(openingBalances.ledgerId),
            ]);

            const pnlByLedger = new Map<string, { debitPaise: number; creditPaise: number }>();
            const bsBalanceByLedger = new Map<string, number>();
            let currentYearNet = 0;

            for (const row of openingBs) {
              bsBalanceByLedger.set(
                row.ledgerId,
                (bsBalanceByLedger.get(row.ledgerId) ?? 0) + Number(row.amount),
              );
            }
            for (const row of voucherAgg) {
              const pnlDebit = Number(row.pnlDebit);
              const pnlCredit = Number(row.pnlCredit);
              if (pnlDebit !== 0 || pnlCredit !== 0) {
                pnlByLedger.set(row.ledgerId, { debitPaise: pnlDebit, creditPaise: pnlCredit });
              }
              const bsDelta = Number(row.bsAmount);
              if (bsDelta !== 0) {
                bsBalanceByLedger.set(
                  row.ledgerId,
                  (bsBalanceByLedger.get(row.ledgerId) ?? 0) + bsDelta,
                );
              }
              const nature = natureByLedgerId.get(row.ledgerId);
              if (nature === 'income' || nature === 'expense') {
                currentYearNet += Number(row.yearNet);
              }
            }

            const ledgersOut: ConsolidatedCompanyLedgerInput[] = ledgerRows.map((ledger) => {
              const pnl = pnlByLedger.get(ledger.ledgerId);
              return {
                companyId: company.id,
                ledgerId: ledger.ledgerId,
                ledgerName: ledger.ledgerName,
                groupName: ledger.groupName,
                nature: ledger.nature,
                pnlDebitPaise: pnl?.debitPaise ?? 0,
                pnlCreditPaise: pnl?.creditPaise ?? 0,
                bsBalancePaise: bsBalanceByLedger.get(ledger.ledgerId) ?? 0,
              };
            });

            const localSourceSides: Array<readonly [string, SideVoucherSummary]> = [];
            const localTargetSides: Array<readonly [string, SideVoucherSummary]> = [];

            const referencedVoucherIds = [
              ...new Set([
                ...sourceIcForCompany
                  .map((item) => item.sourceVoucherId)
                  .filter((id): id is string => Boolean(id)),
                ...targetIcForCompany
                  .map((item) => item.targetVoucherId)
                  .filter((id): id is string => Boolean(id)),
              ]),
            ];

            if (referencedVoucherIds.length > 0) {
              const [baseVoucherRows, reversalVoucherRows] = await Promise.all([
                tx
                  .select({
                    id: vouchers.id,
                    number: vouchers.number,
                    status: vouchers.status,
                  })
                  .from(vouchers)
                  .where(inArray(vouchers.id, referencedVoucherIds)),
                tx
                  .select({
                    id: vouchers.id,
                    reversalOfId: vouchers.reversalOfId,
                  })
                  .from(vouchers)
                  .where(
                    and(
                      inArray(vouchers.reversalOfId, referencedVoucherIds),
                      eq(vouchers.status, 'posted'),
                      lte(vouchers.voucherDate, asAtDate),
                    ),
                  ),
              ]);

              const allVoucherIds = [
                ...new Set([
                  ...referencedVoucherIds,
                  ...reversalVoucherRows.map((row) => row.id),
                ]),
              ];

              const icLineRows = await tx
                .select({
                  voucherId: voucherLines.voucherId,
                  ledgerId: voucherLines.ledgerId,
                  debitPaise: voucherLines.debitPaise,
                  creditPaise: voucherLines.creditPaise,
                })
                .from(voucherLines)
                .where(inArray(voucherLines.voucherId, allVoucherIds));

              const voucherById = new Map(baseVoucherRows.map((row) => [row.id, row]));
              const reversalByOrigId = new Map(
                reversalVoucherRows.map((row) => [row.reversalOfId!, row.id]),
              );
              const linesByVoucher = new Map<string, typeof icLineRows>();
              for (const line of icLineRows) {
                const list = linesByVoucher.get(line.voucherId) ?? [];
                list.push(line);
                linesByVoucher.set(line.voucherId, list);
              }

              const summarizeSide = (
                voucherId: string | null,
                ledgerId: string,
                sign: 'dr' | 'cr',
              ): SideVoucherSummary => {
                if (!voucherId) {
                  return {
                    voucherNumber: null,
                    voucherStatus: null,
                    reversed: false,
                    postedAmountPaise: 0,
                  };
                }
                const base = voucherById.get(voucherId);
                const reversalId = reversalByOrigId.get(voucherId);
                let total = 0;
                if (base?.status === 'posted') {
                  for (const line of linesByVoucher.get(base.id) ?? []) {
                    if (line.ledgerId !== ledgerId) continue;
                    total +=
                      sign === 'dr'
                        ? line.debitPaise - line.creditPaise
                        : line.creditPaise - line.debitPaise;
                  }
                  if (reversalId) {
                    for (const line of linesByVoucher.get(reversalId) ?? []) {
                      if (line.ledgerId !== ledgerId) continue;
                      total +=
                        sign === 'dr'
                          ? line.debitPaise - line.creditPaise
                          : line.creditPaise - line.debitPaise;
                    }
                  }
                }
                return {
                  voucherNumber: base?.number ?? null,
                  voucherStatus: base?.status ?? null,
                  reversed: Boolean(reversalId),
                  postedAmountPaise: total,
                };
              };

              for (const ic of sourceIcForCompany) {
                localSourceSides.push([
                  ic.id,
                  summarizeSide(ic.sourceVoucherId, ic.sourceIntercompanyLedgerId, 'dr'),
                ]);
              }
              for (const ic of targetIcForCompany) {
                localTargetSides.push([
                  ic.id,
                  summarizeSide(ic.targetVoucherId, ic.targetIntercompanyLedgerId, 'cr'),
                ]);
              }
            }

            return {
              companyId: company.id,
              ledgersOut,
              currentYearNet,
              localSourceSides,
              localTargetSides,
            };
          },
        );

        for (const output of companyOutputs) {
          companyLedgers.push(...output.ledgersOut);
          currentYearNetProfitByCompany[output.companyId] = output.currentYearNet;
          for (const [id, summary] of output.localSourceSides) sourceSides.set(id, summary);
          for (const [id, summary] of output.localTargetSides) targetSides.set(id, summary);
        }

        const icPairs: ConsolidatedIntercompanyPairInput[] = icRows.map((row) => {
          const source = sourceSides.get(row.id) ?? {
            voucherNumber: null,
            voucherStatus: null,
            reversed: false,
            postedAmountPaise: 0,
          };
          const target = targetSides.get(row.id) ?? {
            voucherNumber: null,
            voucherStatus: null,
            reversed: false,
            postedAmountPaise: 0,
          };
          return {
            id: row.id,
            documentNumber: row.documentNumber,
            txnDate: row.txnDate,
            txnType: row.txnType,
            sourceCompanyId: row.sourceCompanyId,
            targetCompanyId: row.targetCompanyId,
            allocatedAmountPaise: row.allocatedAmountPaise,
            sourceVoucherId: row.sourceVoucherId,
            sourceVoucherNumber: source.voucherNumber,
            sourceVoucherStatus: source.voucherStatus,
            sourceVoucherReversed: source.reversed,
            sourcePostedAmountPaise: source.postedAmountPaise,
            targetVoucherId: row.targetVoucherId,
            targetVoucherNumber: target.voucherNumber,
            targetVoucherStatus: target.voucherStatus,
            targetVoucherReversed: target.reversed,
            targetPostedAmountPaise: target.postedAmountPaise,
          };
        });

        const report = buildConsolidatedReport({
          companies: selectedCompanies,
          groupLines: state.groupLines,
          companyLedgers,
          mappings: mappingRows,
          intercompanyTransactions: icPairs,
          currentYearNetProfitByCompany,
          fromDate,
          toDate,
          asAtDate,
        });

        return {
          ready: true,
          selectedCompanyIds: state.selectedCompanyIds,
          companies: state.companies,
          readiness: state.readiness,
          groupLines: state.groupLines,
          ...report,
        } satisfies ConsolidatedReportResponse;
      } catch (error) {
        if (error instanceof GroupMappingError) {
          return reply.code(error.status).send(error.body);
        }
        throw error;
      }
    },
  );
}
