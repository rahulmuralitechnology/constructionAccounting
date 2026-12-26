ALTER TABLE "equipment_hires"
  ADD COLUMN IF NOT EXISTS "start_reading_milli" bigint,
  ADD COLUMN IF NOT EXISTS "end_reading_milli" bigint;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'equipment_hires_readings_valid'
  ) THEN
    ALTER TABLE "equipment_hires"
      ADD CONSTRAINT "equipment_hires_readings_valid"
      CHECK (
        ("start_reading_milli" IS NULL AND "end_reading_milli" IS NULL)
        OR (
          "start_reading_milli" IS NOT NULL
          AND "end_reading_milli" IS NOT NULL
          AND "start_reading_milli" >= 0
          AND "end_reading_milli" > "start_reading_milli"
        )
      );
  END IF;
END
$$;
