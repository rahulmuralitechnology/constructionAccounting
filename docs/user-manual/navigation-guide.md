# Customer Application Navigation Guide

This guide helps you find your way around **LedgerWorks** on both the **Web Application** and the **Windows Desktop Application**. Navigation menus adapt automatically to your assigned role and active company.

---

## 1. The Top Toolbar (Always Visible Once Signed In)

At the top of every screen inside LedgerWorks, the **App Bar** gives you instant access to essential tools and live status indicators:

| Toolbar Control | Location | What It Does |
| :--- | :--- | :--- |
| **Menu Toggle (`☰`)** | Far left *(on mobile/tablet screens)* | Opens or closes the left navigation drawer on smaller viewports (`< 900px`). |
| **LedgerWorks Title** | Left | Displays the application name. |
| **Status Badges** | Centre-right *(when applicable)* | Shows live connection and sync state:<br>• `Office LAN` / `Tailscale` *(Desktop)* — Click to open **Server connection** (`/server`).<br>• `Working offline` *(Desktop)* — Indicates you are working from your local encrypted database.<br>• `N sync issue(s)` — Click to open **Sync issues** (`/sync-issues`).<br>• `N pending change(s)` / `N pending attachment(s)` *(Desktop)* — Shows items queued for upload.<br>• `Read-only tunnel` — Shown when an external auditor connects via the read-only tunnel. |
| **Search (`Ctrl+K`)** | Right | Opens the **Global search** popup dialog from anywhere in the app. You can also press `Ctrl+K` (Windows) or `Cmd+K` (Mac). |
| **Notification Bell** | Right | Shows your active alert count badge and opens a preview of overdue bills/invoices, pending approvals, low petty cash, and budget overruns. Click **Open notification centre** for the full page. |
| **Company Switcher** | Far right *(when you belong to 2+ companies)* | Dropdown showing your currently selected company (`CODE · Legal Name`). Click to switch instantly to another company without returning to Home. |

---

## 2. The Left Navigation Drawer

On desktop screens (`≥ 900px`), the left navigation drawer stays open permanently. On mobile and tablet screens, tap the **`☰` Open navigation** icon in the top-left corner to open it.

The drawer is divided into **two sections**:

### Section A: Active Company Menu *(Shown when a company is selected)*

| Menu Item | Route | Visible To | Purpose |
| :--- | :--- | :--- | :--- |
| **Chart of accounts** | `/c/:id/chart` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | View and manage ledger groups and sub-groups. |
| **Ledgers** | `/c/:id/ledgers` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Browse ledgers, view balances, and inspect ledger statements. |
| **Cash & bank** | `/c/:id/banking` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Manage cash/bank accounts, record transfers, and reconcile statements. |
| **Cash position** | `/c/:id/cash-position` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Live cash, petty cash, and bank liquidity snapshot for the company. |
| **Cheque register** | `/c/:id/banking/cheques` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Track issued and received cheques by status. |
| **Vouchers** | `/c/:id/vouchers` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Record, post, print, and reverse double-entry vouchers. |
| **Parties** | `/c/:id/parties` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Manage customers, suppliers, subcontractors, labour contractors, employees, documents, and party ledgers. |
| **Supplier bills** | `/c/:id/bills` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Enter, approve, post, and track supplier & subcontractor bills and debit notes. |
| **Recurring bills** | `/c/:id/recurring-bills` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Set up recurring expense bill templates and reminders. |
| **Supplier payments** | `/c/:id/payments` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Pay one or more posted supplier bills and record payment references. |
| **Payables** | `/c/:id/payables` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Monitor outstanding, due, and overdue supplier bills. |
| **Retention payable** | `/c/:id/retention-payable` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Track and release subcontractor retention holdbacks. |
| **Client invoices** | `/c/:id/invoices` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Create, approve, post, and print client invoices, credit notes, and retention releases. |
| **Customer receipts** | `/c/:id/receipts` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Record customer payments and allocate them to open invoices. |
| **Party netting** | `/c/:id/netting` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Explicitly offset a party's payable against a receivable with approval. |
| **Office expenses** | `/c/:id/expenses` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Record, approve, and post office utility, rent, and overhead expenses. |
| **Expense categories** | `/c/:id/expense-categories` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Map office expense categories to default ledgers and dimensions. |
| **TA/DA claims** | `/c/:id/claims` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Submit and track employee travel claims (actual bills or fixed daily/km rates). |
| **TA/DA grades** | `/c/:id/tada-grades` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure employee travel grades and permitted claim methods. |
| **Expense policies** | `/c/:id/expense-policies` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure spending caps and mandatory receipt rules. |
| **Employee advances** | `/c/:id/employee-advances` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Issue travel advances to employees and track settlements/returns. |
| **Employee reimbursements** | `/c/:id/reimbursements` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Pay approved out-of-pocket employee TA/DA claims. |
| **Petty cash** | `/c/:id/petty-cash` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Manage site/office petty cash floats, vouchers, replenishments, and cash counts. |
| **Billable costs** | `/c/:id/billable-costs` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Classify project costs as billable/non-billable and generate client invoices. |
| **Approvals** | `/c/:id/approvals` | Owner, Admin, Approver | Review and decide pending bills, invoices, expenses, claims, and netting items. |
| **Opening balances** | `/c/:id/opening-balances` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Enter or inspect opening debit/credit balances for the opening year. |
| **Trial balance** | `/c/:id/trial-balance` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Debit/credit balances with opening, movement, and closing columns. |
| **General ledger** | `/c/:id/general-ledger` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Detailed ledger transactions with running balance and voucher drill-down. |
| **Profit and loss** | `/c/:id/profit-and-loss` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Income and expense statement with period comparison. |
| **Balance sheet** | `/c/:id/balance-sheet` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Assets, liabilities, and equity as at a chosen date. |
| **Cash flow** | `/c/:id/cash-flow` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Indirect-method cash flow statement (Operating, Investing, Financing). |
| **Ageing reports** | `/c/:id/ageing` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | AP and AR ageing buckets (`Current`, `1–30`, `31–60`, `61–90`, `90+` days). |
| **Expense reports** | `/c/:id/expense-reports` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Filtered reports across office expenses, TA/DA, advances, reimbursements, and petty cash. |
| **Project reports** | `/c/:id/project-reports` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | 5-tab report pack: Costs, Budget Variance, Billing, Contractors, Profitability. |
| **Cost dimensions** | `/c/:id/dimensions` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Manage Sites, Departments, Cost Codes, and Cost Centres. |
| **Tax codes** | `/c/:id/tax-codes` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure GST tax codes, effective dates, and CA tax sign-off. |
| **TDS & summaries** | `/c/:id/tds` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure TDS sections/thresholds and review party-wise TDS summaries. |
| **Tax reports** | `/c/:id/tax-reports` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | GST output/input summaries and TDS deduction reports. |
| **Period close** | `/c/:id/period-close` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Monthly close checklist, soft close, and admin reopen. |
| **Financial years** | `/c/:id/financial-years` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Financial year setup, monthly periods, and Owner year-end hard close. |
| **Voucher numbering** | `/c/:id/voucher-numbering` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure prefixes and padding per voucher type and financial year. |
| **Approval workflows** | `/c/:id/approval-workflows` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Configure multi-step approval routing rules per document type. |
| **Document templates** | `/c/:id/document-templates` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Customize logo, terms, headers, and fields for printed PDFs. |
| **Projects** | `/c/:id/projects` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Manage construction projects, sites, budgets, labour, materials, equipment, and billing. |
| **Bulk import** | `/c/:id/import` | Owner, Admin, Accountant, PM | Download templates and import Parties, Ledgers, Opening Balances, or Projects. |
| **Data migration** | `/c/:id/migration` | Owner, Admin, Accountant, PM, Approver, Cashier, Auditor | Import legacy Tally XML or Excel workbooks and reconcile Trial Balance. |

