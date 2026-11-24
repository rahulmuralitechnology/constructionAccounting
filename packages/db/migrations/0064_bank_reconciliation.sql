CREATE TYPE "public"."bank_statement_format" AS ENUM('generic', 'hdfc', 'icici', 'sbi');--> statement-breakpoint
CREATE TYPE "public"."bank_statement_line_status" AS ENUM('unmatched', 'matched', 'adjusted');--> statement-breakpoint
CREATE TABLE "bank_statement_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"bank_account_id" uuid NOT NULL,
	"format" "bank_statement_format" NOT NULL,
	"file_name" text NOT NULL,
	"statement_from" date NOT NULL,
	"statement_to" date NOT NULL,
	"closing_balance_paise" bigint,
	"line_count" integer NOT NULL,
	"imported_by" uuid NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_statement_imports_date_range" CHECK ("bank_statement_imports"."statement_from" <= "bank_statement_imports"."statement_to"),
	CONSTRAINT "bank_statement_imports_line_count_positive" CHECK ("bank_statement_imports"."line_count" > 0)
);
--> statement-breakpoint
ALTER TABLE "bank_statement_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bank_statement_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"bank_account_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"txn_date" date NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"debit_paise" bigint DEFAULT 0 NOT NULL,
	"credit_paise" bigint DEFAULT 0 NOT NULL,
	"balance_paise" bigint,
	"status" "bank_statement_line_status" DEFAULT 'unmatched' NOT NULL,
	"matched_voucher_id" uuid,
	"matched_voucher_line_id" uuid,
	"adjustment_voucher_id" uuid,
	"matched_by" uuid,
	"matched_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "bank_statement_lines_one_side" CHECK ("bank_statement_lines"."debit_paise" >= 0 and "bank_statement_lines"."credit_paise" >= 0 and (("bank_statement_lines"."debit_paise" > 0) <> ("bank_statement_lines"."credit_paise" > 0)))
);
--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_bank_account_id_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_imports" ADD CONSTRAINT "bank_statement_imports_imported_by_users_id_fk" FOREIGN KEY ("imported_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_import_id_bank_statement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."bank_statement_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_bank_account_id_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_matched_voucher_id_vouchers_id_fk" FOREIGN KEY ("matched_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_matched_voucher_line_id_voucher_lines_id_fk" FOREIGN KEY ("matched_voucher_line_id") REFERENCES "public"."voucher_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_adjustment_voucher_id_vouchers_id_fk" FOREIGN KEY ("adjustment_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_matched_by_users_id_fk" FOREIGN KEY ("matched_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_statement_imports_account_idx" ON "bank_statement_imports" USING btree ("company_id","bank_account_id","imported_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_statement_lines_import_line_key" ON "bank_statement_lines" USING btree ("import_id","line_no");--> statement-breakpoint
CREATE INDEX "bank_statement_lines_account_status_idx" ON "bank_statement_lines" USING btree ("company_id","bank_account_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_statement_lines_matched_voucher_line_key" ON "bank_statement_lines" USING btree ("matched_voucher_line_id") WHERE "bank_statement_lines"."matched_voucher_line_id" is not null;--> statement-breakpoint
CREATE POLICY "bank_statement_imports_company_isolation" ON "bank_statement_imports" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "bank_statement_lines_company_isolation" ON "bank_statement_lines" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);