DO $$
DECLARE
  rec RECORD;
  idx integer := 1;
  candidate text;
BEGIN
  FOR rec IN
    SELECT "id", "requested_by"
    FROM "devices"
    WHERE "status" = 'pending' OR ("status" = 'approved' AND "number_prefix" IS NULL)
    ORDER BY "requested_at" ASC, "id" ASC
  LOOP
    candidate := NULL;
    IF (SELECT "number_prefix" FROM "devices" WHERE "id" = rec."id") IS NULL THEN
      LOOP
        candidate := 'D' || lpad(idx::text, 2, '0');
        EXIT WHEN NOT EXISTS (SELECT 1 FROM "devices" WHERE "number_prefix" = candidate);
        idx := idx + 1;
      END LOOP;
    END IF;

    UPDATE "devices"
    SET
      "status" = 'approved',
      "number_prefix" = COALESCE("number_prefix", candidate),
      "approved_by" = COALESCE("approved_by", rec."requested_by"),
      "approved_at" = COALESCE("approved_at", now())
    WHERE "id" = rec."id";
  END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "status" SET DEFAULT 'approved';
