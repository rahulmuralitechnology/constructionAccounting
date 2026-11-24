CREATE TABLE "advance_returns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"advance_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"return_date" date NOT NULL,
	"amount_paise" bigint NOT NULL,
	"mode" "payment_mode" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"deposited_to_ledger_id" uuid NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "advance_returns_positive" CHECK ("advance_returns"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "advance_returns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "advance_settlements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"advance_id" uuid NOT NULL,
	"claim_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"applied_paise" bigint NOT NULL,
	"return_due_paise" bigint DEFAULT 0 NOT NULL,
	"reimbursement_payable_paise" bigint DEFAULT 0 NOT NULL,
	"voucher_id" uuid NOT NULL,
	"settled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "advance_settlements_amounts" CHECK ("advance_settlements"."applied_paise" > 0 and "advance_settlements"."return_due_paise" >= 0 and "advance_settlements"."reimbursement_payable_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "advance_settlements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_advance_id_employee_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."employee_advances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_employee_id_parties_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_deposited_to_ledger_id_ledgers_id_fk" FOREIGN KEY ("deposited_to_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_returns" ADD CONSTRAINT "advance_returns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_advance_id_employee_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."employee_advances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_claim_id_expense_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."expense_claims"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_employee_id_parties_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_settlements" ADD CONSTRAINT "advance_settlements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advance_returns_advance_idx" ON "advance_returns" USING btree ("advance_id");--> statement-breakpoint
CREATE INDEX "advance_returns_employee_idx" ON "advance_returns" USING btree ("employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "advance_settlements_claim_key" ON "advance_settlements" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "advance_settlements_advance_idx" ON "advance_settlements" USING btree ("advance_id");--> statement-breakpoint
CREATE INDEX "advance_settlements_employee_idx" ON "advance_settlements" USING btree ("employee_id");--> statement-breakpoint
CREATE POLICY "advance_returns_company_isolation" ON "advance_returns" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "advance_settlements_company_isolation" ON "advance_settlements" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_advance_settlement_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'employeeAdvances', OLD."advance_id", 'update');
    PERFORM "emit_sync_change"(OLD."company_id", 'expenseClaims', OLD."claim_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'employeeAdvances', NEW."advance_id", 'update');
  PERFORM "emit_sync_change"(NEW."company_id", 'expenseClaims', NEW."claim_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_advance_return_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'employeeAdvances', OLD."advance_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'employeeAdvances', NEW."advance_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "advance_settlements_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "advance_settlements" FOR EACH ROW EXECUTE FUNCTION "sync_change_advance_settlement_row"();--> statement-breakpoint
CREATE TRIGGER "advance_returns_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "advance_returns" FOR EACH ROW EXECUTE FUNCTION "sync_change_advance_return_row"();