ALTER TABLE "labour_attendance" ADD COLUMN "billed_bill_line_id" uuid;--> statement-breakpoint
ALTER TABLE "labour_attendance" ADD CONSTRAINT "labour_attendance_billed_bill_line_id_bill_lines_id_fk" FOREIGN KEY ("billed_bill_line_id") REFERENCES "public"."bill_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labour_attendance_billed_line_idx" ON "labour_attendance" USING btree ("billed_bill_line_id");--> statement-breakpoint
UPDATE "labour_attendance" la
SET "billed_bill_line_id" = (
  SELECT bl."id"
  FROM "bill_lines" bl
  WHERE bl."bill_id" = la."billed_bill_id"
  ORDER BY bl."line_no" ASC
  LIMIT 1
)
WHERE la."billed_bill_id" IS NOT NULL
  AND la."billed_bill_line_id" IS NULL
  AND (
    SELECT count(*)
    FROM "bill_lines" bl
    WHERE bl."bill_id" = la."billed_bill_id"
  ) = 1;--> statement-breakpoint
UPDATE "labour_attendance" la
SET "billed_bill_line_id" = (
  SELECT bl."id"
  FROM "bill_lines" bl
  WHERE bl."bill_id" = la."billed_bill_id"
    AND bl."site_id" = la."site_id"
    AND left(lower(bl."description"), length(la."activity") + 3) = lower(la."activity") || ' · '
  ORDER BY bl."line_no" ASC
  LIMIT 1
)
WHERE la."billed_bill_id" IS NOT NULL
  AND la."billed_bill_line_id" IS NULL;--> statement-breakpoint
UPDATE "bill_lines" bl
SET "billable_status" = 'billable',
    "client_id" = COALESCE(bl."client_id", p."client_id")
FROM "bills" b, "projects" p
WHERE bl."bill_id" = b."id"
  AND bl."project_id" = p."id"
  AND b."status" <> 'rejected'
  AND bl."billed_invoice_id" IS NULL
  AND bl."billable_status" = 'non_billable'
  AND p."client_id" IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM "labour_attendance" la
    WHERE la."is_billable" = true
      AND (
        la."billed_bill_line_id" = bl."id"
        OR (
          la."billed_bill_line_id" IS NULL
          AND la."billed_bill_id" = bl."bill_id"
          AND (bl."site_id" IS NULL OR bl."site_id" = la."site_id")
        )
      )
  );