# Chapter 9: Expenses, TA/DA Claims, Advances & Petty Cash

This chapter explains how to record **Office expenses**, configure **Expense categories**, **Expense policies**, and **TA/DA grades**, submit and approve **TA/DA claims** (with receipt photos and policy checks), settle **Employee advances**, pay **Reimbursements**, and manage site/office **Petty cash** with physical cash counts.

---

## 9.1 Office Expenses

### Feature Name
Office Expenses (`/c/:id/expenses`)

### Purpose and Benefits
Quickly records day-to-day office and site overhead expenses (electricity, internet, stationery, pantry, local courier) without needing a full multi-line Supplier Bill form, while keeping full approval, GST, and project/department dimension tracking.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Office expenses** *(Create: Owner, Admin, Accountant, Cashier; Approve: Owner, Admin, Approver; Post: Owner, Admin, Accountant).*

### Prerequisites
- At least one **Expense category** is configured.

### Step-by-Step Instructions
1. Click **Office expenses** in the left navigation drawer.
2. Click **New office expense**, select the **Expense category**, **Expense date**, **Payment method**, **Amount**, optional **Project / Cost centre**, and attach a receipt image or PDF if required.
3. Submit for approval (if above threshold) and post once approved.

![Screenshot 54: Office expenses register with category, status, and New expense button](../screenshots/054-office-expenses-list.png)
*Screenshot 54: Office expenses register with category, status, and New expense button.*

### Expected Outcome
LedgerWorks posts the expense to the category's mapped ledger automatically and updates Expense Reports.

### Possible Errors and Solutions
- **Cannot submit expense without receipt:** Your **Expense policy** requires a receipt attachment above a configured limit; attach a scan or photo first.

### Important Notes for Customers
- Office expenses appear under the dedicated **Office expenses** tab in **Expense reports** ([Chapter 14](14-reports-group-consolidation.md)).

---

## 9.2 Expense Categories, Expense Policies & TA/DA Grades

### Feature Name
Expense Setup (`/c/:id/expense-categories`, `/c/:id/expense-policies`, `/c/:id/tada-grades`)

