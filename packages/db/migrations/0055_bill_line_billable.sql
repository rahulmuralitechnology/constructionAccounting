ALTER TABLE "bill_lines" ADD COLUMN "billable_status" "billable_status" DEFAULT 'non_billable' NOT NULL;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_client_id_parties_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bill_lines_billable_idx" ON "bill_lines" USING btree ("company_id","billable_status");--> statement-breakpoint
CREATE INDEX "bill_lines_client_idx" ON "bill_lines" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "bill_lines_billed_invoice_idx" ON "bill_lines" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_billable_requires_links" CHECK ("bill_lines"."billable_status" <> 'billable' or ("bill_lines"."project_id" is not null and "bill_lines"."client_id" is not null));