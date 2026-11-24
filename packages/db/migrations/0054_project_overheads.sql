CREATE TABLE "project_overheads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"allocation_date" date NOT NULL,
	"description" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_overheads_amount_positive" CHECK ("project_overheads"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "project_overheads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_overheads" ADD CONSTRAINT "project_overheads_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_overheads" ADD CONSTRAINT "project_overheads_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_overheads" ADD CONSTRAINT "project_overheads_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_overheads_project_idx" ON "project_overheads" USING btree ("project_id","allocation_date");--> statement-breakpoint
CREATE INDEX "project_overheads_company_idx" ON "project_overheads" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "project_overheads_company_isolation" ON "project_overheads" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "project_overheads_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_overheads" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();