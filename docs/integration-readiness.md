# LedgerWorks Integration Readiness Assessment

**Requirement:** `14.7` — Readiness evaluation across bank feeds, payroll, e-invoicing, and document storage.  
**Assessment Basis:** Current codebase audit across `packages/domain`, `apps/server`, and `deploy/`.

---

## Executive Summary

| Integration Area             | Current Status in LedgerWorks                                                                                                                                                 | Production Readiness                                                                                      | Required Work for Full Automated Live Integration                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **1. Bank Feeds**            | Statement file importer (CSV/XLSX) + auto-matching engine implemented (`F6.04`)                                                                                               | File-based workflow **Ready**; Direct API bank feed **Future phase**                                      | Connect RBI Account Aggregator / Bank Host-to-Host SFTP / API polling worker feeding `bank_statement_imports`     |
| **2. Payroll**               | Contractor labour attendance/bills, employee advances, settlements, reimbursements, TA/DA grades implemented (`F4.03`–`F4.09`, `F5.03`–`F5.04`)                               | Expense & subcontractor payout accounting **Ready**; Statutory payroll engine **Out-of-scope / External** | Add CSV/API payroll journal + bank-batch import adapter mapping salary/PF/ESI/PT ledgers                          |
| **3. E-Invoicing (GST IRP)** | GSTIN validation, Place of Supply, CGST/SGST/IGST split, Credit/Debit Notes, GSTR summaries & CSV/XLSX exports (`F6.06`–`F6.09`)                                              | Tax accounting & GSTR filing prep **Ready**; Live IRP IRN/QR **Future phase**                             | Build GST Suvidha Provider (GSP) / NIC IRP client & persist `IRN`, `AckNo`, signed QR JSON on posted B2B invoices |
| **4. Document Storage**      | SeaweedFS S3 object store (`apps/server/src/attachments/store.ts`) + encrypted SQLCipher offline attachment queue + Rclone/Restic backup (`F2.02`, `F3.06`, `F4.05`, `F8.02`) | **Production Ready**                                                                                      | Configure offsite Restic destination sync in production `deploy/.env`                                             |

---

## 1. Bank Feeds

### Implemented Today

- **Formats Supported (`packages/domain/src/bank-reconciliation.ts`):** Built-in column parsers for **Generic CSV / Excel**, **HDFC Bank**, **ICICI Bank**, and **SBI** (`BANK_STATEMENT_FORMATS`).
- **Workflow (`apps/server/src/banking/reconciliation.ts`):** Upload statement -> automatic matching against posted ledger entries (`suggestBankMatches`) -> manual reconciliation match -> one-click bank adjustment voucher posting (bank charges / interest) -> reconciliation report & period-close checklist integration.
- **Cheque & Reference Controls (`F6.03`):** Cheque Register tracks issued/received cheque numbers with duplicate warnings.

### Gap / Integration Seam for Live Feeds

- Live bank APIs (NEFT/RTGS/UPI webhook notifications, HDFC/ICICI corporate API, or RBI Account Aggregator FIP pulls) are not directly connected.
- **Readiness Verdict:** Clean ingestion seam exists via `parseBankStatement` and `bank_statement_imports`; scheduled SFTP/API adapters can feed the same matching pipeline without schema redesign.

---

## 2. Payroll & Worker Payouts

### Implemented Today

- **Employee Expenses & Reimbursements (`apps/server/src/{advances,claims,reimbursements}/`):** TA/DA grades (`fixed` per-km/DA and `actual`), cash/bank employee advances, claim settlement netting, and reimbursement payouts.
- **Site Labour (`apps/server/src/projects/routes.ts`):** Offline-capable daily labour attendance/work records mapped to contractor bills, gross/deduction/net payables, and Section 194C TDS.
- **Ledger Bulk Import (`apps/server/src/import/bulk-import.ts`):** Balanced vouchers, opening balances, and vendor/employee party masters.

### Gap / Integration Seam for Payroll Systems

- Dedicated monthly salaried payroll calculations (CTC breakup, PF/ESIC/PT/LWF statutory challans, Form 16 Part A/B salary TDS 24Q) live outside LedgerWorks (e.g., Zoho Payroll, Keka, GreyHR).
- **Readiness Verdict:** Monthly payroll summary JV can be imported cleanly via Bulk Import / Voucher API, and employee net payouts can run against salary payable ledgers; a dedicated payroll CSV/API connector is straightforward post-go-live if automated HRMS sync is requested.

---

## 3. E-Invoicing (GST IRP & E-Way Bill)

### Implemented Today

- **Tax Calculation (`packages/domain/src/gst.ts`, `tax-code.ts`):** Format + check-digit validation on 15-character GSTINs, Indian state code mapping, intra-state CGST+SGST (`50/50` split) vs. inter-state IGST determination, effective-dated tax codes, and ineligible input-tax flags.
- **Tax Compliance Reports (`packages/domain/src/tax-report.ts`):** GSTR Output (`invoices` + `credit_notes`) and GSTR Input (`bills` + `debit_notes` + `office_expenses`) breakdowns downloadable in CSV and Excel (`taxReportToCsv`, `taxReportToXlsx`).

### Gap / Integration Seam for Live IRP

- No outbound HTTP integration to NIC IRP / GSP sandbox or production endpoints for real-time B2B `IRN` generation, cancellation within 24h, or signed QR code embedding in invoice PDFs (`pdf.ts`).
- **Readiness Verdict:** All invoice tax fields (`invoice_number`, `invoice_date`, `customer_gstin`, `place_of_supply`, taxable & CGST/SGST/IGST splits) required for GST IRP Schema v1.1 are already captured and validated cleanly; add optional `irn`/`ack_no`/`signed_qr` columns + GSP client when turnover crosses the statutory e-invoicing threshold.

---

## 4. Document Storage (Attachments & Archives)

### Implemented Today

- **Object Storage (`deploy/docker-compose.yml` -> `storage` SeaweedFS):** S3-compatible server (`http://storage:8333`) with persistent `storage-data` Docker volume, storing party documents (`contract`, `tax_certificate`, `bank_details`), supplier bill scans, client invoice proofs, petty cash vouchers, and TA/DA claim receipts.
- **Validation & Security (`packages/domain/src/party-document.ts`, `apps/server/src/attachments/store.ts`):** `MAX_DOCUMENT_BYTES = 10 MiB` (`10,485,760` bytes), strict extension whitelist (`pdf, png, jpg, jpeg, webp, doc, docx, xls, xlsx, csv, txt`), per-company RLS/permission enforcement on downloads, and audit entries.
- **Offline Desktop Sync (`F3.06`):** Captures attachments locally in encrypted offline storage when disconnected and uploads automatically on reconnect with retry/idempotency.
- **Backup Integration (`F8.02`):** `deploy/scripts/backup-run.mjs` mirrors `S3_BUCKET` to `BACKUP_S3_BUCKET` via `rclone` and captures encrypted `restic` snapshots.
- **Readiness Verdict:** **Fully production-ready.** No architectural blockers; only configure off-server destination for `RESTIC_REPOSITORY` backups prior to production cutover.
