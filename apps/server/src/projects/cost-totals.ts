import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  bills,
  billLines,
  debitNotes,
  dimensionValues,
  ledgers,
  parties,
} from '@ledgerworks/db';
import {
  collectProjectCosts,
  partyLabel,
  resolveProjectCostCategory,
  type PartyType,
  type ProjectCostBillInput,
  type ProjectCostCategory,
  type ProjectCostEntry,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export type ProjectCostTotalEntry = Pick<ProjectCostEntry, 'category' | 'amountPaise'>;

/**
 * Aggregates project direct-cost entries `(category, amountPaise)` in PostgreSQL across all
 * eight cost sources (`bill`, `debit_note`, `office_expense`, `expense_claim`, `petty_cash`,
 * standalone `voucher`, `material_issue`, `equipment_hire`) for `projectIds`, matching
 * `collectProjectCosts` without streaming tens of thousands of ledger rows into Node.js.
 */
export async function loadProjectCategoryEntriesByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectCostTotalEntry[]>> {
  const entriesByProject = new Map<string, ProjectCostTotalEntry[]>();
  if (projectIds.length === 0) return entriesByProject;

  const projectIdListSql = sql.join(
    projectIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const addEntry = (projectId: string | null | undefined, entry: ProjectCostTotalEntry) => {
    if (!projectId || entry.amountPaise === 0) return;
    const list = entriesByProject.get(projectId) ?? [];
    list.push(entry);
    entriesByProject.set(projectId, list);
  };

  const siteRows = await tx
    .select({ id: dimensionValues.id })
    .from(dimensionValues)
    .where(
      and(
        eq(dimensionValues.kind, 'site'),
        inArray(dimensionValues.projectId, [...projectIds]),
      ),
    );
  const siteIdListSql =
    siteRows.length > 0
      ? sql.join(
          siteRows.map((row) => sql`${row.id}::uuid`),
          sql`, `,
        )
      : null;
  const projectOrSiteWhere = (projectCol: SQL, siteCol: SQL) =>
    siteIdListSql
      ? sql`(${projectCol} in (${projectIdListSql}) or (${projectCol} is null and ${siteCol} in (${siteIdListSql})))`
      : sql`${projectCol} in (${projectIdListSql})`;

  const [
    billGroupRes,
    debitNoteBillIdRes,
    officeGroupRes,
    claimGroupRes,
    pettyCashGroupRes,
    voucherGroupRes,
    materialIssueRes,
    equipmentHireRes,
  ] = await Promise.all([
    tx.execute(sql`
      select
        coalesce(bl.project_id, dv.project_id)::text as project_id,
        bl.cost_category::text as explicit_category,
        l.cost_category::text as ledger_cost_category,
        p.type::text as party_type,
        l.name as ledger_name,
        case
          when bl.cost_category is not null
            or l.cost_category is not null
            or p.type in ('labour_contractor', 'subcontractor')
          then ''
          else bl.description
        end as description,
        sum(bl.amount_paise)::bigint as amount_paise
      from bill_lines bl
      inner join bills b on b.id = bl.bill_id
      inner join ledgers l on l.id = bl.ledger_id
      inner join parties p on p.id = b.party_id
      left join dimension_values dv on dv.id = bl.site_id and dv.kind = 'site'
      where b.status = 'posted'
        and bl.amount_paise > 0
        and l.nature = 'expense'
        and ${projectOrSiteWhere(sql`bl.project_id`, sql`bl.site_id`)}
        and coalesce(bl.project_id, dv.project_id) in (${projectIdListSql})
        and not exists (select 1 from debit_notes dn where dn.bill_id = b.id)
        and not exists (
          select 1 from material_movements mm
          where mm.bill_id = b.id and mm.project_id in (${projectIdListSql})
        )
        and not exists (
          select 1 from equipment_hires eh
          where eh.bill_id = b.id and eh.project_id in (${projectIdListSql})
        )
      group by 1, 2, 3, 4, 5, 6
    `),
    tx.execute(sql`
      select distinct b.id::text as id
      from bills b
      inner join debit_notes dn on dn.bill_id = b.id
      inner join bill_lines bl on bl.bill_id = b.id
      left join dimension_values dv on dv.id = bl.site_id and dv.kind = 'site'
      where b.status = 'posted'
        and ${projectOrSiteWhere(sql`bl.project_id`, sql`bl.site_id`)}
        and coalesce(bl.project_id, dv.project_id) in (${projectIdListSql})
        and not exists (
          select 1 from material_movements mm
          where mm.bill_id = b.id and mm.project_id in (${projectIdListSql})
        )
        and not exists (
          select 1 from equipment_hires eh
          where eh.bill_id = b.id and eh.project_id in (${projectIdListSql})
        )
    `),
    tx.execute(sql`
      select
        coalesce(oe.project_id, dv.project_id)::text as project_id,
        oe.cost_category::text as explicit_category,
        l.cost_category::text as ledger_cost_category,
        p.type::text as party_type,
        ec.name as expense_category_name,
        l.name as ledger_name,
        case
          when oe.cost_category is not null or l.cost_category is not null then ''
          else oe.description
        end as description,
        sum(oe.amount_paise)::bigint as amount_paise
      from office_expenses oe
      inner join ledgers l on l.id = oe.expense_ledger_id
      inner join expense_categories ec on ec.id = oe.category_id
      left join parties p on p.id = oe.party_id
      left join dimension_values dv on dv.id = oe.site_id and dv.kind = 'site'
      where oe.status = 'posted'
        and oe.amount_paise > 0
        and ${projectOrSiteWhere(sql`oe.project_id`, sql`oe.site_id`)}
        and coalesce(oe.project_id, dv.project_id) in (${projectIdListSql})
      group by 1, 2, 3, 4, 5, 6, 7
    `),
    tx.execute(sql`
      select
        coalesce(ec.project_id, dv.project_id)::text as project_id,
        sum(ec.total_paise)::bigint as amount_paise
      from expense_claims ec
      left join dimension_values dv on dv.id = ec.site_id and dv.kind = 'site'
      where ec.status in ('posted', 'settled')
        and ec.total_paise > 0
        and ${projectOrSiteWhere(sql`ec.project_id`, sql`ec.site_id`)}
        and coalesce(ec.project_id, dv.project_id) in (${projectIdListSql})
      group by 1
    `),
    tx.execute(sql`
      select
        coalesce(
          pce.project_id,
          pcf.project_id,
          dv.project_id
        )::text as project_id,
        pce.cost_category::text as explicit_category,
        l.cost_category::text as ledger_cost_category,
        p.type::text as party_type,
        ec.name as expense_category_name,
        l.name as ledger_name,
        case
          when pce.cost_category is not null or l.cost_category is not null then ''
          else pce.description
        end as description,
        sum(pce.amount_paise)::bigint as amount_paise
      from petty_cash_entries pce
      inner join petty_cash_funds pcf on pcf.id = pce.fund_id
      left join ledgers l on l.id = pce.expense_ledger_id
      left join expense_categories ec on ec.id = pce.category_id
      left join parties p on p.id = pce.party_id
      left join dimension_values dv
        on dv.id = coalesce(
          pce.site_id,
          case when pce.project_id is null or pcf.project_id = pce.project_id then pcf.site_id else null end
        )
        and dv.kind = 'site'
      where pce.entry_type = 'expense'
        and pce.amount_paise > 0
        and not exists (
          select 1 from material_movements mm where mm.petty_cash_entry_id = pce.id
        )
        and ${
          siteIdListSql
            ? sql`(pce.project_id in (${projectIdListSql}) or pcf.project_id in (${projectIdListSql}) or pce.site_id in (${siteIdListSql}) or pcf.site_id in (${siteIdListSql}))`
            : sql`(pce.project_id in (${projectIdListSql}) or pcf.project_id in (${projectIdListSql}))`
        }
        and coalesce(pce.project_id, pcf.project_id, dv.project_id) in (${projectIdListSql})
      group by 1, 2, 3, 4, 5, 6, 7
    `),
    tx.execute(sql`
      with linked_vouchers as (
        select voucher_id from bills where voucher_id is not null
        union all select voucher_id from debit_notes where voucher_id is not null
        union all select voucher_id from office_expenses where voucher_id is not null
        union all select voucher_id from expense_claims where voucher_id is not null
        union all select settlement_voucher_id from expense_claims where settlement_voucher_id is not null
        union all select voucher_id from petty_cash_entries where voucher_id is not null
        union all select voucher_id from invoices where voucher_id is not null
        union all select voucher_id from credit_notes where voucher_id is not null
        union all select voucher_id from supplier_payments where voucher_id is not null
        union all select voucher_id from customer_receipts where voucher_id is not null
        union all select voucher_id from retention_releases where voucher_id is not null
        union all select voucher_id from party_nettings where voucher_id is not null
        union all select voucher_id from employee_advances where voucher_id is not null
        union all select voucher_id from advance_settlements where voucher_id is not null
        union all select voucher_id from advance_returns where voucher_id is not null
        union all select voucher_id from reimbursement_payments where voucher_id is not null
        union all select voucher_id from material_movements where voucher_id is not null
      )
      select
        coalesce(vl.project_id, dv.project_id)::text as project_id,
        l.cost_category::text as ledger_cost_category,
        p.type::text as party_type,
        l.name as ledger_name,
        case when l.cost_category is not null then '' else v.narration end as description,
        sum(vl.debit_paise - vl.credit_paise)::bigint as amount_paise
      from voucher_lines vl
      inner join vouchers v on v.id = vl.voucher_id
      inner join ledgers l on l.id = vl.ledger_id
      left join parties p on p.id = vl.party_id
      left join dimension_values dv on dv.id = vl.site_id and dv.kind = 'site'
      where v.status = 'posted'
        and v.reversal_of_id is null
        and l.nature = 'expense'
        and vl.debit_paise <> vl.credit_paise
        and ${projectOrSiteWhere(sql`vl.project_id`, sql`vl.site_id`)}
        and coalesce(vl.project_id, dv.project_id) in (${projectIdListSql})
        and not exists (
          select 1 from vouchers rv where rv.reversal_of_id = v.id and rv.status = 'posted'
        )
        and not exists (
          select 1 from linked_vouchers lv where lv.voucher_id = v.id
        )
      group by 1, 2, 3, 4, 5
    `),
    tx.execute(sql`
      select mm.project_id::text as project_id, sum(mm.value_paise)::bigint as amount_paise
      from material_movements mm
      where (
          mm.kind = 'issue'
          or (
            mm.kind = 'receipt'
            and (
              mm.quantity_milli <= 0
              or mm.is_billable = true
              or not exists (
                select 1 from material_movements mi
                where mi.project_id = mm.project_id
                  and mi.site_id = mm.site_id
                  and mi.material_id = mm.material_id
                  and mi.kind = 'issue'
              )
            )
          )
        )
        and mm.value_paise <> 0
        and mm.project_id in (${projectIdListSql})
      group by 1
    `),
    tx.execute(sql`
      select project_id::text as project_id, sum(amount_paise)::bigint as amount_paise
      from equipment_hires
      where amount_paise <> 0
        and project_id in (${projectIdListSql})
      group by 1
    `),
  ]);

  interface BillGroupRow {
    project_id: string;
    explicit_category: string | null;
    ledger_cost_category: string | null;
    party_type: string | null;
    ledger_name: string | null;
    description: string | null;
    amount_paise: string | number;
  }
  for (const row of (billGroupRes.rows ?? []) as unknown as BillGroupRow[]) {
    const resolved = resolveProjectCostCategory({
      sourceType: 'bill',
      explicitCategory: row.explicit_category as ProjectCostCategory | null,
      ledgerCostCategory: row.ledger_cost_category as ProjectCostCategory | null,
      partyType: row.party_type as PartyType | null,
      ledgerName: row.ledger_name,
      description: row.description,
    });
    addEntry(row.project_id, {
      category: resolved.category,
      amountPaise: Number(row.amount_paise),
    });
  }

  interface GeneralGroupRow {
    project_id: string;
    explicit_category?: string | null;
    ledger_cost_category: string | null;
    party_type: string | null;
    expense_category_name?: string | null;
    ledger_name: string | null;
    description: string | null;
    amount_paise: string | number;
  }
  for (const row of (officeGroupRes.rows ?? []) as unknown as GeneralGroupRow[]) {
    const resolved = resolveProjectCostCategory({
      sourceType: 'office_expense',
      explicitCategory: row.explicit_category as ProjectCostCategory | null,
      ledgerCostCategory: row.ledger_cost_category as ProjectCostCategory | null,
      partyType: row.party_type as PartyType | null,
      expenseCategoryName: row.expense_category_name,
      ledgerName: row.ledger_name,
      description: row.description,
    });
    addEntry(row.project_id, {
      category: resolved.category,
      amountPaise: Number(row.amount_paise),
    });
  }

  for (const row of (claimGroupRes.rows ?? []) as unknown as {
    project_id: string;
    amount_paise: string | number;
  }[]) {
    addEntry(row.project_id, {
      category: 'travel',
      amountPaise: Number(row.amount_paise),
    });
  }

  for (const row of (pettyCashGroupRes.rows ?? []) as unknown as GeneralGroupRow[]) {
    const resolved = resolveProjectCostCategory({
      sourceType: 'petty_cash',
      explicitCategory: row.explicit_category as ProjectCostCategory | null,
      ledgerCostCategory: row.ledger_cost_category as ProjectCostCategory | null,
      partyType: row.party_type as PartyType | null,
      expenseCategoryName: row.expense_category_name,
      ledgerName: row.ledger_name,
      description: row.description,
    });
    addEntry(row.project_id, {
      category: resolved.category,
      amountPaise: Number(row.amount_paise),
    });
  }

  for (const row of (voucherGroupRes.rows ?? []) as unknown as GeneralGroupRow[]) {
    const resolved = resolveProjectCostCategory({
      sourceType: 'voucher',
      ledgerCostCategory: row.ledger_cost_category as ProjectCostCategory | null,
      partyType: row.party_type as PartyType | null,
      ledgerName: row.ledger_name,
      description: row.description,
    });
    addEntry(row.project_id, {
      category: resolved.category,
      amountPaise: Number(row.amount_paise),
    });
  }

  for (const row of (materialIssueRes.rows ?? []) as unknown as {
    project_id: string;
    amount_paise: string | number;
  }[]) {
    addEntry(row.project_id, {
      category: 'material',
      amountPaise: Number(row.amount_paise),
    });
  }

  for (const row of (equipmentHireRes.rows ?? []) as unknown as {
    project_id: string;
    amount_paise: string | number;
  }[]) {
    addEntry(row.project_id, {
      category: 'equipment',
      amountPaise: Number(row.amount_paise),
    });
  }

  const debitNoteBillIds = ((debitNoteBillIdRes.rows ?? []) as unknown as { id: string }[]).map(
    (r) => r.id,
  );
  if (debitNoteBillIds.length > 0) {
    const [siteRows, ledgerRows, partyRows, dnBills, dnLines, dnNotes] = await Promise.all([
      tx
        .select({
          id: dimensionValues.id,
          code: dimensionValues.code,
          name: dimensionValues.name,
          projectId: dimensionValues.projectId,
          active: dimensionValues.active,
        })
        .from(dimensionValues)
        .where(eq(dimensionValues.kind, 'site')),
      tx
        .select({
          id: ledgers.id,
          name: ledgers.name,
          nature: ledgers.nature,
          costCategory: ledgers.costCategory,
        })
        .from(ledgers),
      tx
        .select({
          id: parties.id,
          code: parties.code,
          name: parties.name,
          type: parties.type,
        })
        .from(parties),
      tx
        .select({
          bill: bills,
          partyCode: parties.code,
          partyName: parties.name,
        })
        .from(bills)
        .innerJoin(parties, eq(parties.id, bills.partyId))
        .where(inArray(bills.id, debitNoteBillIds)),
      tx
        .select({ line: billLines, ledgerName: ledgers.name })
        .from(billLines)
        .innerJoin(ledgers, eq(ledgers.id, billLines.ledgerId))
        .where(inArray(billLines.billId, debitNoteBillIds))
        .orderBy(asc(billLines.lineNo)),
      tx
        .select({ note: debitNotes, returnLedgerName: ledgers.name })
        .from(debitNotes)
        .innerJoin(ledgers, eq(ledgers.id, debitNotes.returnLedgerId))
        .where(inArray(debitNotes.billId, debitNoteBillIds))
        .orderBy(asc(debitNotes.noteDate), asc(debitNotes.createdAt)),
    ]);

    const linesByBill = new Map<string, ProjectCostBillInput['lines'][number][]>();
    for (const { line, ledgerName } of dnLines) {
      const list = linesByBill.get(line.billId) ?? [];
      list.push({
        lineNo: line.lineNo,
        description: line.description,
        ledgerId: line.ledgerId,
        ledgerName,
        amountPaise: line.amountPaise,
        projectId: line.projectId,
        siteId: line.siteId,
        costCategory: line.costCategory ?? null,
      });
      linesByBill.set(line.billId, list);
    }

    const notesByBill = new Map<string, ProjectCostBillInput['debitNotes'][number][]>();
    for (const { note, returnLedgerName } of dnNotes) {
      const list = notesByBill.get(note.billId) ?? [];
      list.push({
        id: note.id,
        noteDate: note.noteDate,
        reason: note.reason,
        returnLedgerId: note.returnLedgerId,
        returnLedgerName,
        amountPaise: note.amountPaise,
        voucher: { id: note.voucherId, number: null },
      });
      notesByBill.set(note.billId, list);
    }

    const billInputs: ProjectCostBillInput[] = dnBills.map(({ bill, partyCode, partyName }) => ({
      id: bill.id,
      partyId: bill.partyId,
      partyName: partyLabel({ code: partyCode, name: partyName }),
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      status: bill.status,
      lines: linesByBill.get(bill.id) ?? [],
      debitNotes: notesByBill.get(bill.id) ?? [],
      voucher: bill.voucherId ? { id: bill.voucherId, number: null } : null,
    }));

    for (const projectId of projectIds) {
      const entries = collectProjectCosts({
        project: { id: projectId, code: '', name: '' },
        sites: siteRows,
        ledgers: ledgerRows,
        parties: partyRows,
        bills: billInputs,
      });
      for (const entry of entries) {
        addEntry(projectId, { category: entry.category, amountPaise: entry.amountPaise });
      }
    }
  }

  return entriesByProject;
}
