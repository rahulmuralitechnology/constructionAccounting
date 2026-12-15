CREATE OR REPLACE FUNCTION "vouchers_period_open"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period record;
BEGIN
  IF NEW."status" = 'posted' AND (TG_OP = 'INSERT' OR OLD."status" <> 'posted') THEN
    SELECT "label", "status" INTO period FROM "accounting_periods"
    WHERE "company_id" = NEW."company_id" AND NEW."voucher_date" BETWEEN "start_date" AND "end_date";
    IF FOUND AND period."status" = 'closed' THEN
      RAISE EXCEPTION '% is locked by the year-end close, so a voucher dated % cannot be posted.', period."label", NEW."voucher_date"
        USING ERRCODE = 'check_violation';
    END IF;
    IF FOUND AND period."status" <> 'open' AND coalesce(current_setting('app.system_posting', true), '') <> 'true' THEN
      RAISE EXCEPTION '% is closed, so a voucher dated % cannot be posted.', period."label", NEW."voucher_date"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "voucher_lines_posted_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT "status"::text INTO parent_status FROM "vouchers"
  WHERE "id" = COALESCE(NEW."voucher_id", OLD."voucher_id");
  IF parent_status = 'posted' THEN
    RAISE EXCEPTION 'Lines of a posted voucher cannot be changed. Reverse the voucher instead.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "approval_workflows_sync_change" ON "approval_workflows";--> statement-breakpoint
DROP TRIGGER IF EXISTS "approval_requests_sync_change" ON "approval_requests";--> statement-breakpoint
DROP TRIGGER IF EXISTS "approval_events_sync_change" ON "approval_events";--> statement-breakpoint
DROP FUNCTION IF EXISTS "sync_change_approval_request_row"();--> statement-breakpoint
DROP FUNCTION IF EXISTS "sync_change_approval_event_row"();--> statement-breakpoint
DELETE FROM "sync_changes" WHERE "collection" = 'approvalRequests';--> statement-breakpoint
DROP TABLE IF EXISTS "edit_requests" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "approval_events" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "approval_requests" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "approval_workflows" CASCADE;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."edit_request_status";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."approval_action";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."approval_status";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."approval_document_type";--> statement-breakpoint
ALTER TABLE "company_members" DROP COLUMN IF EXISTS "approval_limit_paise";--> statement-breakpoint
ALTER TABLE "vouchers"
  DROP COLUMN IF EXISTS "late_entry_reason",
  DROP COLUMN IF EXISTS "late_entry_requested_by",
  DROP COLUMN IF EXISTS "late_entry_requested_by_id",
  DROP COLUMN IF EXISTS "late_entry_requested_at",
  DROP COLUMN IF EXISTS "late_entry_approved_by",
  DROP COLUMN IF EXISTS "late_entry_approved_at";--> statement-breakpoint
ALTER TABLE "intercompany_transactions"
  DROP COLUMN IF EXISTS "rejection_reason",
  DROP COLUMN IF EXISTS "submitted_by",
  DROP COLUMN IF EXISTS "submitted_at",
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "approved_at";--> statement-breakpoint
ALTER TABLE "labour_attendance" DROP CONSTRAINT IF EXISTS "labour_attendance_status_valid";--> statement-breakpoint
ALTER TABLE "labour_attendance" DROP CONSTRAINT IF EXISTS "labour_attendance_billed_requires_approval";--> statement-breakpoint
ALTER TABLE "labour_attendance"
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "approved_at";--> statement-breakpoint
ALTER TABLE "project_work_entries" DROP CONSTRAINT IF EXISTS "project_work_entries_status_valid";--> statement-breakpoint
ALTER TABLE "project_work_entries" DROP CONSTRAINT IF EXISTS "project_work_entries_billed_requires_eligible";--> statement-breakpoint
ALTER TABLE "project_work_entries"
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "approved_at";--> statement-breakpoint
ALTER TABLE "project_work_entries" ADD CONSTRAINT "project_work_entries_billed_requires_billable" CHECK ("project_work_entries"."billed_invoice_id" is null or "project_work_entries"."is_billable" = true);--> statement-breakpoint
ALTER TABLE "project_milestones" DROP CONSTRAINT IF EXISTS "project_milestones_status_valid";--> statement-breakpoint
ALTER TABLE "project_milestones" DROP CONSTRAINT IF EXISTS "project_milestones_billed_consistency";--> statement-breakpoint
UPDATE "project_milestones" SET "status" = CASE WHEN "billed_invoice_id" IS NOT NULL THEN 'billed' ELSE 'pending' END;--> statement-breakpoint
ALTER TABLE "project_milestones"
  DROP COLUMN IF EXISTS "claim_submitted_at",
  DROP COLUMN IF EXISTS "claim_notes",
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "approved_at";--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_status_valid" CHECK ("project_milestones"."status" in ('pending', 'billed'));--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_billed_consistency" CHECK (("project_milestones"."status" = 'billed' and "project_milestones"."billed_invoice_id" is not null) or ("project_milestones"."status" <> 'billed' and "project_milestones"."billed_invoice_id" is null));--> statement-breakpoint
ALTER TABLE "project_variations" DROP CONSTRAINT IF EXISTS "project_variations_status_valid";--> statement-breakpoint
ALTER TABLE "project_variations" DROP CONSTRAINT IF EXISTS "project_variations_billed_consistency";--> statement-breakpoint
DELETE FROM "project_variations" WHERE "status" = 'rejected' AND "billed_invoice_id" IS NULL;--> statement-breakpoint
UPDATE "project_variations" SET "status" = CASE WHEN "billed_invoice_id" IS NOT NULL THEN 'billed' ELSE 'active' END;--> statement-breakpoint
ALTER TABLE "project_variations" ALTER COLUMN "status" SET DEFAULT 'active';--> statement-breakpoint
ALTER TABLE "project_variations"
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "approved_at",
  DROP COLUMN IF EXISTS "rejected_by",
  DROP COLUMN IF EXISTS "rejected_at",
  DROP COLUMN IF EXISTS "rejection_reason";--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_status_valid" CHECK ("project_variations"."status" in ('active', 'billed'));--> statement-breakpoint
