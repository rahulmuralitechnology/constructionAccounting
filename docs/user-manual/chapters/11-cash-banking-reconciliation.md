# Chapter 11: Cash, Banking & Reconciliation

This chapter explains how to set up **Cash & bank accounts**, view transaction history, transfer funds between accounts, import bank statements and run **Bank reconciliation**, track cheques in the **Cheque register**, and check **Company & Group cash position**.

---

## 11.1 Cash & Bank Accounts and Inter-Account Transfers

### Feature Name
Cash & Bank Accounts (`/c/:id/banking`, `/c/:id/banking/:accountId`)

### Purpose and Benefits
Maintains all company bank current accounts, overdraft accounts, and cash-in-hand accounts linked to their Chart of Accounts ledgers, gives running account balances, and provides a fast **Transfer** workflow for bank-to-bank or bank-to-cash movements.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Cash & bank** *(Create/Transfer: Owner, Company Administrator, Accountant; View: all accounting users).*

### Prerequisites
- Corresponding Asset/Bank/Cash ledgers exist in your Chart of Accounts.

### Step-by-Step Instructions
1. Click **Cash & bank** in the left navigation drawer to view all active bank and cash accounts with their live balances.
2. To record a cash withdrawal, deposit, or internal bank-to-bank transfer, click **Transfer**, choose **From account**, **To account**, **Transfer date**, **Amount**, and reference/UTR, then confirm.

![Screenshot 71: Cash and bank accounts page with balances and Transfer button](../screenshots/071-banking-accounts.png)
*Screenshot 71: Cash and bank accounts page with balances and Transfer button.*

3. Click any bank account row (such as `HDFC Bank — Main Current`) to open its **Account transaction history**, inspect inflows/outflows with running balance, or launch **Reconcile**.

![Screenshot 72: Bank account transaction history with running balance and Reconcile button](../screenshots/072-bank-account-history.png)
*Screenshot 72: Bank account transaction history with running balance and Reconcile button.*

### Expected Outcome
Internal transfers post automatically as balanced double-entry vouchers, updating both accounts' running balances at once.

### Possible Errors and Solutions
- **Transfer button missing:** Only Owner, Company Administrator, and Accountant roles can post inter-account transfers.

### Important Notes for Customers
- Petty cash imprest funds have their own dedicated module under **Petty cash** ([Chapter 9](09-expenses-tada-petty-cash.md)), while Petty Cash replenishments move money from a Cash & Bank account into the float.

---

## 11.2 Bank Statement Import & Reconciliation

### Feature Name
Bank Reconciliation (`/c/:id/banking/:accountId/reconcile`)

### Purpose and Benefits
Matches transactions recorded in LedgerWorks against your actual bank statement (`Generic CSV/Excel`, `HDFC`, `ICICI`, or `SBI` formats), making it easy to catch missing bank charges, unpresented cheques, or unrecorded customer NEFT credits before closing each month.

### Where to Find It
Open **Cash & bank** → click a bank account → click **Reconcile** *(Owner, Company Administrator, Accountant).*

### Prerequisites
- CSV or Excel bank statement file downloaded from your net-banking portal.

### Step-by-Step Instructions
1. Click **Reconcile** on the target bank account.
2. Click **Import statement**, choose the bank statement format (`Generic`, `HDFC`, `ICICI`, or `SBI`), upload your CSV/Excel file, and confirm import.
3. Review the auto-matched lines and inspect remaining **Unmatched** statement lines alongside unmatched LedgerWorks book entries.
4. Click **Match** to pair matching items manually, or record any missing bank charges/interest entries and finalize reconciliation.

![Screenshot 73: Bank statement import and reconciliation showing matched and unmatched lines](../screenshots/073-bank-reconciliation.png)
*Screenshot 73: Bank statement import and reconciliation showing matched and unmatched lines.*

### Expected Outcome
Cleared transactions are marked as reconciled, unmatched timing differences (such as unpresented cheques) are clearly visible, and your monthly Period Close readiness check confirms reconciliation status.

### Possible Errors and Solutions
- **Import column error:** Ensure your CSV file matches the selected bank preset (`HDFC`, `ICICI`, `SBI`) or uses the `Generic` format columns (`Date`, `Description`, `Reference`, `Debit`, `Credit`).

### Important Notes for Customers
- Reconciling bank statements weekly prevents surprises during GST filing and monthly period close.

---

## 11.3 Cheque Register

### Feature Name
Cheque Register (`/c/:id/banking/cheques`)

### Purpose and Benefits
Tracks all **Issued** and **Received** cheques in one central register—showing cheque number, party, bank account, amount, status (`Issued`, `Cleared`, `Bounced`, `Cancelled`), and automatically warning if a cheque number is entered twice.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Cheque register** *(View: all accounting users; Create/Update status: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- Supplier payments, customer receipts, or manual cheque entries using `Cheque` mode.

### Step-by-Step Instructions
1. Click **Cheque register** in the left navigation drawer.
2. Filter by direction (`Issued` vs. `Received`), bank account, or cheque status.
3. Click a cheque row to update clearing status (`Cleared`, `Bounced`, or `Cancelled`) and clearance date when it appears on your bank statement.

![Screenshot 74: Cheque register tracking issued and received cheques](../screenshots/074-cheque-register.png)
*Screenshot 74: Cheque register tracking issued and received cheques.*

### Expected Outcome
You always know which issued cheques are still pending presentation and which customer cheques have cleared or bounced.

### Possible Errors and Solutions
- **Duplicate cheque warning on payment entry:** Check the **Cheque register** for that bank account to verify whether that cheque leaf number was already issued or cancelled.

### Important Notes for Customers
- Marking a customer cheque `Bounced` helps finance follow up immediately and reverse/adjust the customer receipt cleanly.

---

## 11.4 Company & Group Cash Position

### Feature Name
Cash Position (`/c/:id/cash-position` and Group `/cash-position`)

### Purpose and Benefits
Gives finance and business owners an instant liquidity snapshot showing balances across **Cash in hand**, **Petty cash floats**, and every **Bank account**, plus total liquid cash available.

### Where to Find It
- Company level: Left Navigation Drawer → **Active Company Menu** → **Cash position** *(All accounting users)*.
- Group level: Left Navigation Drawer → **Group Menu** → **Group cash position** *(Owner only)*.

### Prerequisites
- At least one bank, cash, or petty cash account in the company.

### Step-by-Step Instructions
1. Click **Cash position** in the left navigation drawer.
2. Inspect each account's live book balance alongside total company liquidity (or group-wide liquidity on `/cash-position` for Owners).

![Screenshot 75: Company cash position summary across cash, petty cash, and bank accounts](../screenshots/075-cash-position.png)
*Screenshot 75: Company cash position summary across cash, petty cash, and bank accounts.*

### Expected Outcome
Decision-makers immediately know how much cash is available across accounts before releasing large vendor payment runs.

### Possible Errors and Solutions
- **Cash position differs from net-banking portal balance:** Check the **Bank reconciliation** screen for unpresented cheques or unimported bank entries.

### Important Notes for Customers
- Owners can also inspect total group cash alongside receivables and payables on the **Owner dashboard** ([Chapter 3](03-dashboard-navigation.md)).
