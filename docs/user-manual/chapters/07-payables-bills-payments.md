# Chapter 7: Supplier Bills, Payables, Retention & Payments

This chapter explains how to record and post supplier and subcontractor bills (including GST, TDS withholding, and retention), issue **Debit notes**, automate **Recurring bills**, monitor **Payables**, record **Supplier payments**, and release **Retention payable**.

---

## 7.1 Supplier & Subcontractor Bills

### Feature Name
Supplier Bills (`/c/:id/bills`, `/c/:id/bills/new`, `/c/:id/bills/:billId`)

### Purpose and Benefits
Captures vendor invoices and subcontractor running-account bills in a structured workflow (`Draft` → `Submitted` → `Approved` → `Posted`) with automated **GST** split, **TDS** withholding (`194C`, `194J`, etc.), **Retention holdback**, **Project/Site tagging**, attachments, and duplicate bill-number checks.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Supplier bills** *(Create/Edit/Post: Owner, Company Administrator, Accountant; View: all accounting users).*

### Prerequisites
- The supplier or subcontractor exists in **Parties** ([Chapter 6](06-parties-netting.md)).
- Relevant **Tax codes** (GST) and **TDS sections** are configured ([Chapter 12](12-tax-gst-tds.md)).

### Step-by-Step Instructions
1. Click **Supplier bills** in the left navigation drawer to open the register and see each bill's status (`Draft`, `Submitted`, `Approved`, `Posted`) and balance due.

![Screenshot 41: Supplier bills register showing Draft, Submitted, and Posted status chips](../screenshots/041-bills-list.png)
*Screenshot 41: Supplier bills register showing Draft, Submitted, and Posted status chips.*

2. Click **New bill**.
3. Select the **Party** (Supplier or Subcontractor), enter the vendor's **Bill number**, **Bill date**, **Due date**, and optional **Project / Site**.
4. Add line items: select the **Expense/Asset ledger**, enter **Description**, **Amount**, **GST tax code**, **TDS section** (if applicable), and any **Subcontractor deductions / Retention %**.
5. Click **Save bill** to store the draft, then attach any scanned vendor invoice PDF/image if needed, and click **Submit for approval** (or **Post** if below approval limits).

![Screenshot 42: New supplier bill form with line items, GST, TDS withholding, and project tagging](../screenshots/042-bill-form.png)
*Screenshot 42: New supplier bill form with line items, GST, TDS withholding, and project tagging.*

### Expected Outcome
Once approved and posted, LedgerWorks generates the double-entry journal automatically—booking the expense/asset, Input GST, TDS payable, retention holdback, and net payable to the vendor.

### Possible Errors and Solutions
- **Duplicate Vendor Bill Number Warning:** LedgerWorks alerts you if the same vendor + bill number already exists in the company; verify you are not double-booking the same bill.
- **"Cannot post directly — approval required":** Click **Submit for approval** so an Approver can approve it in the Approval Inbox ([Chapter 13](13-approvals-workflows.md)).

### Important Notes for Customers
- Always select the **Project** and **Cost dimension** on site supply and subcontractor bills so project profitability and Budget vs. Actual reports update accurately.

---

## 7.2 Posted Bill Details, TDS Deductions & Debit Notes

### Feature Name
Bill Detail & Debit Notes (`/c/:id/bills/:billId`)

### Purpose and Benefits
Lets you inspect exact GST, TDS (for example, `194C`), retention deductions, and payment history on any posted bill, and create a linked **Debit note** whenever damaged goods are returned or an overcharge is credited back by the supplier.

### Where to Find It
Open **Supplier bills** and click any posted bill row.

### Prerequisites
- The supplier bill has status `Posted`.

### Step-by-Step Instructions
1. Click a posted bill from **Supplier bills** to view its GST, TDS deduction, retention holdback, and remaining open payable balance.
2. To record a purchase return or vendor credit reduction, scroll to the **Debit notes** section and click **New debit note** (or **Create debit note**).
3. Enter the **Note date**, **Reason**, **Return ledger**, **Amount**, and applicable **Tax rate/ledger**, then save and post the debit note.

![Screenshot 43: Posted supplier bill showing GST, TDS 194C deduction, retention, and debit notes](../screenshots/043-bill-detail-tds-debitnote.png)
*Screenshot 43: Posted supplier bill showing GST, TDS 194C deduction, retention, and debit notes.*

### Expected Outcome
The Debit Note posts a reduction to your expense/purchase ledger and GST input, and lowers the open payable balance on that supplier bill.

### Possible Errors and Solutions
- **Debit note exceeds remaining open balance:** Check if part of the bill has already been paid; a debit note cannot exceed the unpaid bill balance unless adjusted separately.

### Important Notes for Customers
- Attached PDF bills and approval comments remain permanently visible on the bill detail page.

---

## 7.3 Recurring Bills & Due Reminders

### Feature Name
Recurring Bills (`/c/:id/recurring-bills`)

