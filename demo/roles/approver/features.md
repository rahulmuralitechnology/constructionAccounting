# Role Feature Inventory — Approver (`approver`)

## 1. Role Overview
- **Role Name:** Approver
- **Internal Identifier:** `approver`
- **Role Slug:** `approver`
- **Access Scope:**
  - `accounting`: `view`, `approve`, `export`
  - `projects`: `view`, `approve`
  - `documents`: `view` (can view/download party documents, cannot upload/delete)
- **Multi-Company & Approval Limits:** Not project-scoped (`isProjectScoped('approver') === false`). Can hold an optional per-company `approvalLimitPaise` (e.g., ₹5,00,000 in staging demo); items exceeding the user's limit escalate or are blocked by `approvalBlocker` (`approve_limit`).

---

## 2. Login Entry Point & Landing
- **Login Entry Point:** `/` -> `/home`.
- **Home Action Buttons:** `Sign out`, `Sign out of all devices`, `Security settings`.

---

## 3. Dashboard & Home Overview
- `/home` lists assigned companies (`MIP · Approver`).
- Inside company `MIP`, Approver's primary operational hub is **Approvals (`/c/:id/approvals`)** showing all pending approval requests routed to the `approver` role (seeded demo showed `gridSampleCount: 1` for the pending supplier bill `CSC/2026/1042`).

---

## 4. Accessible Navigation Items
Verified in `apps/web/src/layout/AppLayout.tsx` and live Playwright crawl (`demo/crawl-report.json`):

### Top AppBar
- **LedgerWorks**, **Global search (`Ctrl+K`)**, **Notification Bell** (shows pending approval & policy alerts), **Current company** (`Malabar Infra Projects Private Limited`).

### Left Navigation — Company Section (45 items)
All 44 `accounting:view` + `Projects` items **plus `Approvals`** (absent: `Bulk import`):
`Chart of accounts`, `Ledgers`, `Cash & bank`, `Cash position`, `Cheque register`, `Vouchers`, `Parties`, `Supplier bills`, `Recurring bills`, `Supplier payments`, `Payables`, `Retention payable`, `Client invoices`, `Customer receipts`, `Party netting`, `Office expenses`, `Expense categories`, `TA/DA claims`, `TA/DA grades`, `Expense policies`, `Employee advances`, `Employee reimbursements`, `Petty cash`, `Billable costs`, **`Approvals`**, `Opening balances`, `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports`, `Expense reports`, `Project reports`, `Cost dimensions`, `Tax codes`, `TDS & summaries`, `Tax reports`, `Period close`, `Financial years`, `Voucher numbering`, `Approval workflows`, `Document templates`, `Projects`, `Data migration`.

### Left Navigation — Group Section (6 items for single-company Approver; 7 if assigned to 2+ companies)
`Home`, `Search`, `Notifications`, `Help centre`, `About`, `Security settings` (+ `Inter-company` if assigned to 2+ active companies).

---

