CREATE TYPE "public"."netting_status" AS ENUM('draft', 'submitted', 'approved', 'rejected', 'posted');--> statement-breakpoint
ALTER TYPE "public"."approval_document_type" ADD VALUE 'netting';--> statement-breakpoint
CREATE TABLE "party_nettings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"netting_number" text NOT NULL,
	"party_id" uuid NOT NULL,
	"netting_date" date NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" "netting_status" DEFAULT 'draft' NOT NULL,
	"bill_id" uuid,
	"payable_voucher_id" uuid,
	"payable_ledger_id" uuid NOT NULL,
	"invoice_id" uuid,
	"receivable_voucher_id" uuid,
	"receivable_ledger_id" uuid NOT NULL,
	"voucher_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_nettings_positive" CHECK ("party_nettings"."amount_paise" > 0),
	CONSTRAINT "party_nettings_payable_source" CHECK (("party_nettings"."bill_id" is not null and "party_nettings"."payable_voucher_id" is null) or ("party_nettings"."bill_id" is null and "party_nettings"."payable_voucher_id" is not null)),
	CONSTRAINT "party_nettings_receivable_source" CHECK (("party_nettings"."invoice_id" is not null and "party_nettings"."receivable_voucher_id" is null) or ("party_nettings"."invoice_id" is null and "party_nettings"."receivable_voucher_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "party_nettings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_payable_voucher_id_vouchers_id_fk" FOREIGN KEY ("payable_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_payable_ledger_id_ledgers_id_fk" FOREIGN KEY ("payable_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_receivable_voucher_id_vouchers_id_fk" FOREIGN KEY ("receivable_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_receivable_ledger_id_ledgers_id_fk" FOREIGN KEY ("receivable_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_nettings" ADD CONSTRAINT "party_nettings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "party_nettings_company_number_key" ON "party_nettings" USING btree ("company_id","netting_number");--> statement-breakpoint
CREATE INDEX "party_nettings_party_idx" ON "party_nettings" USING btree ("party_id");--> statement-breakpoint
CREATE INDEX "party_nettings_bill_idx" ON "party_nettings" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "party_nettings_invoice_idx" ON "party_nettings" USING btree ("invoice_id");--> statement-breakpoint
CREATE POLICY "party_nettings_company_isolation" ON "party_nettings" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);