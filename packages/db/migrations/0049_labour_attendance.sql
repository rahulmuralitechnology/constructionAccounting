CREATE TABLE "labour_attendance" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"contractor_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"activity" text NOT NULL,
	"workers" integer NOT NULL,
	"hours_centi" integer NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "labour_attendance_workers_positive" CHECK ("labour_attendance"."workers" > 0),
	CONSTRAINT "labour_attendance_hours_positive" CHECK ("labour_attendance"."hours_centi" > 0)
);
--> statement-breakpoint
ALTER TABLE "labour_attendance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_contractor_id_parties_id_fk" FOREIGN KEY ("contractor_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labour_attendance_project_idx" ON "labour_attendance" USING btree ("project_id","work_date");--> statement-breakpoint
CREATE INDEX "labour_attendance_company_idx" ON "labour_attendance" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "labour_attendance_company_isolation" ON "labour_attendance" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "labour_attendance_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "labour_attendance" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();