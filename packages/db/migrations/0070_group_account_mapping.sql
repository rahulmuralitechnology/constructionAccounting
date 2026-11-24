CREATE TYPE "public"."group_report_statement" AS ENUM('pnl', 'balance_sheet');--> statement-breakpoint
CREATE TABLE "group_ledger_mappings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"ledger_id" uuid NOT NULL,
	"group_line_id" uuid NOT NULL,
	"mapped_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_report_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"statement" "group_report_statement" NOT NULL,
	"nature" "ledger_nature" NOT NULL,
	"is_intercompany" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_report_lines_statement_nature_match" CHECK (("group_report_lines"."nature" in ('income', 'expense') and "group_report_lines"."statement" = 'pnl') or ("group_report_lines"."nature" in ('asset', 'liability', 'equity') and "group_report_lines"."statement" = 'balance_sheet'))
);
--> statement-breakpoint
ALTER TABLE "group_ledger_mappings" ADD CONSTRAINT "group_ledger_mappings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_ledger_mappings" ADD CONSTRAINT "group_ledger_mappings_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_ledger_mappings" ADD CONSTRAINT "group_ledger_mappings_group_line_id_group_report_lines_id_fk" FOREIGN KEY ("group_line_id") REFERENCES "public"."group_report_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_ledger_mappings" ADD CONSTRAINT "group_ledger_mappings_mapped_by_users_id_fk" FOREIGN KEY ("mapped_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_ledger_mappings_company_ledger_key" ON "group_ledger_mappings" USING btree ("company_id","ledger_id");--> statement-breakpoint
CREATE INDEX "group_ledger_mappings_line_idx" ON "group_ledger_mappings" USING btree ("group_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_report_lines_code_key" ON "group_report_lines" USING btree ("code");--> statement-breakpoint
CREATE INDEX "group_report_lines_nature_sort_idx" ON "group_report_lines" USING btree ("nature","sort_order");