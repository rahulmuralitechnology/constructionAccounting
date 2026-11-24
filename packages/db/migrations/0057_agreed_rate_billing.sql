CREATE TABLE "project_rate_schedules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"item_name" text NOT NULL,
	"unit" text NOT NULL,
	"rate_paise" bigint NOT NULL,
	"ledger_id" uuid,
	"tax_rate" integer DEFAULT 18 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_rate_schedules_rate_positive" CHECK ("project_rate_schedules"."rate_paise" > 0),
	CONSTRAINT "project_rate_schedules_tax_rate_valid" CHECK ("project_rate_schedules"."tax_rate" in (0, 5, 12, 18, 28))
);
--> statement-breakpoint
ALTER TABLE "project_rate_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_work_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"site_id" uuid,
	"rate_schedule_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_billable" boolean DEFAULT true NOT NULL,
	"billed_invoice_id" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_work_entries_quantity_positive" CHECK ("project_work_entries"."quantity_milli" > 0),
	CONSTRAINT "project_work_entries_status_valid" CHECK ("project_work_entries"."status" in ('draft', 'approved')),
	CONSTRAINT "project_work_entries_billed_requires_eligible" CHECK ("project_work_entries"."billed_invoice_id" is null or ("project_work_entries"."status" = 'approved' and "project_work_entries"."is_billable" = true))
);
--> statement-breakpoint
ALTER TABLE "project_work_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_billing_mode_valid";--> statement-breakpoint
ALTER TABLE "project_rate_schedules" ADD CONSTRAINT "project_rate_schedules_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rate_schedules" ADD CONSTRAINT "project_rate_schedules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rate_schedules" ADD CONSTRAINT "project_rate_schedules_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rate_schedules" ADD CONSTRAINT "project_rate_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_rate_schedule_id_project_rate_schedules_id_fk" FOREIGN KEY ("rate_schedule_id") REFERENCES "public"."project_rate_schedules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_rate_schedules_project_name_key" ON "project_rate_schedules" USING btree ("project_id",lower("item_name"));--> statement-breakpoint
CREATE INDEX "project_rate_schedules_project_idx" ON "project_rate_schedules" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_rate_schedules_company_idx" ON "project_rate_schedules" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "project_work_entries_project_idx" ON "project_work_entries" USING btree ("project_id","work_date");--> statement-breakpoint
CREATE INDEX "project_work_entries_company_idx" ON "project_work_entries" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "project_work_entries_schedule_idx" ON "project_work_entries" USING btree ("rate_schedule_id");--> statement-breakpoint
CREATE INDEX "project_work_entries_billed_invoice_idx" ON "project_work_entries" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_mode_valid" CHECK ("invoices"."billing_mode" in ('standard', 'exact_cost', 'cost_plus', 'agreed_rate'));--> statement-breakpoint
CREATE POLICY "project_rate_schedules_company_isolation" ON "project_rate_schedules" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "project_work_entries_company_isolation" ON "project_work_entries" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "project_rate_schedules_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_rate_schedules" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();--> statement-breakpoint
CREATE TRIGGER "project_work_entries_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_work_entries" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();