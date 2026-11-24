CREATE TYPE "public"."claim_line_type" AS ENUM('taxi', 'fuel', 'accommodation', 'meals', 'other');--> statement-breakpoint
CREATE TYPE "public"."claim_method" AS ENUM('actual', 'rate');--> statement-breakpoint
CREATE TYPE "public"."claim_status" AS ENUM('draft', 'submitted', 'returned', 'approved', 'rejected', 'posted', 'settled');--> statement-breakpoint
ALTER TYPE "public"."attachment_entity" ADD VALUE 'claim';--> statement-breakpoint
CREATE TABLE "expense_claim_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"claim_id" uuid NOT NULL,
	"line_no" smallint NOT NULL,
	"expense_date" date NOT NULL,
	"line_type" "claim_line_type" NOT NULL,
	"description" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"ledger_id" uuid,
	"receipt_attachment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_claim_lines_positive" CHECK ("expense_claim_lines"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "expense_claim_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "expense_claims" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"claim_number" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"method" "claim_method" DEFAULT 'actual' NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"purpose" text NOT NULL,
	"origin" text NOT NULL,
	"destination" text NOT NULL,
	"department_id" uuid,
	"project_id" uuid,
	"site_id" uuid,
	"narration" text DEFAULT '' NOT NULL,
	"total_paise" bigint NOT NULL,
	"status" "claim_status" DEFAULT 'draft' NOT NULL,
	"paid_from_ledger_id" uuid,
	"voucher_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_claims_dates_order" CHECK ("expense_claims"."to_date" >= "expense_claims"."from_date"),
	CONSTRAINT "expense_claims_positive" CHECK ("expense_claims"."total_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "expense_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "expense_claim_lines" ADD CONSTRAINT "expense_claim_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claim_lines" ADD CONSTRAINT "expense_claim_lines_claim_id_expense_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."expense_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claim_lines" ADD CONSTRAINT "expense_claim_lines_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_employee_id_parties_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_paid_from_ledger_id_ledgers_id_fk" FOREIGN KEY ("paid_from_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_claim_lines_claim_line_key" ON "expense_claim_lines" USING btree ("claim_id","line_no");--> statement-breakpoint
CREATE INDEX "expense_claim_lines_receipt_idx" ON "expense_claim_lines" USING btree ("receipt_attachment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_claims_company_number_key" ON "expense_claims" USING btree ("company_id","claim_number");--> statement-breakpoint
CREATE INDEX "expense_claims_employee_idx" ON "expense_claims" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "expense_claims_company_date_idx" ON "expense_claims" USING btree ("company_id","from_date");--> statement-breakpoint
CREATE POLICY "expense_claim_lines_company_isolation" ON "expense_claim_lines" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "expense_claims_company_isolation" ON "expense_claims" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_claim_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'expenseClaims', OLD."claim_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'expenseClaims', NEW."claim_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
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
  ELSIF v_doc_type = 'claim' THEN
    PERFORM "emit_sync_change"(v_company_id, 'expenseClaims', v_doc_id, 'update');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "expense_claims_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "expense_claims" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('expenseClaims');--> statement-breakpoint
CREATE TRIGGER "expense_claim_lines_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "expense_claim_lines" FOR EACH ROW EXECUTE FUNCTION "sync_change_claim_child_row"();