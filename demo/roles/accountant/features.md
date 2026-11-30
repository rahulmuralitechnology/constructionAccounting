# Role Feature Inventory — Accountant (`accountant`)

## 1. Role Overview
- **Role Name:** Accountant
- **Internal Identifier:** `accountant`
- **Role Slug:** `accountant`
- **Access Scope:**
  - `accounting`: `view`, `create`, `edit`, `post`, `void`, `export` (no `approve`, no `admin`)
  - `projects`: `view`, `export` (read-only + export; cannot create/edit projects or manage teams)
  - `documents`: `view`, `create`, `edit`, `export` (can upload/download/edit party documents; cannot delete if `admin` required)
- **Multi-Company & Project Scope:** Not project-scoped (`isProjectScoped('accountant') === false`). Sees all assigned companies; in staging demo, assigned to both `MIP` and `KCW` to demonstrate `CompanySwitcher` and `Inter-company`.

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` (`LoginRoute`) -> `/home` (`HomePage`).
- **Home Action Buttons:** `Sign out`, `Sign out of all devices`, `Security settings` (no `Companies`, `Users`, or `Devices`).

---

## 3. Dashboard & Home Overview
- `/home` shows assigned companies (`Kaveri Civil Works Private Limited · KCW · Accountant`, `Malabar Infra Projects Private Limited · MIP · Accountant`).
- No executive Owner Dashboard.

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks**, **Global search (`Ctrl+K`)**, **Notification Bell**, **Company Switcher dropdown** (visible because Accountant has 2 active companies: `MIP` and `KCW`).

### Left Navigation — Company Section (45 items)
All company items **except `Approvals`** (since `accounting:approve` is absent):
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Bulk import`, `Data migration`.

### Left Navigation — Group Section (7 items for multi-company Accountant; 6 for single-company)
`Home`, `Search`, `Notifications`, `Inter-company` (visible when 2+ active companies have `accounting:view`), `Help centre`, `About`, `Security settings`.

---

## 5. Accessible Screens & Routes
| Area | Routes | Access Level | Notes |
| :--- | :--- | :--- | :--- |
| Accounting Core | `/c/:id/chart`, `/ledgers*`, `/vouchers*`, `/opening-balances` | Create, Edit, Post, Reverse, Export | Can create groups/ledgers, post & reverse double-entry vouchers, save opening balances |
| Parties & Netting | `/c/:id/parties*`, `/netting*` | Create, Edit, Post, Documents | Can create/edit parties, upload/download party docs, create/submit/post netting |
| Payables | `/c/:id/bills*`, `/recurring-bills`, `/payments*`, `/payables`, `/retention-payable` | Create, Edit, Post | Enter/submit/post supplier bills, create debit notes, release retention, run recurring bills, make payments |
| Receivables | `/c/:id/invoices*`, `/receipts*`, `/retention-releases/:releaseId` | Create, Edit, Post | Create/submit/post client invoices, bill exact/cost-plus/agreed-rate/milestone, record & allocate receipts, credit notes |
| Expenses, TA/DA & Petty Cash | `/c/:id/expenses*`, `/expense-categories`, `/expense-policies`, `/claims*`, `/tada-grades`, `/employee-advances*`, `/reimbursements*`, `/petty-cash*` | Full Operational (`canManagePettyCashFund` + `canRecordPettyCash`) | Create/edit/post expenses & claims, issue advances, pay reimbursements, create/manage petty cash funds, floats, vouchers, cash counts |
| Billable Costs | `/c/:id/billable-costs` | Classify (`edit`) & Bill (`create`) | Can flag billable/non-billable and generate Exact-Cost / Cost-Plus invoices |
| Banking & Cash | `/c/:id/banking*`, `/cash-position` | Create, Edit, Reconcile | Create cash/bank accounts, transfer funds, import & reconcile bank statements, view cheque register |
| Tax Configuration & Reports | `/c/:id/tax-codes`, `/tds`, `/tax-reports` | Create, Edit, Export (No CA Sign-off) | Can create tax codes, load/add TDS sections; **cannot** click `Record CA sign-off` (`accounting:admin`) |
| Reports & Templates | `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/project-reports`, `/document-templates` | View, Export, Edit Templates | Can export Excel/CSV/PDF and customize/save document templates |
| Import & Migration | `/c/:id/import`, `/migration` | Full Import & Migration | Bulk import Parties/Ledgers/Opening Balances (Projects tab shows warning because `projects:create` is absent); Tally XML / Excel migration |
| Inter-Company | `/inter-company` | Create, Edit, Submit (when 2+ companies) | Cannot approve/reject inter-company transactions |
| **View-Only Admin Screens** | `/c/:id/dimensions`, `/period-close`, `/financial-years`, `/voucher-numbering`, `/approval-workflows`, `/projects*` | **View-Only** (`projects` also `export`) | All `admin` and `projects:create/edit` buttons hidden |

