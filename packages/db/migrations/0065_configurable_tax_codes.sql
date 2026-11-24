CREATE TYPE "public"."tax_type" AS ENUM('gst', 'other');--> statement-breakpoint
CREATE TABLE "tax_code_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"tax_code_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"rate_bp" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_code_rates_range" CHECK ("tax_code_rates"."rate_bp" >= 0 and "tax_code_rates"."rate_bp" <= 10000)
);
--> statement-breakpoint
ALTER TABLE "tax_code_rates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"tax_type" "tax_type" DEFAULT 'gst' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_codes_code_non_empty" CHECK (length(btrim("tax_codes"."code")) > 0),
	CONSTRAINT "tax_codes_name_non_empty" CHECK (length(btrim("tax_codes"."name")) > 0)
);
--> statement-breakpoint
ALTER TABLE "tax_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "tax_rate_bp" integer;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD COLUMN "default_tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "tax_rate_bp" integer;--> statement-breakpoint
ALTER TABLE "ledgers" ADD COLUMN "default_tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "materials" ADD COLUMN "default_tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "tax_rate_bp" integer;--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "default_tax_code_id" uuid;--> statement-breakpoint
ALTER TABLE "tax_code_rates" ADD CONSTRAINT "tax_code_rates_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_code_rates" ADD CONSTRAINT "tax_code_rates_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_code_rates" ADD CONSTRAINT "tax_code_rates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_codes" ADD CONSTRAINT "tax_codes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_codes" ADD CONSTRAINT "tax_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tax_code_rates_code_effective_key" ON "tax_code_rates" USING btree ("tax_code_id","effective_from");--> statement-breakpoint
CREATE INDEX "tax_code_rates_company_code_idx" ON "tax_code_rates" USING btree ("company_id","tax_code_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "tax_codes_company_lower_code_key" ON "tax_codes" USING btree ("company_id",lower("code"));--> statement-breakpoint
CREATE INDEX "tax_codes_company_active_idx" ON "tax_codes" USING btree ("company_id","active");--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_default_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("default_tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledgers" ADD CONSTRAINT "ledgers_default_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("default_tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_default_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("default_tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("default_tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_tax_rate_bp_valid" CHECK ("bill_lines"."tax_rate_bp" is null or ("bill_lines"."tax_rate_bp" >= 0 and "bill_lines"."tax_rate_bp" <= 10000));--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tax_rate_bp_valid" CHECK ("invoice_lines"."tax_rate_bp" is null or ("invoice_lines"."tax_rate_bp" >= 0 and "invoice_lines"."tax_rate_bp" <= 10000));--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_tax_rate_bp_valid" CHECK ("office_expenses"."tax_rate_bp" is null or ("office_expenses"."tax_rate_bp" >= 0 and "office_expenses"."tax_rate_bp" <= 10000));--> statement-breakpoint
CREATE POLICY "tax_code_rates_company_isolation" ON "tax_code_rates" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tax_codes_company_isolation" ON "tax_codes" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);