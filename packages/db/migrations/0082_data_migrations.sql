CREATE TYPE "public"."migration_source_format" AS ENUM('excel_workbook', 'tally_xml');--> statement-breakpoint
CREATE TABLE "migration_batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"financial_year_id" uuid NOT NULL,
	"source_format" "migration_source_format" NOT NULL,
	"source_file_name" text NOT NULL,
	"imported_ledgers_count" integer DEFAULT 0 NOT NULL,
	"imported_parties_count" integer DEFAULT 0 NOT NULL,
	"imported_projects_count" integer DEFAULT 0 NOT NULL,
	"imported_opening_rows_count" integer DEFAULT 0 NOT NULL,
	"imported_vouchers_count" integer DEFAULT 0 NOT NULL,
	"source_summary" jsonb NOT NULL,
	"reconciled" boolean DEFAULT false NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "migration_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "migration_batches" ADD CONSTRAINT "migration_batches_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_batches" ADD CONSTRAINT "migration_batches_financial_year_id_financial_years_id_fk" FOREIGN KEY ("financial_year_id") REFERENCES "public"."financial_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_batches" ADD CONSTRAINT "migration_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "migration_batches_company_created_idx" ON "migration_batches" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE POLICY "migration_batches_company_isolation" ON "migration_batches" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);