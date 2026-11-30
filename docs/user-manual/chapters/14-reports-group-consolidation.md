# Chapter 14: Financial, Operational & Group Reports

This chapter explains how to run, filter, and export all **company financial statements**, **operational expense & project report packs**, **inter-company transactions**, and **owner-only consolidated group reports**.

---

## 14.1 Trial Balance & Export Options

### Feature Name
Trial Balance (`/c/:id/trial-balance`)

### Purpose and Benefits
Shows every ledger's **Opening balance**, **Period Debit & Credit movement**, and **Closing balance** so accountants and auditors can confirm Debits equal Credits and export clean schedules to **Excel**, **CSV**, or **PDF**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Trial balance** *(View: all accounting users; Export: roles with export permission).*

### Prerequisites
- An active company with at least one open or closed financial year.

### Step-by-Step Instructions
1. Click **Trial balance** in the left navigation drawer.
2. Select the **Financial year** or custom **From / To dates**, and optionally filter zero-balance ledgers.
3. Verify the **Total Opening**, **Movement**, and **Total Closing** rows balance to the rupee.
4. Click **Export Excel**, **Export CSV**, or **Export PDF** in the top toolbar of the report to download a formatted copy.

![Screenshot 83: Trial balance report with opening, movement, closing balances and Excel/CSV/PDF exports](../screenshots/083-trial-balance-export.png)
*Screenshot 83: Trial balance report with opening, movement, closing balances and Excel/CSV/PDF exports.*

### Expected Outcome
You get an audit-ready Trial Balance matching your posted books, downloadable in spreadsheet or printable PDF format.

### Possible Errors and Solutions
- **Missing export buttons:** Your role may have read-only viewing without export enabled, or confirm you selected a valid date range.

### Important Notes for Customers
- Clicking any ledger row inside the Trial Balance opens its underlying **General ledger** entries.

---

## 14.2 General Ledger Statement

### Feature Name
General Ledger (`/c/:id/general-ledger`)

### Purpose and Benefits
Displays chronological voucher-by-voucher transactions for any chosen ledger (or cost dimension filter) with **voucher links**, narrations, debit/credit amounts, and running balances.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **General ledger**.

### Prerequisites
- Posted entries in the chosen date range.

### Step-by-Step Instructions
1. Click **General ledger** in the left navigation drawer.
2. Select a **Ledger**, **Date range**, and optional **Site / Cost centre** filter.
3. Inspect each transaction line or click **Export** to save Excel/CSV/PDF statements.

![Screenshot 84: General ledger statement with voucher references and running balance](../screenshots/084-general-ledger.png)
*Screenshot 84: General ledger statement with voucher references and running balance.*

### Expected Outcome
A complete ledger statement showing opening balance, every posted debit/credit, and closing balance.

### Possible Errors and Solutions
- **No entries displayed:** Check the selected date filter and confirm you have chosen the target ledger.

### Important Notes for Customers
- Auditors frequently export General Ledger statements for cash, bank, GST, and TDS verification.

---

## 14.3 Profit and Loss, Balance Sheet & Cash Flow Statements

### Feature Name
Core Financial Statements (`/c/:id/profit-and-loss`, `/c/:id/balance-sheet`, `/c/:id/cash-flow`)

### Purpose and Benefits
Provides statutory-ready management financial statements:
- **Profit and loss:** Summarizes Income, Direct Construction Costs, Indirect Expenses, and Net Profit with optional prior-period comparison.
- **Balance sheet:** Presents Assets, Liabilities, and Equity as at a chosen date with live balance verification.
- **Cash flow:** Uses the indirect method to break down cash generated from **Operating**, **Investing**, and **Financing** activities.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Profit and loss**, **Balance sheet**, and **Cash flow**.

### Prerequisites
- Posted accounting activity in the company.

### Step-by-Step Instructions
1. Open **Profit and loss**, choose your **Date range** and optional **Comparison period**, then review net income vs. expenses or export to Excel/CSV/PDF.

![Screenshot 85: Profit and loss statement with period comparison](../screenshots/085-profit-loss.png)
*Screenshot 85: Profit and loss statement with period comparison.*

2. Open **Balance sheet**, pick the **As at date**, and verify Assets equal Liabilities + Equity.

![Screenshot 86: Balance sheet showing balanced Assets, Liabilities, and Equity](../screenshots/086-balance-sheet.png)
*Screenshot 86: Balance sheet showing balanced Assets, Liabilities, and Equity.*

3. Open **Cash flow**, choose the date range, and examine cash inflows and outflows across Operating, Investing, and Financing sections.

![Screenshot 87: Cash flow statement (Operating, Investing, and Financing activities)](../screenshots/087-cash-flow.png)
*Screenshot 87: Cash flow statement (Operating, Investing, and Financing activities).*

### Expected Outcome
Leadership and Chartered Accountants can monitor profitability, net worth, and liquidity at any point in the year.

### Possible Errors and Solutions
- **Working Offline badge visible on Desktop:** When running reports offline on Windows Desktop, review the **Unsynced data** banner to remember local offline entries have not yet reached the main office server.

### Important Notes for Customers
- All three statements support clean **Excel**, **CSV**, and **PDF** exports.

---

## 14.4 Accounts Receivable & Accounts Payable Ageing Reports

### Feature Name
Ageing Reports (`/c/:id/ageing`)

### Purpose and Benefits
Groups overdue customer receivables and unpaid supplier/subcontractor payables into standard ageing buckets (`Current`, `1–30 days`, `31–60 days`, `61–90 days`, `90+ days`) so collections and vendor follow-ups focus on the oldest dues first.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Ageing reports**.

### Prerequisites
- Open posted invoices or supplier bills.

