# Role Feature Inventory — Cashier (`cashier`)

## 1. Role Overview
- **Role Name:** Cashier
- **Internal Identifier:** `cashier`
- **Role Slug:** `cashier`
- **Access Scope:**
  - `accounting`: `view`, `create` (plus special petty cash recording privilege `canRecordPettyCash(role) === true`)
  - `projects`: `view` (read-only across all projects)
  - `documents`: `view` (view/download party documents only)
- **Offline Posting Rule (`packages/domain/src/voucher.ts`):** `canRolePostOffline('cashier') === true`, restricted strictly to **petty cash** only (cannot post journals or other voucher types offline).

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` -> `/home`.
- **Home Action Buttons:** `Sign out`, `Sign out of all devices`, `Security settings`.

---

## 3. Dashboard & Home Overview
- `/home` lists assigned companies (`MIP · Cashier`).
- Primary operational screen in the application is **Petty cash (`/c/:id/petty-cash` -> `/c/:id/petty-cash/:fundId`)**.

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks**, **Global search (`Ctrl+K`)**, **Notification Bell**, **Current company** (`Malabar Infra Projects Private Limited`).

### Left Navigation — Company Section (45 items)
All 44 `accounting:view` + `Projects` items **plus `Bulk import`** (because `AppLayout.tsx` shows `Bulk import` for `accounting:create || projects:create`), **excluding `Approvals`**:
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, **`Bulk import`**, `Data migration`.

### Left Navigation — Group Section (6 items for single-company Cashier)
`Home`, `Search`, `Notifications`, `Help centre`, `About`, `Security settings`.

---

## 5. Accessible Screens & Routes
| Area | Routes | Actual Access Level (Code + Live Verified) | Notes |
| :--- | :--- | :--- | :--- |
| Petty Cash (Core) | `/c/:id/petty-cash`, `/c/:id/petty-cash/:fundId` | **Record Floats, Vouchers, Attachments & Cash Counts** (Cannot create/edit Fund definitions) | `canRecordPettyCash` grants `Issue float / Replenish`, `New petty cash voucher`, and `Reconcile cash count` on existing funds; `canManagePettyCashFund` (`accounting:edit`) is false so `New petty cash fund` is hidden |
| Draft Accounting Entry (`accounting:create`) | `/c/:id/vouchers/new`, `/bills/new`, `/invoices/new`, `/expenses/new`, `/claims/new`, `/netting/new`, `/parties/new`, `/chart`, `/ledgers`, `/banking`, `/recurring-bills`, `/expense-categories`, `/tada-grades`, `/expense-policies`, `/tax-codes`, `/tds`, `/billable-costs`, `/import` | **Create Drafts / Masters Only** (Cannot Edit or Post) | Can create and submit drafts, create parties/ledgers/groups/bank accounts/transfers/tax codes/TDS sections, and run Bulk Import (non-project tabs). **Cannot** edit existing drafts (`accounting:edit` absent) or post (`accounting:post` absent) |
| Payouts & Receipts (`/payments`, `/receipts`, `/advances`, `/reimbursements`) | `/c/:id/payments`, `/receipts`, `/employee-advances`, `/reimbursements` | **View-Only** (`/new` routes redirect back!) | `main.tsx` and server POST routes require `accounting:post` (`New payment`, `New receipt`, `Issue advance`, `Pay reimbursement` are ALL hidden and `/new` redirects back to list) |
| Reports & Configuration | `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/project-reports`, `/tax-reports`, `/opening-balances`, `/period-close`, `/financial-years`, `/dimensions`, `/voucher-numbering`, `/approval-workflows`, `/document-templates`, `/projects`, `/migration` | **View-Only** (No Export) | No Export buttons (`accounting:export` & `projects:export` absent) |

---

## 6. Features & Actions
- **Petty Cash Operations (`/c/:id/petty-cash/:fundId` — via `canRecordPettyCash`):**
  - Record initial floats and imprest replenishments (`Issue float / Replenish`).
  - Issue petty cash expense vouchers with payee, category/ledger, project/site/department tags, and receipt attachments (`New petty cash voucher`).
  - Perform physical denomination cash-count reconciliation (`Reconcile cash count`) and post shortage/excess adjustment entries.
- **Draft & Master Creation (`accounting:create`):**
  - Create draft vouchers, supplier bills (and submit), client invoices (and submit), office expenses (and submit), TA/DA claims (and submit), party netting (and submit), recurring bill templates, ledger groups, ledgers, cash/bank accounts, account transfers, parties, tax codes, TDS sections, and bulk CSV/XLSX imports (Parties, Ledgers, Opening Balances).

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA setup/disable and recovery codes.
- `/notifications` / `/c/:id/notifications`: View alerts and configure email digests.

---

## 8. Reports & Exports
- Can view all company financial, ageing, expense, project, and tax reports, **without** any `Export Excel`, `Export CSV`, or `Export PDF` actions.

---

## 9. Support & Help Features
- `/help`: Displays Cashier guides (`cashier-petty-cash`, `cashier-receipts-payouts`, `claims-guide`) and search.
- `/about`, `/status`: Accessible.

---

## 10. Restricted Functionality
- **Payouts, Customer Receipts, Advances, and Reimbursements Blocked (`accounting:post` required):**
  - Cannot record supplier payments (`/payments/new`), customer receipts (`/receipts/new`), employee advances (`/employee-advances/new`), or employee reimbursement payments (`/reimbursements/new`), nor post vouchers/bills/invoices/expenses/claims/netting or save opening balances.
- **Cannot Edit Existing Records or Manage Petty Cash Funds (`accounting:edit` required):**
  - Cannot create/edit petty cash fund definitions (`New petty cash fund` hidden), cannot edit drafts (`/edit` redirects), cannot reconcile bank statement matches, cannot classify billable costs, cannot edit document templates.
- **Cannot Approve, Void, Export, or Administer:**
  - `Approvals` hidden; no report exports; no period close/FY/numbering/workflow/dimension edits; no project mutations; no party document uploads.
- **Owner/Admin Routes Blocked:** `/companies*`, `/backups`, `/users*`, `/devices` redirect to `/home`; `/owner-dashboard`, `/cash-position`, `/group/*` show `Access denied`.

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - On `/c/:id/petty-cash/:fundId` (`Kochi Site Petty Cash`), Cashier saw `Issue float / Replenish`, `New petty cash voucher`, and `Reconcile cash count`.
  - On `/c/:id/petty-cash`, `New petty cash fund` was hidden (requires `accounting:edit`).
  - Probes to `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new` all redirected back to their list views!
  - Meanwhile, Cashier saw `New voucher`, `New bill`, `New invoice`, `Bill exact costs`, `Bill at exact cost`, `New party`, `New account`, `Transfer funds`, `New office expense`, `New TA/DA claim`, `New tax code`, `Add TDS section`, and `Bulk import`!
  - **CRITICAL DISCREPANCY D3 (Docs & Role Description vs Code):** `packages/domain/src/users.ts` describes Cashier as *"Records petty cash and cash receipts"*, `docs/role-training-guide.md` trains Cashiers to pay supplier bills (`/payments`), pay employee reimbursements (`/reimbursements`), and allocate customer receipts (`/receipts`), and `/help` includes `cashier-receipts-payouts`. However, in code (`apps/web/src/main.tsx` + `apps/server/src/payments/routes.ts`, `receipts/routes.ts`, `reimbursements/routes.ts`, `advances/routes.ts`), all four require `accounting:post`, which Cashier lacks (`accounting: ['view', 'create']`). Conversely, `accounting:create` grants Cashier broad draft/master creation (including `New invoice`, `Bill exact costs`, `New tax code`, `Bulk import`) that is broader than petty cash & receipts.
  - **Discrepancy D7 (`BankAccountsPage`):** `Reconcile statement` button visible on `/c/:id/banking`.
  - **Discrepancy D10 (Missing frontend redirect):** Direct URL navigation to `/c/:id/approvals` loaded empty `Approvals` page instead of redirecting.