### Purpose and Benefits
Standardizes expense accounting and enforces spending discipline automatically—mapping categories to default ledgers, setting employee grade limits, requiring receipts above thresholds, and defining fixed per-km and daily allowance rates.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Expense categories**, **Expense policies**, and **TA/DA grades** *(Manage: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- Target expense ledgers exist in your Chart of Accounts.

### Step-by-Step Instructions
1. Open **Expense categories** to map each business category (for example, `Utilities`, `Site Office Rent`, `Local Travel`) to its accounting ledger and optional default cost dimensions.

![Screenshot 55: Expense categories mapped to default expense ledgers and cost dimensions](../screenshots/055-expense-categories.png)
*Screenshot 55: Expense categories mapped to default expense ledgers and cost dimensions.*

2. Open **Expense policies** to define maximum allowed amounts per employee grade or category, and whether receipts are mandatory.

![Screenshot 56: Expense policy controls defining grade limits and mandatory receipt rules](../screenshots/056-expense-policies.png)
*Screenshot 56: Expense policy controls defining grade limits and mandatory receipt rules.*

3. Open **TA/DA grades** to set travel grades (for example, `G1`, `G2`, `Site Supervisor`) with permitted claim modes (**Actual bills**, **Fixed daily/km rates**, or both), **Per-km rate (`₹`)**, and **Daily allowance (`₹`)**.

![Screenshot 57: TA/DA employee grades configuring per-km and daily allowance rates](../screenshots/057-tada-grades.png)
*Screenshot 57: TA/DA employee grades configuring per-km and daily allowance rates.*

### Expected Outcome
Whenever a staff member submits an Office Expense or TA/DA Claim, LedgerWorks applies the correct ledger and automatically checks policy limits and rates.

### Possible Errors and Solutions
- **Employee sees no fixed daily/km rates on claim form:** Assign the employee party to the appropriate **TA/DA grade** first.

### Important Notes for Customers
- Exceeding an **Expense policy** cap does not block emergency travel from being submitted—instead, it attaches a visible **Policy control flag** for the Approver to review deliberately.

---

## 9.3 TA/DA & Travel Claims (Including Policy Flags & Receipts)

### Feature Name
TA/DA Claims (`/c/:id/claims`, `/c/:id/claims/new`)

### Purpose and Benefits
Lets staff submit travel, accommodation, food, and local conveyance claims using either **Actual bills** or **Fixed daily/km rates**, attach receipt files (or capture photos directly from a mobile device camera), and link claims to trips/projects.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **TA/DA claims** *(Create/Edit: Owner, Admin, Accountant, Cashier; Approve: Owner, Admin, Approver).*

### Prerequisites
- The claimant exists as an `Employee` in **Parties** and is assigned to a **TA/DA grade**.

### Step-by-Step Instructions
1. Click **TA/DA claims** → **New claim**.
2. Select the **Employee**, **Trip / Claim title**, **Travel dates**, optional **Project**, and **Claim mode** (`Actual bills` or `Fixed rates`).
3. Add claim lines (such as `Hotel Accommodation`, `Rail/Flight`, `Local Conveyance — km`), upload or snap receipt attachments, and click **Save claim**, then **Submit for approval**.

![Screenshot 58: New TA/DA claim form supporting Actual bills and Fixed daily/km rates](../screenshots/058-tada-claim-form.png)
*Screenshot 58: New TA/DA claim form supporting Actual bills and Fixed daily/km rates.*

4. If any line exceeds your **Expense policy** cap (for example, hotel spend above the grade limit) or misses a required receipt, LedgerWorks clearly displays a **Policy control flag** banner on the submitted claim for both the claimant and the Approver.

![Screenshot 59: Submitted TA/DA claim displaying Policy control flag alert and receipt attachment](../screenshots/059-tada-claim-policy-flag.png)
*Screenshot 59: Submitted TA/DA claim displaying Policy control flag alert and receipt attachment.*

### Expected Outcome
The claim routes into the **Approval inbox** with all attachments and policy flags clearly highlighted. Approved claims can either settle an open Employee Advance or enter Employee Reimbursements for payout.

### Possible Errors and Solutions
- **Submitted claim missing receipt:** If a claim is returned by an Approver for missing receipts, edit the draft/returned claim, attach the receipt image/PDF, and re-submit.

### Important Notes for Customers
- You can use the mobile browser layout ([Chapter 3](03-dashboard-navigation.md)) directly from the site or hotel to attach bill photos on the go.

---

## 9.4 Employee Advances & Settlements

### Feature Name
Employee Advances (`/c/:id/employee-advances`, `/c/:id/employee-advances/:advanceId`)

### Purpose and Benefits
Tracks cash or bank advances paid to employees ahead of site travel or site purchases, lets you settle those advances directly against approved **TA/DA claims**, and records cash returns for any unspent balance.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Employee advances** *(Create: Owner, Admin, Accountant, Cashier; Settle/Return: Owner, Admin, Accountant).*

### Prerequisites
- The employee exists as an `Employee` party.

### Step-by-Step Instructions
1. Click **Employee advances**, issue a new advance (`Issue date`, `Employee`, `Amount`, `Payment account`), and post it.
2. Once the employee submits and gets an approved **TA/DA claim**, open either the advance or the approved claim and click **Settle against advance**.
3. Open the Employee Advance detail screen to verify the original advance amount, linked claim settlement deductions, cash refunds, and remaining open advance balance.

![Screenshot 60: Employee advance detail showing linked TA/DA claim settlement](../screenshots/060-employee-advance-settlement.png)
*Screenshot 60: Employee advance detail showing linked TA/DA claim settlement.*

### Expected Outcome
The employee's advance ledger reduces accurately, and any excess spent over the advance automatically flows to **Employee reimbursements**.

### Possible Errors and Solutions
- **"Settle against advance" not available:** Make sure the TA/DA claim has reached `Approved` status before settling.

### Important Notes for Customers
- Open advances appear in **Expense reports** so finance can clear old travel advances before month-end close.

---

## 9.5 Employee Reimbursements

### Feature Name
Employee Reimbursements (`/c/:id/reimbursements`)

### Purpose and Benefits
Consolidates all approved out-of-pocket employee claims that remain payable (after deducting any settled advances) into one payout queue.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Employee reimbursements** *(Pay: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- One or more approved **TA/DA claims** are posted and have net payable balance after advance adjustment.

### Step-by-Step Instructions
1. Click **Employee reimbursements** in the left navigation drawer.
2. Review approved payable claims per employee.
3. Click **New reimbursement** (or **Pay**), select the **Bank / Cash account**, **Payment date**, and **Reference / UTR**, select the claims to pay, and confirm payout.

![Screenshot 61: Employee reimbursements screen listing open payable claims and settlement payouts](../screenshots/061-employee-reimbursements.png)
*Screenshot 61: Employee reimbursements screen listing open payable claims and settlement payouts.*

### Expected Outcome
The payout posts to the selected bank/cash account, clearing the employee reimbursement payable balance.

### Possible Errors and Solutions
- **Approved claim not listed for reimbursement:** Check whether it was already fully settled against an Employee Advance or still needs posting after approval.

### Important Notes for Customers
- Keep bank UTR references on payouts so bank reconciliation matches them cleanly.

---

## 9.6 Petty Cash Funds & Cash-Count Reconciliation

### Feature Name
Petty Cash (`/c/:id/petty-cash`, `/c/:id/petty-cash/:fundId`)

### Purpose and Benefits
Controls site and office imprest cash floats—tracking authorized float, issued **petty cash vouchers** with receipt photos, automatic **low-balance alerts**, **replenishments** from bank/main cash, and physical **cash-count reconciliations**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Petty cash** *(Setup/Replenish: Owner, Admin, Accountant; Issue vouchers & Count cash: Owner, Admin, Accountant, Cashier).*

### Prerequisites
- A Petty Cash fund has been created and funded from Bank or Cash.

### Step-by-Step Instructions
1. Click **Petty cash** in the left navigation drawer and select a fund (such as `Site A Petty Cash — Skyview`).
2. Review the **Authorized float**, **Expected balance**, issued vouchers, and replenishment history. Click **Record voucher** (or **New voucher**) to issue small cash payouts with category, optional project/site, and receipt attachment.

![Screenshot 62: Petty cash fund showing authorized float, expected balance, vouchers, and replenishment](../screenshots/062-petty-cash-fund.png)
*Screenshot 62: Petty cash fund showing authorized float, expected balance, vouchers, and replenishment.*

3. Periodically (and before monthly Period Close), count the physical notes and coins in the cash box and click **Reconcile** / **Cash count**.
4. Enter the **Counted cash (`₹`)** and any explanation if there is a cash short/over variance, then submit.

![Screenshot 63: Petty cash physical cash-count reconciliation dialog](../screenshots/063-petty-cash-reconciliation.png)
*Screenshot 63: Petty cash physical cash-count reconciliation dialog.*

### Expected Outcome
Cash payouts stay documented with receipts, physical cash counts are logged for audit, and when the balance dips below your configured **Low petty cash threshold (%)**, LedgerWorks triggers an automatic alert so the Cashier can request replenishment in time.

### Possible Errors and Solutions
- **Voucher blocked — insufficient petty cash balance:** Request a **Replenishment** from the main bank/cash account before issuing more cash vouchers.

### Important Notes for Customers
- You can adjust your low petty cash alert percentage anytime in **Notifications → Alert settings** ([Chapter 4](04-account-security-preferences.md)).
