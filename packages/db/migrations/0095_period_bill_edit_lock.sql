ALTER TYPE "public"."alert_type" ADD VALUE IF NOT EXISTS 'period_bill_unlock_request';--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_edit_lock_status" text DEFAULT 'locked' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlock_requested_by" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlock_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlock_request_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlocked_by" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_unlock_decision_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_period_unlock_requested_by_users_id_fk" FOREIGN KEY ("period_unlock_requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_period_unlocked_by_users_id_fk" FOREIGN KEY ("period_unlocked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_period_edit_lock_status_valid" CHECK ("invoices"."period_edit_lock_status" in ('locked', 'unlock_requested', 'unlocked'));--> statement-breakpoint
CREATE INDEX "invoices_period_unlock_requested_idx" ON "invoices" USING btree ("company_id","period_edit_lock_status") WHERE "invoices"."billing_mode" = 'project_period' AND "invoices"."period_edit_lock_status" = 'unlock_requested';
