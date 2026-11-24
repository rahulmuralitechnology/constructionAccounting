CREATE TABLE "project_variations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"variation_number" text NOT NULL,
	"variation_date" date NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text DEFAULT '' NOT NULL,
	"billed_invoice_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_variations_number_non_empty" CHECK (length(btrim("project_variations"."variation_number")) > 0),
	CONSTRAINT "project_variations_title_non_empty" CHECK (length(btrim("project_variations"."title")) > 0),
	CONSTRAINT "project_variations_amount_positive" CHECK ("project_variations"."amount_paise" > 0),
	CONSTRAINT "project_variations_status_valid" CHECK ("project_variations"."status" in ('pending', 'approved', 'rejected', 'billed')),
	CONSTRAINT "project_variations_billed_consistency" CHECK (("project_variations"."status" = 'billed' and "project_variations"."billed_invoice_id" is not null) or ("project_variations"."status" <> 'billed' and "project_variations"."billed_invoice_id" is null))
);
--> statement-breakpoint
ALTER TABLE "project_variations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_billing_mode_valid";--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_variations_project_number_key" ON "project_variations" USING btree ("company_id","project_id","variation_number");--> statement-breakpoint
CREATE INDEX "project_variations_project_idx" ON "project_variations" USING btree ("project_id","variation_date");--> statement-breakpoint
CREATE INDEX "project_variations_company_idx" ON "project_variations" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "project_variations_billed_invoice_idx" ON "project_variations" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_mode_valid" CHECK ("invoices"."billing_mode" in ('standard', 'exact_cost', 'cost_plus', 'agreed_rate', 'milestone', 'variation'));--> statement-breakpoint
CREATE POLICY "project_variations_company_isolation" ON "project_variations" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "project_variations_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_variations" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();