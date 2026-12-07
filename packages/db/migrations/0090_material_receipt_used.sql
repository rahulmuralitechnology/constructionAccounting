ALTER TABLE "material_movements" ADD COLUMN "receipt_id" uuid;--> statement-breakpoint
ALTER TABLE "material_movements" ADD CONSTRAINT "material_movements_receipt_id_material_movements_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."material_movements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "material_movements_receipt_key" ON "material_movements" USING btree ("receipt_id");--> statement-breakpoint
-- No stock is kept any more: material received and never issued counts as used when received.
INSERT INTO "material_movements" ("id", "company_id", "project_id", "site_id", "material_id", "kind", "movement_date", "quantity_milli", "rate_paise", "value_paise", "supplier_id", "receipt_id", "reference", "notes", "created_by", "created_at")
SELECT gen_random_uuid(), r."company_id", r."project_id", r."site_id", r."material_id", 'issue', r."movement_date", r."quantity_milli", r."rate_paise", r."value_paise", r."supplier_id", r."id", r."reference", r."notes", r."created_by", r."created_at"
FROM "material_movements" r
WHERE r."kind" = 'receipt'
  AND NOT EXISTS (
    SELECT 1 FROM "material_movements" i
    WHERE i."kind" = 'issue' AND i."project_id" = r."project_id" AND i."site_id" = r."site_id" AND i."material_id" = r."material_id"
  );
--> statement-breakpoint
-- Partly issued material: the balance left in stock is used as one entry on the last receipt date.
INSERT INTO "material_movements" ("id", "company_id", "project_id", "site_id", "material_id", "kind", "movement_date", "quantity_milli", "rate_paise", "value_paise", "activity")
SELECT gen_random_uuid(), s."company_id", s."project_id", s."site_id", s."material_id", 'issue', s.last_receipt, s.qty, round(s.value * 1000.0 / s.qty)::bigint, s.value, 'Balance stock'
FROM (
  SELECT "company_id", "project_id", "site_id", "material_id",
    max("movement_date") FILTER (WHERE "kind" = 'receipt') AS last_receipt,
    sum(CASE WHEN "kind" = 'receipt' THEN "quantity_milli" ELSE -"quantity_milli" END)::bigint AS qty,
    greatest(sum(CASE WHEN "kind" = 'receipt' THEN "value_paise" ELSE -"value_paise" END), 0)::bigint AS value
  FROM "material_movements"
  GROUP BY 1, 2, 3, 4
) s
WHERE s.qty > 0;
