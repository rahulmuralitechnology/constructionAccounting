CREATE TYPE "public"."document_template_type" AS ENUM('invoice', 'quotation', 'purchase_order', 'voucher', 'expense_claim');--> statement-breakpoint
CREATE TABLE "document_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"document_type" "document_template_type" NOT NULL,
	"title" text NOT NULL,
	"header_note" text DEFAULT '' NOT NULL,
	"logo_file_name" text DEFAULT '' NOT NULL,
	"logo_content_type" text DEFAULT '' NOT NULL,
	"logo_base64" text DEFAULT '' NOT NULL,
	"fields" jsonb NOT NULL,
	"terms_and_conditions" text DEFAULT '' NOT NULL,
	"footer_note" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "document_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_templates_company_type_key" ON "document_templates" USING btree ("company_id","document_type");--> statement-breakpoint
CREATE POLICY "document_templates_company_isolation" ON "document_templates" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);