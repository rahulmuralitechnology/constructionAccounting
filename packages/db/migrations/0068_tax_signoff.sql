CREATE TABLE "tax_config_signoffs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"ca_name" text NOT NULL,
	"ca_membership_number" text DEFAULT '' NOT NULL,
	"review_date" date NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"signed_off_by" uuid NOT NULL,
	"signed_off_by_name" text NOT NULL,
	"signed_off_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_config_signoffs_ca_name_non_empty" CHECK (length(btrim("tax_config_signoffs"."ca_name")) > 0)
);
--> statement-breakpoint
ALTER TABLE "tax_config_signoffs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tax_config_signoffs" ADD CONSTRAINT "tax_config_signoffs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_config_signoffs" ADD CONSTRAINT "tax_config_signoffs_signed_off_by_users_id_fk" FOREIGN KEY ("signed_off_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tax_config_signoffs_company_signed_at_idx" ON "tax_config_signoffs" USING btree ("company_id","signed_off_at");--> statement-breakpoint
CREATE POLICY "tax_config_signoffs_company_isolation" ON "tax_config_signoffs" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);