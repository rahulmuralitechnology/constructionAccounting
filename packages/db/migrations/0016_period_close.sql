ALTER TYPE "public"."audit_action" ADD VALUE 'close';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'reopen';--> statement-breakpoint
ALTER TABLE "accounting_periods" ADD COLUMN "checklist" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "accounting_periods" ADD COLUMN "closed_by" text;--> statement-breakpoint
ALTER TABLE "accounting_periods" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_reason" text;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_requested_by" text;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_requested_by_id" uuid;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_approved_by" text;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "late_entry_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_late_entry_requested_by_id_users_id_fk" FOREIGN KEY ("late_entry_requested_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION "vouchers_period_open"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period record;
BEGIN
  IF NEW."status" = 'posted' AND (TG_OP = 'INSERT' OR OLD."status" <> 'posted') THEN
    SELECT "label", "status" INTO period FROM "accounting_periods"
    WHERE "company_id" = NEW."company_id" AND NEW."voucher_date" BETWEEN "start_date" AND "end_date";
    IF FOUND AND period."status" <> 'open' AND NEW."late_entry_approved_at" IS NULL THEN
      RAISE EXCEPTION '% is closed, so a voucher dated % cannot be posted.', period."label", NEW."voucher_date"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "vouchers_period_open" BEFORE INSERT OR UPDATE ON "vouchers" FOR EACH ROW EXECUTE FUNCTION "vouchers_period_open"();

