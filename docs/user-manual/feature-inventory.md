# Customer Feature Inventory

This inventory lists **every customer-accessible module and feature** actually implemented in LedgerWorks across the Web Application and Windows Desktop Application. Internal server/IT administration tools (such as database CLI commands and server shell scripts) are excluded.

**Role Abbreviations:** `OWN` = Owner, `ADM` = Company Administrator, `ACC` = Accountant, `PM` = Project Manager *(assigned projects only)*, `APP` = Approver, `CSH` = Cashier, `AUD` = Read-only Auditor.

---

## 1. Authentication, Onboarding & Session Controls

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Accept user invitation & set initial password | `/accept-invite` | Web, Desktop | Invited users |
| Sign in with email and password | `/` | Web, Desktop | All users |
| Two-step verification (TOTP or recovery code) sign-in challenge | `/` | Web, Desktop | MFA-enabled users |
| Forgot password request (email reset link) | `/forgot-password` | Web, Desktop | All users |
| Reset password with single-use link | `/reset-password` | Web, Desktop | All users |
| Sign out (current browser/device) & Sign out of all devices | `/home` | Web, Desktop | All users |

---

## 2. Home, Dashboards & Account Security

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Home landing page & company list | `/home` | Web, Desktop | All users |
| Company Switcher dropdown | Top Bar | Web, Desktop | Users with 2+ companies |
| Owner Dashboard (KPIs, multi-company & date filters, drill-downs, pending items, projects) | `/owner-dashboard` | Web, Desktop | `OWN` |
| Enable/Disable Two-Step Verification (QR code, setup key, 10 recovery codes) | `/security` | Web, Desktop | All users |
| Remote Access channel status display | `/security` | Web, Desktop | `OWN` |
| Alert settings (In-app toggles, Email toggles, Low petty cash % threshold) | `/notifications` | Web, Desktop | All users |

---

## 3. Core Accounting & Period Controls

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Chart of Accounts (ledger groups & nested sub-groups) | `/c/:id/chart` | Web, Desktop | View: All; Create: `OWN`, `ADM`, `ACC` |
| Ledgers CRUD & ledger statement drill-down | `/c/:id/ledgers`, `/ledgers/:ledgerId` | Web, Desktop | View: All; Create/Edit/Delete: `OWN`, `ADM`, `ACC` |
| Cost allocation dimensions (Site, Department, Cost code, Cost centre) | `/c/:id/dimensions` | Web, Desktop | View: All; Manage: `OWN`, `ADM`, `ACC` |
| Opening balances entry & balance validation | `/c/:id/opening-balances` | Web, Desktop | View: All; Save: `OWN`, `ADM`, `ACC` |
| Voucher numbering rules per financial year & type | `/c/:id/voucher-numbering` | Web, Desktop | View: All; Edit: `OWN`, `ADM`, `ACC` |
| Double-entry vouchers (Receipt, Payment, Journal, Adjustment) | `/c/:id/vouchers`, `/vouchers/new` | Web, Desktop | View: All; Create/Post: `OWN`, `ADM`, `ACC` |
| Voucher reversal & corrected copy + Audit History (`Record history`) | `/c/:id/vouchers/:voucherId` | Web, Desktop | Reverse/Void: `OWN`, `ADM`, `ACC`; History: All |
| Financial years & 12 monthly periods | `/c/:id/financial-years` | Web, Desktop | Create FY: `OWN`, `ADM`, `ACC`; Hard Close/Reopen: `OWN` |
| Monthly soft close checklist, close & reopen with reason | `/c/:id/period-close` | Web, Desktop | Checklist: `OWN`, `ADM`, `ACC`; Close/Reopen: `OWN`, `ADM` |

---

## 4. Parties, Documents & Netting

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Party master CRUD (Customer, Supplier, Subcontractor, Labour Contractor, Employee, Other) | `/c/:id/parties`, `/parties/new` | Web, Desktop | View: All; Create/Edit: `OWN`, `ADM`, `ACC`, `CSH` (create) |
| Fuzzy duplicate party warning (Name/PAN/GSTIN/Phone) | `/c/:id/parties/new` | Web, Desktop | `OWN`, `ADM`, `ACC`, `CSH` |
| Party document storage (contracts, tax certificates, bank details) | `/c/:id/parties/:partyId` | Web, Desktop | View: `OWN`, `ADM`, `ACC`, `APP`, `CSH`, `AUD`; Upload: `OWN`, `ADM`, `ACC` |
| Party ledger (separate Payable and Receivable balances) | `/c/:id/parties/:partyId` | Web, Desktop | All with accounting view |
| Explicit Payable/Receivable netting (with approval & posting) | `/c/:id/netting` | Web, Desktop | Create/Post: `OWN`, `ADM`, `ACC`; Approve: `OWN`, `ADM`, `APP` |

---

