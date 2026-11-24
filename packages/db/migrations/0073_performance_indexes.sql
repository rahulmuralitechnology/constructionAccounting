CREATE EXTENSION IF NOT EXISTS "pg_trgm";--> statement-breakpoint
CREATE INDEX "bill_lines_bill_idx" ON "bill_lines" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bill_lines_project_idx" ON "bill_lines" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "bill_lines_company_project_idx" ON "bill_lines" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "bills_company_status_invoice_date_idx" ON "bills" USING btree ("company_id","status","invoice_date");--> statement-breakpoint
CREATE INDEX "bills_company_invoice_date_created_idx" ON "bills" USING btree ("company_id","invoice_date","created_at");--> statement-breakpoint
CREATE INDEX "bills_voucher_idx" ON "bills" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "bills_supplier_invoice_trgm_idx" ON "bills" USING gin ("supplier_invoice_number" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "bills_narration_trgm_idx" ON "bills" USING gin ("narration" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "dimension_values_name_trgm_idx" ON "dimension_values" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "dimension_values_code_trgm_idx" ON "dimension_values" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "dimension_values_location_trgm_idx" ON "dimension_values" USING gin ("location" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "expense_claims_company_status_date_idx" ON "expense_claims" USING btree ("company_id","status","from_date");--> statement-breakpoint
CREATE INDEX "expense_claims_project_idx" ON "expense_claims" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "invoice_lines_invoice_idx" ON "invoice_lines" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_company_status_invoice_date_idx" ON "invoices" USING btree ("company_id","status","invoice_date");--> statement-breakpoint
CREATE INDEX "invoices_company_invoice_date_number_idx" ON "invoices" USING btree ("company_id","invoice_date","invoice_number");--> statement-breakpoint
CREATE INDEX "invoices_project_idx" ON "invoices" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "invoices_voucher_idx" ON "invoices" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "invoices_number_trgm_idx" ON "invoices" USING gin ("invoice_number" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "invoices_narration_trgm_idx" ON "invoices" USING gin ("narration" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "office_expenses_company_status_date_idx" ON "office_expenses" USING btree ("company_id","status","expense_date");--> statement-breakpoint
CREATE INDEX "office_expenses_project_idx" ON "office_expenses" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "opening_balances_year_ledger_idx" ON "opening_balances" USING btree ("financial_year_id","ledger_id");--> statement-breakpoint
CREATE INDEX "opening_balances_company_year_idx" ON "opening_balances" USING btree ("company_id","financial_year_id");--> statement-breakpoint
CREATE INDEX "parties_name_trgm_idx" ON "parties" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_code_trgm_idx" ON "parties" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_contact_trgm_idx" ON "parties" USING gin ("contact_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_gstin_trgm_idx" ON "parties" USING gin ("gstin" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_pan_trgm_idx" ON "parties" USING gin ("pan" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_phone_trgm_idx" ON "parties" USING gin ("phone" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_email_trgm_idx" ON "parties" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "petty_cash_entries_fund_idx" ON "petty_cash_entries" USING btree ("fund_id");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_company_type_date_idx" ON "petty_cash_entries" USING btree ("company_id","entry_type","entry_date");--> statement-breakpoint
CREATE INDEX "petty_cash_entries_project_idx" ON "petty_cash_entries" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "projects_name_trgm_idx" ON "projects" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "projects_code_trgm_idx" ON "projects" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "projects_location_trgm_idx" ON "projects" USING gin ("location" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "user_alert_preferences_user_idx" ON "user_alert_preferences" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "voucher_lines_voucher_idx" ON "voucher_lines" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "voucher_lines_company_ledger_idx" ON "voucher_lines" USING btree ("company_id","ledger_id");--> statement-breakpoint
CREATE INDEX "voucher_lines_company_project_idx" ON "voucher_lines" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "vouchers_company_status_date_idx" ON "vouchers" USING btree ("company_id","status","voucher_date");--> statement-breakpoint
CREATE INDEX "vouchers_company_date_created_idx" ON "vouchers" USING btree ("company_id","voucher_date","created_at");--> statement-breakpoint
CREATE INDEX "vouchers_number_trgm_idx" ON "vouchers" USING gin ("number" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "vouchers_narration_trgm_idx" ON "vouchers" USING gin ("narration" gin_trgm_ops);