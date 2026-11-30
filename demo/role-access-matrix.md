# LedgerWorks — Role Access Matrix & Discrepancy Report

Generated from codebase analysis (`packages/domain/src/permissions.ts`, `packages/domain/src/users.ts`, `packages/db/src/schema.ts`, `apps/web/src/main.tsx`, `apps/web/src/layout/AppLayout.tsx`, `apps/server/src/**`) and live headed Playwright verification on `https://localhost:8443` (`demo/crawl-report.json`).

---

## 1. All Discovered Roles (7 Roles)

| # | Role Name | Code / DB Identifier | Slug | Scope & Key Characteristics |
|---|-----------|----------------------|------|-----------------------------|
| 1 | **Group Owner** | `users.isOwner = true` (`company.role = null`) | `owner` | Unrestricted across all companies; exclusive group consolidation, companies CRUD, backups, year-end hard close, offline limits, remote access settings. Blocked from external auditor tunnel. |
| 2 | **Company Administrator** | `company_admin` | `company-admin` | Full permissions (`ALL`) within assigned companies, plus `/users` and `/devices` management for administered companies. Cannot perform Owner-only group actions, year-end hard close, or edit global offline limits. |
| 3 | **Accountant** | `accountant` | `accountant` | Day-to-day accounting (`view, create, edit, post, void, export`), `projects` (`view, export`), `documents` (`view, create, edit, export`). Cannot approve (`approve`), close periods/years, manage dimensions/numbering/workflows, or sign off tax (`admin`). |
| 4 | **Project Manager** | `project_manager` | `project-manager` | **Project-scoped** (`isProjectScoped`): sees only assigned projects in `project_members`. Holds `projects: view, edit, export`, `accounting: view`, `documents: []` (no party documents). |
| 5 | **Approver** | `approver` | `approver` | Reviews & decides pending approvals (`accounting: view, approve, export`, `projects: view, approve`, `documents: view`), subject to per-company `approvalLimitPaise` and no self-approval. |
| 6 | **Cashier** | `cashier` | `cashier` | Holds `accounting: view, create`, `projects: view`, `documents: view`, plus special petty cash privilege (`canRecordPettyCash`) and petty-cash-only offline posting. Lacks `accounting:post` and `accounting:edit` (see Discrepancy D3). |
| 7 | **Read-only Auditor** | `auditor` | `auditor` | Strictly read-only + export (`view, export` across `accounting`, `projects`, `documents`). Also the only role allowed to connect over the read-only Cloudflare Auditor Tunnel (`CLOUDFLARE_AUDITOR_HOST`, `session.tunnelReadOnly`). |

---

## 2. Core RBAC Permission Matrix (`packages/domain/src/permissions.ts`)

| Area | Owner (`null`) | Company Admin | Accountant | Project Manager | Approver | Cashier | Auditor |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`accounting`** | `view, create, edit, approve, post, void, export, admin` | `view, create, edit, approve, post, void, export, admin` | `view, create, edit, post, void, export` | `view` | `view, approve, export` | `view, create` | `view, export` |
| **`projects`** | `ALL` | `ALL` | `view, export` | `view, edit, export` | `view, approve` | `view` | `view, export` |
| **`documents`** | `ALL` | `ALL` | `view, create, edit, export` | _(none)_ | `view` | `view` | `view, export` |
| **Project-scoped?** | No | No | No | **Yes** (`project_members`) | No | No | No |

### Special Role Rules Outside the 3×8 Matrix
- **`canManagePettyCashFund(role)`** (`accounting:edit`): Owner, Company Admin, Accountant.
- **`canRecordPettyCash(role)`** (`accounting:post || role === 'cashier'`): Owner, Company Admin, Accountant, **Cashier**.
- **`canRolePostOffline(role)`** (Desktop offline): Owner, Company Admin, Accountant (all voucher types up to `approvalLimitPaise`); Cashier (**petty cash only**).
- **`Year-End Hard Close & Reopen`** (`financial-years/routes.ts`): **Owner only** (`isOwner`).
- **`Users` & `Devices` Management**: **Owner** (all companies + offline limits) & **Company Admin** (administered companies only; cannot edit offline limits).
- **`Inter-company` (`/inter-company`)**: Visible in sidebar for Owner or any user with `accounting:view` in 2+ active companies; creation/submission/approval require matching permissions in **both** source and target companies (`canApproveIntercompany`), or Owner.
- **`Approval Step Role Matching`** (`approvalBlocker`): Non-owner approver must match `step.approverRole` AND `submittedById !== actor.id` AND amount within `approvalLimitPaise`.

