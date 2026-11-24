ALTER TYPE "public"."claim_line_type" ADD VALUE 'km_allowance';--> statement-breakpoint
ALTER TYPE "public"."claim_line_type" ADD VALUE 'daily_allowance';--> statement-breakpoint
CREATE TABLE "employee_grades" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"per_km_rate_paise" bigint DEFAULT 0 NOT NULL,
	"daily_allowance_paise" bigint DEFAULT 0 NOT NULL,
	"allow_actual" boolean DEFAULT true NOT NULL,
	"allow_rate" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_grades_rates_non_negative" CHECK ("employee_grades"."per_km_rate_paise" >= 0 and "employee_grades"."daily_allowance_paise" >= 0),
	CONSTRAINT "employee_grades_permitted_method" CHECK ("employee_grades"."allow_actual" or "employee_grades"."allow_rate")
);
--> statement-breakpoint
ALTER TABLE "employee_grades" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "distance_km_milli" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "days_milli" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "per_km_rate_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "daily_allowance_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "grade_id" uuid;--> statement-breakpoint
ALTER TABLE "employee_grades" ADD CONSTRAINT "employee_grades_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employee_grades_company_code_key" ON "employee_grades" USING btree ("company_id","code");--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_grade_id_employee_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."employee_grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_rate_quantities_non_negative" CHECK ("expense_claims"."distance_km_milli" >= 0 and "expense_claims"."days_milli" >= 0 and "expense_claims"."per_km_rate_paise" >= 0 and "expense_claims"."daily_allowance_paise" >= 0);--> statement-breakpoint
CREATE POLICY "employee_grades_company_isolation" ON "employee_grades" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "employee_grades_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "employee_grades" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('employeeGrades');