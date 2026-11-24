CREATE TYPE "public"."recurring_bill_action" AS ENUM('draft', 'reminder');--> statement-breakpoint
CREATE TYPE "public"."recurring_bill_category" AS ENUM('rent', 'utilities', 'subscription', 'other');--> statement-breakpoint
CREATE TYPE "public"."recurring_frequency" AS ENUM('monthly', 'quarterly', 'yearly');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'generate';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'skip';--> statement-breakpoint
CREATE TABLE "recurring_bills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" "recurring_bill_category" NOT NULL,
	"party_id" uuid NOT NULL,
	"ledger_id" uuid NOT NULL,
	"project_id" uuid,
	"description" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"tax_rate" integer NOT NULL,
	"frequency" "recurring_frequency" NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"action" "recurring_bill_action" NOT NULL,
	"reminder_days" integer DEFAULT 0 NOT NULL,
	"next_index" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_bills_positive" CHECK ("recurring_bills"."amount_paise" > 0 and "recurring_bills"."next_index" >= 0),
	CONSTRAINT "recurring_bills_end_after_start" CHECK ("recurring_bills"."end_date" is null or "recurring_bills"."end_date" >= "recurring_bills"."start_date")
);
--> statement-breakpoint
ALTER TABLE "recurring_bills" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "recurring_bill_id" uuid;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "recurring_index" integer;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recurring_bills_party_idx" ON "recurring_bills" USING btree ("party_id");--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_recurring_bill_id_recurring_bills_id_fk" FOREIGN KEY ("recurring_bill_id") REFERENCES "public"."recurring_bills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bills_recurring_occurrence_key" ON "bills" USING btree ("recurring_bill_id","recurring_index");--> statement-breakpoint
CREATE POLICY "recurring_bills_company_isolation" ON "recurring_bills" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);