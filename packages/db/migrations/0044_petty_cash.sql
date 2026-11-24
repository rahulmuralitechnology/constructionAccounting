CREATE TYPE "public"."petty_cash_entry_type" AS ENUM('float', 'replenishment', 'expense');--> statement-breakpoint
ALTER TYPE "public"."attachment_entity" ADD VALUE 'petty_cash';--> statement-breakpoint
CREATE TABLE "petty_cash_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"fund_id" uuid NOT NULL,
	"entry_type" "petty_cash_entry_type" NOT NULL,
	"entry_number" text NOT NULL,
	"entry_date" date NOT NULL,
	"amount_paise" bigint NOT NULL,
	"mode" "payment_mode",
	"reference" text DEFAULT '' NOT NULL,
	"source_ledger_id" uuid,
	"payee_name" text DEFAULT '' NOT NULL,
	"party_id" uuid,
	"category_id" uuid,
	"expense_ledger_id" uuid,
	"description" text DEFAULT '' NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"department_id" uuid,
	"project_id" uuid,
	"site_id" uuid,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "petty_cash_entries_positive" CHECK ("petty_cash_entries"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "petty_cash_funds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"custodian_id" uuid NOT NULL,
	"ledger_id" uuid NOT NULL,
	"authorized_float_paise" bigint NOT NULL,
	"department_id" uuid,
	"project_id" uuid,
	"site_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "petty_cash_funds_float_positive" CHECK ("petty_cash_funds"."authorized_float_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "petty_cash_reconciliations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"fund_id" uuid NOT NULL,
	"reconciliation_number" text NOT NULL,
	"count_date" date NOT NULL,
	"expected_paise" bigint NOT NULL,
	"counted_paise" bigint NOT NULL,
	"difference_paise" bigint NOT NULL,
	"adjustment_ledger_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"voucher_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "petty_cash_reconciliations_counted_nonneg" CHECK ("petty_cash_reconciliations"."counted_paise" >= 0),
	CONSTRAINT "petty_cash_reconciliations_diff_exact" CHECK ("petty_cash_reconciliations"."difference_paise" = "petty_cash_reconciliations"."counted_paise" - "petty_cash_reconciliations"."expected_paise"),
	CONSTRAINT "petty_cash_reconciliations_voucher_consistency" CHECK (("petty_cash_reconciliations"."difference_paise" = 0 and "petty_cash_reconciliations"."voucher_id" is null) or ("petty_cash_reconciliations"."difference_paise" <> 0 and "petty_cash_reconciliations"."voucher_id" is not null and "petty_cash_reconciliations"."adjustment_ledger_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_fund_id_petty_cash_funds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."petty_cash_funds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_source_ledger_id_ledgers_id_fk" FOREIGN KEY ("source_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_expense_ledger_id_ledgers_id_fk" FOREIGN KEY ("expense_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_custodian_id_parties_id_fk" FOREIGN KEY ("custodian_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ADD CONSTRAINT "petty_cash_reconciliations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ADD CONSTRAINT "petty_cash_reconciliations_fund_id_petty_cash_funds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."petty_cash_funds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ADD CONSTRAINT "petty_cash_reconciliations_adjustment_ledger_id_ledgers_id_fk" FOREIGN KEY ("adjustment_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ADD CONSTRAINT "petty_cash_reconciliations_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_reconciliations" ADD CONSTRAINT "petty_cash_reconciliations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "petty_cash_entries_company_number_key" ON "petty_cash_entries" USING btree ("company_id","entry_number");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_fund_date_idx" ON "petty_cash_entries" USING btree ("fund_id","entry_date");--> statement-breakpoint
CREATE UNIQUE INDEX "petty_cash_funds_company_name_key" ON "petty_cash_funds" USING btree ("company_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "petty_cash_funds_company_ledger_key" ON "petty_cash_funds" USING btree ("company_id","ledger_id");--> statement-breakpoint
CREATE INDEX "petty_cash_funds_custodian_idx" ON "petty_cash_funds" USING btree ("custodian_id");--> statement-breakpoint
CREATE UNIQUE INDEX "petty_cash_reconciliations_company_number_key" ON "petty_cash_reconciliations" USING btree ("company_id","reconciliation_number");--> statement-breakpoint
CREATE INDEX "petty_cash_reconciliations_fund_date_idx" ON "petty_cash_reconciliations" USING btree ("fund_id","count_date");--> statement-breakpoint
CREATE POLICY "petty_cash_entries_company_isolation" ON "petty_cash_entries" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "petty_cash_funds_company_isolation" ON "petty_cash_funds" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "petty_cash_reconciliations_company_isolation" ON "petty_cash_reconciliations" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_petty_cash_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'pettyCashFunds', OLD."fund_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'pettyCashFunds', NEW."fund_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "petty_cash_funds_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "petty_cash_funds" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('pettyCashFunds');--> statement-breakpoint
CREATE TRIGGER "petty_cash_entries_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "petty_cash_entries" FOR EACH ROW EXECUTE FUNCTION "sync_change_petty_cash_child_row"();--> statement-breakpoint
CREATE TRIGGER "petty_cash_reconciliations_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "petty_cash_reconciliations" FOR EACH ROW EXECUTE FUNCTION "sync_change_petty_cash_child_row"();