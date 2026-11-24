CREATE TYPE "public"."project_cost_category" AS ENUM('labour', 'subcontractor', 'material', 'equipment', 'travel', 'other');--> statement-breakpoint
ALTER TYPE "public"."project_status" ADD VALUE 'on_hold' BEFORE 'closed';--> statement-breakpoint
ALTER TYPE "public"."project_status" ADD VALUE 'completed' BEFORE 'closed';--> statement-breakpoint
CREATE TABLE "project_budgets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"category" "project_cost_category" NOT NULL,
	"budget_paise" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_budgets_non_negative" CHECK ("project_budgets"."budget_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "project_budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD COLUMN "location" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD COLUMN "manager_user_id" uuid;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD COLUMN "status" "project_status" DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "location" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "manager_user_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "contract_value_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "end_date" date;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_budgets" ADD CONSTRAINT "project_budgets_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_budgets" ADD CONSTRAINT "project_budgets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_budgets_project_category_key" ON "project_budgets" USING btree ("project_id","category");--> statement-breakpoint
CREATE INDEX "project_budgets_company_idx" ON "project_budgets" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "dimension_values" ADD CONSTRAINT "dimension_values_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dimension_values" ADD CONSTRAINT "dimension_values_manager_user_id_users_id_fk" FOREIGN KEY ("manager_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_parties_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_manager_user_id_users_id_fk" FOREIGN KEY ("manager_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dimension_values_project_idx" ON "dimension_values" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "projects_client_idx" ON "projects" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "projects_manager_idx" ON "projects" USING btree ("manager_user_id");--> statement-breakpoint
ALTER TABLE "dimension_values" ADD CONSTRAINT "dimension_values_site_fields_only" CHECK ("dimension_values"."kind" = 'site' or ("dimension_values"."project_id" is null and "dimension_values"."manager_user_id" is null and "dimension_values"."location" = ''));--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_contract_value_non_negative" CHECK ("projects"."contract_value_paise" >= 0);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_dates_order" CHECK ("projects"."start_date" is null or "projects"."end_date" is null or "projects"."end_date" >= "projects"."start_date");--> statement-breakpoint
CREATE POLICY "project_budgets_company_isolation" ON "project_budgets" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
UPDATE "dimension_values" SET "status" = 'closed' WHERE "kind" = 'site' AND "active" = false;--> statement-breakpoint
CREATE FUNCTION "sync_change_project_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'projects', OLD."project_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'projects', NEW."project_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "project_budgets_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_budgets" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_child_row"();--> statement-breakpoint
CREATE FUNCTION "sync_change_dimension_value_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'dimensionValues', NEW."id", 'insert');
    IF NEW."project_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'projects', NEW."project_id", 'update');
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'dimensionValues', NEW."id", 'update');
    IF OLD."project_id" IS NOT NULL AND OLD."project_id" IS DISTINCT FROM NEW."project_id" THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'projects', OLD."project_id", 'update');
    END IF;
    IF NEW."project_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'projects', NEW."project_id", 'update');
    END IF;
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'dimensionValues', OLD."id", 'delete');
    IF OLD."project_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'projects', OLD."project_id", 'update');
    END IF;
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
DROP TRIGGER "dimension_values_sync_change" ON "dimension_values";--> statement-breakpoint
CREATE TRIGGER "dimension_values_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "dimension_values" FOR EACH ROW EXECUTE FUNCTION "sync_change_dimension_value_row"();