*(Note: While menu links appear for viewing based on area permissions, **Create**, **Edit**, **Approve**, **Post**, **Void**, and **Export** buttons inside each screen appear only if your role holds that permission.)*

### Section B: Group Menu *(Always Visible)*

| Menu Item | Route | Visible To | Purpose |
| :--- | :--- | :--- | :--- |
| **Home** | `/home` | All signed-in users | Return to your landing screen, company list, sign-out controls, and desktop device card. |
| **Search** | `/search` | All signed-in users | Open the full-page Global Search screen. |
| **Notifications** | `/notifications` or `/c/:id/notifications` | All signed-in users | View active alerts, filter by company/type, send email digests, and configure alert settings. |
| **Sync issues** | `/sync-issues` | Desktop users *(or when sync issues exist)* | Resolve offline entries rejected during sync (Re-date, Overwrite, or Discard). |
| **Owner dashboard** | `/owner-dashboard` | Owner | Multi-company executive KPIs, company drill-downs, pending actions, and project summary. |
| **Companies** | `/companies` | Owner | Create, edit, and deactivate legal entities. |
| **Group cash position** | `/cash-position` | Owner | Consolidated cash and bank balances across all companies. |
| **Group account mapping** | `/group/account-mapping` | Owner | Map company ledgers to consolidated group report lines. |
| **Consolidated reports** | `/group/consolidation` | Owner | Consolidated P&L and Balance Sheet with inter-company eliminations. |
| **Consolidated cash flow** | `/group/cash-flow` | Owner | Consolidated indirect cash flow statement across companies. |
| **Backups & recovery** | `/backups` | Owner | View backup health, PITR recovery window, and run storage verification. |
| **Inter-company** | `/inter-company` | Owner, or users with accounting access in 2+ companies | Record, approve, and post cross-company shared expenses, loans, transfers, and charges. |
| **Users** | `/users` | Owner, Company Administrator | Invite colleagues, assign company roles and approval limits, and deactivate/reactivate users. |
| **Devices** | `/devices` | Owner, Company Administrator | Approve, revoke, or de-register Windows desktop devices and configure offline limits. |
| **Help centre** | `/help` | All signed-in users | Browse role-based operational guides and search help topics. |
| **About** | `/about` | All signed-in users | Check installed version and (on Desktop) check, download, and install signed updates. |
| **Security settings** | `/security` | All signed-in users | Turn Two-Step Verification (TOTP MFA) on or off and view recovery codes. |

---

## 3. Keyboard Shortcuts & Quick Tips

- **`Ctrl+K` (Windows) / `Cmd+K` (Mac):** Open or close **Global search** from any page.
- **Clicking a Table Row:** In LedgerWorks registers (Bills, Invoices, Vouchers, Ledgers, Parties, Projects, Approvals, Users), clicking any row opens its full detail view.
- **Contextual Help Links:** Key screens include a **Help** link (`?`) that opens the exact matching guide in the Help Centre.
- **Switching Companies Safely:** Use the **Company Switcher** in the top-right corner at any time; the page reloads cleanly in the newly selected company's context, keeping company data strictly isolated.
