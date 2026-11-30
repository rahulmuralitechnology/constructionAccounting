# Chapter 10: Construction Projects & Site Operations

This chapter explains how Project Managers, Accountants, and Owners set up **Projects & sites**, monitor **Category budgets & profitability**, record **Daily labour attendance & labour bills**, track **Site materials (GRN & issues)**, log **Equipment & hire costs**, and manage **Agreed-rate schedules**, **Milestones**, and **Variations**.

---

## 10.1 Projects List & Project Workspace Overview

### Feature Name
Construction Projects (`/c/:id/projects`, `/c/:id/projects/:projectId`)

### Purpose and Benefits
Centralizes every commercial and operational detail of a construction project—contract value, assigned sites, Project Managers, category budgets, labour, materials, equipment, and client progress billing—so site teams and accounting stay completely synchronized.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Projects** *(Create/Close/Reopen: Owner, Company Administrator; Edit assigned projects: Project Manager; View: all with project access).*

### Prerequisites
- Customer exists in **Parties** (for the project client).

### Step-by-Step Instructions
1. Click **Projects** in the left navigation drawer to open the projects register showing project codes, clients, contract values, and active status.
2. Click **New project** to create a project (entering Project Code, Name, Client, Contract Value, Start/End dates, and Project Sites), or click an existing project row to open its workspace.

![Screenshot 64: Construction projects register showing contract value and status](../screenshots/064-projects-list.png)
*Screenshot 64: Construction projects register showing contract value and status.*

3. Inside the project workspace, review the **Project overview** showing contract value, linked sites, assigned team members, and category budget setup.

![Screenshot 65: Project workspace overview with contract value, sites, budgets, and team members](../screenshots/065-project-overview.png)
*Screenshot 65: Project workspace overview with contract value, sites, budgets, and team members.*

### Expected Outcome
Assigned Project Managers immediately gain access to that project and its sites, while all costs and client billings linked to the project roll into its live profitability view.

### Possible Errors and Solutions
- **Project Manager cannot see a newly created project:** Assign the Project Manager user to the project's **Team members** list first.

### Important Notes for Customers
- Finished projects can be closed (`Completed`) so no further expenses or attendance entries are accidentally posted against them, and reopened by an Owner or Company Administrator if post-completion work arises.

---

## 10.2 Category Budgets, Variance Alerts & Project Profitability

