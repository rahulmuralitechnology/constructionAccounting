ALTER TYPE "public"."device_status" ADD VALUE 'deregistered';--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "deregistered_by" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "deregistered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "wiped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_deregistered_by_users_id_fk" FOREIGN KEY ("deregistered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_device_id_idx" ON "sessions" USING btree ("device_id");