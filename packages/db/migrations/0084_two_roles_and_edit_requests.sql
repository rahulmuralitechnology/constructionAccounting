UPDATE "company_members" SET "role" = 'accountant' WHERE "role" <> 'accountant';
--> statement-breakpoint
CREATE TYPE "public"."company_role_new" AS ENUM('accountant');
--> statement-breakpoint
ALTER TABLE "company_members" ALTER COLUMN "role" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "company_members" ALTER COLUMN "role" TYPE "public"."company_role_new" USING 'accountant'::"public"."company_role_new";
--> statement-breakpoint
ALTER TABLE "company_members" ALTER COLUMN "role" SET DEFAULT 'accountant';
--> statement-breakpoint
DROP TYPE "public"."company_role";
--> statement-breakpoint
ALTER TYPE "public"."company_role_new" RENAME TO "company_role";
--> statement-breakpoint
UPDATE "approval_workflows"
SET "steps" = (
  SELECT coalesce(jsonb_agg(jsonb_set(elem, '{approverRole}', '"owner"'::jsonb)), '[]'::jsonb)
  FROM jsonb_array_elements("steps") AS elem
);
--> statement-breakpoint
UPDATE "approval_requests"
SET "steps" = (
  SELECT coalesce(jsonb_agg(jsonb_set(elem, '{approverRole}', '"owner"'::jsonb)), '[]'::jsonb)
  FROM jsonb_array_elements("steps") AS elem
);
--> statement-breakpoint
CREATE TYPE "public"."edit_request_status" AS ENUM('pending', 'approved', 'rejected', 'completed');
--> statement-breakpoint
CREATE TABLE "edit_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"document_type" "approval_document_type" NOT NULL,
	"document_id" uuid NOT NULL,
	"document_title" text NOT NULL,
	"original_snapshot" jsonb NOT NULL,
	"requested_changes" text NOT NULL,
	"reason" text NOT NULL,
	"status" "edit_request_status" DEFAULT 'pending' NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_by_name" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"decision_comment" text DEFAULT '' NOT NULL,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "edit_requests" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "edit_requests" ADD CONSTRAINT "edit_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "edit_requests" ADD CONSTRAINT "edit_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "edit_requests" ADD CONSTRAINT "edit_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "edit_requests_company_status_idx" ON "edit_requests" USING btree ("company_id","status");
--> statement-breakpoint
CREATE INDEX "edit_requests_document_idx" ON "edit_requests" USING btree ("document_type","document_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "edit_requests_one_active_key" ON "edit_requests" USING btree ("document_type","document_id") WHERE "edit_requests"."status" in ('pending', 'approved');
--> statement-breakpoint
CREATE POLICY "edit_requests_company_isolation" ON "edit_requests" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
