CREATE TYPE "public"."year_status" AS ENUM('open', 'closed');--> statement-breakpoint
ALTER TABLE "financial_years" ADD COLUMN "status" "year_status" DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "financial_years" ADD COLUMN "closed_by" text;--> statement-breakpoint
ALTER TABLE "financial_years" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "financial_years" ADD COLUMN "closing_voucher_id" uuid;--> statement-breakpoint
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_closing_voucher_id_vouchers_id_fk" FOREIGN KEY ("closing_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "vouchers_period_open"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period record;
BEGIN
  IF NEW."status" = 'posted' AND (TG_OP = 'INSERT' OR OLD."status" <> 'posted') THEN
    SELECT "label", "status" INTO period FROM "accounting_periods"
    WHERE "company_id" = NEW."company_id" AND NEW."voucher_date" BETWEEN "start_date" AND "end_date";
    IF FOUND AND period."status" = 'closed' THEN
      RAISE EXCEPTION '% is locked by the year-end close, so a voucher dated % cannot be posted.', period."label", NEW."voucher_date"
        USING ERRCODE = 'check_violation';
    END IF;
    IF FOUND AND period."status" <> 'open' AND NEW."late_entry_approved_at" IS NULL THEN
      RAISE EXCEPTION '% is closed, so a voucher dated % cannot be posted.', period."label", NEW."voucher_date"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
