CREATE TYPE "public"."expense_policy_scope_type" AS ENUM('claim_line', 'expense_category');--> statement-breakpoint
CREATE TABLE "expense_policy_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"scope_type" "expense_policy_scope_type" NOT NULL,
	"claim_line_type" "claim_line_type",
	"grade_id" uuid,
	"category_id" uuid,
	"limit_paise" bigint,
	"receipt_required" boolean DEFAULT false NOT NULL,
	"receipt_threshold_paise" bigint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_policy_rules_target_key" UNIQUE NULLS NOT DISTINCT("company_id","scope_type","claim_line_type","grade_id","category_id"),
	CONSTRAINT "expense_policy_rules_scope_target" CHECK (("expense_policy_rules"."scope_type" = 'claim_line' and "expense_policy_rules"."category_id" is null and ("expense_policy_rules"."claim_line_type" is null or "expense_policy_rules"."claim_line_type" in ('taxi', 'fuel', 'accommodation', 'meals', 'other'))) or ("expense_policy_rules"."scope_type" = 'expense_category' and "expense_policy_rules"."claim_line_type" is null and "expense_policy_rules"."grade_id" is null)),
	CONSTRAINT "expense_policy_rules_amounts" CHECK (("expense_policy_rules"."limit_paise" is null or "expense_policy_rules"."limit_paise" > 0) and "expense_policy_rules"."receipt_threshold_paise" >= 0 and ("expense_policy_rules"."limit_paise" is not null or "expense_policy_rules"."receipt_required" = true))
);
--> statement-breakpoint
ALTER TABLE "expense_policy_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "expense_policy_rules" ADD CONSTRAINT "expense_policy_rules_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_policy_rules" ADD CONSTRAINT "expense_policy_rules_grade_id_employee_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."employee_grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_policy_rules" ADD CONSTRAINT "expense_policy_rules_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_policy_rules" ADD CONSTRAINT "expense_policy_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_policy_rules_company_idx" ON "expense_policy_rules" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "expense_policy_rules_company_isolation" ON "expense_policy_rules" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "expense_policy_rules_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "expense_policy_rules" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('expensePolicies');