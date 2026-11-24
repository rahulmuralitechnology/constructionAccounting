CREATE TYPE "public"."voucher_status" AS ENUM('draft', 'posted');--> statement-breakpoint
CREATE TYPE "public"."voucher_type" AS ENUM('receipt', 'payment', 'journal', 'adjustment');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'delete';--> statement-breakpoint
CREATE TABLE "ledger_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"nature" "ledger_nature" NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_groups_primary_has_no_parent" CHECK ("ledger_groups"."is_primary" = ("ledger_groups"."parent_id" is null))
);
--> statement-breakpoint
ALTER TABLE "ledger_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "voucher_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"voucher_id" uuid NOT NULL,
	"ledger_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"debit_paise" bigint DEFAULT 0 NOT NULL,
	"credit_paise" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "voucher_lines_one_side" CHECK ("voucher_lines"."debit_paise" >= 0 and "voucher_lines"."credit_paise" >= 0 and ("voucher_lines"."debit_paise" = 0) <> ("voucher_lines"."credit_paise" = 0))
);
--> statement-breakpoint
ALTER TABLE "voucher_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"type" "voucher_type" NOT NULL,
	"status" "voucher_status" DEFAULT 'draft' NOT NULL,
	"number" text,
	"voucher_date" date NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "vouchers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ledgers" ADD COLUMN "group_id" uuid;--> statement-breakpoint
INSERT INTO "ledger_groups" ("id", "company_id", "parent_id", "name", "nature", "is_primary")
SELECT gen_random_uuid(), c."id", NULL, p."name", p."nature"::"ledger_nature", true
FROM "companies" c
CROSS JOIN (VALUES ('Assets', 'asset'), ('Liabilities', 'liability'), ('Equity', 'equity'), ('Income', 'income'), ('Expenses', 'expense')) AS p("name", "nature");--> statement-breakpoint
UPDATE "ledgers" l SET "group_id" = g."id"
FROM "ledger_groups" g
WHERE g."company_id" = l."company_id" AND g."nature" = l."nature" AND g."is_primary";--> statement-breakpoint
ALTER TABLE "ledgers" ALTER COLUMN "group_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_groups" ADD CONSTRAINT "ledger_groups_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_groups" ADD CONSTRAINT "ledger_groups_parent_id_ledger_groups_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."ledger_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_ledger_id_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."ledgers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_groups_company_name_key" ON "ledger_groups" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_groups_primary_key" ON "ledger_groups" USING btree ("company_id","nature") WHERE "ledger_groups"."is_primary";--> statement-breakpoint
CREATE INDEX "ledger_groups_parent_idx" ON "ledger_groups" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voucher_lines_voucher_line_key" ON "voucher_lines" USING btree ("voucher_id","line_no");--> statement-breakpoint
CREATE INDEX "voucher_lines_ledger_idx" ON "voucher_lines" USING btree ("ledger_id");--> statement-breakpoint
CREATE INDEX "vouchers_company_date_idx" ON "vouchers" USING btree ("company_id","voucher_date");--> statement-breakpoint
ALTER TABLE "ledgers" ADD CONSTRAINT "ledgers_group_id_ledger_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."ledger_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledgers_group_idx" ON "ledgers" USING btree ("group_id");--> statement-breakpoint
CREATE POLICY "ledger_groups_company_isolation" ON "ledger_groups" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "voucher_lines_company_isolation" ON "voucher_lines" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "vouchers_company_isolation" ON "vouchers" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE FUNCTION "ledger_groups_inherit_nature"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_nature "ledger_nature";
BEGIN
  IF NEW."parent_id" IS NOT NULL THEN
    SELECT "nature" INTO parent_nature FROM "ledger_groups"
    WHERE "id" = NEW."parent_id" AND "company_id" = NEW."company_id";
    IF parent_nature IS NULL THEN
      RAISE EXCEPTION 'parent group % does not belong to company %', NEW."parent_id", NEW."company_id"
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    NEW."nature" := parent_nature;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "ledger_groups_inherit_nature" BEFORE INSERT OR UPDATE ON "ledger_groups" FOR EACH ROW EXECUTE FUNCTION "ledger_groups_inherit_nature"();--> statement-breakpoint
CREATE FUNCTION "ledgers_sync_group"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  group_nature "ledger_nature";
BEGIN
  IF NEW."group_id" IS NULL THEN
    SELECT "id" INTO NEW."group_id" FROM "ledger_groups"
    WHERE "company_id" = NEW."company_id" AND "nature" = NEW."nature" AND "is_primary";
    RETURN NEW;
  END IF;
  SELECT "nature" INTO group_nature FROM "ledger_groups"
  WHERE "id" = NEW."group_id" AND "company_id" = NEW."company_id";
  IF group_nature IS NULL THEN
    RAISE EXCEPTION 'ledger group % does not belong to company %', NEW."group_id", NEW."company_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  NEW."nature" := group_nature;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "ledgers_sync_group" BEFORE INSERT OR UPDATE ON "ledgers" FOR EACH ROW EXECUTE FUNCTION "ledgers_sync_group"();