### Step-by-Step Instructions
1. Click **Ageing reports** in the left navigation drawer.
2. Switch between **Receivables (AR)** and **Payables (AP)** views and choose the **As at date**.
3. Review party-wise bucket totals and click **Export** if needed.

![Screenshot 88: Accounts Receivable and Accounts Payable ageing buckets report](../screenshots/088-ageing-reports.png)
*Screenshot 88: Accounts Receivable and Accounts Payable ageing buckets report.*

### Expected Outcome
You identify slow-paying clients and long-overdue subcontractor invoices immediately.

### Possible Errors and Solutions
- **Unallocated receipt not netted against old invoice:** Open **Customer receipts** and allocate unallocated advances to specific invoices so ageing buckets shrink accurately.

### Important Notes for Customers
- Retention holdbacks with future release dates are tracked separately so operational AR/AP ageing stays realistic.

---

## 14.5 Expense Reports & Project Reports Pack

### Feature Name
Operational Report Packs (`/c/:id/expense-reports`, `/c/:id/project-reports`)

### Purpose and Benefits
Gives managers specialized multi-tab analytics without exporting raw tables into external spreadsheets:
- **Expense reports:** 5 dedicated tabs covering `Office expenses`, `TA/DA claims`, `Employee advances`, `Reimbursements`, and `Petty cash`.
- **Project reports:** 5 dedicated tabs covering `Costs`, `Budget variance`, `Billing`, `Contractors`, and `Profitability` across construction projects.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Expense reports** and **Project reports**.

### Prerequisites
- Posted expenses/claims or active projects (Project Managers see only their assigned projects).

### Step-by-Step Instructions
1. Click **Expense reports**, filter by date, employee, or category, and switch between the 5 expense tabs.

![Screenshot 89: Expense and advance reports across Office expenses, TA/DA, Advances, Reimbursements, and Petty cash](../screenshots/089-expense-reports.png)
*Screenshot 89: Expense and advance reports across Office expenses, TA/DA, Advances, Reimbursements, and Petty cash.*

2. Click **Project reports**, select the project(s) and date range, and switch across **Costs**, **Budget variance**, **Billing**, **Contractors**, and **Profitability** tabs.

![Screenshot 90: Project reports pack across Costs, Budget variance, Billing, Contractors, and Profitability](../screenshots/090-project-reports.png)
*Screenshot 90: Project reports pack across Costs, Budget variance, Billing, Contractors, and Profitability.*

### Expected Outcome
Both Finance and Project Leads get instant operational visibility and one-click spreadsheet exports.

### Possible Errors and Solutions
- **Project missing from Project reports dropdown:** Confirm your user is assigned to that project (if you hold the Project Manager role).

### Important Notes for Customers
- Use the **Contractors** tab in Project Reports to compare labour and subcontractor costs across active sites.

---

## 14.6 Inter-Company Transactions & Group Consolidation *(Multi-Company)*

### Feature Name
Inter-Company (`/inter-company`), Group Account Mapping (`/group/account-mapping`), Consolidated Reports (`/group/consolidation`), Consolidated Cash Flow (`/group/cash-flow`)

### Purpose and Benefits
For business groups running multiple legal entities (such as `Apex Builders Private Limited` and `Apex Infra Services Private Limited`):
- **Inter-company transactions:** Records cross-company **Shared expenses**, **Loans**, **Fund transfers**, and **Cross-charges**, creating mirror vouchers cleanly in both companies once approved and posted.
- **Group account mapping:** Maps each company's local ledgers to standardized group reporting lines.
- **Consolidated P&L, Balance Sheet & Cash Flow:** Combines selected group companies side by side, strips out inter-company eliminations automatically, and displays a clean **Group total**.

### Where to Find It
Left Navigation Drawer → **Group Menu**:
- **Inter-company** *(Owners and users with accounting access in 2+ companies)*
- **Group account mapping**, **Consolidated reports**, and **Consolidated cash flow** *(Owner only)*

### Prerequisites
- Two or more active companies under your organization.

### Step-by-Step Instructions
1. Open **Inter-company** in the Group Menu and click **New inter-company** to record a shared expense, loan, or transfer between Company A and Company B, then submit/approve/post it.

![Screenshot 91: Inter-company transactions register linking entries across group companies](../screenshots/091-inter-company.png)
*Screenshot 91: Inter-company transactions register linking entries across group companies.*

2. As an **Owner**, open **Group account mapping** to map each company's ledgers to unified group lines.

![Screenshot 92: Group account mapping linking company ledgers to consolidated report lines](../screenshots/092-group-account-mapping.png)
*Screenshot 92: Group account mapping linking company ledgers to consolidated report lines.*

3. Open **Consolidated reports** to inspect side-by-side company columns, automatic **Eliminations**, and **Group total** for both Profit & Loss and Balance Sheet.

![Screenshot 93: Consolidated P&L and Balance Sheet with company columns, eliminations, and group total](../screenshots/093-consolidated-reports.png)
*Screenshot 93: Consolidated P&L and Balance Sheet with company columns, eliminations, and group total.*

4. Open **Consolidated cash flow** to review group-wide cash movement across Operating, Investing, and Financing activities.

![Screenshot 94: Consolidated group cash flow report across selected companies](../screenshots/094-consolidated-cash-flow.png)
*Screenshot 94: Consolidated group cash flow report across selected companies.*

### Expected Outcome
Inter-company balances stay synchronized across both entities' books, and group consolidation eliminates internal transactions automatically without error-prone spreadsheets.

### Possible Errors and Solutions
- **Ledger shows under Unmapped in Consolidation:** Open **Group account mapping** and link any newly added company ledger to its matching group line.

### Important Notes for Customers
- Group Cash Position is also available directly from **Group Menu → Group cash position**.
