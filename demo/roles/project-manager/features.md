# Role Feature Inventory — Project Manager (`project_manager`)

## 1. Role Overview
- **Role Name:** Project Manager
- **Internal Identifier:** `project_manager`
- **Role Slug:** `project-manager`
- **Access Scope:**
  - `accounting`: `view` ONLY
  - `projects`: `view`, `edit`, `export` (no `create`, no `approve`, no `admin`)
  - `documents`: `[]` (**none** — cannot view, upload, or download party documents)
- **Project Scoping (`isProjectScoped('project_manager') === true`):**
  - Strictly isolated to **assigned projects only** (`project_members` table).
  - Applies across Projects list/detail, Project Reports, Vouchers, Bills, Invoices, Office Expenses, TA/DA Claims, Petty Cash, Billable Costs, Cost Dimensions, TDS summaries, Notifications, and Global Search.

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` -> `/home`.
- **Home Action Buttons:** `Sign out`, `Sign out of all devices`, `Security settings`.

---

## 3. Dashboard & Home Overview
- `/home` lists only assigned companies (`MIP · Project Manager`).
- No Owner Dashboard.

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks**, **Global search (`Ctrl+K`)** (scoped to assigned projects), **Notification Bell** (scoped to assigned projects), **Current company** (`Malabar Infra Projects Private Limited`).

### Left Navigation — Company Section (44 items)
Because `AppLayout.tsx` gates 42 items on `can(role, 'accounting', 'view')` (plus `Projects` on `projects:view`), PM sees 44 items (missing `Approvals` and `Bulk import`):
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Data migration`.

### Left Navigation — Group Section (6 items)
`Home`, `Search`, `Notifications`, `Help centre`, `About`, `Security settings`.

---

## 5. Accessible Screens & Routes
| Area | Routes | Access Level | Notes |
| :--- | :--- | :--- | :--- |
| Assigned Projects | `/c/:id/projects`, `/c/:id/projects/:projectId` | **Edit & Export (Assigned Projects Only)** | Sees only assigned projects (`NH-66 Kochi Bypass Flyover`); hides unassigned projects (`Infopark Phase III Commercial Block`) |
| Project Reports | `/c/:id/project-reports` | View & Export (Assigned Projects Only) | `projects:view,export` |
| Accounting & Registers | `/c/:id/chart`, `/ledgers*`, `/vouchers`, `/parties`, `/parties/:partyId`, `/bills`, `/bills/:billId`, `/invoices`, `/invoices/:invoiceId`, `/expenses`, `/claims`, `/petty-cash`, `/billable-costs`, `/banking*`, `/cash-position`, `/tax-*`, `/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports` | **View-Only** (Project-scoped where applicable; **no** CSV/XLSX/PDF export on accounting reports because `accounting:export` is absent!) | Notice: `Trial balance`, `General ledger`, `P&L`, `Balance sheet`, `Cash flow`, `Ageing`, `Expense reports`, `Tax reports` have **NO Export buttons** |
| **Hidden Party Documents** | `/c/:id/parties/:partyId` | View Party & Ledger only | Party Documents section is hidden (`documents: []`) |

---

## 6. Features & Actions
- **Assigned Project Management (`/c/:id/projects/:projectId`, via `projects:edit`):**
  - Edit project details, status (close/reopen), budgets, and sites (`POST /projects/:id/sites`, `PUT /projects/:id`).
  - Manage Materials catalog (`POST/PUT /materials`) and record site material receipts (GRN), issues/usage, and adjustments.
  - Record Labour Attendance and work logs (including offline on Desktop), and draft/edit labour contractor bill measurements (`POST/PUT/PATCH` labour records).
  - Record Equipment & Hire costs (`POST/PUT` equipment hire logs).
  - Request and edit Contract Variations / Change Orders and Contract Milestones (`POST/PUT` variations and milestones — cannot approve them because `projects:approve` is absent).
  - Inspect Budget vs. Actual variance, Project Cost breakdown, and Project Profitability on assigned projects.
- **View-Only Financial Visibility:**
  - Can view project-tagged bills, invoices, expenses, claims, vouchers, petty cash, and billable costs for assigned projects, plus general accounting statements (without export).

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA setup/disable and recovery codes.
- `/notifications` / `/c/:id/notifications`: Project-scoped alerts and email digest settings.

---

