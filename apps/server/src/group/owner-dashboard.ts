import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, between, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  companies,
  creditNotes,
  invoices,
  ledgers,
  projects,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildCompanyCashPosition,
  buildOwnerDashboard,
  buildProjectProfitability,
  computeApprovedVariationsPaise,
  currentPeriod,
  financialYearDates,
  financialYearStartFor,
  todayInIndia,
  type IsoDate,
  type OwnerDashboardCompanyOption,
  type OwnerDashboardCompanySnapshot,
  type OwnerDashboardProjectSummary,
  type OwnerDashboardResponse,
} from '@ledgerworks/domain';
import type { Database } from '../services';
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
  const [payablesRes, receivablesRes, unallocatedRes, openingRes] = await Promise.all([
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
        where b.status = 'posted' and b.invoice_date <= ${asAtDate} and (b.voucher_id is null or not exists (select 1 from vouchers rv where rv.reversal_of_id = b.voucher_id and rv.status = 'posted'))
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
        where i.status = 'posted' and i.invoice_date <= ${asAtDate} and (i.voucher_id is null or not exists (select 1 from vouchers rv where rv.reversal_of_id = i.voucher_id and rv.status = 'posted'))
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
        and not exists (select 1 from vouchers rv where rv.reversal_of_id = cr.voucher_id and rv.status = 'posted')
    `),
    tx.execute(sql`
      with party_openings as (
        select
          p.id as party_id,
          p.type,
          sum(vl.debit_paise - vl.credit_paise)::bigint as net_paise
        from voucher_lines vl
        inner join vouchers v on v.id = vl.voucher_id
        inner join parties p on p.id = vl.party_id
        where vl.party_id is not null
          and v.type = 'journal'
          and v.status = 'posted'
          and (
            v.narration like 'Opening balance%'
            or exists (
              select 1 from vouchers orig
              where orig.id = v.reversal_of_id
                and orig.narration like 'Opening balance%'
            )
          )
          and v.voucher_date <= ${asAtDate}
        group by p.id, p.type
      ),
      rec_alloc as (
        select ra.receipt_id, sum(ra.amount_paise) as allocated
        from receipt_allocations ra
        inner join invoices i on i.id = ra.invoice_id
        where i.invoice_date <= ${asAtDate}
        group by ra.receipt_id
      ),
      unalloc_rec as (
        select
          cr.party_id,
          coalesce(sum(greatest(0, cr.amount_paise - coalesce(a.allocated, 0))), 0)::bigint as amount
        from customer_receipts cr
        left join rec_alloc a on a.receipt_id = cr.id
        where cr.receipt_date <= ${asAtDate}
          and not exists (select 1 from vouchers rv where rv.reversal_of_id = cr.voucher_id and rv.status = 'posted')
        group by cr.party_id
      ),
      pay_alloc as (
        select pa.payment_id, sum(pa.amount_paise) as allocated
        from payment_allocations pa
        inner join bills b on b.id = pa.bill_id
        where b.invoice_date <= ${asAtDate}
        group by pa.payment_id
      ),
      unalloc_pay as (
        select
          sp.party_id,
          coalesce(sum(greatest(0, sp.amount_paise - coalesce(a.allocated, 0))), 0)::bigint as amount
        from supplier_payments sp
        left join pay_alloc a on a.payment_id = sp.id
        where sp.payment_date <= ${asAtDate}
          and not exists (select 1 from vouchers rv where rv.reversal_of_id = sp.voucher_id and rv.status = 'posted')
        group by sp.party_id
      ),
      standalone as (
        select
          vl.party_id,
          coalesce(sum(case when l.nature = 'asset' and lower(l.name) not like '%retention%' then vl.credit_paise - vl.debit_paise else 0 end), 0)::bigint as asset_credit,
          coalesce(sum(case when l.nature = 'liability' and lower(l.name) not like '%retention%' then vl.debit_paise - vl.credit_paise else 0 end), 0)::bigint as liab_debit
        from voucher_lines vl
        inner join vouchers v on v.id = vl.voucher_id
        inner join ledgers l on l.id = vl.ledger_id
        where vl.party_id is not null
          and v.status = 'posted'
          and v.voucher_date <= ${asAtDate}
          and not (
            v.type = 'journal'
            and (
              v.narration like 'Opening balance%'
              or exists (
                select 1 from vouchers orig
                where orig.id = v.reversal_of_id
                  and orig.narration like 'Opening balance%'
              )
            )
          )
          and voucher_linked_table(v.id) is null
        group by vl.party_id
      ),
      settled as (
        select
          po.party_id,
          po.type,
          case
            when po.type = 'customer' and po.net_paise > 0
              then greatest(0, po.net_paise - (coalesce(ur.amount, 0) + greatest(0, coalesce(s.asset_credit, 0))))
            else 0
          end::bigint as rem_rec,
          case
            when po.type = 'customer' and po.net_paise > 0
              then least(coalesce(ur.amount, 0), least(po.net_paise, coalesce(ur.amount, 0) + greatest(0, coalesce(s.asset_credit, 0))))
            else 0
          end::bigint as applied_rec,
          case
            when po.type <> 'customer' and po.net_paise < 0
              then least(-po.net_paise, coalesce(up.amount, 0) + greatest(0, coalesce(s.liab_debit, 0)))
            else 0
          end::bigint as applied_pay,
          case
            when po.type <> 'customer' and po.net_paise < 0
              then greatest(0, (-po.net_paise) - (coalesce(up.amount, 0) + greatest(0, coalesce(s.liab_debit, 0))))
            else 0
          end::bigint as rem_pay
        from party_openings po
        left join unalloc_rec ur on ur.party_id = po.party_id
        left join unalloc_pay up on up.party_id = po.party_id
        left join standalone s on s.party_id = po.party_id
      ),
      rem_pay_pool as (
        select
          ids.party_id,
          greatest(
            0,
            coalesce(up.amount, 0)
              + greatest(0, coalesce(s.liab_debit, 0))
              - coalesce(op.applied_pay, 0)
          )::bigint as pool
        from (
          select party_id from unalloc_pay
          union
          select party_id from standalone
        ) ids
        left join unalloc_pay up on up.party_id = ids.party_id
        left join standalone s on s.party_id = ids.party_id
        left join settled op on op.party_id = ids.party_id
      ),
      linked_exp_raw as (
        select
          oe.party_id,
          oe.expense_date,
          vl.credit_paise::bigint as credit_paise,
          sum(vl.credit_paise::bigint) over (
            partition by oe.party_id
            order by oe.expense_date asc, oe.created_at asc, oe.id asc
            rows between unbounded preceding and current row
          ) as cum_paise
        from office_expenses oe
        inner join voucher_lines vl
          on vl.voucher_id = oe.voucher_id
          and vl.party_id = oe.party_id
          and vl.credit_paise > 0
        inner join ledgers l
          on l.id = vl.ledger_id
          and l.nature = 'liability'
        where oe.status = 'posted'
          and oe.party_id is not null
          and oe.expense_date <= ${asAtDate}
          and not exists (
            select 1 from vouchers rv
            where rv.reversal_of_id = oe.voucher_id
              and rv.status = 'posted'
          )
      ),
      linked_exp_settled as (
        select
          greatest(
            0,
            r.credit_paise - greatest(0, least(r.credit_paise, coalesce(p.pool, 0) - (r.cum_paise - r.credit_paise)))
          )::bigint as rem_paise,
          r.expense_date
        from linked_exp_raw r
        left join rem_pay_pool p on p.party_id = r.party_id
      ),
      linked_claims as (
        select
          vl.credit_paise::bigint as rem_paise,
          ec.to_date as doc_date
        from expense_claims ec
        inner join voucher_lines vl
          on vl.voucher_id = ec.voucher_id
          and vl.party_id = ec.employee_id
          and vl.credit_paise > 0
        inner join ledgers l
          on l.id = vl.ledger_id
          and l.nature = 'liability'
        where ec.status = 'posted'
          and ec.to_date <= ${asAtDate}
          and not exists (
            select 1 from vouchers rv
            where rv.reversal_of_id = ec.voucher_id
              and rv.status = 'posted'
          )
      ),
      linked_all as (
        select rem_paise, expense_date as doc_date from linked_exp_settled where rem_paise > 0
        union all
        select rem_paise, doc_date from linked_claims where rem_paise > 0
      )
      select
        (select coalesce(sum(rem_rec), 0)::bigint from settled) as opening_receivables_paise,
        (select coalesce(sum(rem_pay), 0)::bigint from settled) as opening_payables_paise,
        (select coalesce(sum(applied_rec), 0)::bigint from settled) as applied_from_receipts_paise,
        (select coalesce(sum(rem_paise), 0)::bigint from linked_all) as linked_payables_paise,
        (select coalesce(sum(case when doc_date < ${asAtDate} then rem_paise else 0 end), 0)::bigint from linked_all) as linked_overdue_payables_paise
    `),
  ]);

  const payRow = (payablesRes.rows[0] ?? {}) as { total_paise?: string; overdue_paise?: string };
  const recRow = (receivablesRes.rows[0] ?? {}) as { total_paise?: string; overdue_paise?: string };
  const unallocRow = (unallocatedRes.rows[0] ?? {}) as { unallocated_paise?: string };
  const openRow = (openingRes.rows[0] ?? {}) as {
    opening_receivables_paise?: string;
    opening_payables_paise?: string;
    applied_from_receipts_paise?: string;
    linked_payables_paise?: string;
    linked_overdue_payables_paise?: string;
  };

  return {
    payablesPaise:
      Number(payRow.total_paise ?? 0) +
      Number(openRow.opening_payables_paise ?? 0) +
      Number(openRow.linked_payables_paise ?? 0),
    overduePayablesPaise:
      Number(payRow.overdue_paise ?? 0) + Number(openRow.linked_overdue_payables_paise ?? 0),
    receivablesPaise:
      Number(recRow.total_paise ?? 0) + Number(openRow.opening_receivables_paise ?? 0),
    overdueReceivablesPaise: Number(recRow.overdue_paise ?? 0),
    unallocatedReceiptsPaise: Math.max(
      0,
      Number(unallocRow.unallocated_paise ?? 0) - Number(openRow.applied_from_receipts_paise ?? 0),
    ),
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

      const companySnapshots: OwnerDashboardCompanySnapshot[] = await mapCompaniesWithConcurrency(
        db,
        targetCompanies,
        8,
        async (tx, company) => {
          const [accounts, ageingTotals, pnlRows, projectRows] =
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
                .orderBy(asc(projects.name)),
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

          if (projectRows.length > 0) {
            const projectIds = projectRows.map((p) => p.id);

            const [
              costEntriesByProject,
              overheadsByProject,
              variationsByProject,
              postedInvoiceRows,
              creditNoteRows,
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

            for (const project of projectRows) {
              if (project.status === 'active') activeProjectCount += 1;
              const overheads = overheadsByProject.get(project.id) ?? [];
              const variations = variationsByProject.get(project.id) ?? [];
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
            projects: projectSummaries,
          } satisfies OwnerDashboardCompanySnapshot;
        },
      );

      return buildOwnerDashboard({
        companiesList: activeCompanies,
        selectedCompanyIds: selectedIds,
        companySnapshots,
        asAtDate,
        fromDate,
        toDate,
      }) satisfies OwnerDashboardResponse;
    },
  );
}
