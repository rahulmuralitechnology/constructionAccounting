ALTER TABLE "invoices" ADD COLUMN "billing_mode" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "billing_markup_type" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "billing_markup_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "markup_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_markup_type" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_markup_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_markup_fixed_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_mode_valid" CHECK ("invoices"."billing_mode" in ('standard', 'exact_cost', 'cost_plus'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_markup_type_valid" CHECK ("invoices"."billing_markup_type" in ('none', 'percent', 'fixed'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_markup_rate_non_negative" CHECK ("invoices"."billing_markup_rate_bp" >= 0);--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_markup_non_negative" CHECK ("invoices"."markup_paise" >= 0);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_billing_markup_type_valid" CHECK ("projects"."billing_markup_type" in ('none', 'percent', 'fixed'));--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_billing_markup_rate_non_negative" CHECK ("projects"."billing_markup_rate_bp" >= 0);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_billing_markup_fixed_non_negative" CHECK ("projects"."billing_markup_fixed_paise" >= 0);