---

## 3. Comprehensive Route & Feature Access Matrix

Legend: **Full** = view + create/edit/post/admin; **C/E/P** = create/edit/post (no admin/approve); **Create** = create drafts/masters only; **Approve** = approve/reject/return; **Edit (Assigned)** = edit assigned projects only; **View+Export** = read-only + Excel/CSV/PDF export; **View** = read-only; **Hidden/Blocked** = not in nav and redirected or 403.

| Route / Feature Area | Owner | Company Admin | Accountant | Project Manager | Approver | Cashier | Auditor |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `/` (Login), `/forgot-password`, `/reset-password`, `/accept-invite`, `/status` | Public | Public | Public | Public | Public | Public | Public |
| `/home`, `/search`, `/notifications`, `/help`, `/about`, `/security` | Full (+Remote Access on `/security`) | Full | Full | Full (scoped search/alerts) | Full | Full | Full (read-only if tunnel) |
| `/owner-dashboard` | **Full** | Error 403 | Error 403 | Error 403 | Error 403 | Error 403 | Error 403 |
| `/companies`, `/companies/new`, `/companies/:id` | **Full** | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` |
| `/cash-position` (Group), `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow` | **Full** | Error 403 | Error 403 | Error 403 | Error 403 | Error 403 | Error 403 |
| `/backups` | **Full** | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` |
| `/inter-company` | **Full** | If 2+ cos. | If 2+ cos. (C/E/Submit) | If 2+ cos. (View) | If 2+ cos. (Approve) | If 2+ cos. (Create) | If 2+ cos. (View) |
| `/users`, `/users/:id` | **Full** | **Company-scoped** | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` |
| `/devices` | **Full (+Limits)** | **Company-scoped** | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` | Redirect `/home` |
| `/c/:id/chart`, `/ledgers*` | Full | Full | C/E/P/Export | View | View+Export | Create | View+Export |
| `/c/:id/banking*`, `/cash-position` | Full | Full | C/E/Reconcile | View *(D7)* | View+Export *(D7)* | Create *(D7)* | View+Export *(D7)* |
| `/c/:id/vouchers`, `/vouchers/new` | Full | Full | C/E/P/Void | View (Scoped) | View+Export | Create Draft | View+Export |
| `/c/:id/parties`, `/parties/:id` (excl. Docs) | Full | Full | C/E/Export | View | View+Export | Create | View+Export |
| Party Documents (`/parties/:id/documents`) | Full | Full | View/Create/Edit/Export | **Blocked** | View | View | View+Export |
| `/c/:id/bills*`, `/recurring-bills`, `/invoices*`, `/netting*` | Full | Full | C/E/P | View (Scoped) | View+Approve | Create Draft | View+Export |
| `/c/:id/payments*`, `/receipts*`, `/employee-advances*`, `/reimbursements*` | Full | Full | C/E/P | View (`/new` redirects) | View (`/new` redirects) | **View** (`/new` redirects, *D3*) | View (`/new` redirects) |
| `/c/:id/payables`, `/retention-payable` | Full | Full | Full | View | View | View | View |
| `/c/:id/expenses*`, `/claims*`, `/expense-categories`, `/tada-grades`, `/expense-policies` | Full | Full | C/E/P | View (Scoped) | View+Approve | Create Draft | View+Export |
| `/c/:id/petty-cash`, `/petty-cash/:fundId` | Full | Full | Full | View (Scoped) | View | **Record Vouchers/Floats/Counts** | View |
| `/c/:id/billable-costs` | Full | Full | Classify + Bill | View (Scoped) | View | Bill Exact *(D11)* | View |
| `/c/:id/approvals` | Full (inbox) | Full (inbox) | View-only *(D2)* | View-only *(D2)* | **Approve Inbox** | View-only *(D2)* | View-only *(D2)* |
| `/c/:id/opening-balances` | Full | Full | Post/Export | View | View | View | View |
| `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/tax-reports` | View+Export | View+Export | View+Export | View (No Export) | View+Export | View (No Export) | View+Export |
| `/c/:id/project-reports` | View+Export | View+Export | View+Export | **View+Export (Assigned)** | View | View | View+Export |
| `/c/:id/projects`, `/projects/:projectId` | Full | Full | View+Export | **Edit (Assigned)** | Approve | View | View+Export |
| `/c/:id/dimensions`, `/period-close`, `/voucher-numbering`, `/approval-workflows` | Full | Full | View | View | View | View | View |
| `/c/:id/financial-years` | Full (**+Hard Close**) | Create FY only | View | View | View | View | View |
| `/c/:id/tax-codes`, `/tds` | Full (+Signoff) | Full (+Signoff) | Create/Edit | View | View | Create | View |
| `/c/:id/document-templates` | Full | Full | Edit/Sample | Sample PDF | Sample PDF | Sample PDF | Sample PDF |
| `/c/:id/import` | Full | Full | No Projects | Templates only *(D4, D8)* | Templates only *(D8)* | No Projects | Templates only *(D8)* |
| `/c/:id/migration` | Full | Full | Full | View | View | View | View |
| Desktop-only: `/server`, `/register-device`, `/sync-issues` | Desktop | Desktop | Desktop | Desktop | Desktop | Desktop | Desktop |

