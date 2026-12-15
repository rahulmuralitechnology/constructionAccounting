# Chartered Accountant Tax Configuration Review & Sign-Off Checklist

**Requirement:** `11.5` (Feature `F6.10`) — Independent CA review and attestation of Indian GST & TDS configuration prior to production filing.

---

## 1. Tax Architecture Verified in LedgerWorks

| Area                                   | Implemented Behavior & Source Reference                                                                                                                                                                                                                                                                                              | What CA Must Verify on Live Production Company                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Company Statutory IDs**              | Company profile stores `PAN`, `GSTIN` (validated check digit + state code), `TAN`, `State Code`, and `Financial Year Start` (Apr–Mar default).                                                                                                                                                                                       | Confirm legal entity `GSTIN`, `PAN`, `TAN`, and registered `State Code` match GST/TRACES registrations for each group company.                                                              |
| **Tax Codes & Effective Rates**        | `tax_codes` + `tax_code_rates` resolve rate effective for a document's date (`effectiveFrom <= documentDate`, `packages/domain/src/tax-code.ts`). Default resolution precedence: Item/Category -> Ledger -> Party.                                                                                                                   | Verify active GST slabs (`0%`, `5%`, `12%`, `18%`, `28%`, construction SAC/HSN mappings) and effective transition dates per company.                                                        |
| **GST Supply Split & ITC**             | Intra-state splits tax `50%` CGST / `50%` SGST (SGST takes odd paisa); inter-state charges `100%` IGST (`packages/domain/src/gst.ts`). Non-matching GSTIN state vs. Place of Supply raises non-blocking hint. Bills & Expenses support `inputTaxEligible` flag & reason.                                                             | Confirm works-contract vs. goods Place of Supply practices and Blocked Credit (`Section 17(5)`) usage (`inputTaxEligible = false`) on employee/personal expenses.                           |
| **TDS Sections & Thresholds**          | Pre-seeded reference sections (`packages/domain/src/tds.ts`): **194C** (`2%`, ₹30,000 single / ₹1,00,000 annual), **194J** (`10%`, ₹30,000 annual), **194I** (`10%`, ₹2,40,000 annual), **194H** (`2%`, ₹15,000 annual), **194Q** (`0.1%`, ₹50,00,000 annual). Gross -> TDS deduction -> Net Payable enforced on payments (`F2.11`). | Confirm entity-specific `194C` (`1%` Individual/HUF vs. `2%` Company/Firm) assignments on subcontractor Parties, lower/nil TDS certificates (`Sec 197`), and cumulative threshold behavior. |
| **Credit/Debit Notes & Tax Summaries** | `/c/:id/tax-reports` computes GSTR Output (`invoices - credit_notes`), GSTR Input (`bills - debit_notes + office_expenses`), Net GST Payable, and Section/Party TDS schedules with CSV & Excel exports (`packages/domain/src/tax-report.ts`).                                                                                        | Cross-check exported GSTR-1 / GSTR-3B / TDS summary totals on test entries against company manual workings.                                                                                 |
| **Tax Sign-Off & Governance Control**  | Production companies display an explicit warning until CA sign-off is recorded on `/c/:id/tax-reports` (`F6.10`). Subsequent edits to tax codes or TDS sections automatically mark the previous sign-off **`stale`** (`Needs re-review`) and re-trigger the warning.                                                                 | Record formal sign-off in LedgerWorks after completing physical review below so the company audit trail logs CA name, ICAI membership no., date, and notes.                                 |

---

## 2. Chartered Accountant Review Execution Checklist

1. [ ] Inspect **Company Profile** (`/companies`): GSTIN, PAN, TAN, Home State verified against GST Certificate & TAN Allotment Letter.
2. [ ] Review **Chart of Accounts** (`/c/:id/chart` & `/c/:id/ledgers`): Verify Output CGST/SGST/IGST, Input CGST/SGST/IGST, Blocked ITC, TDS Payable (per section), and Retention Payable/Receivable ledgers map cleanly to `group_ledger_mappings`.
3. [ ] Inspect **Tax Codes & Rates** (`/c/:id/tax-codes`): Verify effective dates, rates in percentage/basis points, and ledger/party defaults.
4. [ ] Inspect **TDS Section Rules** (`/c/:id/tds`): Confirm single-bill and annual thresholds and party default sections (`194C` 1% vs 2%, `194J`, `194I`, `194H`, `194Q`).
5. [ ] Review **Period Close Checklist** (`/c/:id/period-close`): Confirm tax review step is active in monthly close governance.
6. [ ] Record CA Sign-Off in **Tax Reports -> Tax Configuration Sign-Off** inside LedgerWorks and complete paper/digital attestation below.

---

## 3. Formal Attestation _(To be Completed by External Chartered Accountant)_

- **Company Legal Name(s) & Codes:** `________________________________________________`
- **Financial Year Reviewed:** `____________________`
- **Reviewing Chartered Accountant Name:** `_________________________________________`
- **ICAI Membership Number / FRN:** `_______________________________________________`
- **Review Date:** `____-__-__`
- **Observations / Conditions:**  
  `__________________________________________________________________________________`  
  `__________________________________________________________________________________`
- **Signature & Seal:** `___________________________`
