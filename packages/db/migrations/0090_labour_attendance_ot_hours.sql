ALTER TABLE "labour_attendance" ALTER COLUMN "hours_centi" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "labour_attendance" DROP CONSTRAINT IF EXISTS "labour_attendance_hours_positive";--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_hours_non_negative" CHECK ("labour_attendance"."hours_centi" >= 0);--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "ot_rate_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_ot_rate_non_negative" CHECK ("labour_attendance"."ot_rate_paise" >= 0);--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "billed_ot_bill_line_id" uuid;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_billed_ot_bill_line_id_bill_lines_id_fk" FOREIGN KEY ("billed_ot_bill_line_id") REFERENCES "public"."bill_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labour_attendance_billed_ot_line_idx" ON "labour_attendance" USING btree ("billed_ot_bill_line_id");
