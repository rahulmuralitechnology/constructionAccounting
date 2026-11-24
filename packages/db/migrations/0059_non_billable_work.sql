ALTER TABLE "equipment_hires" ADD COLUMN "is_billable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "is_billable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "material_movements" ADD COLUMN "is_billable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "material_movements" ADD COLUMN "billed_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_movements" ADD CONSTRAINT "material_movements_billed_invoice_id_invoices_id_fk" FOREIGN KEY ("billed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "equipment_hires_billed_invoice_idx" ON "equipment_hires" USING btree ("billed_invoice_id");--> statement-breakpoint
CREATE INDEX "material_movements_billed_invoice_idx" ON "material_movements" USING btree ("billed_invoice_id");--> statement-breakpoint
ALTER TABLE "equipment_hires" ADD CONSTRAINT "equipment_hires_billed_requires_billable" CHECK ("equipment_hires"."billed_invoice_id" is null or "equipment_hires"."is_billable" = true);--> statement-breakpoint
ALTER TABLE "material_movements" ADD CONSTRAINT "material_movements_billable_issue_only" CHECK ("material_movements"."kind" = 'issue' or ("material_movements"."is_billable" = false and "material_movements"."billed_invoice_id" is null));--> statement-breakpoint
ALTER TABLE "material_movements" ADD CONSTRAINT "material_movements_billed_requires_billable" CHECK ("material_movements"."billed_invoice_id" is null or ("material_movements"."kind" = 'issue' and "material_movements"."is_billable" = true));