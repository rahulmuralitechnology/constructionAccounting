ALTER TABLE "vouchers" ADD COLUMN "reversal_of_id" uuid;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_reversal_of_id_vouchers_id_fk" FOREIGN KEY ("reversal_of_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_reversal_of_key" ON "vouchers" USING btree ("reversal_of_id") WHERE "vouchers"."reversal_of_id" is not null;--> statement-breakpoint
CREATE FUNCTION "vouchers_posted_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'posted' THEN
    RAISE EXCEPTION 'Posted voucher % cannot be changed. Reverse it instead.', OLD."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
CREATE TRIGGER "vouchers_posted_read_only" BEFORE UPDATE OR DELETE ON "vouchers" FOR EACH ROW EXECUTE FUNCTION "vouchers_posted_read_only"();--> statement-breakpoint
CREATE FUNCTION "voucher_lines_posted_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_status "voucher_status";
BEGIN
  SELECT "status" INTO parent_status FROM "vouchers"
  WHERE "id" = COALESCE(NEW."voucher_id", OLD."voucher_id");
  IF parent_status = 'posted' THEN
    RAISE EXCEPTION 'Lines of a posted voucher cannot be changed. Reverse the voucher instead.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
CREATE TRIGGER "voucher_lines_posted_read_only" BEFORE INSERT OR UPDATE OR DELETE ON "voucher_lines" FOR EACH ROW EXECUTE FUNCTION "voucher_lines_posted_read_only"();
