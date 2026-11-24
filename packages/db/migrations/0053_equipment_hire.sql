CREATE TABLE "equipment_hires" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"equipment" text NOT NULL,
	"supplier_id" uuid,
	"bill_id" uuid,
	"start_date" date NOT NULL,
	"end_date" date,
	"rate_basis" text NOT NULL,
	"rate_paise" bigint NOT NULL,
	"duration_milli" bigint NOT NULL,
	"amount_paise" bigint NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "equipment_hires_rate_basis_valid" CHECK ("equipment_hires"."rate_basis" in ('day', 'hour')),
	CONSTRAINT "equipment_hires_duration_positive" CHECK ("equipment_hires"."duration_milli" > 0),
	CONSTRAINT "equipment_hires_amount_non_negative" CHECK ("equipment_hires"."amount_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "equipment_hires" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_supplier_id_parties_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "equipment_hires_project_idx" ON "equipment_hires" USING btree ("project_id","start_date");--> statement-breakpoint
CREATE INDEX "equipment_hires_company_idx" ON "equipment_hires" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "equipment_hires_company_isolation" ON "equipment_hires" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "equipment_hires_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "equipment_hires" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();