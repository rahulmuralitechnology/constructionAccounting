CREATE TABLE "project_milestones" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"sequence_no" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"percentage_bp" integer NOT NULL,
	"due_date" date,
	"claim_submitted_at" timestamp with time zone,
	"claim_notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"billed_invoice_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_milestones_sequence_positive" CHECK ("project_milestones"."sequence_no" > 0),
	CONSTRAINT "project_milestones_title_non_empty" CHECK (length(btrim("project_milestones"."title")) > 0),
	CONSTRAINT "project_milestones_percentage_valid" CHECK ("project_milestones"."percentage_bp" > 0 and "project_milestones"."percentage_bp" <= 10000),
	CONSTRAINT "project_milestones_status_valid" CHECK ("project_milestones"."status" in ('pending', 'claim_submitted', 'approved', 'billed')),
	CONSTRAINT "project_milestones_billed_consistency" CHECK (("project_milestones"."status" = 'billed' and "project_milestones"."billed_invoice_id" is not null) or ("project_milestones"."status" <> 'billed' and "project_milestones"."billed_invoice_id" is null))
);
--> statement-breakpoint
ALTER TABLE "project_milestones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_billing_mode_valid";--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_milestones_project_seq_key" ON "project_milestones" USING btree ("project_id","sequence_no");--> statement-breakpoint
CREATE INDEX "project_milestones_project_idx" ON "project_milestones" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_milestones_company_idx" ON "project_milestones" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "project_milestones_billed_invoice_idx" ON "project_milestones" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_mode_valid" CHECK ("invoices"."billing_mode" in ('standard', 'exact_cost', 'cost_plus', 'agreed_rate', 'milestone'));--> statement-breakpoint
CREATE POLICY "project_milestones_company_isolation" ON "project_milestones" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "project_milestones_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_milestones" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();