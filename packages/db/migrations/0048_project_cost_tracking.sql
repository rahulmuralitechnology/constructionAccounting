ALTER TABLE "bill_lines" ADD COLUMN "cost_category" "project_cost_category";--> statement-breakpoint
ALTER TABLE "ledgers" ADD COLUMN "cost_category" "project_cost_category";--> statement-breakpoint
ALTER TABLE "office_expenses" ADD COLUMN "cost_category" "project_cost_category";--> statement-breakpoint
ALTER TABLE "petty_cash_entries" ADD COLUMN "cost_category" "project_cost_category";