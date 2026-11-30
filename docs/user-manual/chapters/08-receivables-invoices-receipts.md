# Chapter 8: Client Invoicing, Billable Costs & Customer Receipts

This chapter covers billing your construction clients and customers through **Client invoices**, handling **Client retention**, issuing **Credit notes**, converting **Billable costs** (`Exact-Cost` and `Cost-Plus`), and recording **Customer receipts**.

---

## 8.1 Creating, Approving & Posting Client Invoices

### Feature Name
Client Invoices (`/c/:id/invoices`, `/c/:id/invoices/new`)

### Purpose and Benefits
Creates GST-compliant customer invoices (including project/site links and retention holdbacks), enforces optional approval before posting, and prints branded PDFs using your company's document template.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Client invoices** *(Create/Post: Owner, Company Administrator, Accountant; Approve: Owner, Company Administrator, Approver; View: all).*

### Prerequisites
- The customer exists in **Parties** ([Chapter 6](06-parties-netting.md)).
- Income ledgers and GST tax codes exist ([Chapter 5](05-core-accounting.md) & [Chapter 12](12-tax-gst-tds.md)).

### Step-by-Step Instructions
1. Click **Client invoices** in the left navigation drawer to view all Draft, Submitted, Approved, and Posted invoices along with open receivables.

![Screenshot 48: Client invoices register showing billed totals and open receivables](../screenshots/048-invoices-list.png)
*Screenshot 48: Client invoices register showing billed totals and open receivables.*

2. Click **New invoice**.
3. Select the **Customer**, optional **Project / Site**, **Invoice date**, **Due date**, and **Place of supply** (which determines CGST+SGST vs. IGST).
4. Add invoice lines: description, income ledger, quantity/amount, GST tax code, and optional **Client retention %** holdback.
5. Click **Save invoice**, then submit for approval or post once approved.

![Screenshot 49: New client invoice form with GST split and retention holdback fields](../screenshots/049-invoice-form.png)
*Screenshot 49: New client invoice form with GST split and retention holdback fields.*

### Expected Outcome
Posting a Client Invoice records Accounts Receivable, Output GST, Income, and any Client Retention Receivable automatically in your general ledger.

### Possible Errors and Solutions
- **Wrong GST type (CGST+SGST vs. IGST):** Check the customer's state code and the **Place of supply** selected on the invoice.

### Important Notes for Customers
- Customize your company logo, bank details, and invoice terms under **Document templates** ([Chapter 15](15-import-migration-templates.md)).

---

## 8.2 Posted Invoice Detail, Credit Notes, Retention Release & PDF Print

### Feature Name
Client Invoice Detail (`/c/:id/invoices/:invoiceId`)

### Purpose and Benefits
Lets you inspect a posted invoice's tax breakdown, open balance, receipt allocations, and contract terms; issue a linked **Credit note**; initiate **Client retention release**; or print/download a formatted PDF copy to email to your client.

### Where to Find It
Open **Client invoices** and click any posted invoice row.

### Prerequisites
- The invoice is in `Posted` status.

### Step-by-Step Instructions
1. Open the posted invoice from **Client invoices**.
2. Click **Print** (or **Download PDF**) to preview or save a customer-ready tax invoice PDF using your active Document Template.
3. If a billing correction or client rebate is needed, use the **Credit notes** section to record and post a linked Credit Note.
4. If the invoice includes **Client retention**, use the **Retention release** action when the client certifies completion of the defect-liability period.

![Screenshot 50: Posted client invoice detail with Credit notes, Retention release, and Print PDF](../screenshots/050-invoice-detail.png)
*Screenshot 50: Posted client invoice detail with Credit notes, Retention release, and Print PDF.*

### Expected Outcome
You get a clean client PDF, accurate net receivable balances after credit notes, and clear tracking of retention receivable until released and collected.

