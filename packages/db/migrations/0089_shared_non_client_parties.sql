CREATE TABLE "party_company_settings" (
	"company_id" uuid NOT NULL,
	"party_id" uuid NOT NULL,
	"grade_id" uuid,
	"default_tax_code_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_company_settings_company_id_party_id_pk" PRIMARY KEY("company_id","party_id")
);
--> statement-breakpoint
ALTER TABLE "party_company_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "party_company_settings" ADD CONSTRAINT "party_company_settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_company_settings" ADD CONSTRAINT "party_company_settings_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_company_settings" ADD CONSTRAINT "party_company_settings_grade_id_employee_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."employee_grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_company_settings" ADD CONSTRAINT "party_company_settings_default_tax_code_id_tax_codes_id_fk" FOREIGN KEY ("default_tax_code_id") REFERENCES "public"."tax_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "party_company_settings_party_idx" ON "party_company_settings" USING btree ("party_id");--> statement-breakpoint
CREATE POLICY "party_company_settings_company_isolation" ON "party_company_settings" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
INSERT INTO "party_company_settings" ("company_id", "party_id", "grade_id", "default_tax_code_id", "updated_at")
SELECT "company_id", "id", "grade_id", "default_tax_code_id", "updated_at"
FROM "parties"
WHERE "grade_id" IS NOT NULL OR "default_tax_code_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
WITH ranked AS (
  SELECT
    "id",
    "code",
    ROW_NUMBER() OVER (PARTITION BY "code" ORDER BY "created_at" ASC, "id" ASC) AS rn
  FROM "parties"
  WHERE "type" <> 'customer'
)
UPDATE "parties" p
SET "code" = LEFT(p."code", 16) || '-' || r.rn::text,
    "updated_at" = now()
FROM ranked r
WHERE p."id" = r."id"
  AND r.rn > 1;--> statement-breakpoint
