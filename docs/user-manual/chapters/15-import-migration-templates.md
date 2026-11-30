# Chapter 15: Bulk Import, Data Migration & Document Templates

This chapter covers onboarding master data quickly using **Bulk import**, bringing historical books from Tally XML or Excel via **Data migration**, and branding your printed PDFs through **Document templates**.

---

## 15.1 Bulk Import (CSV / Excel Templates)

### Feature Name
Bulk Import (`/c/:id/import`)

### Purpose and Benefits
Lets you upload large lists of **Parties**, **Ledgers**, **Opening balances**, or **Projects** in one go using ready-made CSV/Excel templates with **all-or-nothing validation**—meaning if even one row contains a typo or missing column, LedgerWorks highlights the exact row error without writing half-imported data.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Bulk import** *(Owner, Company Administrator, Accountant; Project Manager for Projects).*

### Prerequisites
- Target company and Financial Year created.

### Step-by-Step Instructions
1. Click **Bulk import** in the left navigation drawer.
2. Select the **Import type** (`Parties`, `Ledgers`, `Opening balances`, or `Projects`).
3. Click **Download template** to get the exact CSV/Excel column headers expected by LedgerWorks.
4. Fill in your data cleanly in Excel/LibreOffice, upload the file, and review the **Validation preview** table.
5. Once all rows show green/valid status, click **Confirm import**.

![Screenshot 95: Bulk import tool with downloadable CSV/Excel templates and all-or-nothing validation preview](../screenshots/095-bulk-import.png)
*Screenshot 95: Bulk import tool with downloadable CSV/Excel templates and all-or-nothing validation preview.*

### Expected Outcome
Every validated record is created cleanly in one atomic batch.

### Possible Errors and Solutions
- **Row validation fails on date or code format:** Use `DD/MM/YYYY` or `YYYY-MM-DD` as instructed on the template, and check for duplicate party/ledger codes.

### Important Notes for Customers
- Always download a fresh template before editing so column names match the latest format.

---

## 15.2 Legacy Data Migration (Tally XML & Excel Workbooks)

### Feature Name
Data Migration (`/c/:id/migration`)

### Purpose and Benefits
Imports historical Chart of Accounts, Parties, Opening Balances, and historical Vouchers from **Tally XML** exports or **Excel workbooks**, and displays an automatic **Migration Reconciliation** check proving imported closing balances match your legacy Trial Balance.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Data migration** *(Import: Owner, Company Administrator, Accountant; View reconciliation: Read-only Auditor as well).*

### Prerequisites
- Exported Tally XML file or populated LedgerWorks Migration Excel workbook.

### Step-by-Step Instructions
1. Click **Data migration** in the left navigation drawer.
2. Click **Download sample** if you are preparing a structured Excel migration workbook, or choose your exported Tally XML file.
3. Upload the file to preview mapped ledgers, parties, and voucher counts and detect any unmapped accounts or unbalanced dates.
4. Run the migration and verify the **Reconciliation** summary (`Difference = ₹0.00`).

![Screenshot 96: Legacy data migration importer for Tally XML and Excel workbooks with reconciliation](../screenshots/096-data-migration.png)
*Screenshot 96: Legacy data migration importer for Tally XML and Excel workbooks with reconciliation.*

### Expected Outcome
Historical accounting data transfers cleanly into LedgerWorks with an audit-ready reconciliation sign-off trail.

### Possible Errors and Solutions
- **Unbalanced Trial Balance warning after preview:** Check whether any suspension/opening difference ledger existed in the legacy export or whether a period date fell outside your configured financial year.

### Important Notes for Customers
- External Chartered Accountants (**Read-only Auditor** role) can inspect your Data Migration Reconciliation screen anytime without having permission to overwrite imported books.

---

## 15.3 Customizing Document Templates & PDF Preview

### Feature Name
Document Templates (`/c/:id/document-templates`)

### Purpose and Benefits
Controls how printed PDFs look across **Client invoices**, **Supplier bills**, and **Vouchers**—letting you upload your company logo, toggle GSTIN/PAN/Place of Supply/Project/Site/Due Date/Bank Details visibility, customize footer terms & conditions, and preview a live PDF immediately.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Document templates** *(Owner, Company Administrator, Accountant).*

### Prerequisites
- Company logo image (PNG or JPG) ready if you want a logo printed at the top of invoices.

### Step-by-Step Instructions
1. Click **Document templates** in the left navigation drawer.
2. Select the template type (`Client invoice`, `Voucher`, etc.).
3. Upload your **Company logo**, check or uncheck visible header/footer fields (`Show GSTIN`, `Show PAN`, `Show Place of supply`, `Show Project`, `Show Site`, `Show Due date`, `Show Bank details`, `Show Narration`, `Show Reference`), and edit your **Terms & conditions**.
4. Click **Preview PDF** to inspect the rendered PDF layout before saving.

![Screenshot 97: Document templates customizer for logo, terms, field visibility, and PDF preview](../screenshots/097-document-templates.png)
*Screenshot 97: Document templates customizer for logo, terms, field visibility, and PDF preview.*

### Expected Outcome
Every PDF downloaded from Client Invoices, Bills, or Vouchers uses your updated branding and legal disclosures automatically.

### Possible Errors and Solutions
- **Logo looks stretched or clipped:** Use a clean horizontal PNG logo under 500 KB with crisp contrast.

### Important Notes for Customers
- You can configure separate templates per company so each group entity prints its own GSTIN, bank details, and logo.
