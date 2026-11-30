# Role Feature Inventory — Group Owner (`owner`)

## 1. Role Overview
- **Role Name:** Group Owner
- **Internal Identifier:** `users.isOwner = true` (`company.role = null` in `accessibleCompanies`)
- **Role Slug:** `owner`
- **Access Scope:** Unrestricted across **every** company in the deployment (`can(null, area, action)` always returns `true` for `accounting`, `projects`, and `documents` across all actions: `view`, `create`, `edit`, `approve`, `post`, `void`, `export`, `admin`).
- **Multi-Company Behavior:** Automatically sees all active and inactive companies on `/home`, in the top-bar `CompanySwitcher`, in `/owner-dashboard`, `/cash-position`, `/inter-company`, `/group/account-mapping`, `/group/consolidation`, and `/group/cash-flow`. Not project-scoped (`isProjectScoped(null) === false`).

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` (`LoginRoute`) — Email + Password sign-in (with optional or enforced TOTP MFA challenge if enabled/required).
- **Post-Login Landing:** `/home` (`HomePage`), or `/security` if `mfaSetupRequired` is true.
- **Password Recovery:** `/forgot-password` and `/reset-password` (public routes).
- **Session Controls on `/home`:**
  - `Sign out` (current session)
  - `Sign out of all devices` (`logoutAll()`)

---

## 3. Dashboard & Home Overview
- **Group Home (`/home`):**
  - Displays greeting (`Welcome, <Display Name>`) and signed-in email.
  - Main menu action buttons observed live: `Sign out`, `Sign out of all devices`, `Companies`, `Devices`, `Users`, `Security settings`.
  - Lists **all** companies in the deployment under `Your companies` (clicking any company opens `/c/:companyId/ledgers`).
  - On Windows Desktop, displays `ThisDeviceCard` with device registration & sync status.
- **Executive Owner Dashboard (`/owner-dashboard`):**
  - Exclusive to Group Owner (`isOwner`).
  - Multi-company KPI summary, date range (`from`, `to`, `asAt`) and company multi-select filter (`Apply filters`), company drill-down links (`Open`), and project cost summary.

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks** brand title
- **Global search (`Ctrl+K`)** button (`GlobalSearchDialog`)
- **Notification Bell** (`NotificationBell` popover + link to Notification Centre)
- **Company Switcher** (`Current company` dropdown when 2+ active companies exist)
- *(Desktop only)* Connection badge (`Office LAN` / `Tailscale` -> `/server`), `Working offline`, pending changes/attachments/sync issues chips

### Left Navigation — Company Section (`/c/:companyId/...`, 46 items)
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Approvals`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Bulk import`, `Data migration`.

### Left Navigation — Group Section (16 items on web; 17 on Desktop with `Sync issues`)
`Home`, `Search`, `Notifications`, `Owner dashboard`, `Companies`, `Group cash position`, `Group account mapping`, `Consolidated reports`, `Consolidated cash flow`, `Backups & recovery`, `Inter-company`, `Users`, `Devices`, `Help centre`, `About`, `Security settings` (+ `Sync issues` on Desktop or when `issuesCount > 0`).

---

## 5. Accessible Screens & Routes
| Area | Route Pattern | Screen Title (`h1`) | Access Level |
| :--- | :--- | :--- | :--- |
| Home | `/home` | `Welcome, <Name>` | Full |
| Owner Dashboard | `/owner-dashboard` | `Owner dashboard` | Owner-only (Full) |
| Companies | `/companies`, `/companies/new`, `/companies/:id` | `Companies`, `New company` / `<Company>` | Owner-only (Full CRUD + deactivate/reactivate + audit history) |
| Group Cash & Mapping | `/cash-position`, `/group/account-mapping` | `Consolidated cash position`, `Group account mapping` | Owner-only (Full) |
| Consolidated Reports | `/group/consolidation`, `/group/cash-flow` | `Consolidated financial reports`, `Consolidated cash flow statement` | Owner-only (Full) |
| Inter-Company | `/inter-company` | `Inter-company transactions` | Full (including self-approval override as Owner) |
| Backups & Recovery | `/backups` | `Backups & recovery` | Owner-only (Full + storage/archiver verification) |
| Users & Devices | `/users`, `/users/:id`, `/devices` | `Users`, `<User>`, `Devices` | Full (+ Owner-only offline limits edit on `/devices`) |
| Accounting Core | `/c/:id/chart`, `/ledgers`, `/ledgers/:ledgerId`, `/vouchers`, `/vouchers/new`, `/vouchers/:voucherId`, `/opening-balances` | Corresponding titles | Full (`view`, `create`, `edit`, `post`, `void`/reverse, `admin`) |
| Payables & Parties | `/c/:id/parties`, `/parties/new`, `/parties/:partyId`, `/bills*`, `/recurring-bills`, `/payments*`, `/payables`, `/retention-payable` | Corresponding titles | Full (+ party document upload/download) |
| Receivables & Netting | `/c/:id/invoices*`, `/receipts*`, `/netting*`, `/retention-releases/:releaseId` | Corresponding titles | Full |
| Expenses, TA/DA & Petty Cash | `/c/:id/expenses*`, `/expense-categories`, `/expense-policies`, `/claims*`, `/tada-grades`, `/employee-advances*`, `/reimbursements*`, `/petty-cash*` | Corresponding titles | Full (create/manage funds, floats, vouchers, cash counts) |
| Projects & Billing | `/c/:id/projects`, `/projects/:projectId`, `/billable-costs` | `Projects`, `<Project>`, `Billable costs` | Full (create projects, assign team, budgets, sites, materials, labour, equipment, variations, milestones, RA billing) |
| Banking & Tax | `/c/:id/banking*`, `/cash-position`, `/tax-codes`, `/tds`, `/tax-reports` | Corresponding titles | Full (+ CA tax sign-off) |
| Period & Config | `/c/:id/dimensions`, `/period-close`, `/financial-years`, `/voucher-numbering`, `/approval-workflows`, `/document-templates`, `/import`, `/migration` | Corresponding titles | Full (+ **Owner-only** Year-End Hard Close & Reopen) |
| Approvals | `/c/:id/approvals` | `Approvals` | Full (can decide any step unless Owner submitted it) |
| Productivity & Help | `/search`, `/notifications`, `/c/:id/notifications`, `/help`, `/about`, `/security`, `/status` | Corresponding titles | Full (+ Owner-only Remote Access config panel on `/security`) |

---

## 6. Features & Actions
- **Group & Multi-Company Governance (Owner-Exclusive):**
  - Create, edit, deactivate, and reactivate companies (`/companies`); view company audit history.
  - Monitor multi-company executive KPIs (`/owner-dashboard`), consolidated cash position (`/cash-position`), consolidated cash flow (`/group/cash-flow`), and consolidated P&L / Balance Sheet with inter-company eliminations (`/group/consolidation`).
  - Manage group report lines and map every company ledger (`/group/account-mapping`).
  - Inspect backup runs, PITR status, and trigger storage & archiver verification (`/backups`).
  - Configure global offline time limits (Day 3 reminder, Day 7 posting block, Day 14 read-only) on `/devices`.
  - Inspect remote access channel & LAN/Tailscale/Cloudflare Auditor Tunnel configuration on `/security`.
  - Perform **Year-End Hard Close** and Owner-only Year-End Reopen on `/c/:id/financial-years`.
  - Manage desktop auto-update feed (`/updates/*` admin endpoints).
- **Full Company Accounting, Operations & Admin:**
  - All Chart of Accounts, Ledger, Voucher (create, edit, post, reverse, late-entry approve), Opening Balance, and Monthly Period Soft Close / Reopen operations.
  - All Party Master, Party Document storage (upload/download/delete), Payables, TDS, Debit Notes, Recurring Bills, Receivables, Credit Notes, Retention, and Netting workflows.
  - All Office Expenses, Expense Categories/Policies, TA/DA Grades & Claims, Employee Advances, Reimbursements, and Petty Cash fund creation/management/vouchers/counts.
  - All Construction Project creation, team assignment (`PUT/DELETE /projects/:id/members`), cost budgets, GRN/materials, labour attendance & contractor bills, equipment hire, variations, milestones, and client billing (Exact-cost, Cost-plus, Agreed-rate, Milestone).
  - All Banking, Cheque Register, Account Transfers, Statement Reconciliation, Tax Codes, TDS Sections, CA Tax Sign-Off, Bulk Import, and Tally/Excel Data Migration.
  - User invitation, role/limit assignment, deactivation, password reset, MFA requirement enforcement, and device approval/revocation/remote-wipe.

---

## 7. Settings & Profile Functionality
- **Security (`/security`):** Enrol/disable TOTP MFA, generate/view recovery codes, and inspect **Remote Access Configuration** (Owner-only card showing LAN host, Tailscale host, Cloudflare Auditor host, and Cloudflare Access enforcement status).
- **Notifications (`/notifications`, `/c/:id/notifications`):** View alerts across all companies, filter by company/type, mute/unmute alert types, send email digests.
- **Company Settings:** Approval workflows (`/c/:id/approval-workflows`), document templates (`/c/:id/document-templates`), voucher numbering (`/c/:id/voucher-numbering`), cost dimensions (`/c/:id/dimensions`).

---

## 8. Reports & Exports
- **Company Reports (all with `Export Excel`, `Export CSV`, `Export PDF`):** Trial Balance, General Ledger, Profit & Loss, Balance Sheet, Cash Flow, AP/AR Ageing, Expense & Advance Reports, Project Reports (5 tabs: Costs, Budget Variance, Billing, Contractors, Profitability), Tax Reports (`Export CSV`, `Export Excel`).
- **Group Reports (Owner-only):** Owner Dashboard, Group Cash Position, Consolidated Reports (P&L + Balance Sheet with eliminations), Consolidated Cash Flow.

---

## 9. Support & Help Features
- **Help Centre (`/help`):** Access to **all** role tabs (`Owner`, `Accountant`, `Project Manager`, `Approver`, `Cashier`, `Auditor`) + full keyword search across all operational guides.
- **About (`/about`)** and **System Status (`/status`)**: Version info, Desktop auto-update controls (Desktop only), and `/api/health` database/storage status.

---

## 10. Restricted Functionality
- **Approval Separation of Duties:** Even as Owner, `approvalBlocker` (`packages/domain/src/approval.ts`) prevents approving a bill/invoice/claim/expense/netting that the Owner personally submitted (`submittedById === user.id`).
- **Cloudflare Auditor Tunnel:** `verifyAuditorTunnelAccess` explicitly blocks Owners (`isOwner === true`) from logging in over the external Cloudflare Auditor Tunnel (`CLOUDFLARE_AUDITOR_HOST`).
- **Desktop-Only Routes:** `/server` and `/register-device` redirect back to `/` on Web (`window.ledgerworks` absent).

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - Logged in cleanly; `/home` displayed all 6 owner buttons and all seeded/existing companies (`APEXB`, `APEXI`, `KCW`, `MIP`).
  - Top bar displayed `Current company` switcher dropdown, Global Search, and Notification Bell.
  - Side navigation rendered all 46 company links and all 16 group links with **0 unexpected redirects** across all 62 routes.
  - All 19 permission probes succeeded without error pages (note: `/group/consolidation` cleanly showed the expected unmapped-ledgers blocker alert `15 of 47 ledgers across selected companies are unmapped` because demo ledgers were freshly seeded and not yet mapped to group lines).
