import { sql } from 'drizzle-orm';

/** Retention released back to the contractor's payable. */
export const billRetentionReleasedPaise =
  sql<number>`coalesce((select sum(rr.amount_paise) from payable_retention_releases rr where rr.bill_id = "bills"."id"), 0)`.mapWith(
    Number,
  );

/**
 * Everything kept back from the supplier's payable on a bill: TDS plus contractor deductions, less
 * retention since released back to the payable. Outstanding = total - withheld - paid - notes.
 */
export const billWithheldPaise =
  sql<number>`("bills"."tds_paise" + "bills"."deductions_paise" - coalesce((select sum(rr.amount_paise) from payable_retention_releases rr where rr.bill_id = "bills"."id"), 0))`.mapWith(
    Number,
  );
