CREATE TABLE "account_transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"transfer_number" text NOT NULL,
	"transfer_date" date NOT NULL,
	"from_account_id" uuid NOT NULL,
	"to_account_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"mode" "payment_mode" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_transfers_positive" CHECK ("account_transfers"."amount_paise" > 0),
	CONSTRAINT "account_transfers_distinct_accounts" CHECK ("account_transfers"."from_account_id" <> "account_transfers"."to_account_id")
);
--> statement-breakpoint
ALTER TABLE "account_transfers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_from_account_id_bank_accounts_id_fk" FOREIGN KEY ("from_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_to_account_id_bank_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_transfers_company_number_key" ON "account_transfers" USING btree ("company_id","transfer_number");--> statement-breakpoint
CREATE INDEX "account_transfers_company_date_idx" ON "account_transfers" USING btree ("company_id","transfer_date");--> statement-breakpoint
CREATE INDEX "account_transfers_from_account_idx" ON "account_transfers" USING btree ("from_account_id");--> statement-breakpoint
CREATE INDEX "account_transfers_to_account_idx" ON "account_transfers" USING btree ("to_account_id");--> statement-breakpoint
CREATE INDEX "account_transfers_voucher_idx" ON "account_transfers" USING btree ("voucher_id");--> statement-breakpoint
CREATE POLICY "account_transfers_company_isolation" ON "account_transfers" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);