## 5. Accessible Screens & Routes
| Area | Routes | Access Level | Notes |
| :--- | :--- | :--- | :--- |
| Approval Inbox | `/c/:id/approvals` | **Approve / Reject / Return** | Reviews pending supplier bills, client invoices, office expenses, TA/DA claims, journal vouchers, and party netting |
| Document Detail Inspection | `/c/:id/bills/:id`, `/invoices/:id`, `/expenses/:id`, `/claims/:id`, `/vouchers/:id`, `/netting/:id` | View + **Approve / Reject / Return** + Attachments | Inspects line items, GST/TDS, policy flags (missing receipts, over-limit claims), and audit/approval trail |
| Project Approvals | `/c/:id/projects`, `/c/:id/projects/:projectId` | View + **Approve Milestones, Variations, Labour & Equipment** | `projects:approve` enables approving contract variations, milestones, labour attendance/bills, and equipment hires |
| Party & Documents | `/c/:id/parties`, `/c/:id/parties/:partyId` | View + Download Party Docs | `documents:view` |
| Financial & Tax Reports | `/c/:id/trial-balance`, `/general-ledger`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/ageing`, `/expense-reports`, `/tax-reports` | View & Export | `Export Excel`, `Export CSV`, `Export PDF` (`CSV`/`Excel` on Tax reports) |
| Project Reports | `/c/:id/project-reports` | **View-Only** (No Export) | `projects:export` is absent for Approver |
| All Other Company Screens | `/c/:id/chart`, `/ledgers`, `/banking*`, `/payments`, `/receipts`, `/petty-cash`, `/billable-costs`, `/tax-codes`, `/tds`, `/period-close`, `/financial-years`, `/dimensions`, `/voucher-numbering`, `/approval-workflows`, `/document-templates`, `/migration` | **View-Only** | All create/edit/post/admin buttons hidden |

---

## 6. Features & Actions
- **Approval Inbox & Decisions (`/c/:id/approvals` & document detail pages):**
  - Inspect pending items submitted by Accountants/Staff, including policy violation flags (`policyFlags`) and attached receipt/invoice PDFs/images.
  - **Approve** (advances to next workflow step or marks `Approved` for posting).
  - **Return for correction** (requires mandatory comment; returns document to draft/editable state).
  - **Reject** (requires mandatory comment; permanently blocks posting).
- **Project Approvals (`/c/:id/projects/:projectId`):**
  - Approve submitted **Contract Variations**, **Contract Milestones**, **Labour Attendance / Contractor Bills**, and **Equipment Hires** (`projects:approve`).
- **Inter-Company Approvals (`/inter-company`, when assigned to 2+ companies):**
  - Can approve or reject inter-company transactions between two assigned companies (`canApproveIntercompany`), provided the Approver did not submit it.
- **Read-Only Audit & Financial Context:**
  - View ledgers, party statements, party documents, payables, receivables, and export financial/tax reports.

---

## 7. Settings & Profile Functionality
- `/security`: Personal TOTP MFA setup/disable and recovery codes.
- `/notifications` / `/c/:id/notifications`: View alerts (including active policy/approval alerts with `Mute this type` control observed live) and configure email digest preferences.

---

## 8. Reports & Exports
- **Accounting & Tax Reports (`accounting:export`):** `Export Excel`, `Export CSV`, `Export PDF` on Trial Balance, General Ledger, P&L, Balance Sheet, Cash Flow, Ageing, and Expense Reports; `Export CSV` & `Export Excel` on Tax Reports.
- **Project Reports:** View-only (`projects:export` absent).

---

## 9. Support & Help Features
- `/help`: Displays Approver guides (`approver-workflow-limits`) and search.
- `/about`, `/status`: Accessible.

---

## 10. Restricted Functionality
- **Cannot Create, Edit, Post, or Void Accounting Records:** `accounting:create/edit/post/void/admin` are absent — cannot create bills, invoices, vouchers, expenses, claims, payments, receipts, or post approved documents.
- **Cannot Upload/Edit/Delete Party Documents:** `documents:create/edit/admin` absent.
- **Cannot Create/Edit Projects or Manage Teams:** `projects:create/edit/admin` absent.
- **Separation of Duties & Limits:** Cannot approve any document they submitted (if ever applicable), nor exceed configured `approvalLimitPaise`.
- **Owner/Admin Routes Blocked:** `/companies*`, `/backups`, `/users*`, `/devices` redirect to `/home`; `/owner-dashboard`, `/cash-position`, `/group/*` show `Access denied`.

---

## 11. Live Playwright Cross-Check & Discrepancies
- **Observed on `https://localhost:8443`:**
  - `/c/:id/approvals` showed `roleChip: "Approver"` and `gridSampleCount: 1` (the seeded submitted supplier bill `CSC/2026/1042`).
  - All accounting reports showed `Export Excel`, `Export CSV`, `Export PDF` buttons; `Bulk import` was hidden from the sidebar; all `/new` routes (`/vouchers/new`, `/bills/new`, `/invoices/new`, `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new`) redirected cleanly back to list pages.
  - **Discrepancy D7 (`BankAccountsPage`):** `Reconcile statement` button appeared on `/c/:id/banking` even though Approver lacks `accounting:create/edit`.
  - **Discrepancy D8 & D9 (Missing frontend redirects):** Direct URL navigation to `/c/:id/parties/new` and `/c/:id/import` rendered the form/template-download page instead of redirecting.
