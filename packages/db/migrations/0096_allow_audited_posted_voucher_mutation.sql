CREATE OR REPLACE FUNCTION "vouchers_posted_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.allow_posted_voucher_mutation', true) = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF OLD."status" = 'posted' THEN
    RAISE EXCEPTION 'Posted voucher % cannot be changed. Reverse it instead.', OLD."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "voucher_lines_posted_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_status "voucher_status";
BEGIN
  IF current_setting('app.allow_posted_voucher_mutation', true) = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT "status" INTO parent_status FROM "vouchers"
  WHERE "id" = COALESCE(NEW."voucher_id", OLD."voucher_id");
  IF parent_status = 'posted' THEN
    RAISE EXCEPTION 'Lines of a posted voucher cannot be changed. Reverse the voucher instead.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "voucher_linked_table"(p_voucher_id uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  rec record;
  hit boolean;
BEGIN
  FOR rec IN
    SELECT
      cls.relname AS tbl,
      att.attname AS col
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
    WHERE con.contype = 'f'
      AND con.confrelid = 'vouchers'::regclass
      AND cls.relname NOT IN ('voucher_lines', 'vouchers')
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE %I = $1)', rec.tbl, rec.col)
      INTO hit
      USING p_voucher_id;
    IF hit THEN
      RETURN rec.tbl;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
