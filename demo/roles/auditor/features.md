# Role Feature Inventory — Read-only Auditor (`auditor`)

## 1. Role Overview
- **Role Name:** Read-only Auditor
- **Internal Identifier:** `auditor`
- **Role Slug:** `auditor`
- **Access Scope:**
  - `accounting`: `view`, `export`
  - `projects`: `view`, `export`
  - `documents`: `view`, `export`
- **External Auditor Tunnel Support (`apps/server/src/operations/remote-access.ts`):**
  - `auditor` is the **only** role permitted to sign in over the Cloudflare Auditor Tunnel (`CLOUDFLARE_AUDITOR_HOST`, e.g., `audit.localhost`). When connecting through that tunnel (`session.tunnelReadOnly === true`), the top bar shows a `Read-only tunnel` chip and banner (`External auditor tunnel — read-only access. Creating or editing records is disabled.`), and an API `onRequest` hook rejects all mutating HTTP requests (`POST`/`PUT`/`PATCH`/`DELETE` except auth login/MFA/logout).

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` (`LoginRoute`) — on LAN, Tailscale, or Cloudflare Auditor Tunnel (`CLOUDFLARE_AUDITOR_HOST`).
- **Home Action Buttons:** `Sign out`, `Sign out of all devices`, `Security settings`.

---

## 3. Dashboard & Home Overview
- `/home` lists assigned companies (`MIP · Read-only Auditor`).
- No executive Owner Dashboard.

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks**, *(when on auditor tunnel: `Read-only tunnel` chip)*, **Global search (`Ctrl+K`)**, **Notification Bell**, **Current company** (`Malabar Infra Projects Private Limited`).

### Left Navigation — Company Section (44 items)
All 43 `accounting:view` items + `Projects` (missing `Approvals` and `Bulk import`):
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Data migration`.

### Left Navigation — Group Section (6 items for single-company Auditor; 7 if assigned to 2+ companies)
`Home`, `Search`, `Notifications`, `Help centre`, `About`, `Security settings` (+ `Inter-company` view-only if assigned to 2+ active companies).

---

## 5. Accessible Screens & Routes
| Area | Routes | Access Level | Notes |
| :--- | :--- | :--- | :--- |
| Financial Statements & Exports | `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/project-reports`, `/tax-reports` | **View + Export (`Excel`, `CSV`, `PDF`)** | Export actions are audit-logged (`F0.10`, `F7.06`) |
| Document Templates & Sample PDFs | `/c/:id/document-templates` | View + `Download sample PDF` | Cannot edit or save templates |
| Registers, Masters & Audit Trail | `/c/:id/chart`, `/ledgers*`, `/vouchers`, `/vouchers/:id`, `/parties`, `/parties/:id`, `/bills`, `/bills/:id`, `/invoices`, `/invoices/:id`, `/payments`, `/receipts`, `/netting`, `/expenses`, `/claims`, `/petty-cash*`, `/banking*`, `/cash-position`, `/projects*`, `/migration`, `/opening-balances`, `/period-close`, `/financial-years`, `/dimensions`, `/tax-codes`, `/tds`, `/voucher-numbering`, `/approval-workflows` | **Strictly Read-Only** | Can inspect records, party documents (`documents:view`), audit history panels (`RecordHistory`), and migration reconciliations; zero create/edit/post/approve/delete controls |

---

## 6. Features & Actions
- **Comprehensive Read-Only Inspection:**
  - Inspect Chart of Accounts, Ledgers & Ledger Statements, Double-entry Vouchers, Supplier Bills, Payments, Payables, Retention, Client Invoices, Receipts, Netting, Office Expenses, TA/DA Claims, Advances, Reimbursements, Petty Cash Funds/Counts, Cash & Bank Histories, Cheque Register, Projects/Costs/Profitability, Tax Codes, TDS Summaries, Period Close Checklists, and Migration Reconciliations.
- **Audit History & Document Downloads:**
  - View append-only audit trails on every supported record (`history` panels) and download party documents (`documents:view`) and sample PDFs.
- **Report Exports:**
  - Export Excel (`.xlsx`), CSV (`.csv`), and PDF packs across financial, ageing, expense, project, and tax reports.

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA setup/disable and recovery codes *(disabled when connecting over read-only Cloudflare Auditor Tunnel)*.
- `/notifications` / `/c/:id/notifications`: View alerts and email digest/preferences *(mutations disabled over read-only tunnel)*.

---

## 8. Reports & Exports
- **Full Export Access (`accounting:export`, `projects:export`):**
  - Trial Balance, General Ledger, Profit & Loss, Balance Sheet, Cash Flow, Ageing Reports, Expense & Advance Reports, Project Reports: `Export Excel`, `Export CSV`, `Export PDF`.
  - Tax Reports: `Export CSV`, `Export Excel`.

---

## 9. Support & Help Features
- `/help`: Displays Auditor guide (`auditor-inspection`) and search.
- `/about`, `/status`: Accessible.

---

## 10. Restricted Functionality
- **Zero Mutations Permitted:** `create`, `edit`, `approve`, `post`, `void`, and `admin` are ALL absent across `accounting`, `projects`, and `documents`. Every API write endpoint returns 403 (`Your role (Read-only Auditor) does not allow you to ...`).
- **Creation Sub-Routes Redirected:** `/vouchers/new`, `/bills/new`, `/invoices/new`, `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new` all redirect back to their list views.
- **Hidden Nav Items:** `Approvals`, `Bulk import`, `Companies`, `Backups & recovery`, `Users`, `Devices`, `Owner dashboard`, `Group cash position`, `Group account mapping`, `Consolidated reports`, `Consolidated cash flow`.
- **Owner/Admin Routes Blocked:** `/companies*`, `/backups`, `/users*`, `/devices` redirect to `/home`; `/owner-dashboard`, `/cash-position`, `/group/*` show `Access denied`.

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - Every financial/tax/project report displayed `Export Excel` / `Export CSV` / `Export PDF` (`CSV`/`Excel` on Tax reports), while all `New ...`, `Create`, `Edit`, `Post`, `Approve`, `Save`, `Close` buttons were absent on registers, ledgers, projects, dimensions, period close, and financial years.
  - `/c/:id/migration` displayed a clear read-only banner: *"You have read-only access to past migration reconciliations. Only Owner and Accountant roles can import opening balances and historical vouchers."*
  - All 7 `/new` accounting routes (`/vouchers/new` through `/employee-advances/new`) redirected cleanly to list pages.
  - **Discrepancy D7 (`BankAccountsPage`):** `Reconcile statement` button appeared on `/c/:id/banking` even though Auditor has no reconciliation write permissions.
  - **Discrepancy D8, D9, D10 (Missing frontend redirects):** Direct URL navigation to `/c/:id/parties/new`, `/c/:id/import` (shows read-only template download banner), and `/c/:id/approvals` (empty page) rendered instead of redirecting.
