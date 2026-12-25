import { sql } from 'drizzle-orm';
import { companies } from '@ledgerworks/db';
import type { Database } from '../services';
import { withCompany } from '../companies/context';

export interface CashPartyLinesBackfillResult {
  companiesProcessed: number;
  expenseLinesUpdated: number;
  claimLinesUpdated: number;
}

/**
 * Idempotently backfills `party_id` onto expense debit `voucher_lines` for historical
 * Cash/Bank-paid posted `office_expenses` and `expense_claims` (those whose voucher has no
 * liability-side `party_id` line), so they appear in the contact's Party Ledger (`side: 'other'`)
 * without changing Receivable or Payable balances.
 */
export async function backfillCashExpenseAndClaimPartyLines(
  db: Database,
  logger?: {
    info: (obj: Record<string, unknown>, msg: string) => void;
    warn: (obj: Record<string, unknown>, msg: string) => void;
  },
): Promise<CashPartyLinesBackfillResult> {
  const result: CashPartyLinesBackfillResult = {
    companiesProcessed: 0,
    expenseLinesUpdated: 0,
    claimLinesUpdated: 0,
  };

  const companyRows = await db.select({ id: companies.id }).from(companies);
  for (const company of companyRows) {
    result.companiesProcessed += 1;
    try {
      const counts = await withCompany(db, company.id, async (tx) => {
        await tx.execute(
          sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
        );

        const expRes = await tx.execute(sql`
          update voucher_lines vl
          set party_id = oe.party_id
          from office_expenses oe, ledgers l
          where oe.voucher_id = vl.voucher_id
            and l.id = vl.ledger_id
            and oe.status = 'posted'
            and oe.party_id is not null
            and oe.voucher_id is not null
            and l.nature = 'expense'
            and vl.party_id is null
            and not exists (
              select 1
              from voucher_lines vl2
              inner join ledgers l2 on l2.id = vl2.ledger_id
              where vl2.voucher_id = vl.voucher_id
                and l2.nature = 'liability'
                and vl2.party_id is not null
            )
          returning vl.id
        `);

        const claimRes = await tx.execute(sql`
          update voucher_lines vl
          set party_id = ec.employee_id
          from expense_claims ec, ledgers l
          where ec.voucher_id = vl.voucher_id
            and l.id = vl.ledger_id
            and ec.status in ('posted', 'settled')
            and ec.voucher_id is not null
            and l.nature = 'expense'
            and vl.party_id is null
            and not exists (
              select 1
              from voucher_lines vl2
              inner join ledgers l2 on l2.id = vl2.ledger_id
              where vl2.voucher_id = vl.voucher_id
                and l2.nature = 'liability'
                and vl2.party_id is not null
            )
          returning vl.id
        `);

        return {
          expenseLinesUpdated: Array.isArray(expRes.rows) ? expRes.rows.length : 0,
          claimLinesUpdated: Array.isArray(claimRes.rows) ? claimRes.rows.length : 0,
        };
      });
      result.expenseLinesUpdated += counts.expenseLinesUpdated;
      result.claimLinesUpdated += counts.claimLinesUpdated;
    } catch (err) {
      logger?.warn(
        { err, companyId: company.id },
        'Failed to backfill party_id on historical cash/bank expense & claim voucher lines',
      );
    }
  }

  if (result.expenseLinesUpdated > 0 || result.claimLinesUpdated > 0) {
    logger?.info(
      { ...result },
      `Historical cash/bank party line backfill complete: ${result.expenseLinesUpdated} expense lines, ${result.claimLinesUpdated} claim lines updated`,
    );
  }
  return result;
}
