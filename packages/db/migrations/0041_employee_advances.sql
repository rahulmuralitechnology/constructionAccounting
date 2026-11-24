CREATE TABLE "employee_advances" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"advance_number" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"advance_date" date NOT NULL,
	"purpose" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"settled_paise" bigint DEFAULT 0 NOT NULL,
	"mode" "payment_mode" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"paid_from_ledger_id" uuid NOT NULL,
	"advance_ledger_id" uuid NOT NULL,
	"department_id" uuid,
	"project_id" uuid,
	"site_id" uuid,
	"narration" text DEFAULT '' NOT NULL,
	"voucher_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_advances_amounts" CHECK ("employee_advances"."amount_paise" > 0 and "employee_advances"."settled_paise" >= 0 and "employee_advances"."settled_paise" <= "employee_advances"."amount_paise"),
	CONSTRAINT "employee_advances_distinct_ledgers" CHECK ("employee_advances"."advance_ledger_id" <> "employee_advances"."paid_from_ledger_id")
);
--> statement-breakpoint
ALTER TABLE "employee_advances" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_employee_id_parties_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_paid_from_ledger_id_ledgers_id_fk" FOREIGN KEY ("paid_from_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_advance_ledger_id_ledgers_id_fk" FOREIGN KEY ("advance_ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_department_id_dimension_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_site_id_dimension_values_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."dimension_values"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employee_advances_company_number_key" ON "employee_advances" USING btree ("company_id","advance_number");--> statement-breakpoint
CREATE INDEX "employee_advances_employee_idx" ON "employee_advances" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "employee_advances_company_date_idx" ON "employee_advances" USING btree ("company_id","advance_date");--> statement-breakpoint
CREATE POLICY "employee_advances_company_isolation" ON "employee_advances" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE TRIGGER "employee_advances_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "employee_advances" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('employeeAdvances');