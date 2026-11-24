CREATE TABLE "reimbursement_payment_claims" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"reimbursement_id" uuid NOT NULL,
	"claim_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reimbursement_payment_claims_positive" CHECK ("reimbursement_payment_claims"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "reimbursement_payment_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reimbursement_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"reimbursement_number" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"mode" "payment_mode" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"paid_from_ledger_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reimbursement_payments_positive" CHECK ("reimbursement_payments"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reimbursement_payment_claims" ADD CONSTRAINT "reimbursement_payment_claims_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payment_claims" ADD CONSTRAINT "reimbursement_payment_claims_reimbursement_id_reimbursement_payments_id_fk" FOREIGN KEY ("reimbursement_id") REFERENCES "public"."reimbursement_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payment_claims" ADD CONSTRAINT "reimbursement_payment_claims_claim_id_expense_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."expense_claims"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ADD CONSTRAINT "reimbursement_payments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ADD CONSTRAINT "reimbursement_payments_employee_id_parties_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ADD CONSTRAINT "reimbursement_payments_paid_from_ledger_id_ledgers_id_fk" FOREIGN KEY ("paid_from_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ADD CONSTRAINT "reimbursement_payments_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursement_payments" ADD CONSTRAINT "reimbursement_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reimbursement_payment_claims_claim_key" ON "reimbursement_payment_claims" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "reimbursement_payment_claims_reimbursement_idx" ON "reimbursement_payment_claims" USING btree ("reimbursement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reimbursement_payments_company_number_key" ON "reimbursement_payments" USING btree ("company_id","reimbursement_number");--> statement-breakpoint
CREATE INDEX "reimbursement_payments_employee_idx" ON "reimbursement_payments" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "reimbursement_payments_company_date_idx" ON "reimbursement_payments" USING btree ("company_id","payment_date");--> statement-breakpoint
CREATE POLICY "reimbursement_payment_claims_company_isolation" ON "reimbursement_payment_claims" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "reimbursement_payments_company_isolation" ON "reimbursement_payments" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_change_reimbursement_payment_claim_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'reimbursementPayments', OLD."reimbursement_id", 'update');
    PERFORM "emit_sync_change"(OLD."company_id", 'expenseClaims', OLD."claim_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'reimbursementPayments', NEW."reimbursement_id", 'update');
  PERFORM "emit_sync_change"(NEW."company_id", 'expenseClaims', NEW."claim_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "reimbursement_payments_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "reimbursement_payments" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('reimbursementPayments');--> statement-breakpoint
CREATE TRIGGER "reimbursement_payment_claims_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "reimbursement_payment_claims" FOR EACH ROW EXECUTE FUNCTION "sync_change_reimbursement_payment_claim_row"();