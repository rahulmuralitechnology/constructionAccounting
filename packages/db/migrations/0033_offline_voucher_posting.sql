ALTER TYPE "public"."voucher_status" ADD VALUE 'submitted' BEFORE 'posted';--> statement-breakpoint
ALTER TYPE "public"."voucher_status" ADD VALUE 'approved' BEFORE 'posted';--> statement-breakpoint
ALTER TYPE "public"."voucher_status" ADD VALUE 'rejected' BEFORE 'posted';--> statement-breakpoint
ALTER TABLE "company_members" ADD COLUMN "approval_limit_paise" bigint;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;