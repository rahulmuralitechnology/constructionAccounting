CREATE TYPE "public"."period_status" AS ENUM('open', 'soft_closed', 'closed');--> statement-breakpoint
CREATE TABLE "accounting_periods" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"financial_year_id" uuid NOT NULL,
	"period_no" smallint NOT NULL,
	"label" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" "period_status" DEFAULT 'open' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounting_periods" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "financial_years" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"label" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_years_dates" CHECK ("financial_years"."start_date" < "financial_years"."end_date")
);
--> statement-breakpoint
ALTER TABLE "financial_years" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_financial_year_id_financial_years_id_fk" FOREIGN KEY ("financial_year_id") REFERENCES "public"."financial_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_periods_year_no_key" ON "accounting_periods" USING btree ("financial_year_id","period_no");--> statement-breakpoint
CREATE INDEX "accounting_periods_company_dates_idx" ON "accounting_periods" USING btree ("company_id","start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "financial_years_company_start_key" ON "financial_years" USING btree ("company_id","start_date");--> statement-breakpoint
CREATE POLICY "accounting_periods_company_isolation" ON "accounting_periods" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "financial_years_company_isolation" ON "financial_years" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
WITH today AS (
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d
), fy AS (
  SELECT c."id" AS company_id, c."fy_start_month" AS m,
    make_date(
      CASE WHEN extract(month FROM t.d) >= c."fy_start_month" THEN extract(year FROM t.d)::int
           ELSE extract(year FROM t.d)::int - 1 END,
      c."fy_start_month", 1) AS start_date
  FROM "companies" c CROSS JOIN today t
), inserted AS (
  INSERT INTO "financial_years" ("id", "company_id", "label", "start_date", "end_date")
  SELECT gen_random_uuid(), company_id,
    CASE WHEN m = 1 THEN 'FY ' || extract(year FROM start_date)::int
         ELSE 'FY ' || extract(year FROM start_date)::int || '-' || lpad(((extract(year FROM start_date)::int + 1) % 100)::text, 2, '0') END,
    start_date, (start_date + interval '12 months' - interval '1 day')::date
  FROM fy
  RETURNING "id", "company_id", "start_date"
)
INSERT INTO "accounting_periods" ("id", "company_id", "financial_year_id", "period_no", "label", "start_date", "end_date")
SELECT gen_random_uuid(), i."company_id", i."id", g.n + 1,
  to_char(i."start_date" + make_interval(months => g.n), 'Mon YYYY'),
  (i."start_date" + make_interval(months => g.n))::date,
  (i."start_date" + make_interval(months => g.n + 1) - interval '1 day')::date
FROM inserted i CROSS JOIN generate_series(0, 11) AS g(n);--> statement-breakpoint
CREATE FUNCTION "financial_years_no_overlap"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "financial_years"
    WHERE "company_id" = NEW."company_id" AND "id" <> NEW."id"
      AND "start_date" <= NEW."end_date" AND NEW."start_date" <= "end_date"
  ) THEN
    RAISE EXCEPTION 'financial year % overlaps another financial year of this company', NEW."label"
      USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "financial_years_no_overlap" BEFORE INSERT OR UPDATE ON "financial_years" FOR EACH ROW EXECUTE FUNCTION "financial_years_no_overlap"();--> statement-breakpoint
CREATE FUNCTION "vouchers_posting_date_in_year"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'posted' AND NOT EXISTS (
    SELECT 1 FROM "financial_years"
    WHERE "company_id" = NEW."company_id" AND NEW."voucher_date" BETWEEN "start_date" AND "end_date"
  ) THEN
    RAISE EXCEPTION 'The posting date % is not in any financial year of this company.', NEW."voucher_date"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "vouchers_posting_date_in_year" BEFORE INSERT OR UPDATE ON "vouchers" FOR EACH ROW EXECUTE FUNCTION "vouchers_posting_date_in_year"();
