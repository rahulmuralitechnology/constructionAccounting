CREATE TYPE "public"."sync_command_status" AS ENUM('applied', 'rejected');--> statement-breakpoint
CREATE TABLE "sync_commands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"command_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"status" "sync_command_status" NOT NULL,
	"payload" jsonb NOT NULL,
	"result_json" jsonb,
	"error_code" text,
	"error_message" text,
	"field_errors" jsonb,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_commands" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_commands" ADD CONSTRAINT "sync_commands_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sync_commands_device_command_key" ON "sync_commands" USING btree ("device_id","command_id");--> statement-breakpoint
CREATE INDEX "sync_commands_company_applied_idx" ON "sync_commands" USING btree ("company_id","applied_at");--> statement-breakpoint
CREATE POLICY "sync_commands_company_isolation" ON "sync_commands" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);