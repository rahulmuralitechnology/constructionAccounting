CREATE TABLE "payable_retention_releases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"release_date" date NOT NULL,
	"amount_paise" bigint NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payable_retention_releases_positive" CHECK ("payable_retention_releases"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "payable_retention_releases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "advance_recovery_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "retention_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "recovery_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "other_deduction_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "other_deduction_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "deductions_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "retention_ledger_id" uuid;--> statement-breakpoint
ALTER TABLE "payable_retention_releases" ADD CONSTRAINT "payable_retention_releases_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payable_retention_releases" ADD CONSTRAINT "payable_retention_releases_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payable_retention_releases" ADD CONSTRAINT "payable_retention_releases_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payable_retention_releases" ADD CONSTRAINT "payable_retention_releases_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payable_retention_releases_bill_idx" ON "payable_retention_releases" USING btree ("bill_id");--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_retention_ledger_id_ledgers_id_fk" FOREIGN KEY ("retention_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_deductions_valid" CHECK ("bills"."advance_recovery_paise" >= 0 and "bills"."retention_paise" >= 0 and "bills"."recovery_paise" >= 0 and "bills"."other_deduction_paise" >= 0 and "bills"."deductions_paise" = "bills"."advance_recovery_paise" + "bills"."retention_paise" + "bills"."recovery_paise" + "bills"."other_deduction_paise" and "bills"."deductions_paise" + "bills"."tds_paise" <= "bills"."total_paise");--> statement-breakpoint
CREATE POLICY "payable_retention_releases_company_isolation" ON "payable_retention_releases" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);