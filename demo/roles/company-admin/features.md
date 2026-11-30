# Role Feature Inventory — Company Administrator (`company_admin`)

## 1. Role Overview
- **Role Name:** Company Administrator
- **Internal Identifier:** `company_admin` (in `company_members.role`)
- **Role Slug:** `company-admin`
- **Access Scope:** Full permissions (`view`, `create`, `edit`, `approve`, `post`, `void`, `export`, `admin`) across all three areas (`accounting`, `projects`, `documents`) **within assigned companies only**.
- **Multi-Company & Project Scope:** Not project-scoped (`isProjectScoped('company_admin') === false`). Sees only companies where assigned membership exists; sees `CompanySwitcher` dropdown only if assigned to 2+ active companies (in staging demo, assigned solely to `MIP`, so top bar shows static company name).

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` (`LoginRoute`) — Email + Password + optional/required TOTP MFA.
- **Post-Login Landing:** `/home` (`HomePage`).
- **Session Controls:** `Sign out` and `Sign out of all devices` on `/home`.

---

## 3. Dashboard & Home Overview
- **Group Home (`/home`):**
  - Displays greeting and main action buttons observed live: `Sign out`, `Sign out of all devices`, `Devices`, `Users`, `Security settings` (no `Companies` button).
  - Lists only assigned company (`MIP · Company Administrator`).
- **No Owner Dashboard:** `/owner-dashboard` is restricted to Group Owner (`isOwner`).

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks** title, **Global search (`Ctrl+K`)**, **Notification Bell**, **Current company** (`Malabar Infra Projects Private Limited` — static text when 1 company, dropdown when 2+ companies).

### Left Navigation — Company Section (46 items — identical to Owner)
All 46 company items: `Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Approvals`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Bulk import`, `Data migration`.

### Left Navigation — Group Section (8 items for single-company Admin; 9 if assigned to 2+ companies)
`Home`, `Search`, `Notifications`, `Users`, `Devices`, `Help centre`, `About`, `Security settings` (+ `Inter-company` only if assigned to 2+ active companies with accounting view; + `Sync issues` on Desktop or when sync issues exist).

---

## 5. Accessible Screens & Routes
| Area | Route Pattern | Access Level | Notes |
| :--- | :--- | :--- | :--- |
| Home & Productivity | `/home`, `/search`, `/notifications`, `/c/:id/notifications`, `/help`, `/about`, `/security`, `/status` | Full | Standard user controls (no Remote Access card on `/security`) |
| User Management | `/users`, `/users/:id` | Company-scoped Admin | Invite users, edit roles/limits, deactivate/reactivate **only** for companies where Admin holds `company_admin` |
| Device Management | `/devices` | Company-scoped Admin | Approve, revoke, and de-register Windows devices; **cannot** edit global offline time limits (`canEditLimits: false`) |
| Accounting, Vouchers & Close | `/c/:id/chart`, `/ledgers*`, `/vouchers*`, `/opening-balances`, `/dimensions`, `/period-close`, `/financial-years`, `/voucher-numbering` | Full (except Year-End Hard Close) | Can close/reopen monthly periods (`accounting:admin`) and create financial years, **cannot** perform Owner-only Year-End Hard Close (`Close year` button hidden) |
| Parties, Payables & Receivables | `/c/:id/parties*`, `/bills*`, `/recurring-bills`, `/payments*`, `/payables`, `/retention-payable`, `/invoices*`, `/receipts*`, `/netting*` | Full | Includes party document upload/download/delete |
| Expenses, TA/DA & Petty Cash | `/c/:id/expenses*`, `/expense-categories`, `/expense-policies`, `/claims*`, `/tada-grades`, `/employee-advances*`, `/reimbursements*`, `/petty-cash*` | Full | Can create/manage petty cash funds, record floats/vouchers, reconcile cash counts |
| Projects & Billing | `/c/:id/projects*`, `/billable-costs` | Full | Can create projects (`projects:create`), manage project team members (`projects:admin`), edit sites/budgets, record site logs, and generate RA invoices |
| Banking & Tax | `/c/:id/banking*`, `/cash-position`, `/tax-codes`, `/tds`, `/tax-reports` | Full | Includes `Record CA sign-off` (`accounting:admin`) |
| Approvals & Workflows | `/c/:id/approvals`, `/approval-workflows`, `/document-templates` | Full | Can edit approval workflows (`accounting:admin`) and document templates |
| Import & Migration | `/c/:id/import`, `/migration` | Full | Bulk CSV/XLSX import + Tally/Excel migration |
| Reports | `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/project-reports` | Full + Export | Excel, CSV, PDF exports |