## 5. Accounts Payable (Bills, Payments & Retention)

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Supplier bill entry (GST, TDS, subcontractor deductions, attachments, duplicate check) | `/c/:id/bills`, `/bills/new` | Web, Desktop | Create/Edit/Post: `OWN`, `ADM`, `ACC`; View: All |
| Purchase returns & debit notes linked to posted bills | `/c/:id/bills/:billId` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Recurring expense bill templates & due reminders | `/c/:id/recurring-bills` | Web, Desktop | Create/Run: `OWN`, `ADM`, `ACC`; View reminders: All |
| Payables tracking (outstanding, due, overdue filters) | `/c/:id/payables` | Web, Desktop | All with accounting view |
| Supplier payments (partial, full, multi-bill allocation, multiple modes) | `/c/:id/payments`, `/payments/new` | Web, Desktop | Create: `OWN`, `ADM`, `ACC`, `CSH` |
| Subcontractor retention payable tracking & release | `/c/:id/retention-payable` | Web, Desktop | Release: `OWN`, `ADM`, `ACC` |

---

## 6. Accounts Receivable & Client Billing

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Client invoice creation, approval, posting & PDF printing | `/c/:id/invoices`, `/invoices/new` | Web, Desktop | Create/Post: `OWN`, `ADM`, `ACC`; Approve: `OWN`, `ADM`, `APP` |
| Credit notes linked to posted client invoices | `/c/:id/invoices/:invoiceId` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Client retention holdback & scheduled retention release | `/c/:id/invoices/:invoiceId`, `/retention-releases/:id` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Billable cost classification (Billable / Non-billable / Pending review) | `/c/:id/billable-costs` | Web, Desktop | `OWN`, `ADM`, `ACC`, `PM` |
| Exact-cost & Cost-plus-markup client billing | `/c/:id/billable-costs` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Customer receipts & allocation (partial, multi-invoice, unallocated balance) | `/c/:id/receipts`, `/receipts/new` | Web, Desktop | Create/Allocate: `OWN`, `ADM`, `ACC`, `CSH` |

---

## 7. Expenses, TA/DA Claims, Advances & Petty Cash

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Office expense entry, approval & posting | `/c/:id/expenses`, `/expenses/new` | Web, Desktop | Create/Post: `OWN`, `ADM`, `ACC`, `CSH` (create); Approve: `OWN`, `ADM`, `APP` |
| Expense category to ledger/dimension mapping | `/c/:id/expense-categories` | Web, Desktop | Manage: `OWN`, `ADM`, `ACC` |
| Expense policy rules (grade/category caps & receipt rules) & policy flags | `/c/:id/expense-policies` | Web, Desktop | Manage: `OWN`, `ADM`, `ACC` |
| TA/DA employee grades (per-km & daily allowance rates) | `/c/:id/tada-grades` | Web, Desktop | Manage: `OWN`, `ADM`, `ACC` |
| TA/DA claims (Actual-bill & Fixed-rate, receipt upload/camera, full lifecycle) | `/c/:id/claims`, `/claims/new` | Web, Desktop | Create/Edit: `OWN`, `ADM`, `ACC`, `CSH`; Approve: `OWN`, `ADM`, `APP` |
| Employee advances issuance, settlement against claims & cash return | `/c/:id/employee-advances` | Web, Desktop | `OWN`, `ADM`, `ACC`, `CSH` (create) |
| Employee out-of-pocket reimbursements payout | `/c/:id/reimbursements` | Web, Desktop | Pay: `OWN`, `ADM`, `ACC`, `CSH` |
| Petty cash funds, vouchers, replenishments & cash-count reconciliation | `/c/:id/petty-cash`, `/petty-cash/:fundId` | Web, Desktop | Fund setup: `OWN`, `ADM`, `ACC`; Vouchers/Count: `OWN`, `ADM`, `ACC`, `CSH` |

---

## 8. Construction Projects & Site Operations

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Project & site creation, category budgets, team assignment & close/reopen | `/c/:id/projects`, `/projects/:projectId` | Web, Desktop | Manage: `OWN`, `ADM`; Edit assigned: `PM` |
| Project cost tracking across all source documents | `/c/:id/projects/:projectId` | Web, Desktop | View: All with project access |
| Daily labour attendance & contractor bill generation | `/c/:id/projects/:projectId` | Web, Desktop | Record: `OWN`, `ADM`, `PM`; Approve/Bill: `OWN`, `ADM` |
| Material master, Goods Receipts (GRN) & Site issues | `/c/:id/projects/:projectId` | Web, Desktop | Record: `OWN`, `ADM`, `PM` |
| Equipment and hire cost tracking | `/c/:id/projects/:projectId` | Web, Desktop | Record: `OWN`, `ADM`, `PM` |
| Agreed-rate schedules, work entries & agreed-rate billing | `/c/:id/projects/:projectId` | Web, Desktop | `OWN`, `ADM`, `PM`, `ACC` |
| Fixed/lump-sum contract milestones & progress claim billing | `/c/:id/projects/:projectId` | Web, Desktop | Claim: `PM`; Approve: `OWN`, `ADM`, `APP`; Bill: `ACC`, `OWN`, `ADM` |
| Variations / change orders & variation billing | `/c/:id/projects/:projectId` | Web, Desktop | Request: `PM`; Approve: `OWN`, `ADM`, `APP`; Bill: `ACC`, `OWN`, `ADM` |
| Budget vs. Actual variance & Project profitability | `/c/:id/projects/:projectId` | Web, Desktop | View: All with project access |

