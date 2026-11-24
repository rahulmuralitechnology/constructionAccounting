CREATE TYPE "public"."billable_status" AS ENUM('non_billable', 'billable', 'pending_review');--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "billable_status" "billable_status" DEFAULT 'non_billable' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "billable_status" "billable_status" DEFAULT 'non_billable' NOT NULL;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "billable_status" "billable_status" DEFAULT 'non_billable' NOT NULL;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_client_id_parties_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_client_id_parties_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_client_id_parties_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_claims_billable_idx" ON "expense_claims" USING btree ("company_id","billable_status");--> statement-breakpoint
CREATE INDEX "expense_claims_client_idx" ON "expense_claims" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "expense_claims_billed_invoice_idx" ON "expense_claims" USING btree ("billed_invoice_id");--> statement-breakpoint
CREATE INDEX "office_expenses_billable_idx" ON "office_expenses" USING btree ("company_id","billable_status");--> statement-breakpoint
CREATE INDEX "office_expenses_client_idx" ON "office_expenses" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "office_expenses_billed_invoice_idx" ON "office_expenses" USING btree ("billed_invoice_id");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_billable_idx" ON "petty_cash_entries" USING btree ("company_id","billable_status");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_client_idx" ON "petty_cash_entries" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_billed_invoice_idx" ON "petty_cash_entries" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_billable_requires_links" CHECK ("expense_claims"."billable_status" <> 'billable' or ("expense_claims"."project_id" is not null and "expense_claims"."client_id" is not null));--> statement-breakpoint
ALTER TABLE "office_expenses" ADD CONSTRAINT "office_expenses_billable_requires_links" CHECK ("office_expenses"."billable_status" <> 'billable' or ("office_expenses"."project_id" is not null and "office_expenses"."client_id" is not null));--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD CONSTRAINT "petty_cash_entries_billable_requires_links" CHECK (("petty_cash_entries"."entry_type" = 'expense' and ("petty_cash_entries"."billable_status" <> 'billable' or ("petty_cash_entries"."project_id" is not null and "petty_cash_entries"."client_id" is not null))) or ("petty_cash_entries"."entry_type" <> 'expense' and "petty_cash_entries"."billable_status" = 'non_billable' and "petty_cash_entries"."client_id" is null and "petty_cash_entries"."billed_invoice_id" is null));