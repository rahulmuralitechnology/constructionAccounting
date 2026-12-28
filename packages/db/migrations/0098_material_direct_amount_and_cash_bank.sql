ALTER TABLE "material_movements"
  ADD COLUMN IF NOT EXISTS "paid_from_ledger_id" uuid REFERENCES "public"."ledgers"("id") ON DELETE restrict,
  ADD COLUMN IF NOT EXISTS "petty_cash_fund_id" uuid REFERENCES "public"."petty_cash_funds"("id") ON DELETE restrict,
  ADD COLUMN IF NOT EXISTS "petty_cash_entry_id" uuid REFERENCES "public"."petty_cash_entries"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "voucher_id" uuid REFERENCES "public"."vouchers"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "material_movements" DROP CONSTRAINT IF EXISTS "material_movements_quantity_positive";--> statement-breakpoint
ALTER TABLE "material_movements" DROP CONSTRAINT IF EXISTS "material_movements_billable_issue_only";--> statement-breakpoint
ALTER TABLE "material_movements" DROP CONSTRAINT IF EXISTS "material_movements_billed_requires_billable";--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'material_movements_quantity_valid'
  ) THEN
    ALTER TABLE "material_movements"
      ADD CONSTRAINT "material_movements_quantity_valid"
      CHECK (
        ("kind" = 'issue' AND "quantity_milli" > 0)
        OR ("kind" = 'receipt' AND "quantity_milli" >= 0)
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'material_movements_billed_requires_billable'
  ) THEN
    ALTER TABLE "material_movements"
      ADD CONSTRAINT "material_movements_billed_requires_billable"
      CHECK ("billed_invoice_id" IS NULL OR "is_billable" = true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'material_movements_source_exclusive'
  ) THEN
    ALTER TABLE "material_movements"
      ADD CONSTRAINT "material_movements_source_exclusive"
      CHECK ("supplier_id" IS NULL OR "paid_from_ledger_id" IS NULL);
  END IF;
END
$$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "material_movements_voucher_idx" ON "material_movements" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "material_movements_petty_cash_entry_idx" ON "material_movements" USING btree ("petty_cash_entry_id");
