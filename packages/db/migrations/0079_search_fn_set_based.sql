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
          AND p.company_id = ANY(v_acct_ids)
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
          AND p.company_id = ANY(v_acct_ids)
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
      p.company_id::text AS company_id,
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
    WHERE p.company_id = ANY(v_acct_ids)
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
      p.company_id::text AS company_id,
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
    WHERE p.company_id = ANY(v_any_ids)
      AND p.type = 'employee'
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
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerworks_app') THEN
    REVOKE ALL ON FUNCTION public.lw_search_companies(uuid[], boolean[], boolean[], text, text, integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.lw_search_companies(uuid[], boolean[], boolean[], text, text, integer) TO ledgerworks_app;
  END IF;
END
$$;
