ALTER TABLE "labour_attendance" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "billed_bill_id" uuid;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_billed_bill_id_bills_id_fk" FOREIGN KEY ("billed_bill_id") REFERENCES "public"."bills"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labour_attendance_billed_idx" ON "labour_attendance" USING btree ("billed_bill_id");--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_status_valid" CHECK ("labour_attendance"."status" in ('pending', 'approved'));--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_billed_requires_approval" CHECK ("labour_attendance"."billed_bill_id" is null or "labour_attendance"."status" = 'approved');