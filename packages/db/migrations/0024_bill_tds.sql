ALTER TABLE "bills" ADD COLUMN "tds_section" text;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "tds_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "tds_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_tds_within_total" CHECK ("bills"."tds_paise" >= 0 and "bills"."tds_paise" <= "bills"."total_paise");