---

## 9. Cash, Banking & Tax Compliance

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Cash & bank accounts CRUD and running transaction history | `/c/:id/banking`, `/banking/:accountId` | Web, Desktop | Create/Edit: `OWN`, `ADM`, `ACC` |
| Inter-account cash/bank transfers | `/c/:id/banking` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Cheque register & duplicate cheque warning | `/c/:id/banking/cheques` | Web, Desktop | View: All accounting; Entry: `OWN`, `ADM`, `ACC`, `CSH` |
| Bank statement import (Generic CSV/Excel, HDFC, ICICI, SBI) & reconciliation | `/c/:id/banking/:accountId/reconcile` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Company & Group cash position reports | `/c/:id/cash-position`, `/cash-position` | Web, Desktop | Company: All accounting; Group: `OWN` |
| Tax codes with effective dates (GST CGST/SGST/IGST & ITC eligibility) | `/c/:id/tax-codes` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| TDS sections, thresholds & party-wise deduction summaries | `/c/:id/tds` | Web, Desktop | `OWN`, `ADM`, `ACC` |
| Chartered Accountant tax configuration sign-off & warning banner | `/c/:id/tax-codes`, `/tds`, `/tax-reports` | Web, Desktop | Sign-off: `OWN`, `ADM` |
| GST & TDS Tax reports + Excel/CSV export | `/c/:id/tax-reports` | Web, Desktop | `OWN`, `ADM`, `ACC`, `AUD` |

---

## 10. Approvals, Reports, Import & Group Consolidation

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Approval Inbox (Approve, Return with comment, Reject, Policy flag view) | `/c/:id/approvals` | Web, Desktop | `OWN`, `ADM`, `APP` |
| Configurable multi-step approval workflows | `/c/:id/approval-workflows` | Web, Desktop | `OWN`, `ADM` |
| Trial Balance, General Ledger, P&L, Balance Sheet, Cash Flow, Ageing | `/c/:id/trial-balance`, etc. | Web, Desktop | View: All accounting; Export: roles with `export` |
| Expense Reports (5 tabs) & Project Reports Pack (5 tabs) | `/c/:id/expense-reports`, `/project-reports` | Web, Desktop | View & Export per role |
| Inter-company transactions (Shared expense, Loan, Transfer, Charge) | `/inter-company` | Web, Desktop | `OWN`, or accounting access in 2+ companies |
| Group account mapping, Consolidated Reports & Consolidated Cash Flow | `/group/account-mapping`, `/consolidation`, `/cash-flow` | Web, Desktop | `OWN` |
| Bulk import (Parties, Ledgers, Opening balances, Projects) | `/c/:id/import` | Web, Desktop | `OWN`, `ADM`, `ACC`, `PM` (projects) |
| Legacy data migration (Tally XML & Excel + Reconciliation report) | `/c/:id/migration` | Web, Desktop | Import: `OWN`, `ADM`, `ACC`; View: `AUD` |
| Document templates (Logo, fields, terms, PDF preview) | `/c/:id/document-templates` | Web, Desktop | `OWN`, `ADM`, `ACC` |

---

## 11. Windows Desktop Offline Sync, Search, Notifications, Help & Admin

| Feature | Route | Platform | Roles |
| :--- | :--- | :--- | :--- |
| Server connection setup (LAN & Tailscale auto-detection + Work offline) | `/server` | Desktop only | All Desktop users |
| Device registration & per-device voucher number prefix | `/register-device`, `/home` | Desktop only | All Desktop users |
| Local encrypted SQLite database, offline login, offline posting & attachments | Desktop App | Desktop only | All Desktop users (per role limits) |
| Offline time limits (Day 3 banner, Day 7 posting block, Day 14 read-only) | Desktop App | Desktop only | All Desktop users |
| Unsynced data banner on reports | Reports & Dashboard | Desktop only | All Desktop users |
| Sync issues inbox (Re-date, Keep offline changes, Discard) | `/sync-issues` | Desktop only | All Desktop users |
| Desktop About & on-premise auto-updates | `/about` | Web (info), Desktop (updates) | All users |
| Global search (`Ctrl+K` dialog & full search page) | `/search` | Web, Desktop | All users (filtered by permission) |
| Notification Bell, Notification Centre & Email Digest | `/notifications` | Web, Desktop | All users |
| Role-based Help Centre & contextual help links | `/help` | Web, Desktop | All users |
| Companies CRUD | `/companies` | Web, Desktop | `OWN` |
| User invitations, role/approval limit assignment & deactivation | `/users`, `/users/:id` | Web, Desktop | `OWN`, `ADM` |
| Device approvals, revocation, remote wipe & offline limit settings | `/devices` | Web, Desktop | `OWN`, `ADM` |
| Backups & recovery status & storage verification | `/backups` | Web, Desktop | `OWN` |
