# Chapter 5: Core Accounting & Period Controls

This chapter covers every foundational accounting module in LedgerWorks: **Chart of accounts**, **Ledgers**, **Cost dimensions**, **Opening balances**, **Voucher numbering**, **Double-entry vouchers & reversals**, **Monthly period close**, and **Financial years**.

---

## 5.1 Chart of Accounts

### Feature Name
Chart of Accounts (`/c/:id/chart`)

### Purpose and Benefits
Organizes all accounts of a company into standard accounting groups (**Assets**, **Liabilities**, **Equity**, **Income**, **Expenses**) and nested sub-groups so every transaction rolls up cleanly into your Trial Balance, Profit & Loss, and Balance Sheet.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Chart of accounts** *(View: all company users; Create/Edit groups & ledgers: Owner, Company Administrator, Accountant).*

### Prerequisites
- You have opened the target company from **Home** or the **Company Switcher**.

### Step-by-Step Instructions
1. Click **Chart of accounts** in the left navigation drawer.
2. Expand or browse the tree of parent groups (`Assets`, `Liabilities`, `Equity`, `Income`, `Expenses`) and nested sub-groups (`Current Assets`, `Trade Payables`, `Direct Construction Costs`, etc.).
3. Click **New ledger** (or **New group**) to add an account under the selected group.
4. Enter the ledger name, select its parent group, configure any bank/tax behavior if applicable, and save.

![Screenshot 26: Chart of accounts showing hierarchical ledger groups and actions](../screenshots/026-chart-of-accounts.png)
*Screenshot 26: Chart of accounts showing hierarchical ledger groups and actions.*

### Expected Outcome
The new group or ledger appears immediately in your Chart of Accounts and becomes available in voucher, bill, invoice, and report drop-downs.

### Possible Errors and Solutions
- **"Ledger cannot be deleted because transactions exist":** Ledgers with posted entries cannot be deleted; mark the ledger inactive instead or transfer balances via a Journal voucher.

### Important Notes for Customers
- You can import dozens of ledgers at once using **Bulk import** (see [Chapter 15](15-import-migration-templates.md)).

---

## 5.2 Ledgers & Ledger Statements

### Feature Name
Ledgers List & Ledger Detail (`/c/:id/ledgers`, `/c/:id/ledgers/:ledgerId`)

### Purpose and Benefits
Shows every ledger's live debit or credit balance in one searchable table and lets you drill down into every posted voucher line with a running balance.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Ledgers** *(View: all company users; Create/Edit/Delete: Owner, Company Administrator, Accountant).*

### Prerequisites
- At least one ledger exists in your company.

### Step-by-Step Instructions
1. Open **Ledgers** from the left navigation drawer.
2. Use the search box or filter controls to locate a ledger (for example, `HDFC Bank — Main Current`).

![Screenshot 27: Company ledgers list with live debit/credit balances](../screenshots/027-ledgers-list.png)
*Screenshot 27: Company ledgers list with live debit/credit balances.*

3. Click any row in the **Ledgers** grid to open that ledger's detailed statement.
4. Review the date range, opening balance, voucher numbers, narrations, Debit (`Dr`), Credit (`Cr`), and running balance.

![Screenshot 28: Individual ledger view showing transaction entries and running balance](../screenshots/028-ledger-detail.png)
*Screenshot 28: Individual ledger view showing transaction entries and running balance.*

### Expected Outcome
You see the exact audit-ready movement and running balance of any account, with direct links back to source vouchers.

### Possible Errors and Solutions
- **Ledger shows zero balance unexpectedly:** Check the active **Financial year** or date filter at the top of the ledger detail view.

### Important Notes for Customers
- Amounts in tables are formatted in Indian Rupees (`₹`) and right-aligned for easy visual checking.

---

## 5.3 Cost Allocation Dimensions

### Feature Name
Cost Dimensions (`/c/:id/dimensions`)

