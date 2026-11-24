CREATE TYPE "public"."sync_change_op" AS ENUM('insert', 'update', 'delete');--> statement-breakpoint
CREATE TABLE "sync_changes" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"collection" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"op" "sync_change_op" NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD CONSTRAINT "sync_changes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sync_changes_company_seq_idx" ON "sync_changes" USING btree ("company_id","seq");--> statement-breakpoint
CREATE POLICY "sync_changes_company_isolation" ON "sync_changes" AS PERMISSIVE FOR ALL TO public USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE FUNCTION "current_sync_seq"() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(MAX("seq"), 0)::bigint FROM "sync_changes";
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "current_sync_seq"() TO PUBLIC;--> statement-breakpoint
CREATE FUNCTION "emit_sync_change"(
  p_company_id uuid,
  p_collection text,
  p_entity_id uuid,
  p_op "sync_change_op"
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_company_id IS NULL OR p_entity_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "companies" WHERE "id" = p_company_id) THEN
    RETURN;
  END IF;
  INSERT INTO "sync_changes" ("company_id", "collection", "entity_id", "op")
  VALUES (p_company_id, p_collection, p_entity_id, p_op);
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_entity_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", TG_ARGV[0], NEW."id", 'insert');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", TG_ARGV[0], NEW."id", 'update');
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", TG_ARGV[0], OLD."id", 'delete');
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_company_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."id", 'meta', NEW."id", 'insert');
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."id", 'meta', NEW."id", 'update');
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_meta_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company_id uuid;
BEGIN
  v_company_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."company_id" ELSE NEW."company_id" END;
  PERFORM "emit_sync_change"(v_company_id, 'meta', v_company_id, 'update');
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_company_member_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'people', NEW."user_id", 'insert');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'people', NEW."user_id", 'update');
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'people', OLD."user_id", 'delete');
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_project_member_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company_id uuid;
  v_project_id uuid;
  v_user_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_company_id := OLD."company_id";
    v_project_id := OLD."project_id";
    v_user_id := OLD."user_id";
  ELSE
    v_company_id := NEW."company_id";
    v_project_id := NEW."project_id";
    v_user_id := NEW."user_id";
  END IF;
  PERFORM "emit_sync_change"(v_company_id, 'projects', v_project_id, 'update');
  PERFORM "emit_sync_change"(v_company_id, 'people', v_user_id, 'update');
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_accounting_period_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'periodCloses', NEW."id", 'insert');
    PERFORM "emit_sync_change"(NEW."company_id", 'financialYears', NEW."financial_year_id", 'update');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'periodCloses', NEW."id", 'update');
    PERFORM "emit_sync_change"(NEW."company_id", 'financialYears', NEW."financial_year_id", 'update');
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'periodCloses', OLD."id", 'delete');
    PERFORM "emit_sync_change"(OLD."company_id", 'financialYears', OLD."financial_year_id", 'update');
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_voucher_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'vouchers', NEW."id", 'insert');
    IF NEW."reversal_of_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'vouchers', NEW."reversal_of_id", 'update');
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'vouchers', NEW."id", 'update');
    IF NEW."reversal_of_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'vouchers', NEW."reversal_of_id", 'update');
    END IF;
    IF OLD."reversal_of_id" IS NOT NULL AND OLD."reversal_of_id" IS DISTINCT FROM NEW."reversal_of_id" THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'vouchers', OLD."reversal_of_id", 'update');
    END IF;
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'vouchers', OLD."id", 'delete');
    IF OLD."reversal_of_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'vouchers', OLD."reversal_of_id", 'update');
    END IF;
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_voucher_line_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'vouchers', OLD."voucher_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'vouchers', NEW."voucher_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_bill_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'bills', OLD."bill_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'bills', NEW."bill_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_payment_allocation_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'payments', OLD."payment_id", 'update');
    PERFORM "emit_sync_change"(OLD."company_id", 'bills', OLD."bill_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'payments', NEW."payment_id", 'update');
  PERFORM "emit_sync_change"(NEW."company_id", 'bills', NEW."bill_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_invoice_child_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'invoices', OLD."invoice_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_receipt_allocation_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'receipts', OLD."receipt_id", 'update');
    PERFORM "emit_sync_change"(OLD."company_id", 'invoices', OLD."invoice_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'receipts', NEW."receipt_id", 'update');
  PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_retention_release_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'retentionReleases', NEW."id", 'insert');
    PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'retentionReleases', NEW."id", 'update');
    PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'retentionReleases', OLD."id", 'delete');
    PERFORM "emit_sync_change"(OLD."company_id", 'invoices', OLD."invoice_id", 'update');
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_party_netting_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'nettings', NEW."id", 'insert');
    IF NEW."bill_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'bills', NEW."bill_id", 'update');
    END IF;
    IF NEW."invoice_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'nettings', NEW."id", 'update');
    IF NEW."bill_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'bills', NEW."bill_id", 'update');
    END IF;
    IF OLD."bill_id" IS NOT NULL AND OLD."bill_id" IS DISTINCT FROM NEW."bill_id" THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'bills', OLD."bill_id", 'update');
    END IF;
    IF NEW."invoice_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(NEW."company_id", 'invoices', NEW."invoice_id", 'update');
    END IF;
    IF OLD."invoice_id" IS NOT NULL AND OLD."invoice_id" IS DISTINCT FROM NEW."invoice_id" THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'invoices', OLD."invoice_id", 'update');
    END IF;
    RETURN NEW;
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'nettings', OLD."id", 'delete');
    IF OLD."bill_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'bills', OLD."bill_id", 'update');
    END IF;
    IF OLD."invoice_id" IS NOT NULL THEN
      PERFORM "emit_sync_change"(OLD."company_id", 'invoices', OLD."invoice_id", 'update');
    END IF;
    RETURN OLD;
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_approval_request_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company_id uuid;
  v_doc_type "approval_document_type";
  v_doc_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'approvalRequests', NEW."id", 'insert');
    v_company_id := NEW."company_id";
    v_doc_type := NEW."document_type";
    v_doc_id := NEW."document_id";
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM "emit_sync_change"(NEW."company_id", 'approvalRequests', NEW."id", 'update');
    v_company_id := NEW."company_id";
    v_doc_type := NEW."document_type";
    v_doc_id := NEW."document_id";
  ELSE
    PERFORM "emit_sync_change"(OLD."company_id", 'approvalRequests', OLD."id", 'delete');
    v_company_id := OLD."company_id";
    v_doc_type := OLD."document_type";
    v_doc_id := OLD."document_id";
  END IF;
  IF v_doc_type = 'bill' THEN
    PERFORM "emit_sync_change"(v_company_id, 'bills', v_doc_id, 'update');
  ELSIF v_doc_type = 'invoice' THEN
    PERFORM "emit_sync_change"(v_company_id, 'invoices', v_doc_id, 'update');
  ELSIF v_doc_type = 'netting' THEN
    PERFORM "emit_sync_change"(v_company_id, 'nettings', v_doc_id, 'update');
  ELSIF v_doc_type = 'journal' THEN
    PERFORM "emit_sync_change"(v_company_id, 'vouchers', v_doc_id, 'update');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "sync_change_approval_event_row"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "emit_sync_change"(OLD."company_id", 'approvalRequests', OLD."request_id", 'update');
    RETURN OLD;
  END IF;
  PERFORM "emit_sync_change"(NEW."company_id", 'approvalRequests', NEW."request_id", 'update');
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "companies_sync_change" AFTER INSERT OR UPDATE ON "companies" FOR EACH ROW EXECUTE FUNCTION "sync_change_company_row"();--> statement-breakpoint
CREATE TRIGGER "company_members_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "company_members" FOR EACH ROW EXECUTE FUNCTION "sync_change_company_member_row"();--> statement-breakpoint
CREATE TRIGGER "attachments_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "attachments" FOR EACH ROW EXECUTE FUNCTION "sync_change_meta_child_row"();--> statement-breakpoint
CREATE TRIGGER "voucher_number_series_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "voucher_number_series" FOR EACH ROW EXECUTE FUNCTION "sync_change_meta_child_row"();--> statement-breakpoint
CREATE TRIGGER "opening_balances_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "opening_balances" FOR EACH ROW EXECUTE FUNCTION "sync_change_meta_child_row"();--> statement-breakpoint
CREATE TRIGGER "approval_workflows_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "approval_workflows" FOR EACH ROW EXECUTE FUNCTION "sync_change_meta_child_row"();--> statement-breakpoint
CREATE TRIGGER "ledger_groups_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "ledger_groups" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('ledgerGroups');--> statement-breakpoint
CREATE TRIGGER "ledgers_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "ledgers" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('ledgers');--> statement-breakpoint
CREATE TRIGGER "financial_years_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "financial_years" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('financialYears');--> statement-breakpoint
CREATE TRIGGER "accounting_periods_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "accounting_periods" FOR EACH ROW EXECUTE FUNCTION "sync_change_accounting_period_row"();--> statement-breakpoint
CREATE TRIGGER "dimension_values_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "dimension_values" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('dimensionValues');--> statement-breakpoint
CREATE TRIGGER "projects_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "projects" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('projects');--> statement-breakpoint
CREATE TRIGGER "project_members_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "project_members" FOR EACH ROW EXECUTE FUNCTION "sync_change_project_member_row"();--> statement-breakpoint
CREATE TRIGGER "parties_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "parties" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('parties');--> statement-breakpoint
CREATE TRIGGER "vouchers_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "vouchers" FOR EACH ROW EXECUTE FUNCTION "sync_change_voucher_row"();--> statement-breakpoint
CREATE TRIGGER "voucher_lines_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "voucher_lines" FOR EACH ROW EXECUTE FUNCTION "sync_change_voucher_line_row"();--> statement-breakpoint
CREATE TRIGGER "bills_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "bills" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('bills');--> statement-breakpoint
CREATE TRIGGER "bill_lines_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "bill_lines" FOR EACH ROW EXECUTE FUNCTION "sync_change_bill_child_row"();--> statement-breakpoint
CREATE TRIGGER "debit_notes_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "debit_notes" FOR EACH ROW EXECUTE FUNCTION "sync_change_bill_child_row"();--> statement-breakpoint
CREATE TRIGGER "supplier_payments_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "supplier_payments" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('payments');--> statement-breakpoint
CREATE TRIGGER "payment_allocations_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "payment_allocations" FOR EACH ROW EXECUTE FUNCTION "sync_change_payment_allocation_row"();--> statement-breakpoint
CREATE TRIGGER "recurring_bills_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "recurring_bills" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('recurringBills');--> statement-breakpoint
CREATE TRIGGER "invoices_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('invoices');--> statement-breakpoint
CREATE TRIGGER "invoice_lines_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "invoice_lines" FOR EACH ROW EXECUTE FUNCTION "sync_change_invoice_child_row"();--> statement-breakpoint
CREATE TRIGGER "credit_notes_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "credit_notes" FOR EACH ROW EXECUTE FUNCTION "sync_change_invoice_child_row"();--> statement-breakpoint
CREATE TRIGGER "customer_receipts_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "customer_receipts" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('receipts');--> statement-breakpoint
CREATE TRIGGER "receipt_allocations_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "receipt_allocations" FOR EACH ROW EXECUTE FUNCTION "sync_change_receipt_allocation_row"();--> statement-breakpoint
CREATE TRIGGER "retention_releases_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "retention_releases" FOR EACH ROW EXECUTE FUNCTION "sync_change_retention_release_row"();--> statement-breakpoint
CREATE TRIGGER "party_nettings_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "party_nettings" FOR EACH ROW EXECUTE FUNCTION "sync_change_party_netting_row"();--> statement-breakpoint
CREATE TRIGGER "approval_requests_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "approval_requests" FOR EACH ROW EXECUTE FUNCTION "sync_change_approval_request_row"();--> statement-breakpoint
CREATE TRIGGER "approval_events_sync_change" AFTER INSERT OR UPDATE OR DELETE ON "approval_events" FOR EACH ROW EXECUTE FUNCTION "sync_change_approval_event_row"();--> statement-breakpoint
CREATE TRIGGER "audit_log_sync_change" AFTER INSERT ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "sync_change_entity_row"('auditEntries');