---

## 6. Features & Actions
- **Company-Level Administration:**
  - Invite staff, assign any of the 6 company roles and approval limits, force password resets, require MFA, and deactivate/reactivate users within administered companies (`/users`).
  - Approve pending Windows desktop installations, revoke device tokens, or trigger remote wipe via de-registration (`/devices`).
  - Configure Chart of Accounts, Cost Dimensions (`Add site`, `Add department`, `Add cost code`, `Add cost centre`), Voucher Numbering, Approval Workflows, Document Templates, Tax Codes, TDS Sections, and CA Tax Sign-Off.
  - Manage Monthly Period Soft Close and Reopen (with audited reason).
- **Full Operational Execution:**
  - Create, edit, submit, approve (except self-submitted items and steps locked to a specific `approverRole` unless `role === null` — note `approvalBlocker` checks `user.role !== step.approverRole`!), post, and reverse accounting documents.
  - Create projects and assign Project Managers to project teams (`projects:admin`).

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA setup/disable and recovery codes (no Owner Remote Access config panel).
- `/notifications`: Alert preferences, mute/unmute, email digest.
- `/c/:id/dimensions`, `/voucher-numbering`, `/approval-workflows`, `/document-templates`, `/expense-categories`, `/expense-policies`, `/tada-grades`, `/tax-codes`, `/tds`.

---

## 8. Reports & Exports
- Full access with `Export Excel`, `Export CSV`, and `Export PDF` across all company financial, ageing, expense, project, and tax reports.
- No access to group/consolidated reports.

---

## 9. Support & Help Features
- `/help`: `helpRoleForMember(false, 'company_admin')` maps Company Admin to the `'owner'` help tab (only that tab is shown unless the user holds other roles in other companies).
- `/about` and `/status`: Accessible.

---

## 10. Restricted Functionality
- **Owner-Only Screens Blocked:**
  - `/companies`, `/companies/new`, `/companies/:id`, `/backups` -> redirect silently to `/home` (`requireOwner()`).
  - `/owner-dashboard`, `/cash-position`, `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow` -> **render `Access denied` `ErrorPage`** (API returns 403 because loader uses `requireSession()` instead of `requireOwner()`).
- **Owner-Only Actions Hidden/Blocked:**
  - `Close year` (Year-End Hard Close & Reopen) on `/c/:id/financial-years` is hidden and rejected by API (`isOwner` check).
  - `Save offline limits` on `/devices` is hidden/restricted (`canEditLimits: session.user.isOwner` — wait: live crawl saw `Save offline limits` button! Let's check why under Discrepancies below!).
  - Creating/editing Owner users or managing companies not administered by the user.
- **Inter-Company:** Hidden from Group sidebar (`Inter-company`) when assigned to only 1 company (`MIP`); requires 2+ active companies with `accounting:view`.
- **Approval Step Role Check:** Default workflow step has `approverRole: 'approver'`; `approvalBlocker` checks `user.role !== null && user.role !== step.approverRole`, so a `company_admin` cannot approve a step assigned specifically to `approver` (only `Owner` has `role === null` bypass).

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - `/home` showed `Companies` hidden and `Users`, `Devices`, `Security settings` visible.
  - `/c/:id/financial-years` showed `New financial year` but **correctly hid** `Close year` (Owner-only).
  - **Discrepancy Observed (`DevicesPage`):** On `/devices`, `company-admin` saw the `Save offline limits` button in the live crawl (`buttons: ["Revoke ...", "De-register ...", "Save offline limits"]`), even though `main.tsx` passes `canEditLimits: session.user.isOwner` and `PUT /devices/settings` is `ownerOnly` (403 if clicked).
  - **Discrepancy Observed (Owner route guards):** Probing `/owner-dashboard`, `/cash-position`, `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow` showed `h1: Access denied` instead of redirecting cleanly to `/home` like `/companies` and `/backups`.
