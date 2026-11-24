ALTER TYPE "public"."attachment_entity" ADD VALUE 'payment';--> statement-breakpoint
ALTER TYPE "public"."attachment_entity" ADD VALUE 'receipt';--> statement-breakpoint
ALTER TABLE "account_transfers" ADD COLUMN "bank_reference" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD COLUMN "cheque_date" date;--> statement-breakpoint
ALTER TABLE "customer_receipts" ADD COLUMN "bank_reference" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_receipts" ADD COLUMN "cheque_date" date;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "bank_reference" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "cheque_date" date;