CREATE TYPE "public"."alert_type" AS ENUM('overdue_receivable', 'overdue_payable', 'pending_approval', 'low_petty_cash', 'budget_overrun');--> statement-breakpoint
CREATE TABLE "user_alert_preferences" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"alert_type" "alert_type" NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"low_petty_cash_percent" integer DEFAULT 20 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_alert_preferences_petty_cash_percent_range" CHECK ("user_alert_preferences"."low_petty_cash_percent" >= 1 and "user_alert_preferences"."low_petty_cash_percent" <= 90)
);
--> statement-breakpoint
ALTER TABLE "user_alert_preferences" ADD CONSTRAINT "user_alert_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_alert_preferences_user_type_key" ON "user_alert_preferences" USING btree ("user_id","alert_type");--> statement-breakpoint
CREATE INDEX "bills_company_status_due_idx" ON "bills" USING btree ("company_id","status","due_date");--> statement-breakpoint
CREATE INDEX "invoices_company_status_due_idx" ON "invoices" USING btree ("company_id","status","due_date");