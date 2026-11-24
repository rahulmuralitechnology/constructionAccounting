CREATE TABLE "voucher_number_series" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"financial_year_id" uuid NOT NULL,
	"voucher_type" "voucher_type" NOT NULL,
	"prefix" text NOT NULL,
	"padding" smallint NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voucher_number_series_next_positive" CHECK ("voucher_number_series"."next_number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "voucher_number_series" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "voucher_number_series" ADD CONSTRAINT "voucher_number_series_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_number_series" ADD CONSTRAINT "voucher_number_series_financial_year_id_financial_years_id_fk" FOREIGN KEY ("financial_year_id") REFERENCES "public"."financial_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "voucher_number_series_key" ON "voucher_number_series" USING btree ("company_id","financial_year_id","voucher_type");--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_company_number_key" ON "vouchers" USING btree ("company_id","number") WHERE "vouchers"."number" is not null;--> statement-breakpoint
CREATE POLICY "voucher_number_series_company_isolation" ON "voucher_number_series" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);