---

## 6. Features & Actions
- **Core Accounting & Vouchers:** Full day-to-day bookkeeping (`New group`, `New ledger`, `New voucher`, `Post`, `Reverse`, `Save opening balances`).
- **Accounts Payable & Receivable:** Full cycle from draft entry -> submit for approval -> post after approval -> supplier payment / customer receipt allocation -> debit/credit notes & retention.
- **Tax & Banking:** GST tax code & TDS configuration, bank account management, inter-account transfers, bank statement import & auto/manual matching, GSTR & TDS reports.
- **Expenses & Petty Cash:** Full office expense, TA/DA claim, advance, reimbursement, and petty cash management.
- **Data Migration & Bulk Import:** Upload Tally XML / Excel workbooks and run Trial Balance reconciliation (`/c/:id/migration`), download/upload CSV/XLSX templates (`/c/:id/import` except Projects).
- **Inter-Company Drafting:** Create and submit inter-company shared expenses, loans, charges, and transfers across assigned companies.

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA and recovery codes.
- `/notifications` / `/c/:id/notifications`: View alerts, configure preferences, send email digests.
- `/c/:id/document-templates`: Edit and save PDF templates (`accounting:edit`).
- **View-only configuration screens:** Can view `/dimensions`, `/voucher-numbering`, `/approval-workflows`, `/period-close`, `/financial-years`, but cannot modify them (`accounting:admin` required).

---

## 8. Reports & Exports
- Full access with `Export Excel`, `Export CSV`, and `Export PDF` on Trial Balance, General Ledger, P&L, Balance Sheet, Cash Flow, Ageing, Expense Reports, Project Reports, and Tax Reports (`CSV`/`Excel`).

---

## 9. Support & Help Features
- `/help`: Shows Accountant guides (`accountant-vouchers-ledgers`, `accountant-payables-tax`, `accountant-data-migration`) and search.
- `/about`, `/status`: Accessible.

---

## 10. Restricted Functionality
- **Group Owner & Admin Routes Blocked:**
  - `/companies*`, `/backups`, `/users*`, `/devices` -> redirect to `/home`.
  - `/owner-dashboard`, `/cash-position`, `/group/*` -> `Access denied` `ErrorPage`.
- **Approval Actions Blocked:**
  - `Approvals` hidden from sidebar; cannot approve/reject/return any approval request or inter-company transaction (`accounting:approve` absent).
- **Accounting Admin Actions Blocked:**
  - Cannot close/reopen periods (`/period-close` has no `Close month` button), cannot create/close financial years, cannot edit voucher numbering, cannot edit approval workflows, cannot add cost dimensions, cannot record CA tax sign-off (`accounting:admin` absent).
- **Project Mutations Blocked:**
  - Cannot create/edit/close projects, assign team members, manage materials/GRN, labour attendance, equipment hire, or import Projects in `/import` (`projects:create/edit/admin` absent).
- **Period Close Checklist:** Can view period close checklist, cannot execute soft close.

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - `CompanySwitcher` rendered as a dropdown with both `KCW` and `MIP`, and `Inter-company` appeared in the Group sidebar with `New inter-company transaction`.
  - `Approvals` was hidden from the sidebar, and `Period close`, `Financial years`, `Cost dimensions`, `Voucher numbering`, `Approval workflows`, and `Projects` rendered cleanly in **view-only** mode (only `Back to home` button).
  - **Discrepancy Observed:** Direct navigation to `/c/:id/approvals` loaded an empty `Approvals` page (`h1: Approvals`) instead of redirecting, because `main.tsx` lacks a loader permission check on `/approvals`.
  - **Discrepancy Observed:** On `/c/:id/tax-codes`, `/tds`, `/tax-reports`, Accountant saw the CA sign-off pending warning banner without the `Record CA sign-off` button (expected, since sign-off requires `accounting:admin`).
