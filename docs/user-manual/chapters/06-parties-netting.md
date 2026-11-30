# Chapter 6: Parties, Documents & Netting

This chapter explains how to maintain your **Parties directory**, prevent duplicate vendor or customer entries, store party contracts and tax certificates securely, review separate Payable and Receivable ledgers, and execute an explicit **Party netting** when a subcontractor or customer has both amounts owed and amounts recoverable.

---

## 6.1 Parties Master Directory

### Feature Name
Parties Directory (`/c/:id/parties`, `/c/:id/parties/new`)

### Purpose and Benefits
Maintains one clean master directory for all **six party types** in LedgerWorks:
1. **Customer** *(clients billed via Client Invoices)*
2. **Supplier** *(material vendors, hardware dealers, utilities)*
3. **Subcontractor** *(trade contractors with retention & TDS 194C)*
4. **Labour Contractor** *(gang/site labour billing from daily attendance)*
5. **Employee** *(staff submitting TA/DA claims & receiving advances)*
6. **Other** *(consultants, statutory bodies, landlord, etc.)*

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Parties** *(View: all; Create: Owner, Company Administrator, Accountant, Cashier; Edit: Owner, Company Administrator, Accountant).*

### Prerequisites
- An active company selected in LedgerWorks.

### Step-by-Step Instructions
1. Click **Parties** in the left navigation drawer.
2. Filter or search the **Parties** grid by party type (`Supplier`, `Customer`, `Subcontractor`, `Employee`, etc.) or name/code.
3. Click **New party** to add a party.

![Screenshot 36: Parties directory showing Customers, Suppliers, Subcontractors, Labour, and Employees](../screenshots/036-parties-list.png)
*Screenshot 36: Parties directory showing Customers, Suppliers, Subcontractors, Labour, and Employees.*

4. Enter the **Party code**, **Name**, **Party type**, **GSTIN**, **PAN**, **Default TDS section** (if applicable), contact phone/email, and address.
5. Watch for any **duplicate warning alert** as you leave the Name, PAN, GSTIN, or Phone field—LedgerWorks automatically checks for fuzzy matches against existing parties so you do not accidentally create the same vendor twice.
6. Click **Save party**.

![Screenshot 37: Party creation form with fuzzy duplicate warning alert](../screenshots/037-party-form-duplicate.png)
*Screenshot 37: Party creation form with fuzzy duplicate warning alert.*

### Expected Outcome
The party is created and immediately selectable on Supplier Bills, Client Invoices, Labour Attendance, Advances, and Vouchers.

### Possible Errors and Solutions
- **Duplicate Party Code or GSTIN error:** Search the Parties directory first; edit the existing party instead of creating a duplicate.
- **Invalid GSTIN / PAN format:** Verify the 15-character GSTIN and 10-character PAN without extra spaces.

### Important Notes for Customers
- Assigning a **Default TDS section** (such as `194C`) on a Subcontractor card saves time later because Supplier Bills pre-fill the TDS rate automatically.

---

## 6.2 Party Ledger (Separate Payable & Receivable Balances)

### Feature Name
Party Ledger (`/c/:id/parties/:partyId`)

### Purpose and Benefits
Displays every bill, payment, invoice, receipt, advance, debit note, and credit note for a single party while **strictly keeping Payable (AP) and Receivable (AR) balances separate**—LedgerWorks never silently offsets what you owe a contractor against what they owe you.

### Where to Find It
Open **Parties**, then click any party row to view their detail page and **Party ledger** section.

### Prerequisites
- At least one posted bill, invoice, payment, receipt, or voucher for that party.

### Step-by-Step Instructions
1. Open **Parties** and click the party name (for example, a Subcontractor).
2. Scroll down to the **Party ledger** section.
3. Review the separate **Payable balance** and **Receivable balance** totals alongside the chronological transaction list.

![Screenshot 38: Party ledger showing separate Payable and Receivable balances (never auto-offset)](../screenshots/038-party-ledger-separate.png)
*Screenshot 38: Party ledger showing separate Payable and Receivable balances (never auto-offset).*