### Feature Name
Budget vs. Actual & Project Profitability (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Compares revised category budgets (`Materials`, `Labour`, `Subcontract`, `Equipment`, `Site Overhead`) against actual posted costs and commitments in real time, flagging overspends automatically before margins erode.

### Where to Find It
Open any project from **Projects** and scroll to **Budget versus actual** and **Project profitability**.

### Prerequisites
- Category budgets entered on the project and costs posted against the project.

### Step-by-Step Instructions
1. Open the project workspace and scroll to **Budget versus actual**.
2. Inspect each cost category's **Budget**, **Actual cost**, **Remaining budget**, and **Variance %**.
3. Look for highlighted **overspend** indicators (for example, a 12% material overspend alert) and drill into **Project profitability** to compare Revenue billed vs. Total cost to date.

![Screenshot 66: Budget versus actual table highlighting material overspend and project profitability](../screenshots/066-project-budget-profitability.png)
*Screenshot 66: Budget versus actual table highlighting material overspend and project profitability.*

### Expected Outcome
Project leads and Owners spot budget overruns immediately (and receive automatic notifications when thresholds are crossed).

### Possible Errors and Solutions
- **Actual cost shows zero even though a bill was entered:** Verify the Supplier Bill is **Posted** (not still in `Draft`/`Submitted`) and tagged with the correct **Project**.

### Important Notes for Customers
- Budgets can also be imported in bulk when setting up multiple projects ([Chapter 15](15-import-migration-templates.md)).

---

## 10.3 Daily Labour Attendance & Labour Bills

### Feature Name
Labour Attendance & Contractor Billing (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Records daily mason, helper, fitter, and supervisor headcount per Labour Contractor and project site, then converts verified attendance sheets directly into a draft Supplier/Labour Bill without manual re-calculation.

### Where to Find It
Open the project workspace and scroll to **Labour attendance** *(Record attendance: Owner, Company Administrator, Project Manager; Create/Approve labour bill: Owner, Company Administrator, Accountant).*

### Prerequisites
- A `Labour Contractor` party exists in **Parties** ([Chapter 6](06-parties-netting.md)).

### Step-by-Step Instructions
1. Scroll to **Labour attendance** inside your project workspace.
2. Click **Record attendance**, choose the **Date**, **Site**, **Labour Contractor**, trade/skill category, worker count/days, and agreed daily rate, then save.
3. At the end of the week or billing cycle, select verified attendance entries and click **Create labour bill**.

![Screenshot 67: Labour attendance register and Create labour bill button](../screenshots/067-project-labour-attendance.png)
*Screenshot 67: Labour attendance register and Create labour bill button.*

### Expected Outcome
LedgerWorks generates a linked Labour Contractor bill pre-calculated from attendance totals, ensuring no duplicate billing of already-billed attendance days.

### Possible Errors and Solutions
- **Attendance already billed:** Once an attendance record is converted into a labour bill, it is locked so it cannot be billed twice.

### Important Notes for Customers
- Ensure TDS rules on the Labour Contractor party are reviewed if payments cross statutory thresholds.

---

## 10.4 Site Materials Tracking (GRN & Site Issues)

### Feature Name
Site Materials (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Maintains live site inventory quantities (`Opening / Received / Issued / Stock balance`) for key construction materials such as Cement, TMT Steel, Sand, and Aggregate—recording Goods Receipts (GRN) on delivery and Site Issues when consumed at a specific tower/block.

### Where to Find It
Open the project workspace and scroll to **Materials** (`#materials-heading`) *(Record receipt/issue: Owner, Company Administrator, Project Manager).*

### Prerequisites
- Materials are defined in the project/company material list and project sites are configured.

### Step-by-Step Instructions
1. Scroll to **Materials** inside the project workspace.
2. Check current **Stock balances** across materials.
3. When supplier deliveries arrive at gate, click **Record receipt** (GRN), enter the material, quantity received, unit rate, and delivery challan/site reference, then save.
4. When materials are consumed on site, click **Issue material**, select the **Site**, material, and quantity issued, and save.

![Screenshot 68: Site materials tracking: stock balances, Goods receipts (GRN), and Site issues](../screenshots/068-project-materials.png)
*Screenshot 68: Site materials tracking: stock balances, Goods receipts (GRN), and Site issues.*

### Expected Outcome
Stock on hand updates immediately for every receipt and issue, giving Project Managers accurate site stock visibility and consumption cost per site.

### Possible Errors and Solutions
- **Cannot issue more than available stock:** Check whether a recent supplier delivery GRN has been recorded first.

### Important Notes for Customers
- Stock balances reflect physical site movements tracked through GRNs and Site Issues.

---

## 10.5 Equipment & Hire Costs

### Feature Name
Equipment & Hire (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Logs construction machinery, excavator, crane, mixer, and generator hire usage by hour, day, or month against specific project sites so equipment costs appear accurately in project costing.

### Where to Find It
Open the project workspace and scroll to **Equipment and hire** (`#equipment-heading`) *(Record: Owner, Company Administrator, Project Manager).*

### Prerequisites
- Equipment vendor exists in **Parties** (if hired externally).

### Step-by-Step Instructions
1. Scroll to **Equipment and hire** inside your project workspace.
2. Click **Add equipment hire**, select the **Site**, equipment name/type, vendor (if hired), **Rate basis** (`Hour`, `Day`, or `Month`), quantity/duration, and rate, then save.

![Screenshot 69: Equipment and hire costs recorded against project sites](../screenshots/069-project-equipment-hire.png)
*Screenshot 69: Equipment and hire costs recorded against project sites.*

### Expected Outcome
Calculated equipment cost adds to the `Equipment` cost category and updates **Budget vs. Actual** immediately.

### Possible Errors and Solutions
- **Wrong total calculated:** Confirm the selected **Rate basis** (`day` vs. `hour`) matches the number of units entered.

### Important Notes for Customers
- Keep logbook/challan references in the entry notes for smooth vendor bill verification.

---

## 10.6 Agreed-Rate Schedules, Milestones & Variations

### Feature Name
Contract Schedules, Milestones & Variations (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Supports all major construction client-billing models directly on the project:
- **Agreed-Rate Schedules:** Measure completed BOQ quantities (e.g., cubic metres of concrete or sq. ft. of brickwork) and generate client invoices at agreed rates.
- **Milestones (Fixed / Lump-Sum):** Claim percentage completion or fixed stage milestones (such as `Plinth Completion` or `First Floor Slab`).
- **Variations / Change Orders:** Submit scope additions/deductions, route through approval, adjust revised contract value automatically, and bill approved variations.

### Where to Find It
Open the project workspace and scroll to **Agreed-rate schedules**, **Milestones**, and **Variations** *(Submit/Record: Project Manager, Owner, Admin; Approve: Owner, Admin, Approver; Convert to Invoice: Accountant, Owner, Admin).*

### Prerequisites
- Project contract details configured.

### Step-by-Step Instructions
1. Scroll to the **Agreed-rate schedules**, **Milestones**, and **Variations** sections in your project workspace.
2. **Agreed-rate billing:** Enter work measurement quantities against scheduled BOQ items and click **Create invoice** from approved measurements.
3. **Milestone progress claims:** Select a contract milestone, enter the completion claim amount/percentage, submit for approval, and convert to a Client Invoice once certified.
4. **Variation orders:** Add a variation with description, positive/negative cost & revenue impact, and submit for approval. Once **Approved**, the project's revised contract value updates and the variation becomes available to invoice.

![Screenshot 70: Project milestones, agreed-rate schedules, and variation orders](../screenshots/070-project-milestones-variations.png)
*Screenshot 70: Project milestones, agreed-rate schedules, and variation orders.*

### Expected Outcome
Every milestone claim, measurement bill, and approved variation ties back to the project's revised contract value and Client Invoices cleanly.

### Possible Errors and Solutions
- **Cannot convert milestone/variation to Client Invoice:** Make sure the item has been **Approved** first by an Approver, Owner, or Company Administrator.

### Important Notes for Customers
- Remember that Cost-Plus and Exact-Cost billing from supplier bills is handled on **Billable costs** ([Chapter 8](08-receivables-invoices-receipts.md)).