DROP INDEX IF EXISTS "parties_company_code_key";--> statement-breakpoint
CREATE UNIQUE INDEX "parties_company_code_key" ON "parties" USING btree ("company_id","code") WHERE "type" = 'customer';--> statement-breakpoint
CREATE UNIQUE INDEX "parties_shared_code_key" ON "parties" USING btree ("code") WHERE "type" <> 'customer';--> statement-breakpoint
CREATE INDEX "parties_search_trgm_idx" ON "parties" USING gin ("code" gin_trgm_ops,"name" gin_trgm_ops,"contact_name" gin_trgm_ops,"gstin" gin_trgm_ops,"pan" gin_trgm_ops,"phone" gin_trgm_ops,"email" gin_trgm_ops);--> statement-breakpoint
DROP POLICY IF EXISTS "parties_company_isolation" ON "parties";--> statement-breakpoint
CREATE POLICY "parties_company_isolation" ON "parties" AS PERMISSIVE FOR ALL TO public
USING (
  nullif(current_setting('app.company_id', true), '')::uuid IS NOT NULL
  AND ("type" <> 'customer' OR "company_id" = nullif(current_setting('app.company_id', true), '')::uuid)
)
WITH CHECK (
  nullif(current_setting('app.company_id', true), '')::uuid IS NOT NULL
  AND ("type" <> 'customer' OR "company_id" = nullif(current_setting('app.company_id', true), '')::uuid)
);--> statement-breakpoint
DROP POLICY IF EXISTS "attachments_company_isolation" ON "attachments";--> statement-breakpoint
CREATE POLICY "attachments_company_isolation" ON "attachments" AS PERMISSIVE FOR ALL TO public
USING (
  nullif(current_setting('app.company_id', true), '')::uuid IS NOT NULL
  AND (
    "company_id" = nullif(current_setting('app.company_id', true), '')::uuid
    OR (
      "entity_type" = 'party'
      AND EXISTS (SELECT 1 FROM "parties" p WHERE p."id" = "attachments"."entity_id" AND p."type" <> 'customer')
    )
  )
)
WITH CHECK ("company_id" = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
DROP POLICY IF EXISTS "audit_log_company_isolation" ON "audit_log";--> statement-breakpoint
CREATE POLICY "audit_log_company_isolation" ON "audit_log" AS PERMISSIVE FOR ALL TO public
USING (
  nullif(current_setting('app.company_id', true), '')::uuid IS NOT NULL
  AND (
    "company_id" = nullif(current_setting('app.company_id', true), '')::uuid
    OR (
      "entity_type" = 'party'
      AND EXISTS (SELECT 1 FROM "parties" p WHERE p."id" = "audit_log"."entity_id" AND p."type" <> 'customer')
    )
  )
)
WITH CHECK ("company_id" = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."party_used_outside_company"(
  "p_party_id" uuid,
  "p_company_id" uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (SELECT 1 FROM "voucher_lines" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "bills" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "bill_lines" WHERE "client_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "supplier_payments" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "recurring_bills" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "invoices" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "customer_receipts" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "party_nettings" WHERE "party_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "office_expenses" WHERE ("party_id" = p_party_id OR "client_id" = p_party_id) AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "expense_claims" WHERE ("employee_id" = p_party_id OR "client_id" = p_party_id) AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "employee_advances" WHERE "employee_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "advance_settlements" WHERE "employee_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "advance_returns" WHERE "employee_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "reimbursement_payments" WHERE "employee_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "petty_cash_funds" WHERE "custodian_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "petty_cash_entries" WHERE ("party_id" = p_party_id OR "client_id" = p_party_id) AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "projects" WHERE "client_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "labour_attendance" WHERE "contractor_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "material_movements" WHERE "supplier_id" = p_party_id AND "company_id" <> p_company_id)
    OR EXISTS (SELECT 1 FROM "equipment_hires" WHERE "supplier_id" = p_party_id AND "company_id" <> p_company_id);
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_change_party_row"() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."type" = 'customer' THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'parties', NEW."id", 'insert');
    ELSE
      INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
      SELECT c."id", 'parties', NEW."id", 'insert' FROM "companies" c;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD."type" = 'customer' AND NEW."type" = 'customer' THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'parties', NEW."id", 'update');
      IF OLD."company_id" IS DISTINCT FROM NEW."company_id" THEN
        PERFORM "emit_sync_change"(OLD."company_id", 'parties', OLD."id", 'delete');
      END IF;
    ELSIF OLD."type" <> 'customer' AND NEW."type" = 'customer' THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'parties', NEW."id", 'update');
      INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
      SELECT c."id", 'parties', NEW."id", 'delete'
      FROM "companies" c
      WHERE c."id" <> NEW."company_id";
    ELSE
      INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
      SELECT c."id", 'parties', NEW."id", 'update' FROM "companies" c;
    END IF;
    RETURN NEW;
  ELSE
    IF OLD."type" = 'customer' THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'parties', OLD."id", 'delete');
    ELSE
      INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
      SELECT c."id", 'parties', OLD."id", 'delete' FROM "companies" c;
    END IF;
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "parties_sync_change" ON "parties";--> statement-breakpoint
CREATE TRIGGER "parties_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "parties" FOR EACH ROW EXECUTE FUNCTION "public"."sync_change_party_row"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_change_party_company_settings_row"() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_party_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_company_id := OLD."company_id";
    v_party_id := OLD."party_id";
    PERFORM "emit_sync_change"(v_company_id, 'parties', v_party_id, 'update');
    RETURN OLD;
  END IF;
  v_company_id := NEW."company_id";
  v_party_id := NEW."party_id";
  PERFORM "emit_sync_change"(v_company_id, 'parties', v_party_id, 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "party_company_settings_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "party_company_settings" FOR EACH ROW EXECUTE FUNCTION "public"."sync_change_party_company_settings_row"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_change_attachment_row"() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_entity_type "attachment_entity";
  v_entity_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_company_id := OLD."company_id";
    v_entity_type := OLD."entity_type";
    v_entity_id := OLD."entity_id";
  ELSE
    v_company_id := NEW."company_id";
    v_entity_type := NEW."entity_type";
    v_entity_id := NEW."entity_id";
  END IF;
  IF v_entity_type = 'party' AND EXISTS (
    SELECT 1 FROM "parties" p WHERE p."id" = v_entity_id AND p."type" <> 'customer'
  ) THEN
    INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
    SELECT c."id", 'meta', c."id", 'update' FROM "companies" c;
  ELSE
    PERFORM "emit_sync_change"(v_company_id, 'meta', v_company_id, 'update');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "attachments_sync_change" ON "attachments";--> statement-breakpoint
CREATE TRIGGER "attachments_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "attachments" FOR EACH ROW EXECUTE FUNCTION "public"."sync_change_attachment_row"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_change_audit_row"() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW."entity_type" = 'party' AND EXISTS (
    SELECT 1 FROM "parties" p WHERE p."id" = NEW."entity_id" AND p."type" <> 'customer'
  ) THEN
    INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
    SELECT c."id", 'auditEntries', NEW."id", 'insert' FROM "companies" c;
  ELSE
    PERFORM "emit_sync_change"(NEW."company_id", 'auditEntries', NEW."id", 'insert');
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "audit_log_sync_change" ON "audit_log";--> statement-breakpoint
CREATE TRIGGER "audit_log_sync_change" AFTER INSERT ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "public"."sync_change_audit_row"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."lw_search_companies"(
  p_company_ids uuid[],
  p_can_acct boolean[],
  p_can_proj boolean[],
  p_query text,
  p_type text,
  p_branch_limit integer
)
RETURNS TABLE(
  company_id text,
  id text,
  entity_type text,
  code_or_number text,
  name_or_subtype text,
  party_code text,
  extra_1 text,
  extra_2 text,
  extra_3 text,
  extra_4 text,
  extra_5 text,
  status text,
  project_id text,
  record_date text,
  amount_paise bigint,
  match_rank integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_acct_ids uuid[];
  v_proj_ids uuid[];
  v_any_ids uuid[];
  v_escaped text := replace(replace(replace(p_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_');
  v_exact text := lower(p_query);
  v_prefix text := v_escaped || '%';
  v_contains text := '%' || v_escaped || '%';
  v_limit integer := greatest(1, coalesce(p_branch_limit, 50));
BEGIN
  SELECT
    coalesce(array_agg(DISTINCT t.cid) FILTER (WHERE t.cid IS NOT NULL AND coalesce(t.acct, false)), '{}'::uuid[]),
    coalesce(array_agg(DISTINCT t.cid) FILTER (WHERE t.cid IS NOT NULL AND coalesce(t.proj, false)), '{}'::uuid[]),
    coalesce(array_agg(DISTINCT t.cid) FILTER (WHERE t.cid IS NOT NULL AND (coalesce(t.acct, false) OR coalesce(t.proj, false))), '{}'::uuid[])
  INTO v_acct_ids, v_proj_ids, v_any_ids
  FROM unnest(p_company_ids, p_can_acct, p_can_proj) AS t(cid, acct, proj);

  IF cardinality(v_acct_ids) > 0 AND (p_type IS NULL OR p_type = 'invoice') THEN
    RETURN QUERY
    SELECT * FROM (
      (
        SELECT
          i.company_id::text AS company_id,
          i.id::text AS id,
          'invoice'::text AS entity_type,
          i.invoice_number AS code_or_number,
          p.name AS name_or_subtype,
          p.code AS party_code,
          i.narration AS extra_1,
          ''::text AS extra_2,
          ''::text AS extra_3,
          ''::text AS extra_4,
          ''::text AS extra_5,
          i.status::text AS status,
          i.project_id::text AS project_id,
          i.invoice_date::text AS record_date,
          i.total_paise::bigint AS amount_paise,
          (CASE
            WHEN lower(i.invoice_number) = v_exact THEN 3100
            WHEN lower(p.name) = v_exact OR lower(p.code) = v_exact THEN 3090
            WHEN i.invoice_number ILIKE v_prefix THEN 2100
            WHEN p.name ILIKE v_prefix OR p.code ILIKE v_prefix THEN 2090
            ELSE 1090
          END)::integer AS match_rank
        FROM invoices i
        INNER JOIN parties p ON p.id = i.party_id
        WHERE i.company_id = ANY(v_acct_ids)
          AND (
            i.invoice_number ILIKE v_contains
            OR i.narration ILIKE v_contains
          )
        ORDER BY 16 DESC, i.invoice_date DESC, i.invoice_number ASC
        LIMIT v_limit
      )
      UNION ALL
      (
        SELECT
          i.company_id::text AS company_id,
          i.id::text AS id,
          'invoice'::text AS entity_type,
          i.invoice_number AS code_or_number,
          p.name AS name_or_subtype,
          p.code AS party_code,
          i.narration AS extra_1,
          ''::text AS extra_2,
          ''::text AS extra_3,
          ''::text AS extra_4,
          ''::text AS extra_5,
          i.status::text AS status,
          i.project_id::text AS project_id,
          i.invoice_date::text AS record_date,
          i.total_paise::bigint AS amount_paise,
          (CASE
            WHEN lower(i.invoice_number) = v_exact THEN 3100
            WHEN lower(p.name) = v_exact OR lower(p.code) = v_exact THEN 3090
            WHEN i.invoice_number ILIKE v_prefix THEN 2100
            WHEN p.name ILIKE v_prefix OR p.code ILIKE v_prefix THEN 2090
            ELSE 1090
          END)::integer AS match_rank
        FROM invoices i
        INNER JOIN parties p ON p.id = i.party_id
        WHERE i.company_id = ANY(v_acct_ids)
          AND (p.type <> 'customer' OR p.company_id = ANY(v_acct_ids))
          AND (p.name ILIKE v_contains OR p.code ILIKE v_contains)
          AND NOT (
            i.invoice_number ILIKE v_contains
            OR i.narration ILIKE v_contains
          )
        ORDER BY 16 DESC, i.invoice_date DESC, i.invoice_number ASC
        LIMIT v_limit
      )
    ) inv_hits
    ORDER BY inv_hits.match_rank DESC, inv_hits.record_date DESC, inv_hits.code_or_number ASC
    LIMIT v_limit;
  END IF;

  IF cardinality(v_acct_ids) > 0 AND (p_type IS NULL OR p_type = 'bill') THEN
    RETURN QUERY
    SELECT * FROM (
      (
        SELECT
          b.company_id::text AS company_id,
          b.id::text AS id,
          'bill'::text AS entity_type,
          b.supplier_invoice_number AS code_or_number,
          p.name AS name_or_subtype,
          p.code AS party_code,
          b.narration AS extra_1,
          ''::text AS extra_2,
          ''::text AS extra_3,
          ''::text AS extra_4,
          ''::text AS extra_5,
          b.status::text AS status,
          NULL::text AS project_id,
          b.invoice_date::text AS record_date,
          b.total_paise::bigint AS amount_paise,
          (CASE
            WHEN lower(b.supplier_invoice_number) = v_exact THEN 3100
            WHEN lower(p.name) = v_exact OR lower(p.code) = v_exact THEN 3090
            WHEN b.supplier_invoice_number ILIKE v_prefix THEN 2100
            WHEN p.name ILIKE v_prefix OR p.code ILIKE v_prefix THEN 2090
            ELSE 1090
          END)::integer AS match_rank
        FROM bills b
        INNER JOIN parties p ON p.id = b.party_id
        WHERE b.company_id = ANY(v_acct_ids)
          AND (
            b.supplier_invoice_number ILIKE v_contains
            OR b.narration ILIKE v_contains
          )
        ORDER BY 16 DESC, b.invoice_date DESC, b.supplier_invoice_number ASC
        LIMIT v_limit
      )
      UNION ALL
      (
        SELECT
          b.company_id::text AS company_id,
          b.id::text AS id,
          'bill'::text AS entity_type,
          b.supplier_invoice_number AS code_or_number,
          p.name AS name_or_subtype,
          p.code AS party_code,
          b.narration AS extra_1,
          ''::text AS extra_2,
          ''::text AS extra_3,
          ''::text AS extra_4,
          ''::text AS extra_5,
          b.status::text AS status,
          NULL::text AS project_id,
          b.invoice_date::text AS record_date,
          b.total_paise::bigint AS amount_paise,
          (CASE
            WHEN lower(b.supplier_invoice_number) = v_exact THEN 3100
            WHEN lower(p.name) = v_exact OR lower(p.code) = v_exact THEN 3090
            WHEN b.supplier_invoice_number ILIKE v_prefix THEN 2100
            WHEN p.name ILIKE v_prefix OR p.code ILIKE v_prefix THEN 2090
            ELSE 1090
          END)::integer AS match_rank
        FROM bills b
        INNER JOIN parties p ON p.id = b.party_id
        WHERE b.company_id = ANY(v_acct_ids)
          AND (p.type <> 'customer' OR p.company_id = ANY(v_acct_ids))
          AND (p.name ILIKE v_contains OR p.code ILIKE v_contains)
          AND NOT (
            b.supplier_invoice_number ILIKE v_contains
            OR b.narration ILIKE v_contains
          )
        ORDER BY 16 DESC, b.invoice_date DESC, b.supplier_invoice_number ASC
        LIMIT v_limit
      )
    ) bill_hits
    ORDER BY bill_hits.match_rank DESC, bill_hits.record_date DESC, bill_hits.code_or_number ASC
    LIMIT v_limit;
  END IF;

  IF cardinality(v_acct_ids) > 0 AND (p_type IS NULL OR p_type = 'party') THEN
    RETURN QUERY
    SELECT
      CASE WHEN p.company_id = ANY(v_acct_ids) THEN p.company_id ELSE v_acct_ids[1] END::text AS company_id,
      p.id::text AS id,
      'party'::text AS entity_type,
      p.code AS code_or_number,
      p.name AS name_or_subtype,
      ''::text AS party_code,
      p.contact_name AS extra_1,
      p.gstin AS extra_2,
      p.pan AS extra_3,
      p.phone AS extra_4,
      p.email AS extra_5,
      p.type::text AS status,
      NULL::text AS project_id,
      NULL::text AS record_date,
      NULL::bigint AS amount_paise,
      (CASE
        WHEN lower(p.code) = v_exact THEN 3100
        WHEN lower(p.name) = v_exact THEN 3095
        WHEN lower(p.gstin) = v_exact OR lower(p.pan) = v_exact THEN 3085
        WHEN p.code ILIKE v_prefix THEN 2100
        WHEN p.name ILIKE v_prefix THEN 2095
        ELSE 1090
      END)::integer AS match_rank
    FROM parties p
    WHERE (p.type <> 'customer' OR p.company_id = ANY(v_acct_ids))
      AND p.type <> 'employee'
      AND (
        p.code ILIKE v_contains
        OR p.name ILIKE v_contains
        OR p.contact_name ILIKE v_contains
        OR p.gstin ILIKE v_contains
        OR p.pan ILIKE v_contains
        OR p.phone ILIKE v_contains
        OR p.email ILIKE v_contains
      )
    ORDER BY 16 DESC, p.name ASC, p.code ASC
    LIMIT v_limit;
  END IF;

  IF cardinality(v_any_ids) > 0 AND (p_type IS NULL OR p_type = 'employee') THEN
    RETURN QUERY
    SELECT
      CASE WHEN p.company_id = ANY(v_any_ids) THEN p.company_id ELSE v_any_ids[1] END::text AS company_id,
      p.id::text AS id,
      'employee'::text AS entity_type,
      p.code AS code_or_number,
      p.name AS name_or_subtype,
      ''::text AS party_code,
      p.contact_name AS extra_1,
      ''::text AS extra_2,
      ''::text AS extra_3,
      p.phone AS extra_4,
      p.email AS extra_5,
      p.type::text AS status,
      NULL::text AS project_id,
      NULL::text AS record_date,
      NULL::bigint AS amount_paise,
      (CASE
        WHEN lower(p.code) = v_exact THEN 3100
        WHEN lower(p.name) = v_exact THEN 3095
        WHEN p.code ILIKE v_prefix THEN 2100
        WHEN p.name ILIKE v_prefix THEN 2095
        ELSE 1090
      END)::integer AS match_rank
    FROM parties p
    WHERE p.type = 'employee'
      AND (
        p.code ILIKE v_contains
        OR p.name ILIKE v_contains
        OR p.contact_name ILIKE v_contains
        OR p.email ILIKE v_contains
        OR p.phone ILIKE v_contains
      )
    ORDER BY 16 DESC, p.name ASC, p.code ASC
    LIMIT v_limit;
  END IF;

  IF cardinality(v_acct_ids) > 0 AND (p_type IS NULL OR p_type = 'voucher') THEN
    RETURN QUERY
    SELECT
      vsub.company_id,
      vsub.id,
      'voucher'::text AS entity_type,
      vsub.code_or_number,
      vsub.name_or_subtype,
      ''::text AS party_code,
      vsub.extra_1,
      ''::text AS extra_2,
      ''::text AS extra_3,
      ''::text AS extra_4,
      ''::text AS extra_5,
      vsub.status,
      NULL::text AS project_id,
      vsub.record_date,
      coalesce(
        (SELECT sum(vl.debit_paise) FROM voucher_lines vl WHERE vl.voucher_id = vsub.uuid_id),
        0
      )::bigint AS amount_paise,
      vsub.match_rank
    FROM (
      SELECT
        v.company_id::text AS company_id,
        v.id AS uuid_id,
        v.id::text AS id,
        coalesce(v.number, '') AS code_or_number,
        v.type::text AS name_or_subtype,
        v.narration AS extra_1,
        v.status::text AS status,
        v.voucher_date::text AS record_date,
        (CASE
          WHEN lower(coalesce(v.number, '')) = v_exact THEN 3100
          WHEN coalesce(v.number, '') ILIKE v_prefix THEN 2100
          WHEN lower(v.narration) = v_exact THEN 3095
          WHEN v.narration ILIKE v_prefix THEN 2095
          ELSE 1090
        END)::integer AS match_rank
      FROM vouchers v
      WHERE v.company_id = ANY(v_acct_ids)
        AND (
          v.number ILIKE v_contains
          OR v.narration ILIKE v_contains
        )
      ORDER BY 9 DESC, v.voucher_date DESC, v.id ASC
      LIMIT v_limit
    ) vsub;
  END IF;

  IF cardinality(v_proj_ids) > 0 AND (p_type IS NULL OR p_type = 'project') THEN
    RETURN QUERY
    SELECT
      pr.company_id::text AS company_id,
      pr.id::text AS id,
      'project'::text AS entity_type,
      pr.code AS code_or_number,
      pr.name AS name_or_subtype,
      coalesce(cl.code, '') AS party_code,
      pr.location AS extra_1,
      coalesce(cl.name, '') AS extra_2,
      ''::text AS extra_3,
      ''::text AS extra_4,
      ''::text AS extra_5,
      pr.status::text AS status,
      pr.id::text AS project_id,
      pr.start_date::text AS record_date,
      nullif(pr.contract_value_paise, 0)::bigint AS amount_paise,
      (CASE
        WHEN lower(pr.code) = v_exact THEN 3100
        WHEN lower(pr.name) = v_exact THEN 3095
        WHEN pr.code ILIKE v_prefix THEN 2100
        WHEN pr.name ILIKE v_prefix THEN 2095
        ELSE 1090
      END)::integer AS match_rank
    FROM projects pr
    LEFT JOIN parties cl ON cl.id = pr.client_id
    WHERE pr.company_id = ANY(v_proj_ids)
      AND (
        pr.code ILIKE v_contains
        OR pr.name ILIKE v_contains
        OR pr.location ILIKE v_contains
      )
    ORDER BY 16 DESC, pr.code ASC
    LIMIT v_limit;
  END IF;

  IF cardinality(v_any_ids) > 0 AND (p_type IS NULL OR p_type = 'site') THEN
    RETURN QUERY
    SELECT
      d.company_id::text AS company_id,
      d.id::text AS id,
      'site'::text AS entity_type,
      d.code AS code_or_number,
      d.name AS name_or_subtype,
      coalesce(pr.code, '') AS party_code,
      d.location AS extra_1,
      coalesce(pr.name, '') AS extra_2,
      ''::text AS extra_3,
      ''::text AS extra_4,
      ''::text AS extra_5,
      d.status::text AS status,
      d.project_id::text AS project_id,
      NULL::text AS record_date,
      NULL::bigint AS amount_paise,
      (CASE
        WHEN lower(d.code) = v_exact THEN 3100
        WHEN lower(d.name) = v_exact THEN 3095
        WHEN d.code ILIKE v_prefix THEN 2100
        WHEN d.name ILIKE v_prefix THEN 2095
        ELSE 1090
      END)::integer AS match_rank
    FROM dimension_values d
    LEFT JOIN projects pr ON pr.id = d.project_id
    WHERE d.company_id = ANY(v_any_ids)
      AND d.kind = 'site'
      AND (
        d.code ILIKE v_contains
        OR d.name ILIKE v_contains
        OR d.location ILIKE v_contains
      )
    ORDER BY 16 DESC, d.code ASC
    LIMIT v_limit;
  END IF;
END;
$function$;
--> statement-breakpoint
ALTER FUNCTION "public"."lw_search_companies"(uuid[], boolean[], boolean[], text, text, integer)
  SET plan_cache_mode = 'force_custom_plan';
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerworks_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."party_company_settings" TO "ledgerworks_app";
    REVOKE ALL ON FUNCTION "public"."party_used_outside_company"(uuid, uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION "public"."party_used_outside_company"(uuid, uuid) TO "ledgerworks_app";
    REVOKE ALL ON FUNCTION "public"."lw_search_companies"(uuid[], boolean[], boolean[], text, text, integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION "public"."lw_search_companies"(uuid[], boolean[], boolean[], text, text, integer) TO "ledgerworks_app";
  END IF;
END
$$;