### Purpose and Benefits
Saves templates for predictable monthly/quarterly expenses (such as site office rent, security services, or internet bills) and shows **Due reminders** so recurring bills are generated consistently in one click without re-typing every month.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Recurring bills** *(Create/Generate: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- Vendor party and expense ledger already exist.

### Step-by-Step Instructions
1. Click **Recurring bills** in the left navigation drawer.
2. Check the **Due reminders** panel at the top for templates ready to generate for the current cycle.
3. To add a new recurring template, click **New recurring bill**, choose the **Party**, **Frequency** (`Monthly`, `Quarterly`, etc.), **Next due date**, and line amounts, then save.
4. When a template comes due, click **Generate bill** to create a pre-filled draft Supplier Bill ready for quick review and posting.

![Screenshot 44: Recurring expense bills templates and due reminders panel](../screenshots/044-recurring-bills.png)
*Screenshot 44: Recurring expense bills templates and due reminders panel.*

### Expected Outcome
LedgerWorks generates a regular draft Supplier Bill with all ledger, GST, and cost tags pre-populated and advances the template's next due date.

### Possible Errors and Solutions
- **Template did not advance date:** Only generating a bill via **Generate bill** (or updating the schedule) moves `Next due date` forward.

### Important Notes for Customers
- You can pause or deactivate a recurring template any time when a rental or site contract ends.

---

## 7.4 Tracking Open & Overdue Payables

### Feature Name
Payables Tracker (`/c/:id/payables`)

### Purpose and Benefits
Provides an instant single-screen view of all unpaid supplier and subcontractor bills, highlighting **Overdue** bills so finance teams can prioritize vendor payments and avoid interest or supply delays.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Payables** *(View: all accounting users).*

### Prerequisites
- At least one posted supplier bill exists.

### Step-by-Step Instructions
1. Click **Payables** in the left navigation drawer.
2. Use the filters (such as **Status: Overdue**, **Due soon**, or **Party**) to isolate bills needing immediate settlement.
3. Review the **Bill total**, **Paid**, **Credit/Netting applied**, and **Balance due** columns.
4. Click a bill to inspect details or proceed to **Supplier payments** to pay it.

![Screenshot 45: Payables tracker highlighting overdue supplier bills and open balances](../screenshots/045-payables-tracking.png)
*Screenshot 45: Payables tracker highlighting overdue supplier bills and open balances.*

### Expected Outcome
You get an accurate, real-time payable schedule across all suppliers and subcontractors.

### Possible Errors and Solutions
- **Paid bill still appears open:** Check whether the Supplier Payment was saved as a Draft instead of being allocated and posted.

### Important Notes for Customers
- Overdue payables also generate automatic alerts in your **Notifications & alerts** centre ([Chapter 17](17-search-notifications-help.md)).

---

## 7.5 Recording Supplier Payments

### Feature Name
Supplier Payments (`/c/:id/payments`, `/c/:id/payments/new`)

### Purpose and Benefits
Records **full**, **partial**, or **multi-bill** vendor payments across payment modes (`Bank transfer / NEFT / RTGS`, `Cheque`, `UPI`, `Cash`), automatically checks for **duplicate cheque numbers**, and reduces open bill balances.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Supplier payments** → **New payment** *(Create: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- The supplier has at least one posted bill with an open balance (or you are recording an on-account advance).
- A Bank or Cash account exists in **Cash & bank** ([Chapter 11](11-cash-banking-reconciliation.md)).

### Step-by-Step Instructions
1. Click **Supplier payments** in the left navigation drawer, then click **New payment**.
2. Select the **Party** (Supplier or Subcontractor). LedgerWorks loads their open posted bills automatically.
3. Choose the **Payment date**, **Cash / Bank account**, **Payment mode** (`NEFT`, `Cheque`, `UPI`, `Cash`), and enter the **Reference / Cheque number**.
4. Enter the **Amount to allocate** beside one or more open bills (partial payments are fully supported).
5. Click **Record payment** (or **Save**).

![Screenshot 46: New supplier payment screen for allocating partial or full payments across bills](../screenshots/046-supplier-payment-form.png)
*Screenshot 46: New supplier payment screen for allocating partial or full payments across bills.*

### Expected Outcome
The accounting voucher is posted, the selected Bank/Cash account balance decreases, any cheque entry appears automatically in the **Cheque register**, and the allocated bill's open balance updates immediately.

### Possible Errors and Solutions
- **"Duplicate cheque number" warning:** Verify you are not reusing a cheque leaf number already issued from that bank account.
- **Total allocated exceeds payment amount:** Adjust either the total payment amount or individual bill allocations so they balance.

### Important Notes for Customers
- Cashiers can record supplier payments efficiently without needing full chart-of-accounts modification rights.

---

## 7.6 Subcontractor Retention Payable & Release

### Feature Name
Retention Payable (`/c/:id/retention-payable`)

### Purpose and Benefits
Tracks money withheld as security/defect-liability retention from subcontractor bills separately from current payables, and lets accountants schedule and release retention once defect-liability periods finish.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Retention payable** *(Release: Owner, Company Administrator, Accountant; View: all accounting users).*

### Prerequisites
- At least one posted subcontractor bill with retention withheld.

### Step-by-Step Instructions
1. Click **Retention payable** in the left navigation drawer.
2. Filter by **Subcontractor** or **Project** to review held vs. released retention amounts and release due dates.
3. When work passes inspection and retention is due for payout, click **Release retention**, enter the release amount and date, and post the release so it becomes payable for payout.

![Screenshot 47: Subcontractor retention payable register tracking holdbacks and releases](../screenshots/047-retention-payable.png)
*Screenshot 47: Subcontractor retention payable register tracking holdbacks and releases.*

### Expected Outcome
The retention payable liability transfers cleanly to settled subcontractor payable for bank/cheque payment, with full historical retention tracking.

### Possible Errors and Solutions
- **Release exceeds available retained amount:** Check previous partial releases for that subcontractor/bill before entering the release amount.

### Important Notes for Customers
- Retention payable is tracked on the supplier side, while client-side retention holdbacks are tracked separately under **Client invoices** ([Chapter 8](08-receivables-invoices-receipts.md)).
