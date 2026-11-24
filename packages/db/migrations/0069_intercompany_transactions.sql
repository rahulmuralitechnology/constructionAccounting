CREATE TYPE "public"."intercompany_status" AS ENUM('draft', 'submitted', 'approved', 'rejected', 'posted');--> statement-breakpoint
CREATE TYPE "public"."intercompany_type" AS ENUM('shared_expense', 'loan', 'transfer', 'charge');--> statement-breakpoint
CREATE TABLE "intercompany_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL,
	"txn_date" date NOT NULL,
	"txn_type" "intercompany_type" NOT NULL,
	"status" "intercompany_status" DEFAULT 'draft' NOT NULL,
	"source_company_id" uuid NOT NULL,
	"target_company_id" uuid NOT NULL,
	"total_amount_paise" bigint NOT NULL,
	"allocated_amount_paise" bigint NOT NULL,
	"source_primary_ledger_id" uuid NOT NULL,
	"source_settlement_ledger_id" uuid,
	"source_intercompany_ledger_id" uuid NOT NULL,
	"target_primary_ledger_id" uuid NOT NULL,
	"target_intercompany_ledger_id" uuid NOT NULL,
	"source_voucher_id" uuid,
	"target_voucher_id" uuid,
	"narration" text DEFAULT '' NOT NULL,
	"rejection_reason" text DEFAULT '' NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"posted_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intercompany_transactions_distinct_companies" CHECK ("intercompany_transactions"."source_company_id" <> "intercompany_transactions"."target_company_id"),
	CONSTRAINT "intercompany_transactions_amounts_positive" CHECK ("intercompany_transactions"."total_amount_paise" > 0 and "intercompany_transactions"."allocated_amount_paise" > 0 and "intercompany_transactions"."allocated_amount_paise" <= "intercompany_transactions"."total_amount_paise"),
	CONSTRAINT "intercompany_transactions_allocation_type_rule" CHECK ("intercompany_transactions"."txn_type" = 'shared_expense' or "intercompany_transactions"."allocated_amount_paise" = "intercompany_transactions"."total_amount_paise"),
	CONSTRAINT "intercompany_transactions_settlement_required" CHECK ("intercompany_transactions"."txn_type" = 'charge' or "intercompany_transactions"."source_settlement_ledger_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_source_company_id_companies_id_fk" FOREIGN KEY ("source_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_target_company_id_companies_id_fk" FOREIGN KEY ("target_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_source_primary_ledger_id_ledgers_id_fk" FOREIGN KEY ("source_primary_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_source_settlement_ledger_id_ledgers_id_fk" FOREIGN KEY ("source_settlement_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_source_intercompany_ledger_id_ledgers_id_fk" FOREIGN KEY ("source_intercompany_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_target_primary_ledger_id_ledgers_id_fk" FOREIGN KEY ("target_primary_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_target_intercompany_ledger_id_ledgers_id_fk" FOREIGN KEY ("target_intercompany_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_source_voucher_id_vouchers_id_fk" FOREIGN KEY ("source_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_target_voucher_id_vouchers_id_fk" FOREIGN KEY ("target_voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ADD CONSTRAINT "intercompany_transactions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "intercompany_transactions_doc_number_key" ON "intercompany_transactions" USING btree ("document_number");--> statement-breakpoint
CREATE INDEX "intercompany_transactions_source_company_idx" ON "intercompany_transactions" USING btree ("source_company_id","txn_date");--> statement-breakpoint
CREATE INDEX "intercompany_transactions_target_company_idx" ON "intercompany_transactions" USING btree ("target_company_id","txn_date");--> statement-breakpoint
CREATE INDEX "intercompany_transactions_status_idx" ON "intercompany_transactions" USING btree ("status");