### Expected Outcome
You see exact, unmixed payable and receivable figures ready for supplier/client reconciliation and audit review.

### Possible Errors and Solutions
- **Balance looks unfamiliar after an agreed back-charge:** Remember that back-charges or recoverable items stay in **Receivable** until you create and post an explicit **Party netting** document (see Section 6.4).

### Important Notes for Customers
- Separating AP and AR balances prevents understated GST/TDS liabilities and keeps dispute resolution transparent.

---

## 6.3 Party Documents Storage

### Feature Name
Party Documents (`/c/:id/parties/:partyId`)

### Purpose and Benefits
Stores signed work orders, subcontractor agreements, GST certificates, PAN copies, and bank cancelled cheques directly on the party record with strict role-based viewing permissions.

### Where to Find It
Open any party from **Parties** and scroll to **Party documents** *(Upload: Owner, Company Administrator, Accountant; View/Download: Owner, Admin, Accountant, Approver, Cashier, Auditor).*

### Prerequisites
- Supported file format (such as PDF or image) prepared on your computer.

### Step-by-Step Instructions
1. Open the party's detail page (`/c/:id/parties/:partyId`).
2. Scroll to **Party documents**.
3. Click **Upload document**, select the **Document category** (e.g., `Contract`, `Tax / GST`, `Bank proof`), choose the file from your computer, and upload.
4. Click any stored file's **Download** link whenever an Approver or Auditor needs to verify contract terms or bank details.

![Screenshot 39: Party document storage section with uploaded contract and download link](../screenshots/039-party-documents.png)
*Screenshot 39: Party document storage section with uploaded contract and download link.*

### Expected Outcome
The document is securely stored in LedgerWorks storage and linked permanently to that party's record.

### Possible Errors and Solutions
- **Upload button disabled or hidden:** Your role (for example, Cashier or Auditor) may only have read/download access; ask an Accountant or Company Administrator to upload the contract.

### Important Notes for Customers
- Only authorized company roles can view or download party documents; Project Managers without party document permission cannot access confidential tax certificates.

---

## 6.4 Explicit Party Netting (AP / AR Offset)

### Feature Name
Party Netting (`/c/:id/netting`)

### Purpose and Benefits
When a party (such as a subcontractor who bought materials from you or received a back-charge) owes you money **and** you also owe them money on a bill, **Party netting** creates a formal, approvable settlement document that matches open payable and receivable items to the rupee.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Party netting** *(Create/Post: Owner, Company Administrator, Accountant; Approve: Owner, Company Administrator, Approver).*

### Prerequisites
- The same party has at least one open **Payable** item (for example, an unpaid Supplier Bill) and at least one open **Receivable** item (for example, an unpaid Client Invoice or Debit/Adjustment entry).

### Step-by-Step Instructions
1. Click **Party netting** in the left navigation drawer.
2. Click **New netting**, choose the **Party**, **Netting date**, and enter a clear **Reason / Reference**.
3. Select the open **Payable items** and open **Receivable items** to offset, and enter the exact matched amounts (Total Payable offset must match Total Receivable offset).
4. Submit for approval (if required by your workflow). Once **Approved**, click **Post netting** to record the double-entry settlement.
5. Click any row in **Party netting** at any time to inspect the posted netting detail and settled items.

![Screenshot 40: Posted AP/AR netting document linking settled payable and recoverable items](../screenshots/040-party-netting-detail.png)
*Screenshot 40: Posted AP/AR netting document linking settled payable and recoverable items.*

### Expected Outcome
Both the linked payable bill balance and receivable invoice/item balance decrease by the netted amount, leaving a clear approved accounting paper trail.

### Possible Errors and Solutions
- **"Total payable and receivable amounts must match":** Adjust the allocated offset amounts so both sides equal the smaller agreed settlement amount.

### Important Notes for Customers
- You can inspect all netting documents in **Record history** or reverse/void draft entries before posting if settlement terms change.