### Possible Errors and Solutions
- **Logo or bank details missing on PDF:** Configure them in **Document templates** ([Chapter 15](15-import-migration-templates.md)).

### Important Notes for Customers
- Credit notes reduce Output GST and open Accounts Receivable cleanly without altering the original posted invoice.

---

## 8.3 Billable Costs (Exact-Cost & Cost-Plus Billing)

### Feature Name
Billable Costs (`/c/:id/billable-costs`)

### Purpose and Benefits
Allows Project Managers and Accountants to review posted project supplier bills and expenses, classify them as **Billable**, **Non-billable**, or **Pending review**, and generate draft Client Invoices either at **Exact cost** or **Cost-plus markup %**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Billable costs** *(Classify: Owner, Admin, Accountant, Project Manager; Create invoices: Owner, Admin, Accountant).*

### Prerequisites
- Posted bills, expenses, or costs linked to a **Project**.

### Step-by-Step Instructions
1. Click **Billable costs** in the left navigation drawer.
2. Filter by **Project** or classification status (`Pending review`, `Billable`, `Non-billable`).
3. Mark eligible items as **Billable** (or exclude overhead items as **Non-billable**).
4. Select one or more unbilled **Billable** items and click **Bill exact cost** (or **Bill cost-plus** with your agreed markup percentage) to generate a Client Invoice automatically.

![Screenshot 51: Billable costs register to classify costs and create Exact-Cost or Cost-Plus invoices](../screenshots/051-billable-costs.png)
*Screenshot 51: Billable costs register to classify costs and create Exact-Cost or Cost-Plus invoices.*

### Expected Outcome
Each billed cost item is marked as `Invoiced` so the same expense can never be billed twice to a client by mistake.

### Possible Errors and Solutions
- **Cannot mark cost item belonging to another project:** Project Managers only see costs for projects explicitly assigned to them.

### Important Notes for Customers
- For fixed milestones, agreed-rate schedules, or change-order variations, see **Construction Projects** ([Chapter 10](10-construction-projects.md)).

---

## 8.4 Customer Receipts & Invoice Allocation

### Feature Name
Customer Receipts (`/c/:id/receipts`, `/c/:id/receipts/new`)

### Purpose and Benefits
Records money received from clients (NEFT, RTGS, Cheque, UPI, Cash), supports **partial**, **multi-invoice**, or **unallocated advance** receipts, and tracks TDS deducted by the customer if applicable.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Customer receipts** *(Create/Allocate: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- Customer exists in **Parties** and Bank/Cash account exists in **Cash & bank**.

### Step-by-Step Instructions
1. Click **Customer receipts** in the left navigation drawer to review existing receipts and spot any unallocated customer advances.

![Screenshot 52: Customer receipts list showing allocated and unallocated receipts](../screenshots/052-receipts-list.png)
*Screenshot 52: Customer receipts list showing allocated and unallocated receipts.*

2. Click **New receipt**.
3. Select the **Customer**, **Receipt date**, **Deposit Bank / Cash account**, **Mode**, **Amount received**, and **Reference / UTR / Cheque number**.
4. Under **Allocate to invoices**, enter the amount applied to each open invoice (or leave part/all unallocated as an on-account advance to allocate later).
5. Save and post the receipt.

![Screenshot 53: New customer receipt screen for allocating payments to open invoices](../screenshots/053-receipt-form.png)
*Screenshot 53: New customer receipt screen for allocating payments to open invoices.*

### Expected Outcome
Your Bank/Cash balance increases, received cheques appear in the **Cheque register**, and the allocated invoices immediately reflect reduced balances or `Paid` status.

### Possible Errors and Solutions
- **Customer paid less due to TDS deduction (Section 194C/194J):** Record the net bank receipt and pass the TDS Receivable credit line (or allocate later via Journal) so the invoice settles cleanly.

### Important Notes for Customers
- Unallocated customer receipts remain visible on the **Customer receipts** list so finance can match them once the client clarifies which RA bill was paid.
