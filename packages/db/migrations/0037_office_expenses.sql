CREATE TYPE "public"."office_expense_status" AS ENUM('draft', 'submitted', 'approved', 'rejected', 'posted');--> statement-breakpoint
ALTER TYPE "public"."attachment_entity" ADD VALUE 'expense';--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"default_ledger_id" uuid,
	"default_department_id" uuid,
	"default_project_id" uuid,
	"default_site_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expense_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "office_expenses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"expense_number" text NOT NULL,
	"expense_date" date NOT NULL,
	"category_id" uuid NOT NULL,
	"expense_ledger_id" uuid NOT NULL,
	"party_id" uuid,
	"vendor_name" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"description" text NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"tax_rate" integer DEFAULT 0 NOT NULL,
	"tax_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint NOT NULL,
	"department_id" uuid,
	"project_id" uuid,
	"site_id" uuid,
	"status" "office_expense_status" DEFAULT 'draft' NOT NULL,
	"paid_from_ledger_id" uuid,
	"tax_ledger_id" uuid,
	"voucher_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "office_expenses_positive" CHECK ("office_expenses"."amount_paise" > 0 and "office_expenses"."tax_paise" >= 0 and "office_expenses"."total_paise" = "office_expenses"."amount_paise" + "office_expenses"."tax_paise")
);
--> statement-breakpoint
ALTER TABLE "office_expenses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_default_ledger_id_ledgers_id_fk" FOREIGN KEY ("default_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_default_department_id_dimension_values_id_fk" FOREIGN KEY ("default_department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_default_project_id_projects_id_fk" FOREIGN KEY ("default_project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_default_site_id_dimension_values_id_fk" FOREIGN KEY ("default_site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_expense_ledger_id_ledgers_id_fk" FOREIGN KEY ("expense_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_paid_from_ledger_id_ledgers_id_fk" FOREIGN KEY ("paid_from_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_tax_ledger_id_ledgers_id_fk" FOREIGN KEY ("tax_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_company_name_key" ON "expense_categories" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_company_lower_name_key" ON "expense_categories" USING btree ("company_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "office_expenses_company_number_key" ON "office_expenses" USING btree ("company_id","expense_number");--> statement-breakpoint
CREATE INDEX "office_expenses_category_idx" ON "office_expenses" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "office_expenses_company_date_idx" ON "office_expenses" USING btree ("company_id","expense_date");--> statement-breakpoint
CREATE POLICY "expense_categories_company_isolation" ON "expense_categories" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "office_expenses_company_isolation" ON "office_expenses" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_approval_request_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company_id uuid;
  v_doc_type "approval_document_type";
  v_doc_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'approvalRequests', NEW."id", 'insert');
    v_company_id := NEW."company_id";
    v_doc_type := NEW."document_type";
    v_doc_id := NEW."document_id";
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'approvalRequests', NEW."id", 'update');
    v_company_id := NEW."company_id";
    v_doc_type := NEW."document_type";
    v_doc_id := NEW."document_id";
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'approvalRequests', OLD."id", 'delete');
    v_company_id := OLD."company_id";
    v_doc_type := OLD."document_type";
    v_doc_id := OLD."document_id";
  END IF;
  IF v_doc_type = 'bill' THEN
    PERFORM "emit_sync_change"(v_company_id, 'bills', v_doc_id, 'update');
  ELSIF v_doc_type = 'invoice' THEN
    PERFORM "emit_sync_change"(v_company_id, 'invoices', v_doc_id, 'update');
  ELSIF v_doc_type = 'netting' THEN
    PERFORM "emit_sync_change"(v_company_id, 'nettings', v_doc_id, 'update');
  ELSIF v_doc_type = 'journal' THEN
    PERFORM "emit_sync_change"(v_company_id, 'vouchers', v_doc_id, 'update');
  ELSIF v_doc_type = 'expense' THEN
    PERFORM "emit_sync_change"(v_company_id, 'officeExpenses', v_doc_id, 'update');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "expense_categories_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "expense_categories" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('expenseCategories');--> statement-breakpoint
CREATE TRIGGER "office_expenses_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "office_expenses" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('officeExpenses');--> statement-breakpoint
INSERT INTO "expense_categories" ("id", "company_id", "name", "is_system", "active")
SELECT gen_random_uuid(), c."id", cat."name", true, true
FROM "companies" c
CROSS JOIN (
  VALUES
    ('Rent'),
    ('Electricity'),
    ('Water'),
    ('Internet'),
    ('Telephone'),
    ('Stationery'),
    ('Repairs'),
    ('Cleaning'),
    ('Subscriptions'),
    ('Supplies')
) AS cat("name")
ON CONFLICT DO NOTHING;