ALTER TABLE "project_variations" ADD CONSTRAINT "project_variations_billed_consistency" CHECK (("project_variations"."status" = 'billed' and "project_variations"."billed_invoice_id" is not null) or ("project_variations"."status" <> 'billed' and "project_variations"."billed_invoice_id" is null));--> statement-breakpoint
CREATE TYPE "public"."voucher_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "status" TYPE "public"."voucher_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."voucher_status_new";--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."voucher_status";--> statement-breakpoint
ALTER TYPE "public"."voucher_status_new" RENAME TO "voucher_status";--> statement-breakpoint
CREATE TYPE "public"."bill_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "bills" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "bills" ALTER COLUMN "status" TYPE "public"."bill_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."bill_status_new";--> statement-breakpoint
ALTER TABLE "bills" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."bill_status";--> statement-breakpoint
ALTER TYPE "public"."bill_status_new" RENAME TO "bill_status";--> statement-breakpoint
CREATE TYPE "public"."invoice_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "status" TYPE "public"."invoice_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."invoice_status_new";--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."invoice_status";--> statement-breakpoint
ALTER TYPE "public"."invoice_status_new" RENAME TO "invoice_status";--> statement-breakpoint
CREATE TYPE "public"."netting_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "party_nettings" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "party_nettings" ALTER COLUMN "status" TYPE "public"."netting_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."netting_status_new";--> statement-breakpoint
ALTER TABLE "party_nettings" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."netting_status";--> statement-breakpoint
ALTER TYPE "public"."netting_status_new" RENAME TO "netting_status";--> statement-breakpoint
CREATE TYPE "public"."office_expense_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "office_expenses" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "office_expenses" ALTER COLUMN "status" TYPE "public"."office_expense_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."office_expense_status_new";--> statement-breakpoint
ALTER TABLE "office_expenses" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."office_expense_status";--> statement-breakpoint
ALTER TYPE "public"."office_expense_status_new" RENAME TO "office_expense_status";--> statement-breakpoint
CREATE TYPE "public"."claim_status_new" AS ENUM('draft', 'posted', 'settled');--> statement-breakpoint
ALTER TABLE "expense_claims" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "expense_claims" ALTER COLUMN "status" TYPE "public"."claim_status_new" USING (CASE WHEN "status"::text IN ('posted', 'settled') THEN "status"::text ELSE 'draft' END)::"public"."claim_status_new";--> statement-breakpoint
ALTER TABLE "expense_claims" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."claim_status";--> statement-breakpoint
ALTER TYPE "public"."claim_status_new" RENAME TO "claim_status";--> statement-breakpoint
CREATE TYPE "public"."intercompany_status_new" AS ENUM('draft', 'posted');--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ALTER COLUMN "status" TYPE "public"."intercompany_status_new" USING (CASE WHEN "status"::text = 'posted' THEN 'posted' ELSE 'draft' END)::"public"."intercompany_status_new";--> statement-breakpoint
ALTER TABLE "intercompany_transactions" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."intercompany_status";--> statement-breakpoint
ALTER TYPE "public"."intercompany_status_new" RENAME TO "intercompany_status";--> statement-breakpoint
DELETE FROM "user_alert_preferences" WHERE "alert_type" = 'pending_approval';--> statement-breakpoint
CREATE TYPE "public"."alert_type_new" AS ENUM('overdue_receivable', 'overdue_payable', 'low_petty_cash', 'budget_overrun');--> statement-breakpoint
ALTER TABLE "user_alert_preferences" ALTER COLUMN "alert_type" TYPE "public"."alert_type_new" USING "alert_type"::text::"public"."alert_type_new";--> statement-breakpoint
DROP TYPE "public"."alert_type";--> statement-breakpoint
ALTER TYPE "public"."alert_type_new" RENAME TO "alert_type";
