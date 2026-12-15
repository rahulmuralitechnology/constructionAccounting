ALTER TYPE "public"."petty_cash_entry_type" ADD VALUE 'return';--> statement-breakpoint
ALTER TYPE "public"."petty_cash_entry_type" ADD VALUE 'transfer_out';--> statement-breakpoint
ALTER TYPE "public"."petty_cash_entry_type" ADD VALUE 'transfer_in';--> statement-breakpoint
CREATE TYPE "public"."petty_cash_spend_kind" AS ENUM('site_expense', 'self_ta');--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD COLUMN "allow_overspend" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS "petty_cash_funds_company_ledger_key";--> statement-breakpoint
CREATE INDEX "petty_cash_funds_company_ledger_idx" ON "petty_cash_funds" USING btree ("company_id","ledger_id");--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "spend_kind" "petty_cash_spend_kind";--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "counterparty_fund_id" uuid;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_counterparty_fund_id_petty_cash_funds_id_fk" FOREIGN KEY ("counterparty_fund_id") REFERENCES "public"."petty_cash_funds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "petty_cash_entries_counterparty_fund_idx" ON "petty_cash_entries" USING btree ("counterparty_fund_id");--> statement-breakpoint
UPDATE "petty_cash_entries" SET "spend_kind" = 'site_expense' WHERE "entry_type" = 'expense' AND "spend_kind" IS NULL;
