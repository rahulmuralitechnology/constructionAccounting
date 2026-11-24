CREATE TABLE "tds_sections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"section" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"rate_bp" integer NOT NULL,
	"single_bill_threshold_paise" bigint DEFAULT 0 NOT NULL,
	"annual_threshold_paise" bigint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tds_sections_section_non_empty" CHECK (length(btrim("tds_sections"."section")) > 0),
	CONSTRAINT "tds_sections_rate_bp_range" CHECK ("tds_sections"."rate_bp" >= 0 and "tds_sections"."rate_bp" <= 3000),
	CONSTRAINT "tds_sections_thresholds_non_negative" CHECK ("tds_sections"."single_bill_threshold_paise" >= 0 and "tds_sections"."annual_threshold_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tds_sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "default_tds_section" text;--> statement-breakpoint
ALTER TABLE "tds_sections" ADD CONSTRAINT "tds_sections_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_sections" ADD CONSTRAINT "tds_sections_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tds_sections_company_upper_section_key" ON "tds_sections" USING btree ("company_id",upper("section"));--> statement-breakpoint
CREATE INDEX "tds_sections_company_active_idx" ON "tds_sections" USING btree ("company_id","active");--> statement-breakpoint
CREATE POLICY "tds_sections_company_isolation" ON "tds_sections" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);