CREATE TABLE "client_bills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"party_id" uuid NOT NULL,
	"project_id" uuid,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"detail" text DEFAULT 'day' NOT NULL,
	"cp_rate_bp" integer NOT NULL,
	"cp_paise" bigint NOT NULL,
	"work_paise" bigint NOT NULL,
	"received_paise" bigint NOT NULL,
	"opening_paise" bigint NOT NULL,
	"closing_paise" bigint NOT NULL,
	"statement" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_bills_period_order" CHECK ("client_bills"."period_to" >= "client_bills"."period_from"),
	CONSTRAINT "client_bills_cp_non_negative" CHECK ("client_bills"."cp_paise" >= 0 and "client_bills"."cp_rate_bp" >= 0),
	CONSTRAINT "client_bills_detail_valid" CHECK ("client_bills"."detail" in ('day', 'item'))
);
--> statement-breakpoint
ALTER TABLE "client_bills" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "client_bills" ADD CONSTRAINT "client_bills_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_bills" ADD CONSTRAINT "client_bills_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_bills" ADD CONSTRAINT "client_bills_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_bills" ADD CONSTRAINT "client_bills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_bills_company_number_key" ON "client_bills" USING btree ("company_id","number");--> statement-breakpoint
CREATE INDEX "client_bills_party_idx" ON "client_bills" USING btree ("party_id","period_to");--> statement-breakpoint
CREATE INDEX "client_bills_project_idx" ON "client_bills" USING btree ("project_id","period_to");--> statement-breakpoint
CREATE POLICY "client_bills_company_isolation" ON "client_bills" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);