---

## 4. Shared Features vs Role-Exclusive Features

- **Shared Across All 7 Roles:** Sign-in/sign-out/sign-out-everywhere, TOTP MFA & recovery codes (`/security`), Global Search (`Ctrl+K` / `/search`), Notification Centre (`/notifications`), Help Centre (`/help`, role-filtered), About (`/about`), Status (`/status`), and viewing company accounting registers/statements (scoped to assigned projects for Project Manager).
- **Exclusive to Group Owner:** `/owner-dashboard`, `/companies*`, `/cash-position` (Group), `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow`, `/backups`, Year-End Hard Close & Reopen (`/c/:id/financial-years`), editing global offline limits (`/devices`), Remote Access Configuration (`/security`), Desktop Update admin feed.
- **Shared by Owner + Company Admin:** `/users` & `/users/:id`, `/devices` (approve/revoke/deregister), `accounting:admin` (Monthly Period Soft Close/Reopen, Cost Dimensions, Voucher Numbering, Approval Workflows, CA Tax Sign-Off), `projects:create` & `projects:admin` (create projects, assign project teams).
- **Primary Operational Track Per Non-Admin Role:**
  - **Accountant:** Day-to-day vouchers, bills, invoices, payments, receipts, bank reconciliation, GST/TDS, migration, financial statements.
  - **Project Manager:** Assigned project budgets, sites, materials/GRN, labour attendance & contractor logs, equipment hire, draft variations/milestones, project variance/profitability reports.
  - **Approver:** `/c/:id/approvals` inbox, policy flag review, approve/return/reject decisions, project variation/milestone approvals, report exports.
  - **Cashier:** Petty cash floats, site petty cash vouchers, receipt attachments, denomination cash-count reconciliation (plus draft entry via `accounting:create`).
  - **Auditor:** Complete read-only audit trail review, financial/tax/project report exports (Excel/CSV/PDF), and read-only Cloudflare Auditor Tunnel portal.

---

## 5. Discrepancies Requiring Attention (Codebase vs Docs vs Live Crawl)

1. **D1 — Inconsistent Owner Route Guards (`apps/web/src/main.tsx`):**
   - `/companies`, `/companies/new`, `/companies/:id`, and `/backups` use `requireOwner()`, cleanly redirecting non-owners to `/home`.
   - `/owner-dashboard`, `/cash-position`, `/group/account-mapping`, `/group/consolidation`, and `/group/cash-flow` only call `requireSession()`, so non-owners who visit those URLs hit an API 403 and see `h1: Access denied` (`ErrorPage`) instead of redirecting to `/home`.

