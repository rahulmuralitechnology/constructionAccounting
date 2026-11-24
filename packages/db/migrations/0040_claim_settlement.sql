ALTER TABLE "expense_claims" ADD COLUMN "settled_from_ledger_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "settlement_voucher_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "settlement_date" date;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "settlement_mode" "payment_mode";--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "settlement_reference" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_settled_from_ledger_id_ledgers_id_fk" FOREIGN KEY ("settled_from_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_settlement_voucher_id_vouchers_id_fk" FOREIGN KEY ("settlement_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;