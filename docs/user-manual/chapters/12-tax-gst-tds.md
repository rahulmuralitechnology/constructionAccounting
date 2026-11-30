# Chapter 12: GST, TDS & Tax Compliance

This chapter covers configuring **GST tax codes**, tracking **Chartered Accountant tax sign-off**, maintaining **TDS sections & party deduction summaries**, and exporting **GST & TDS tax reports**.

---

## 12.1 GST Tax Codes & Chartered Accountant Tax Sign-Off

### Feature Name
Tax Codes & CA Tax Sign-Off (`/c/:id/tax-codes`)

### Purpose and Benefits
Defines your company's GST rates with **effective dates**, automatic **CGST + SGST / IGST** splits, and **Input Tax Credit (ITC)** eligibility, while showing a prominent **CA tax sign-off warning banner** until your Chartered Accountant verifies and signs off your tax configuration.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Tax codes** *(Manage tax codes: Owner, Company Administrator, Accountant; Record CA sign-off: Owner, Company Administrator; View: all).*

### Prerequisites
- Corresponding GST Input and GST Output ledgers exist in your Chart of Accounts.

### Step-by-Step Instructions
1. Click **Tax codes** in the left navigation drawer.
2. Inspect the configured GST codes (e.g., `GST 18%`, `GST 12%`, `GST 5%`, `Exempt`) along with their effective dates and linked CGST/SGST/IGST ledgers.
3. Notice the warning alert banner at the top whenever CA sign-off is pending or when tax rates have changed since the last review.

![Screenshot 76: Tax codes screen showing pending Chartered Accountant tax sign-off banner](../screenshots/076-tax-signoff-warning.png)
*Screenshot 76: Tax codes screen showing pending Chartered Accountant tax sign-off banner.*

4. Once your Chartered Accountant reviews and confirms the GST and TDS setup, click **Record CA sign-off**.
5. In the dialog, enter your **CA Name**, **Sign-off Date**, and review **Notes**, then confirm.

![Screenshot 77: Recording Chartered Accountant review sign-off](../screenshots/077-tax-signoff-dialog.png)
*Screenshot 77: Recording Chartered Accountant review sign-off.*

### Expected Outcome
The pending warning banner clears and an audited CA review record is stamped with date and reviewer details. If any tax code or TDS rate changes later, the warning reappears automatically for fresh CA verification.

### Possible Errors and Solutions
- **Sign-off button hidden:** Only an **Owner** or **Company Administrator** can record CA tax sign-off.

### Important Notes for Customers
- Use **Effective from** dates when GST rates change mid-year so historical transactions continue displaying their original tax rates accurately.

---

## 12.2 TDS Sections & Party Deduction Summaries

### Feature Name
TDS & Summaries (`/c/:id/tds`)

### Purpose and Benefits
Maintains statutory **TDS sections** (such as `194C` Contractors — 1% Individual / 2% Company, `194J` Professional Fees — 10%, `194I` Rent) with exemption thresholds and displays live **party-wise TDS deducted** totals for quarterly challan deposits and Form 26Q compliance.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **TDS & summaries** *(Manage sections: Owner, Company Administrator, Accountant; View summaries: all).*

### Prerequisites
- TDS Payable liability ledger(s) exist in your Chart of Accounts.

### Step-by-Step Instructions
1. Click **TDS & summaries** in the left navigation drawer.
2. Review or add TDS sections with **Section code**, **Rate %**, **Threshold amount (`₹`)**, and **TDS payable ledger**.
3. Scroll down or switch to the **Party-wise TDS summary** section to inspect taxable base and TDS deducted per subcontractor or consultant over your chosen date range.

![Screenshot 78: TDS sections configuration and party-wise TDS deduction summary](../screenshots/078-tds-sections-summary.png)
*Screenshot 78: TDS sections configuration and party-wise TDS deduction summary.*

### Expected Outcome
Supplier bills automatically calculate the right TDS deduction based on section defaults, and finance gets instant party-wise deduction totals for monthly TDS challan payment.

### Possible Errors and Solutions
- **TDS not auto-filled on a subcontractor bill:** Check that the subcontractor has a **Default TDS section** saved on their card in **Parties** ([Chapter 6](06-parties-netting.md)).

### Important Notes for Customers
- Always include PAN numbers on subcontractor and consultant party profiles to avoid higher statutory TDS deductions.

---

## 12.3 GST & TDS Tax Reports

### Feature Name
Tax Reports (`/c/:id/tax-reports`)

### Purpose and Benefits
Generates clean **Output GST** (from Client Invoices and Credit Notes), **Input GST** (from Supplier Bills and Debit Notes, distinguishing ITC-eligible vs. ineligible), and **TDS Deduction** schedules ready to export to **Excel** or **CSV** for your Chartered Accountant's GSTR-1, GSTR-3B, and TDS return filings.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Tax reports** *(View & Export: Owner, Company Administrator, Accountant, Read-only Auditor).*

### Prerequisites
- Posted Client Invoices and/or Supplier Bills within the selected period.

### Step-by-Step Instructions
1. Click **Tax reports** in the left navigation drawer.
2. Choose the **Date range** (or month/quarter) and select the report view (**GST Output**, **GST Input / ITC**, or **TDS Summary**).
3. Inspect the invoice/bill breakdown including party GSTIN, taxable value, CGST, SGST, IGST, and TDS amounts.
4. Click **Export Excel** or **Export CSV** to download the working file for tax return preparation.

![Screenshot 79: GST output/input and TDS tax reports with Excel/CSV export](../screenshots/079-tax-reports.png)
*Screenshot 79: GST output/input and TDS tax reports with Excel/CSV export.*

### Expected Outcome
Your CA or Accountant receives complete, audit-traceable GST and TDS summaries matching your posted General Ledger balances to the rupee.

### Possible Errors and Solutions
- **Posted invoice missing GSTIN in Tax Report:** Open the Customer/Supplier in **Parties**, enter their GSTIN, and save; tax reports pull current party tax details cleanly.

### Important Notes for Customers
- Remember that **Read-only Auditors** can open and export Tax Reports directly without requesting screenshots or manual files from accounting staff.