2. **D2 — Missing Frontend Loader Guards on `/approvals`, `/parties/new`, and `/import` (`apps/web/src/main.tsx`):**
   - Creation routes like `/vouchers/new`, `/bills/new`, `/invoices/new`, `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new` redirect unauthorized users cleanly in their loaders.
   - However, `/c/:id/approvals`, `/c/:id/parties/new`, and `/c/:id/import` do not check role permissions in their loaders. Live crawl confirmed non-approvers can load `/c/:id/approvals` (empty inbox because `GET /approvals` requires only `accounting:view`), and read-only roles can open `/c/:id/parties/new` (`h1: New party`, failing only on submit) and `/c/:id/import` (`Bulk import` template-download screen).

3. **D3 — Cashier Actual Permissions vs Role Description & Training Guide (`users.ts`, `role-training-guide.md`, `main.tsx`):**
   - `packages/domain/src/users.ts` defines Cashier as *"Records petty cash and cash receipts"*, and `docs/role-training-guide.md` Module F assigns Supplier Payments, Employee Reimbursements, and Customer Receipts to Cashier.
   - In code and live crawl, `/payments/new`, `/receipts/new`, `/reimbursements/new`, and `/employee-advances/new` all require `accounting:post`, which Cashier lacks (`accounting: ['view', 'create']`) — so all four routes **redirected Cashier back to list views** with no create buttons.
   - Simultaneously, holding `accounting:create` gives Cashier `New voucher`, `New bill`, `New invoice`, `Bill exact costs`, `New party`, `New tax code`, `Add TDS section`, `New account`, `Transfer funds`, and `Bulk import` — far broader than petty cash, while lacking `accounting:edit` hides `New petty cash fund`.

4. **D4 — Project Manager Actual Permissions vs Navigation & Training Docs (`navigation-guide.md`, `role-training-guide.md`):**
   - `docs/user-manual/navigation-guide.md` lists `Bulk import` for PM, but `AppLayout.tsx` hides it (`accounting:create || projects:create` absent).
   - `docs/role-training-guide.md` Module D assigns classifying billable costs and generating RA client invoices to PM, but `PATCH /billable-costs` requires `accounting:edit` and invoice generation requires `accounting:create` — PM holds only `accounting:view` + `projects:view,edit,export`.

5. **D5 — Broad Accounting Sidebar Visibility (`apps/web/src/layout/AppLayout.tsx`):**
   - Over 40 company sidebar items check only `can(company.role, 'accounting', 'view')`, which every role holds. Consequently, Project Manager, Approver, Cashier, and Auditor see nearly the entire accounting menu even for modules where they have no actions (action buttons are hidden inside each screen).

6. **D6 — `DevicesPage` Offline Limits Button Visible to Company Admin (`apps/web/src/pages/devices/DevicesPage.tsx`):**
   - `main.tsx` passes `canEditLimits: session.user.isOwner` (`false` for Company Admin) and `PUT /devices/settings` is `ownerOnly`, yet live crawl observed `Save offline limits` button rendered on `/devices` for `company-admin`.

7. **D7 — `BankAccountsPage` Shows `Reconcile statement` to All Roles (`apps/web/src/pages/banking/BankAccountsPage.tsx`):**
   - Live crawl observed the `Reconcile statement` button on `/c/:id/banking` for Project Manager, Approver, Cashier, and Auditor, because `BankAccountsPage.tsx` renders it without a `can(company.role, 'accounting', 'create' | 'edit')` check (even though statement upload/matching endpoints require `create`/`edit`).

8. **D8 — `Projects` Team Assignment vs `company_admin` / `owner` Approval Step Check:**
   - Default approval workflows use `approverRole: 'approver'`. In `packages/domain/src/approval.ts`, `user.role !== null && user.role !== step.approverRole` means `Owner` (`role === null`) can approve any step (if not the submitter), whereas `company_admin` cannot approve a step specifically assigned to `approver` unless workflows are configured with `company_admin`.

9. **D9 — `ProjectReportsPage` Exports Require `accounting:export` (`ReportExportButtons.tsx`, `apps/server/src/reports/exports.ts`):**
   - `project_manager` holds `projects: ['view', 'edit', 'export']` (with `accounting: ['view']`) in `packages/domain`, yet both `ReportExportButtons.tsx` and `GET /c/:companyId/exports/report` enforce `accounting:export`, hiding `Export Excel`, `Export CSV`, and `Export PDF` buttons on `/c/:id/project-reports` for Project Managers.
