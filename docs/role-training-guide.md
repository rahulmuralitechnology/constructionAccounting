# LedgerWorks Role-Based Training Curriculum

**Requirement:** `14.6` — Role-based training guide aligned to `packages/domain/src/permissions.ts` and the in-app Help Centre (`packages/domain/src/help.ts`, `/help`).

---

## 1. System Role Matrix Overview

LedgerWorks enforces access by user, company, and (for Project Managers) assigned projects:

| Role                                        | `accounting`                                       | `projects`               | `documents`                        | Key Operational Focus                                                                                            |
| ------------------------------------------- | -------------------------------------------------- | ------------------------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Owner** (`isOwner`)                       | All actions across all companies                   | All actions              | All actions                        | Group oversight, consolidated reports, year-end hard close, backups, users, updates, remote access               |
| **Company Administrator** (`company_admin`) | All actions                                        | All actions              | All actions                        | Company master setup, Chart/TDS/Tax setup, approvals, period reopen, users, devices                              |
| **Accountant** (`accountant`)               | `view`, `create`, `edit`, `post`, `void`, `export` | `view`, `export`         | `view`, `create`, `edit`, `export` | Vouchers, supplier bills, GST/TDS compliance, bank reconciliation, migration, financial statements               |
| **Project Manager** (`project_manager`)     | `view` _(assigned projects)_                       | `view`, `edit`, `export` | _(none)_                           | Project budgets, materials, labour attendance, equipment hire, RA billing, billable flagging                     |
| **Approver** (`approver`)                   | `view`, `approve`, `export`                        | `view`, `approve`        | `view`                             | Approval inbox review, policy-flag inspection, monetary tier escalation & audit rejections                       |
| **Cashier** (`cashier`)                     | `view`, `create`                                   | `view`                   | `view`                             | Site petty cash custody, denomination counts, employee claim payouts, supplier/customer receipts                 |
| **Auditor** (`auditor`)                     | `view`, `export`                                   | `view`, `export`         | `view`, `export`                   | Read-only financial statement inspection, audit trail review, CSV/XLSX/PDF exports (including Cloudflare Tunnel) |

---

## 2. Training Modules & Practical Exercises

### Module A — Common Foundations (All Staff)

- **Web vs. Windows Desktop App:** Signing in (`F0.03`), enforcing TOTP MFA (`/security`), switching companies (`CompanySwitcher`), Global Search (`Ctrl+K`, `/search`), notifications (`/notifications`), and contextual Help Centre links (`/help`).
- **Desktop Connectivity & Offline Mode (`F0.12`, `F3.01`–`F3.09`, `F8.06`):** Registering a workstation (`/register-device`), verifying LAN vs. Tailscale status on `/server`, monitoring the unsynced banner on reports, resolving rejected sync items on `/sync-issues`, and understanding Day 3 / Day 7 / Day 14 offline rules.

### Module B — Owner & Company Administrator Track

- **Guides (`HELP_GUIDES`):** `owner-group-consolidation`, `owner-backups-governance`
- **Hands-on Lab:**
  1. Inspect `/owner-dashboard` across entities, drill into company ledgers, check `/cash-position`, and approve an inter-company entry (`/inter-company`).
  2. Complete `/group/account-mapping`, resolve unmapped warnings, and generate `/group/consolidation` and `/group/cash-flow` with eliminations verified to zero.
  3. Approve/revoke a desktop workstation (`/devices`), invite a user and enforce MFA (`/users`), review backup & staging restore logs (`/backups`), check Desktop auto-updates (`/about`), and inspect Remote access endpoints (`/security`).
  4. Execute monthly soft close (`/c/:id/period-close`) and year-end hard close (`/c/:id/financial-years`).

### Module C — Accountant Track