### Purpose and Benefits
Lets you tag transactions with **Sites**, **Departments**, **Cost codes**, and **Cost centres** so management can slice expenses and project costs beyond standard Chart of Accounts ledgers.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Cost dimensions** *(Manage: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- An open company workspace.

### Step-by-Step Instructions
1. Click **Cost dimensions** in the left navigation drawer.
2. Select the dimension tab or category you want to maintain (**Site**, **Department**, **Cost code**, or **Cost centre**).
3. Click **New** (for example, **New cost centre**), enter the code and name, and save.

![Screenshot 29: Cost allocation dimensions (Sites, Departments, Cost codes, Cost centres)](../screenshots/029-cost-dimensions.png)
*Screenshot 29: Cost allocation dimensions (Sites, Departments, Cost codes, Cost centres).*

### Expected Outcome
Dimension tags appear as selectable fields on voucher lines, supplier bills, office expenses, and project entries.

### Possible Errors and Solutions
- **Duplicate dimension code error:** Each code must be unique within its dimension type; pick a distinct code such as `CC-HO` or `DEPT-PROC`.

### Important Notes for Customers
- Deactivating an unused dimension hides it from new entries without altering historical reports.

---

## 5.4 Opening Balances

### Feature Name
Opening Balances (`/c/:id/opening-balances`)

### Purpose and Benefits
Captures starting debit and credit balances for each ledger when setting up a company or migrating from an earlier accounting system.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Opening balances** *(Save: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- Your company's opening **Financial year** exists and is open.
- Your Chart of Accounts ledgers have been created.

### Step-by-Step Instructions
1. Click **Opening balances** in the left navigation drawer.
2. Enter the opening **Debit (`Dr`)** or **Credit (`Cr`)** amount for each applicable ledger (Assets/Expenses normally Debit; Liabilities/Equity/Income normally Credit).
3. Watch the live totals at the bottom: **Total Debit must equal Total Credit** (`Difference = ₹0.00`).
4. Click **Save** once the difference is zero.

![Screenshot 30: Opening balances screen showing balanced debit and credit totals](../screenshots/030-opening-balances.png)
*Screenshot 30: Opening balances screen showing balanced debit and credit totals.*

### Expected Outcome
LedgerWorks records the opening balances and immediately reflects them in your **Trial balance**, **Balance sheet**, and **Ledger detail** screens.

### Possible Errors and Solutions
- **"Opening balances do not balance":** Review any non-zero difference at the bottom and adjust the missing ledger entry (or check if an Equity / Retained Earnings balance was omitted).

### Important Notes for Customers
- You can also upload large opening balance sheets using **Bulk import** or **Data migration** ([Chapter 15](15-import-migration-templates.md)).

---

## 5.5 Voucher Numbering Rules

### Feature Name
Voucher Numbering (`/c/:id/voucher-numbering`)

### Purpose and Benefits
Controls automatic sequential voucher prefixes and zero-padding per voucher type (`Journal`, `Payment`, `Receipt`, `Contra`/`Transfer`, etc.) and financial year so your voucher numbers follow your CA's preferred series.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Voucher numbering** *(Edit: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- At least one Financial Year exists.

### Step-by-Step Instructions
1. Click **Voucher numbering** in the left navigation drawer.
2. Select the **Financial year** you want to configure.
3. For each voucher type, set the **Prefix** (for example, `JV/26-27/`), **Padding width**, and starting number, then save.

![Screenshot 31: Voucher numbering rules per voucher type and financial year](../screenshots/031-voucher-numbering.png)
*Screenshot 31: Voucher numbering rules per voucher type and financial year.*

### Expected Outcome
Every newly posted voucher receives the next sequential number in that series automatically (on the Windows Desktop offline app, your approved device prefix is included so offline vouchers never collide).

### Possible Errors and Solutions
- **Prefix change rejected after posting:** Numbering format changes are restricted once vouchers have already been posted in that year to prevent numbering gaps.

### Important Notes for Customers
- Sequential automatic numbering simplifies statutory audit checks and avoids duplicate voucher references.

---

## 5.6 Double-Entry Vouchers, Reversals & Audit History

### Feature Name
Vouchers (`/c/:id/vouchers`, `/c/:id/vouchers/new`, `/c/:id/vouchers/:voucherId`)

### Purpose and Benefits
Lets accountants record manual **Journal**, **Payment**, **Receipt**, and **Adjustment** double-entry vouchers with cost dimensions and attachments, safely reverse mistakes without silent edits, and inspect the permanent **Record history**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Vouchers** *(Create/Post/Reverse: Owner, Company Administrator, Accountant; View/History: all).*

### Prerequisites
- The transaction date falls inside an **open** monthly accounting period.

### Step-by-Step Instructions

#### Creating and Posting a Voucher
1. Click **Vouchers** in the left navigation drawer, then click **New voucher** (or go to `/c/:id/vouchers/new`).
2. Select the **Voucher type** (`Journal`, `Receipt`, `Payment`, or `Adjustment`), enter the **Date**, **Reference**, and **Narration**.
3. Add two or more line items: choose the **Ledger**, optional **Party** or **Project / Cost dimensions**, and enter **Debit** or **Credit** amounts.
4. Verify that **Total Debit equals Total Credit** in the live balance summary, then click **Post voucher** (or save as Draft first).

![Screenshot 32: New double-entry voucher form with line items, dimensions, and live balance check](../screenshots/032-voucher-new.png)
*Screenshot 32: New double-entry voucher form with line items, dimensions, and live balance check.*

#### Inspecting, Reversing, Printing & Viewing Record History
5. From the **Vouchers** list, click any posted voucher row to open its detail view.
6. Review the debit/credit lines and scroll to **Record history** to see who created and posted the entry and when.
7. If an error was discovered after posting, click **Reverse** (never silently delete a posted voucher) to post an equal-and-opposite reversal entry, or click **Print** for a formatted voucher PDF.

![Screenshot 33: Posted voucher detail with Reverse / Print actions and Record history](../screenshots/033-voucher-detail-history.png)
*Screenshot 33: Posted voucher detail with Reverse / Print actions and Record history.*

### Expected Outcome
The posted voucher updates all affected ledgers, financial reports, and party/project balances immediately, with an immutable audit trail.

### Possible Errors and Solutions
- **"Vouchers must be balanced before posting":** Total Debits and Total Credits do not match. Check the difference indicator at the bottom of the line-items table.
- **"Selected date is in a closed period":** Pick a date in an open month or ask your Owner/Company Administrator to reopen the period briefly.

### Important Notes for Customers
- Posted vouchers cannot be edited in place; always use **Reverse** and optionally create a corrected copy so auditors can trace every correction.

---

## 5.7 Monthly Period Close

### Feature Name
Monthly Period Close (`/c/:id/period-close`)

### Purpose and Benefits
Provides a guided **5-point readiness checklist** before locking a month (`Soft close`), protecting finalized monthly numbers from accidental backdated edits while allowing controlled admin reopen if required.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Period close** *(Close/Reopen month: Owner, Company Administrator; View checklist: Accountant, Auditor, etc.).*

### Prerequisites
- Monthly bookkeeping for that period is complete.

### Step-by-Step Instructions
1. Click **Period close** in the left navigation drawer.
2. Select the **Month** you want to review.
3. Check the 5 readiness items displayed on screen (for example: draft vouchers, pending approvals, unposted bills, unreconciled bank lines, unallocated items). Resolve any flagged items first.
4. Click **Close month** to lock the period. *(If you later need to post an adjustment, a Company Administrator or Owner can click **Reopen month** and provide a mandatory audit reason.)*

![Screenshot 34: Monthly period close screen with 5-point readiness checklist](../screenshots/034-period-close.png)
*Screenshot 34: Monthly period close screen with 5-point readiness checklist.*

### Expected Outcome
Once a month is closed, no user can backdate or post new entries into that month unless it is formally reopened with an audited reason.

### Possible Errors and Solutions
- **Checklist warning prevents hasty closing:** Open the listed pending items via the direct links shown in the checklist, clear or defer them, and re-run **Close month**.

### Important Notes for Customers
- Always verify bank reconciliations and approvals before soft-closing a month.

---

## 5.8 Financial Years & Year-End Hard Close

### Feature Name
Financial Years (`/c/:id/financial-years`)

### Purpose and Benefits
Manages Indian April–March (or custom) financial years, displays all 12 monthly period statuses at a glance, and lets the **Owner** perform a permanent **year-end hard close** once statutory audits finish.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Financial years** *(Create FY: Owner, Company Administrator, Accountant; Year-end Hard Close: Owner only).*

### Prerequisites
- For year-end hard close, all 12 months in that financial year should be reconciled and approved by your Chartered Accountant.

### Step-by-Step Instructions
1. Click **Financial years** in the left navigation drawer.
2. Inspect the list of financial years and their 12 monthly status badges (`Open`, `Soft closed`, `Hard closed`).
3. To start a new accounting year, click **New financial year**, verify the start/end dates (for example, `01/04/2026` to `31/03/2027`), and save.
4. When annual accounts are finalized and audited, an **Owner** can click **Close year** to roll profit/loss balances into Retained Earnings and permanently lock that financial year.

![Screenshot 35: Financial years and 12 monthly periods with year-end hard close option](../screenshots/035-financial-years.png)
*Screenshot 35: Financial years and 12 monthly periods with year-end hard close option.*

### Expected Outcome
Opening balances roll cleanly into the next financial year and historical audited books remain permanently protected.

### Possible Errors and Solutions
- **Cannot close year while months remain open or pending:** Complete monthly closes for all 12 periods first.

### Important Notes for Customers
- A **Hard close** is final. Run and archive your annual Trial Balance, Profit & Loss, Balance Sheet, and Tax Reports before clicking **Close year**.
