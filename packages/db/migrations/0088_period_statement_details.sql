ALTER TABLE "invoice_period_items" ADD COLUMN IF NOT EXISTS "quantity_label" text DEFAULT '' NOT NULL;