- **Guides (`HELP_GUIDES`):** `accountant-vouchers-ledgers`, `accountant-payables-tax`, `accountant-data-migration`
- **Hands-on Lab:**
  1. Configure Chart of Accounts (`/c/:id/chart`), Ledgers with mandatory dimensions (`/c/:id/ledgers`), Voucher numbering rules (`/c/:id/voucher-numbering`), Tax codes, and TDS sections.
  2. Post balanced journals, reverse a posted entry with reason (`/c/:id/vouchers`), enter opening balances (`/c/:id/opening-balances`).
  3. Enter and post Supplier Bills (`/c/:id/bills`) checking intra-state CGST+SGST vs. inter-state IGST, Section 194C/194J TDS withholding, debit notes, recurring bills, and party ledger AP/AR separation + explicit netting (`/c/:id/netting`).
  4. Reconcile HDFC/ICICI/SBI/Generic CSV/XLSX bank statements (`/c/:id/banking`), verify GSTR/TDS outputs on `/c/:id/tax-reports`, and import & reconcile a legacy Tally XML / Excel migration workbook (`/c/:id/migration`).

### Module D — Project Manager Track

- **Guides (`HELP_GUIDES`):** `pm-projects-costs`, `pm-client-billing`, `claims-guide`
- **Hands-on Lab:**
  1. Configure project sites, category budgets, and WBS cost tags (`/c/:id/projects`), monitoring Budget vs. Actual variance (`/c/:id/project-reports`).
  2. Record site material receipts/issues (GRN), labour attendance/contractor bills (with retention/advance deductions), and equipment hire durations.
  3. Flag billable vs. non-billable costs (`/c/:id/billable-costs`), approve variations, and generate RA Client Invoices using Exact-cost, Cost-plus, Agreed-rate, and Milestone schedules (`/c/:id/invoices`).

### Module E — Approver Track

- **Guides (`HELP_GUIDES`):** `approver-workflow-limits`
- **Hands-on Lab:**
  1. Review pending items on `/c/:id/approvals`, inspect policy flags (missing receipts, over-limit claims) and attached bills/receipts, and verify monetary tier routing/escalation.
  2. Approve clean submissions, return incomplete claims with comments, and verify chronological audit trail history.

### Module F — Cashier Track

- **Guides (`HELP_GUIDES`):** `cashier-petty-cash`, `cashier-receipts-payouts`, `claims-guide`
- **Hands-on Lab:**
  1. Issue petty cash vouchers within single-voucher/float limits (`/c/:id/petty-cash`), upload receipt photos offline/online, perform denomination cash count reconciliation, and request replenishment.
  2. Pay approved supplier bills (`/c/:id/payments`) and employee reimbursements (`/c/:id/reimbursements`), recording cheque numbers cleanly on `/c/:id/banking/cheques`, and allocate incoming client receipts (`/c/:id/receipts`).
  3. Verify cashier offline posting restrictions (petty cash allowed; journals rejected).

### Module G — External & Internal Auditor Track

- **Guides (`HELP_GUIDES`):** `auditor-inspection`
- **Hands-on Lab:**
  1. Connect through the read-only Cloudflare Auditor Tunnel (`CLOUDFLARE_AUDITOR_HOST`), confirm read-only banner (`External auditor tunnel — read-only access`), and navigate Trial Balance, General Ledger, P&L, Balance Sheet, Migration Reconciliation, and Tax Sign-Off screens.
  2. Export XLSX, CSV, and print-ready PDF packs and verify export actions are recorded in the Audit Trail.

---

## 3. Session Delivery & Sign-Off Sheet _(Human Completion Required)_

| Track                                         | Instructor | Date | Attendees | Status  | Sign-off |
| --------------------------------------------- | ---------- | ---- | --------- | ------- | -------- |
| Track A: Common Foundations & Offline Desktop |            |      |           | Planned | Pending  |
| Track B: Owner & Company Admin Governance     |            |      |           | Planned | Pending  |
| Track C: Accountant Core, Tax & Migration     |            |      |           | Planned | Pending  |
| Track D: Project Manager Operations & Billing |            |      |           | Planned | Pending  |
| Track E: Approver Workflow & Policy Controls  |            |      |           | Planned | Pending  |
| Track F: Cashier Petty Cash & Payouts         |            |      |           | Planned | Pending  |
| Track G: Auditor Read-Only Portal & Exports   |            |      |           | Planned | Pending  |