## 8. Reports & Exports
- **Project Reports (`/c/:id/project-reports`):** View-only (`Budget variance`, `Client billing`, `Contractor costs`, `Profitability`, `Project & site costs`) for assigned projects. Although `packages/domain` lists `projects:export`, both `ReportExportButtons.tsx` and `GET /c/:companyId/exports/report` enforce `accounting:export`, so no Excel/CSV/PDF export buttons render for Project Manager.
- **Accounting & Tax Reports:** View-only (**no** `Export Excel`, `Export CSV`, or `Export PDF` buttons anywhere on Trial Balance, GL, P&L, Balance Sheet, Cash Flow, Ageing, Expense Reports, or Tax Reports).

---

## 9. Support & Help Features
- `/help`: Displays Project Manager guides (`pm-projects-costs`, `pm-client-billing`, `claims-guide`) and search.
- `/about`, `/status`: Accessible.

---

## 10. Restricted Functionality
- **Unassigned Projects Hidden & Blocked:** Unassigned projects (`Infopark Phase III Commercial Block`) do not appear in `/projects`, `/project-reports`, or search, and direct API/URL access is denied.
- **Cannot Create Projects or Manage Team:** `New project` button hidden (`projects:create` absent); `Add to project` team assignment hidden (`projects:admin` absent).
- **Cannot Approve Milestones or Variations:** `projects:approve` is absent.
- **Cannot Create Accounting Documents or Invoices:** `accounting:create/edit/post/void/export/admin` are all absent — cannot create vouchers, supplier bills, RA client invoices (`Billable costs` has no `Bill at exact cost`, `ProjectPage` has no `canBill` actions), office expenses, TA/DA claims, payments, or receipts, and cannot classify billable/non-billable costs (`accounting:edit`).
- **Party Documents Completely Blocked:** `documents: []` — no Party Documents card on `/parties/:partyId`; API returns 403.
- **Bulk Import Hidden:** `Bulk import` is absent from sidebar.
- **Owner/Admin Routes Blocked:** `/companies*`, `/backups`, `/users*`, `/devices` redirect to `/home`; `/owner-dashboard`, `/cash-position`, `/group/*` show `Access denied`.

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - Confirmed `NH-66 Kochi Bypass Flyover` was visible in `/c/:id/projects` (`seesAssignedProject: true`) while `Infopark Phase III Commercial Block` was hidden (`seesUnassignedProject: false`).
  - Confirmed `/c/:id/parties/:partyId` did NOT render a `Documents` heading (`partyHasDocumentsHeading: false`).
  - Confirmed all accounting creation routes (`/vouchers/new`, `/bills/new`, `/invoices/new`, `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new`) redirected cleanly back to list screens.
  - Confirmed accounting reports (`Trial balance`, `General ledger`, `Balance sheet`, `Cash flow`, `Ageing`, `Expense reports`, `Tax reports`) displayed **zero export buttons**.
  - **Discrepancy D4 (Docs vs Code):** `docs/user-manual/navigation-guide.md` lists `Bulk import` for PM, but PM does not see `Bulk import` in the sidebar (`accounting:create || projects:create` required). `docs/role-training-guide.md` states PM flags billable costs and generates RA client invoices, but `PATCH /billable-costs` requires `accounting:edit` and invoice generation requires `accounting:create` — PM can only *view* billable costs and *draft* variations/milestones/attendance.
  - **Discrepancy D7 (`BankAccountsPage`):** `Reconcile statement` button was visible on `/c/:id/banking` even though PM cannot upload statements (`accounting:create`) or match lines (`accounting:edit`).
  - **Discrepancy D8 & D9 & D10 (Missing frontend redirects):** Direct URL navigation to `/c/:id/parties/new`, `/c/:id/import`, and `/c/:id/approvals` loaded those pages instead of redirecting like `/bills/new` does (`Bulk import` showed a template-download-only alert).
  - **Discrepancy D9 (`ProjectReportsPage` Exports Require `accounting:export`):** Although `packages/domain` grants `project_manager` `projects: ['view', 'edit', 'export']`, both `ReportExportButtons.tsx` and `apps/server/src/reports/exports.ts` (`GET /c/:companyId/exports/report`) check `accounting:export`, so `Export Excel`, `Export CSV`, and `Export PDF` buttons do not render on `/c/:id/project-reports` for Project Manager.
