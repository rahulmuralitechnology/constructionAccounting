CREATE EXTENSION IF NOT EXISTS "pg_trgm";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "btree_gin";--> statement-breakpoint
CREATE INDEX "bills_company_search_trgm_idx" ON "bills" USING gin ("company_id","supplier_invoice_number" gin_trgm_ops,"narration" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "dimension_values_company_search_trgm_idx" ON "dimension_values" USING gin ("company_id","code" gin_trgm_ops,"name" gin_trgm_ops,"location" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "invoices_company_search_trgm_idx" ON "invoices" USING gin ("company_id","invoice_number" gin_trgm_ops,"narration" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "parties_company_search_trgm_idx" ON "parties" USING gin ("company_id","code" gin_trgm_ops,"name" gin_trgm_ops,"contact_name" gin_trgm_ops,"gstin" gin_trgm_ops,"pan" gin_trgm_ops,"phone" gin_trgm_ops,"email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "projects_company_search_trgm_idx" ON "projects" USING gin ("company_id","code" gin_trgm_ops,"name" gin_trgm_ops,"location" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "vouchers_company_search_trgm_idx" ON "vouchers" USING gin ("company_id","number" gin_trgm_ops,"narration" gin_trgm_ops);