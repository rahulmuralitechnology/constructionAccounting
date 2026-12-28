# LedgerWorks Role-Based Training Curriculum

**Requirement:** `14.6` — Role-based training guide aligned to `packages/domain/src/permissions.ts` and the in-app Help Centre (`packages/domain/src/help.ts`, `/help`).

---

## 1. System Role Matrix Overview

> **Current Production Model (Migrations `0084`, `0091`, `0092`):** LedgerWorks operates with a streamlined **two-role model**:
>
> - **Owner (`isOwner = true`):** Full group oversight across all companies, Users, Devices, Backups & one-click Git restore, Consolidated Reports, Period Bill Unlock approvals, Year-end Hard Close, and Desktop Updates.
> - **Accountant (`accountant`):** Day-to-day company accounting, vouchers, contacts, bills, invoices, receipts, payments, projects, banking, GST/TDS reports, migration, and direct posting (`draft` → `posted` with audited edit/delete for standalone posted entries).
>
> _Historical Note:_ Earlier releases included granular `company_admin`, `project_manager`, `approver`, `cashier`, and `auditor` roles alongside multi-step pre-posting approval queues. Those accounts were migrated cleanly to `accountant` (`0084_two_roles_and_edit_requests.sql`), and pre-posting/device approval gates were removed (`0091`, `0092`). The curriculum modules below retain workflow groupings so teams can still train by job responsibility.

| Role                          | Scope                 | Key Operational Focus                                                                                                                                                    |
| ----------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Owner** (`isOwner`)         | All companies & group | Group KPIs, consolidated reports, period bill unlock approval, year-end hard close, users, devices, backups & one-click Git restore, AI & MCP                            |
| **Accountant** (`accountant`) | Assigned companies    | Contacts, opening balances (Dr/Cr), direct posting, audited voucher edits, supplier bills, project period billing, labour/equipment/materials, banking, GST/TDS, reports |

---

## 2. Training Modules & Practical Exercises

### Module A — Common Foundations (All Staff)

- **Web vs. Windows Desktop App:** Signing in (`F0.03`), enforcing TOTP MFA (`/security`), switching companies (`CompanySwitcher`), Global Search (`Ctrl+K`, `/search`), notifications (`/notifications`), and contextual Help Centre links (`/help`).
- **Desktop Connectivity & Offline Mode (`F0.12`, `F3.01`–`F3.09`, `F8.06`):** Connecting a workstation (auto-approved with `D01+` voucher prefix), verifying LAN vs. Tailscale status on `/server`, monitoring the unsynced banner on reports, resolving rejected sync items on `/sync-issues`, and understanding Day 3 / Day 7 / Day 14 offline rules.
- **AI & MCP Assistant Access (`/mcp`):** Creating personal read-only bearer tokens, viewing the tool catalog, and connecting Claude Desktop / Cursor / ChatGPT ([docs/ai-mcp-integration.md](./ai-mcp-integration.md)).

### Module B — Owner & Company Administrator Track

- **Guides (`HELP_GUIDES`):** `owner-group-consolidation`, `owner-backups-governance`
- **Hands-on Lab:**
  1. Inspect `/owner-dashboard` across entities, drill into company ledgers, check `/cash-position`, and review inter-company entries (`/inter-company`).
  2. Complete `/group/account-mapping`, resolve unmapped warnings, and generate `/group/consolidation` and `/group/cash-flow` with eliminations verified to zero.
  3. Manage desktop workstations (`/devices` — revoke/wipe & offline limits), invite users and enforce MFA (`/users`), review **Git backup snapshots & one-click restore** (`/backups`), check Desktop auto-updates (`/about`), and inspect Remote access endpoints (`/security`).
  4. Review locked **Project Period Bill** unlock requests when accountants need to revise posted period bills.
  5. Execute monthly soft close (`/c/:id/period-close`) and year-end hard close (`/c/:id/financial-years`).

### Module C — Accountant Track

- **Guides (`HELP_GUIDES`):** `accountant-vouchers-ledgers`, `accountant-payables-tax`, `accountant-data-migration`
- **Hands-on Lab:**
  1. Configure Chart of Accounts (`/c/:id/chart`), Ledgers and Cash/Bank accounts (including **Opening Balance Dr/Cr** directly on create/edit forms), Voucher numbering rules (`/c/:id/voucher-numbering`), Tax codes, and TDS sections.
  2. Manage **Contacts** (`/c/:id/parties` — shared non-client contacts, no contact code, Dr/Cr opening balances settled dynamically by receipts/payments, smart delete), review the summary-only **Receivable/Payable** print report (`/c/:id/receivable-payable`).
  3. Post balanced journals directly (`draft` → `posted`), perform **audited edit/delete** of standalone posted vouchers, and enter opening balances (`/c/:id/opening-balances`).
  4. Enter and post Supplier Bills (`/c/:id/bills`) checking intra-state CGST+SGST vs. inter-state IGST, Section 194C/194J TDS withholding, manual additional advance adjustments, debit notes, recurring bills, and party ledger AP/AR separation + explicit netting (`/c/:id/netting`).
  5. Reconcile HDFC/ICICI/SBI/Generic CSV/XLSX bank statements (`/c/:id/banking`), verify GSTR/TDS outputs on `/c/:id/tax-reports`, and import & reconcile a legacy Tally XML / Excel migration workbook (`/c/:id/migration`).

### Module D — Project Manager Track

- **Guides (`HELP_GUIDES`):** `pm-projects-costs`, `pm-client-billing`, `claims-guide`
- **Hands-on Lab:**
  1. Configure project sites, category budgets, and WBS cost tags (`/c/:id/projects`), monitoring Budget vs. Actual variance (`/c/:id/project-reports`).
  2. Record site material receipts/purchases (inline material creation, optional narration & qty, manual amount, **Supplier** auto-bill or **Petty Cash / Cash / Bank** auto-payment, with client-safe billable lines hiding internal vendor/account details), site issues, labour attendance (with OT hours & auto-posting), and equipment hire durations & **meter readings** (auto-posts supplier bills).
  3. Flag billable vs. non-billable costs (`/c/:id/billable-costs`), manage variations, and generate RA Client Invoices using **Project Period Billing** (with period statements & Owner-unlockable edit lock), Exact-cost, Cost-plus, Agreed-rate, and Milestone schedules (`/c/:id/invoices`).

### Module E — Approver Track

- **Guides (`HELP_GUIDES`):** `approver-workflow-limits`
- **Hands-on Lab:**
  1. Review pending items on `/c/:id/approvals`, inspect policy flags (missing receipts, over-limit claims) and attached bills/receipts, and verify monetary tier routing/escalation.
  2. Approve clean submissions, return incomplete claims with comments, and verify chronological audit trail history.

### Module F — Cashier Track

- **Guides (`HELP_GUIDES`):** `cashier-petty-cash`, `cashier-receipts-payouts`, `claims-guide`
- **Hands-on Lab:**
  1. Issue petty cash vouchers within single-voucher/float limits (`/c/:id/petty-cash`), upload receipt photos offline/online, perform denomination cash count reconciliation, and request replenishment.
  2. Pay approved supplier bills (`/c/:id/payments`) and employee reimbursements (`/c/:id/reimbursements`), selecting the exact **Pay from** bank or cash/petty cash account beside **Payment mode** (`Cheque number` appears for `Cheque` mode and feeds `/c/:id/banking/cheques`), and allocate incoming client receipts (`/c/:id/receipts`) using the mode-filtered **Receive into** account selector.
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
