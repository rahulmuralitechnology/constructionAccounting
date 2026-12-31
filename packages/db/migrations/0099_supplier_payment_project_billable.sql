ALTER TABLE "supplier_payments"
  ADD COLUMN IF NOT EXISTS "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE restrict,
  ADD COLUMN IF NOT EXISTS "is_billable" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "billed_invoice_id" uuid REFERENCES "public"."invoices"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "supplier_payments_project_idx" ON "supplier_payments" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "invoice_period_items" DROP CONSTRAINT IF EXISTS "invoice_period_items_source_type_valid";--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'supplier_payments_billable_requires_project'
  ) THEN
    ALTER TABLE "supplier_payments"
      ADD CONSTRAINT "supplier_payments_billable_requires_project"
      CHECK (NOT "is_billable" OR "project_id" IS NOT NULL);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'supplier_payments_billed_requires_billable'
  ) THEN
    ALTER TABLE "supplier_payments"
      ADD CONSTRAINT "supplier_payments_billed_requires_billable"
      CHECK ("billed_invoice_id" IS NULL OR "is_billable" = true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_period_items_source_type_valid'
  ) THEN
    ALTER TABLE "invoice_period_items"
      ADD CONSTRAINT "invoice_period_items_source_type_valid"
      CHECK ("source_type" IN ('work_entry', 'material_issue', 'equipment_hire', 'bill_line', 'expense', 'claim', 'petty_cash', 'supplier_payment'));
  END IF;
END
$$;
