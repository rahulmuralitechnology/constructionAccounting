ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_billing_mode_valid";--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_mode_valid" CHECK ("billing_mode" in ('standard', 'exact_cost', 'cost_plus', 'agreed_rate', 'milestone', 'variation', 'project_period'));--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "billing_period_from" date;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "billing_period_to" date;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "profit_mode" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "amount_not_billed_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "advance_adjusted_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "opening_balance_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "closing_balance_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_profit_mode_valid" CHECK ("profit_mode" in ('none', 'per_entry', 'total'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_amount_not_billed_non_negative" CHECK ("amount_not_billed_paise" >= 0);--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_advance_adjusted_non_negative" CHECK ("advance_adjusted_paise" >= 0);--> statement-breakpoint
ALTER TABLE "customer_receipts" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_receipts" ADD CONSTRAINT "customer_receipts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_receipts_project_idx" ON "customer_receipts" USING btree ("project_id");--> statement-breakpoint
CREATE TABLE "invoice_period_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"sequence_no" integer NOT NULL,
	"status" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"carried_forward" boolean DEFAULT false NOT NULL,
	"document_number" text DEFAULT '' NOT NULL,
	"category_label" text DEFAULT '' NOT NULL,
	"description" text NOT NULL,
	"base_amount_paise" bigint NOT NULL,
	"profit_rate_bp" integer DEFAULT 0 NOT NULL,
	"profit_paise" bigint DEFAULT 0 NOT NULL,
	"billed_amount_paise" bigint DEFAULT 0 NOT NULL,
	"deferral_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_period_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_period_items_invoice_idx" ON "invoice_period_items" USING btree ("invoice_id","sequence_no");--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_status_valid" CHECK ("status" in ('billed', 'deferred'));--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_source_type_valid" CHECK ("source_type" in ('work_entry', 'material_issue', 'equipment_hire', 'bill_line', 'expense', 'claim', 'petty_cash'));--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_base_non_negative" CHECK ("base_amount_paise" >= 0);--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_profit_rate_non_negative" CHECK ("profit_rate_bp" >= 0);--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_profit_non_negative" CHECK ("profit_paise" >= 0);--> statement-breakpoint
ALTER TABLE "invoice_period_items" ADD CONSTRAINT "invoice_period_items_billed_non_negative" CHECK ("billed_amount_paise" >= 0);--> statement-breakpoint
CREATE POLICY "invoice_period_items_company_isolation" ON "invoice_period_items" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TABLE "invoice_period_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"receipt_date" date NOT NULL,
	"voucher_number" text DEFAULT '' NOT NULL,
	"mode" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"applied_paise" bigint NOT NULL,
	"allocated_at_posting" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_period_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoice_period_payments" ADD CONSTRAINT "invoice_period_payments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_period_payments" ADD CONSTRAINT "invoice_period_payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_period_payments" ADD CONSTRAINT "invoice_period_payments_receipt_id_customer_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."customer_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_period_payments_invoice_receipt_key" ON "invoice_period_payments" USING btree ("invoice_id","receipt_id");--> statement-breakpoint
CREATE INDEX "invoice_period_payments_invoice_idx" ON "invoice_period_payments" USING btree ("invoice_id");--> statement-breakpoint
ALTER TABLE "invoice_period_payments" ADD CONSTRAINT "invoice_period_payments_positive" CHECK ("applied_paise" > 0);--> statement-breakpoint
CREATE POLICY "invoice_period_payments_company_isolation" ON "invoice_period_payments" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
