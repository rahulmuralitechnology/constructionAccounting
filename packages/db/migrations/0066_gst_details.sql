ALTER TABLE "bills" ADD COLUMN "supplier_gstin" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "place_of_supply" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "inter_state" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "cgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "sgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "igst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "input_tax_eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "input_tax_ineligible_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "customer_gstin" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "cgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "sgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "igst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "vendor_gstin" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "place_of_supply" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "inter_state" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "cgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "sgst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "igst_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "input_tax_eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "input_tax_ineligible_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_gst_split_non_negative" CHECK ("bills"."cgst_paise" >= 0 and "bills"."sgst_paise" >= 0 and "bills"."igst_paise" >= 0);--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_gst_split_non_negative" CHECK ("invoices"."cgst_paise" >= 0 and "invoices"."sgst_paise" >= 0 and "invoices"."igst_paise" >= 0);--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_gst_split_non_negative" CHECK ("office_expenses"."cgst_paise" >= 0 and "office_expenses"."sgst_paise" >= 0 and "office_expenses"."igst_paise" >= 0);--> statement-breakpoint
UPDATE "invoices" SET
  "cgst_paise" = CASE WHEN "inter_state" THEN 0 ELSE ("tax_paise" / 2) END,
  "sgst_paise" = CASE WHEN "inter_state" THEN 0 ELSE ("tax_paise" - ("tax_paise" / 2)) END,
  "igst_paise" = CASE WHEN "inter_state" THEN "tax_paise" ELSE 0 END
WHERE "tax_paise" > 0 AND "cgst_paise" = 0 AND "sgst_paise" = 0 AND "igst_paise" = 0;--> statement-breakpoint
UPDATE "bills" SET
  "cgst_paise" = ("tax_paise" / 2),
  "sgst_paise" = ("tax_paise" - ("tax_paise" / 2)),
  "igst_paise" = 0
WHERE "tax_paise" > 0 AND "cgst_paise" = 0 AND "sgst_paise" = 0 AND "igst_paise" = 0;--> statement-breakpoint
UPDATE "office_expenses" SET
  "cgst_paise" = ("tax_paise" / 2),
  "sgst_paise" = ("tax_paise" - ("tax_paise" / 2)),
  "igst_paise" = 0
WHERE "tax_paise" > 0 AND "cgst_paise" = 0 AND "sgst_paise" = 0 AND "igst_paise" = 0;