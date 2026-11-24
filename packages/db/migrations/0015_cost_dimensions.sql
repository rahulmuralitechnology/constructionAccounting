CREATE TYPE "public"."dimension_kind" AS ENUM('site', 'department', 'cost_code', 'cost_centre');--> statement-breakpoint
CREATE TABLE "dimension_values" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "dimension_kind" NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dimension_values" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ledgers" ADD COLUMN "required_dimensions" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "site_id" uuid;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "cost_code_id" uuid;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "cost_centre_id" uuid;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD CONSTRAINT "dimension_values_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dimension_values_company_kind_code_key" ON "dimension_values" USING btree ("company_id","kind","code");--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_cost_code_id_dimension_values_id_fk" FOREIGN KEY ("cost_code_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_cost_centre_id_dimension_values_id_fk" FOREIGN KEY ("cost_centre_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "dimension_values_company_isolation" ON "dimension_values" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE FUNCTION "voucher_lines_dimension_values"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  tag record;
BEGIN
  FOR tag IN
    SELECT * FROM (VALUES
      (NEW."site_id", 'site'::"dimension_kind"),
      (NEW."department_id", 'department'::"dimension_kind"),
      (NEW."cost_code_id", 'cost_code'::"dimension_kind"),
      (NEW."cost_centre_id", 'cost_centre'::"dimension_kind")
    ) AS t(value_id, kind)
  LOOP
    IF tag.value_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "dimension_values"
      WHERE "id" = tag.value_id AND "kind" = tag.kind AND "company_id" = NEW."company_id"
    ) THEN
      RAISE EXCEPTION 'The % on voucher line % is not one of this company''s values.', tag.kind, NEW."line_no"
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END LOOP;
  IF NEW."project_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "projects" WHERE "id" = NEW."project_id" AND "company_id" = NEW."company_id"
  ) THEN
    RAISE EXCEPTION 'The project on voucher line % is not one of this company''s projects.', NEW."line_no"
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "voucher_lines_dimension_values" BEFORE INSERT OR UPDATE ON "voucher_lines" FOR EACH ROW EXECUTE FUNCTION "voucher_lines_dimension_values"();
