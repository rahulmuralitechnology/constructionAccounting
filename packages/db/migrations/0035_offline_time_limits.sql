CREATE TABLE "offline_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"reminder_days" integer DEFAULT 3 NOT NULL,
	"posting_blocked_days" integer DEFAULT 7 NOT NULL,
	"read_only_days" integer DEFAULT 14 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offline_settings_singleton_chk" CHECK ("offline_settings"."id" = 1),
	CONSTRAINT "offline_settings_thresholds_chk" CHECK ("offline_settings"."reminder_days" >= 1 and "offline_settings"."posting_blocked_days" > "offline_settings"."reminder_days" and "offline_settings"."read_only_days" > "offline_settings"."posting_blocked_days" and "offline_settings"."read_only_days" <= 90)
);
--> statement-breakpoint
ALTER TABLE "offline_settings" ADD CONSTRAINT "offline_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;