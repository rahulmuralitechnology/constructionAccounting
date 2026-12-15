ALTER TABLE "supplier_payments" ADD COLUMN "advance_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "advance_ledger_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_advance_ledger_id_ledgers_id_fk" FOREIGN KEY ("advance_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_advance_bounds" CHECK ("supplier_payments"."advance_paise" >= 0 AND "supplier_payments"."advance_paise" <= "supplier_payments"."amount_paise");--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_advance_ledger_required" CHECK ("supplier_payments"."advance_paise" = 0 OR "supplier_payments"."advance_ledger_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "is_advance_adjustment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "adjustment_date" date;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "voucher_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "allocated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
DROP INDEX IF EXISTS "payment_allocations_payment_bill_key";--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_direct_payment_bill_key" ON "payment_allocations" USING btree ("payment_id","bill_id") WHERE "is_advance_adjustment" = false;--> statement-breakpoint
CREATE INDEX "payment_allocations_payment_idx" ON "payment_allocations" USING btree ("payment_id");
