import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, between, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  companies,
  creditNotes,
  intercompanyTransactions,
  invoices,
  ledgers,
  projectMilestones,
  projects,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildCompanyCashPosition,
  buildOwnerDashboard,
  buildProjectProfitability,
  calculateMilestoneAmountPaise,
  computeApprovedVariationsPaise,
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  todayInIndia,
  type IsoDate,
  type OwnerDashboardCompanyOption,
  type OwnerDashboardCompanySnapshot,
  type OwnerDashboardPendingAction,
  type OwnerDashboardPendingIntercompanyItem,
  type OwnerDashboardProjectSummary,
  type OwnerDashboardResponse,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { listPendingEditRequestsInTx } from '../approvals/edit-request-store';
import { listBankAccountsInTx } from '../banking/accounts';
import { mapCompaniesWithConcurrency, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import { loadProjectCategoryEntriesByProjectInTx } from '../projects/cost-totals';
import { loadOverheadsByProjectInTx } from '../projects/overheads';
import { loadVariationsByProjectInTx } from '../projects/variations';
import { parseCompanyIdsFilter } from './account-mapping';

export interface OwnerDashboardRouteOptions {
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

const dashboardQuerySchema = z.object({
  companyIds: z.union([z.string(), z.array(z.string())]).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  asAt: isoDateSchema.optional(),
});

interface DashboardAgeingTotals {
  receivablesPaise: number;
  overdueReceivablesPaise: number;
  unallocatedReceiptsPaise: number;
  payablesPaise: number;
  overduePayablesPaise: number;
}

/**
 * Computes company-wide AP/AR outstanding, overdue, and unallocated receipt totals directly
 * inside PostgreSQL, matching `loadAgeingReportInTx` without loading line-level rows into JS.
 */
async function loadOwnerDashboardAgeingTotalsInTx(
  tx: Transaction,
  asAtDate: IsoDate,
): Promise<DashboardAgeingTotals> {
  const [payablesRes, receivablesRes, unallocatedRes] = await Promise.all([
    tx.execute(sql`
      with paid as (
        select pa.bill_id, sum(pa.amount_paise) as amount
        from payment_allocations pa
        inner join supplier_payments sp on sp.id = pa.payment_id
        where sp.payment_date <= ${asAtDate}
        group by pa.bill_id
      ),
      debited as (
        select dn.bill_id, sum(dn.total_paise) as amount
        from debit_notes dn
        where dn.note_date <= ${asAtDate}
        group by dn.bill_id
      ),
      netted as (
        select pn.bill_id, sum(pn.amount_paise) as amount
        from party_nettings pn
        where pn.bill_id is not null
          and pn.status = 'posted'
          and pn.netting_date <= ${asAtDate}
        group by pn.bill_id
      ),
      released as (
        select prr.bill_id, sum(prr.amount_paise) as amount
        from payable_retention_releases prr
        group by prr.bill_id
      ),
      open_bills as (
        select
          b.due_date,
          (
            b.total_paise
            - (b.tds_paise + b.deductions_paise - coalesce(r.amount, 0))
            - coalesce(p.amount, 0)
            - coalesce(d.amount, 0)
            - coalesce(n.amount, 0)
          )::bigint as outstanding
        from bills b
        left join paid p on p.bill_id = b.id
        left join debited d on d.bill_id = b.id
        left join netted n on n.bill_id = b.id
        left join released r on r.bill_id = b.id
        where b.status = 'posted' and b.invoice_date <= ${asAtDate}
      )
      select
        coalesce(sum(outstanding), 0)::bigint as total_paise,
        coalesce(sum(case when due_date < ${asAtDate} then outstanding else 0 end), 0)::bigint as overdue_paise
      from open_bills
      where outstanding > 0
    `),
    tx.execute(sql`
      with received as (
        select ra.invoice_id, sum(ra.amount_paise) as amount
        from receipt_allocations ra
        inner join customer_receipts cr on cr.id = ra.receipt_id
        where cr.receipt_date <= ${asAtDate}
        group by ra.invoice_id
      ),
      credited as (
        select cn.invoice_id, sum(cn.total_paise) as amount
        from credit_notes cn
        where cn.note_date <= ${asAtDate}
        group by cn.invoice_id
      ),
      released as (
        select rr.invoice_id, sum(rr.amount_paise) as amount
        from retention_releases rr
        where rr.release_date <= ${asAtDate}
        group by rr.invoice_id
      ),
      netted as (
        select pn.invoice_id, sum(pn.amount_paise) as amount
        from party_nettings pn
        where pn.invoice_id is not null
          and pn.status = 'posted'
          and pn.netting_date <= ${asAtDate}
        group by pn.invoice_id
      ),
      open_invoices as (
        select
          i.due_date,
          (
            i.total_paise
            - greatest(0, i.retention_paise - coalesce(rl.amount, 0))
            - coalesce(cn.amount, 0)
            - coalesce(rc.amount, 0)
            - coalesce(nt.amount, 0)
          )::bigint as outstanding
        from invoices i
        left join received rc on rc.invoice_id = i.id
        left join credited cn on cn.invoice_id = i.id
        left join released rl on rl.invoice_id = i.id
        left join netted nt on nt.invoice_id = i.id
        where i.status = 'posted' and i.invoice_date <= ${asAtDate}
      )
      select
        coalesce(sum(outstanding), 0)::bigint as total_paise,
        coalesce(sum(case when due_date < ${asAtDate} then outstanding else 0 end), 0)::bigint as overdue_paise
      from open_invoices
      where outstanding > 0
    `),
    tx.execute(sql`
      with allocated as (
        select ra.receipt_id, sum(ra.amount_paise) as amount
        from receipt_allocations ra
        inner join invoices i on i.id = ra.invoice_id
        where i.invoice_date <= ${asAtDate}
        group by ra.receipt_id
      )
      select
        coalesce(sum(greatest(0, cr.amount_paise - coalesce(a.amount, 0))), 0)::bigint as unallocated_paise
      from customer_receipts cr
      left join allocated a on a.receipt_id = cr.id
      where cr.receipt_date <= ${asAtDate}
    `),
  ]);

  const payRow = (payablesRes.rows[0] ?? {}) as { total_paise?: string; overdue_paise?: string };
  const recRow = (receivablesRes.rows[0] ?? {}) as { total_paise?: string; overdue_paise?: string };
  const unallocRow = (unallocatedRes.rows[0] ?? {}) as { unallocated_paise?: string };

  return {
    payablesPaise: Number(payRow.total_paise ?? 0),
    overduePayablesPaise: Number(payRow.overdue_paise ?? 0),
    receivablesPaise: Number(recRow.total_paise ?? 0),
    overdueReceivablesPaise: Number(recRow.overdue_paise ?? 0),
    unallocatedReceiptsPaise: Number(unallocRow.unallocated_paise ?? 0),
  };
}

export function registerOwnerDashboardRoutes(
  app: FastifyInstance,
  options: OwnerDashboardRouteOptions,
) {
  const { db, requireSession } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the group owner can view the owner dashboard.',
      } satisfies ApiErrorBody);
    }
  }

  app.get(
    '/owner/dashboard',
    { preHandler: [requireSession, requireOwner] },
    async (request, reply) => {
      const parsed = dashboardQuerySchema.safeParse(request.query);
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

      const allCompanies = await db
        .select({
          id: companies.id,
          code: companies.code,
          legalName: companies.legalName,
          status: companies.status,
        })
        .from(companies)
        .orderBy(asc(companies.legalName));

      const allById = new Map(allCompanies.map((company) => [company.id, company]));
      const activeCompanies: OwnerDashboardCompanyOption[] = allCompanies.filter(
        (company) => company.status === 'active',
      );
      const activeById = new Map(activeCompanies.map((company) => [company.id, company]));

      if (idFilter.kind === 'selected') {
        for (const id of idFilter.ids) {
          if (!activeById.has(id)) {
            return reply.code(400).send({
              code: 'VALIDATION_FAILED',
              message: 'Choose valid active companies.',
            } satisfies ApiErrorBody);
          }
        }
      }

      const targetCompanies =
        idFilter.kind === 'all'
          ? activeCompanies
          : activeCompanies.filter((company) => idFilter.ids.includes(company.id));

      const today = todayInIndia();
      const fallbackFy = financialYearDates(financialYearStartFor(today, 4), 4);
      let fromDate = parsed.data.from ?? null;
      let toDate = parsed.data.to ?? null;
      const asAtDate = parsed.data.asAt ?? today;

      let activeFy = null;
      if (!fromDate) {
        if (targetCompanies.length > 0) {
          const firstYears = await withCompany(db, targetCompanies[0]!.id, (tx) =>
            listFinancialYears(tx),
          );
          activeFy = currentPeriod(firstYears, today)?.year ?? firstYears[0] ?? null;
        }
        fromDate = activeFy?.startDate ?? fallbackFy.startDate;
      }

      if (!toDate) {
        if (parsed.data.from) {
          toDate = today;
        } else {
          toDate = today >= fromDate ? today : (activeFy?.endDate ?? fromDate);
        }
      }

      if (fromDate > toDate) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'From date must be on or before To date.',
        } satisfies ApiErrorBody);
      }

      const selectedIds = targetCompanies.map((company) => company.id);

      const pendingIcRows =
        selectedIds.length > 0
          ? await db
              .select({
                id: intercompanyTransactions.id,
                documentNumber: intercompanyTransactions.documentNumber,
                txnDate: intercompanyTransactions.txnDate,
                txnType: intercompanyTransactions.txnType,
                sourceCompanyId: intercompanyTransactions.sourceCompanyId,
                targetCompanyId: intercompanyTransactions.targetCompanyId,
                totalAmountPaise: intercompanyTransactions.totalAmountPaise,
              })
              .from(intercompanyTransactions)
              .where(
                and(
                  eq(intercompanyTransactions.status, 'submitted'),
                  or(
                    inArray(intercompanyTransactions.sourceCompanyId, selectedIds),
                    inArray(intercompanyTransactions.targetCompanyId, selectedIds),
                  ),
                ),
              )
              .orderBy(desc(intercompanyTransactions.txnDate), desc(intercompanyTransactions.createdAt))
          : [];

      const pendingIntercompany: OwnerDashboardPendingIntercompanyItem[] = pendingIcRows.map(
        (row) => {
          const src = allById.get(row.sourceCompanyId);
          const tgt = allById.get(row.targetCompanyId);
          return {
            id: row.id,
            documentNumber: row.documentNumber,
            txnDate: row.txnDate,
            txnType: row.txnType,
            sourceCompanyId: row.sourceCompanyId,
            sourceCompanyCode: src?.code ?? '',
            sourceCompanyName: src?.legalName ?? 'Unknown company',
            targetCompanyId: row.targetCompanyId,
            targetCompanyCode: tgt?.code ?? '',
            targetCompanyName: tgt?.legalName ?? 'Unknown company',
            totalAmountPaise: row.totalAmountPaise,
          };
        },
      );

      const companySnapshots: OwnerDashboardCompanySnapshot[] = await mapCompaniesWithConcurrency(
        db,
        targetCompanies,
        8,
        async (tx, company) => {
          const [accounts, ageingTotals, pnlRows, projectRows, pendingApprovalItems] =
            await Promise.all([
              listBankAccountsInTx(tx, { asAtDate }),
              loadOwnerDashboardAgeingTotalsInTx(tx, asAtDate),
              tx
                .select({
                  nature: ledgers.nature,
                  debit: sql<string>`coalesce(sum(${voucherLines.debitPaise}), 0)`,
                  credit: sql<string>`coalesce(sum(${voucherLines.creditPaise}), 0)`,
                })
                .from(voucherLines)
                .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
                .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
                .where(
                  and(
                    eq(vouchers.status, 'posted'),
                    between(vouchers.voucherDate, fromDate, toDate),
                    inArray(ledgers.nature, ['income', 'expense']),
                  ),
                )
                .groupBy(ledgers.nature),
              tx
                .select({
                  id: projects.id,
                  code: projects.code,
                  name: projects.name,
                  status: projects.status,
                  contractValuePaise: projects.contractValuePaise,
                })
                .from(projects)
                .orderBy(asc(projects.code)),
              listPendingEditRequestsInTx(tx),
            ]);

          const cashPosition = buildCompanyCashPosition({ company, accounts, asAtDate });

          let revenuePaise = 0;
          let expensesPaise = 0;
          for (const row of pnlRows) {
            const debit = Number(row.debit);
            const credit = Number(row.credit);
            if (row.nature === 'income') {
              revenuePaise += credit - debit;
            } else if (row.nature === 'expense') {
              expensesPaise += debit - credit;
            }
          }

          const projectSummaries: OwnerDashboardProjectSummary[] = [];
          let activeProjectCount = 0;
          let projectContractValuePaise = 0;
          let projectEffectiveContractValuePaise = 0;
          let projectBilledRevenuePaise = 0;
          let projectDirectCostsPaise = 0;
          let projectAllocatedOverheadsPaise = 0;

          const pendingActions: OwnerDashboardPendingAction[] = pendingApprovalItems.map((req) => ({
            id: req.id,
            kind: 'approval' as const,
            title: req.documentTitle,
            subtitle: `Client bill edit · Requested by ${req.requestedByName}`,
            amountPaise: req.originalSnapshot.amountPaise,
            path: `/c/${company.id}/approvals`,
          }));

          let pendingVariationsCount = 0;
          let pendingMilestonesCount = 0;

          if (projectRows.length > 0) {
            const projectIds = projectRows.map((p) => p.id);
            const projectById = new Map(projectRows.map((project) => [project.id, project]));

            const [
              costEntriesByProject,
              overheadsByProject,
              variationsByProject,
              postedInvoiceRows,
              creditNoteRows,
              pendingMilestoneRows,
            ] = await Promise.all([
              loadProjectCategoryEntriesByProjectInTx(tx, projectIds),
              loadOverheadsByProjectInTx(tx, projectIds),
              loadVariationsByProjectInTx(tx, projectIds),
              tx
                .select({
                  id: invoices.id,
                  projectId: invoices.projectId,
                  status: invoices.status,
                  subtotalPaise: invoices.subtotalPaise,
                })
                .from(invoices)
                .where(and(eq(invoices.status, 'posted'), inArray(invoices.projectId, projectIds))),
              tx
                .select({
                  id: creditNotes.id,
                  invoiceId: creditNotes.invoiceId,
                  projectId: invoices.projectId,
                  amountPaise: creditNotes.amountPaise,
                })
                .from(creditNotes)
                .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
                .where(and(eq(invoices.status, 'posted'), inArray(invoices.projectId, projectIds))),
              tx
                .select({
                  id: projectMilestones.id,
                  projectId: projectMilestones.projectId,
                  sequenceNo: projectMilestones.sequenceNo,
                  title: projectMilestones.title,
                  percentageBp: projectMilestones.percentageBp,
                })
                .from(projectMilestones)
                .where(eq(projectMilestones.status, 'claim_submitted'))
                .orderBy(desc(projectMilestones.claimSubmittedAt)),
            ]);

            const invoicesByProject = new Map<
              string,
              { id: string; status: 'posted'; subtotalPaise: number }[]
            >();
            for (const inv of postedInvoiceRows) {
              if (!inv.projectId) continue;
              const list = invoicesByProject.get(inv.projectId) ?? [];
              list.push({ id: inv.id, status: 'posted', subtotalPaise: inv.subtotalPaise });
              invoicesByProject.set(inv.projectId, list);
            }

            const creditNotesByProject = new Map<
              string,
              { id: string; invoiceId: string; amountPaise: number }[]
            >();
            for (const note of creditNoteRows) {
              if (!note.projectId) continue;
              const list = creditNotesByProject.get(note.projectId) ?? [];
              list.push({ id: note.id, invoiceId: note.invoiceId, amountPaise: note.amountPaise });
              creditNotesByProject.set(note.projectId, list);
            }

            const pendingVariations: {
              id: string;
              projectId: string;
              variationNumber: string;
              title: string;
              amountPaise: number;
              createdAt: string;
            }[] = [];

            for (const project of projectRows) {
              if (project.status === 'active') activeProjectCount += 1;
              const overheads = overheadsByProject.get(project.id) ?? [];
              const variations = variationsByProject.get(project.id) ?? [];
              for (const v of variations) {
                if (v.status === 'pending') pendingVariations.push(v);
              }
              const approvedVariationsPaise = computeApprovedVariationsPaise(variations);
              const directCostPaise = (costEntriesByProject.get(project.id) ?? []).reduce(
                (sum, entry) => sum + entry.amountPaise,
                0,
              );
              const profitability = buildProjectProfitability({
                contractValuePaise: project.contractValuePaise,
                approvedVariationsPaise,
                postedInvoices: invoicesByProject.get(project.id) ?? [],
                postedCreditNotes: creditNotesByProject.get(project.id) ?? [],
                directCostPaise,
                overheads,
              });

              projectContractValuePaise += profitability.contractValuePaise;
              projectEffectiveContractValuePaise += profitability.effectiveContractValuePaise;
              projectBilledRevenuePaise += profitability.billedRevenuePaise;
              projectDirectCostsPaise += profitability.directCostsPaise;
              projectAllocatedOverheadsPaise += profitability.allocatedOverheadsPaise;
              projectSummaries.push({
                projectId: project.id,
                projectCode: project.code,
                projectName: project.name,
                status: project.status,
                contractValuePaise: profitability.contractValuePaise,
                effectiveContractValuePaise: profitability.effectiveContractValuePaise,
                billedRevenuePaise: profitability.billedRevenuePaise,
                directCostsPaise: profitability.directCostsPaise,
                allocatedOverheadsPaise: profitability.allocatedOverheadsPaise,
                totalCostsPaise: profitability.totalCostsPaise,
                marginPaise: profitability.marginPaise,
                marginPercent: profitability.marginPercent,
              });
            }

            pendingVariations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            pendingVariationsCount = pendingVariations.length;
            pendingMilestonesCount = pendingMilestoneRows.length;

            for (const row of pendingVariations) {
              const proj = projectById.get(row.projectId);
              pendingActions.push({
                id: row.id,
                kind: 'variation' as const,
                title: `${row.variationNumber} — ${row.title}`,
                subtitle: proj ? `Variation · ${proj.code} — ${proj.name}` : 'Project variation',
                amountPaise: row.amountPaise,
                path: `/c/${company.id}/projects/${row.projectId}`,
              });
            }
            for (const row of pendingMilestoneRows) {
              const proj = projectById.get(row.projectId);
              pendingActions.push({
                id: row.id,
                kind: 'milestone' as const,
                title: `Milestone ${row.sequenceNo} — ${row.title}`,
                subtitle: proj
                  ? `Claim submitted · ${proj.code} — ${proj.name}`
                  : 'Milestone claim submitted',
                amountPaise: proj
                  ? calculateMilestoneAmountPaise(proj.contractValuePaise, row.percentageBp)
                  : null,
                path: `/c/${company.id}/projects/${row.projectId}`,
              });
            }
          }

          return {
            companyId: company.id,
            companyCode: company.code,
            legalName: company.legalName,
            status: company.status,
            cashAndBankPaise: cashPosition.totals.totalPaise,
            cashBreakdown: {
              bankPaise: cashPosition.totals.bankPaise,
              cashPaise: cashPosition.totals.cashPaise,
              pettyCashPaise: cashPosition.totals.pettyCashPaise,
              totalPaise: cashPosition.totals.totalPaise,
              accountCount: cashPosition.totals.accountCount,
            },
            receivablesPaise: ageingTotals.receivablesPaise,
            overdueReceivablesPaise: ageingTotals.overdueReceivablesPaise,
            unallocatedReceiptsPaise: ageingTotals.unallocatedReceiptsPaise,
            payablesPaise: ageingTotals.payablesPaise,
            overduePayablesPaise: ageingTotals.overduePayablesPaise,
            revenuePaise,
            expensesPaise,
            activeProjectCount,
            projectCount: projectRows.length,
            projectContractValuePaise,
            projectEffectiveContractValuePaise,
            projectBilledRevenuePaise,
            projectDirectCostsPaise,
            projectAllocatedOverheadsPaise,
            pendingApprovalsCount: pendingApprovalItems.length,
            pendingVariationsCount,
            pendingMilestonesCount,
            pendingActions,
            projects: projectSummaries,
          } satisfies OwnerDashboardCompanySnapshot;
        },
      );

      return buildOwnerDashboard({
        companiesList: activeCompanies,
        selectedCompanyIds: selectedIds,
        companySnapshots,
        pendingIntercompanyCount: pendingIntercompany.length,
        pendingIntercompany,
        asAtDate,
        fromDate,
        toDate,
      }) satisfies OwnerDashboardResponse;
    },
  );
}
