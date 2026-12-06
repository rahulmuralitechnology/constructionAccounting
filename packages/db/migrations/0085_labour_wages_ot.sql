ALTER TABLE "labour_attendance" ADD COLUMN "rate_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "ot_workers" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "ot_hours_centi" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "ot_rate_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD COLUMN "amount_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_wages_non_negative" CHECK ("labour_attendance"."rate_paise" >= 0 and "labour_attendance"."ot_workers" >= 0 and "labour_attendance"."ot_hours_centi" >= 0 and "labour_attendance"."ot_rate_paise" >= 0 and "labour_attendance"."amount_paise" >= 0);--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_ot_workers_within" CHECK ("labour_attendance"."ot_workers" <= "labour_attendance"."workers");
