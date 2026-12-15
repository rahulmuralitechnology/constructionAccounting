ALTER TABLE "bill_lines" DROP CONSTRAINT IF EXISTS "bill_lines_billable_requires_links";--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_billable_requires_links" CHECK ("bill_lines"."billable_status" <> 'billable' or "bill_lines"."project_id" is not null);
