# End-to-End Customer Workflow Guide

This guide walks you through the **eight complete business journeys** in LedgerWorks from start to finish, showing how different roles collaborate across screens.

---

## Workflow 1: New User Onboarding to First Company Login
**Who is involved:** Owner or Company Administrator, New User

1. **Invite the User:** The Owner or Company Administrator opens **Users** (`/users`), clicks **Invite user**, enters the person's full name and email, selects their company and role (plus optional rupee approval limit), and clicks **Send invitation**.
2. **Accept the Invitation:** The new user opens the invitation email, clicks the personal setup link (`/accept-invite`), enters a password of at least 12 characters, confirms it, and clicks **Accept invitation**.
3. **First Sign-In:** On the sign-in screen (`/`), the user enters their email and new password and clicks **Sign in**.
4. **Enable Two-Step Verification (Recommended / Required if enforced):** Open **Security settings** (`/security`), click **Set up two-step verification**, scan the QR code with an authenticator app, enter the 6-digit code, click **Turn on**, and save the 10 single-use recovery codes.
5. **Enter Your Company Workspace:** On **Home** (`/home`), click your company under **Your companies** to open its **Ledgers** and left-hand navigation menu.

---

## Workflow 2: Monthly & Year-End Accounting Close
**Who is involved:** Accountant, Company Administrator, Owner

1. **Enter Opening Balances (First Year Only):** Open **Opening balances**, enter debit and credit balances for ledgers/parties/bank accounts so total debits equal total credits, and save.
2. **Record & Post Daily Entries:** Record double-entry vouchers under **Vouchers** (`Dr = Cr`), ensuring required Project/Site/Cost Code dimensions are selected before clicking **Post voucher**. If a mistake is found after posting, click **Reverse** on the posted voucher with a clear reason.
3. **Reconcile Bank Accounts:** Under **Cash & bank**, open your bank account, click **Reconcile**, upload the bank CSV/Excel statement, match suggested vouchers, and post any bank charges as adjustments.
4. **Review Financial Statements:** Inspect **Trial balance**, **General ledger**, **Profit and loss**, **Balance sheet**, and **Cash flow**. Export packs to Excel, CSV, or PDF as needed.
5. **Monthly Soft Close:** Open **Period close**, confirm all 5 readiness checklist items (bank recs, pending approvals, unsynced devices, inter-company match, tax review), and click **Close month** (Owner or Company Admin).
6. **Year-End Hard Close (Owner Only):** Once all 12 months and CA tax review are complete, open **Financial years** and click **Close year** to transfer profit/loss to Retained Earnings and carry forward balances to the new financial year.

---

## Workflow 3: Procure-to-Pay (Supplier & Subcontractor Lifecycle)
**Who is involved:** Accountant, Approver, Company Administrator, Cashier

1. **Create & Verify Party:** Open **Parties → New party**, create the supplier or subcontractor with GSTIN, PAN, state code, payment terms, and default TDS section (e.g., `194C`). Upload their signed contract or tax certificate under **Party documents**.
2. **Enter Supplier Bill:** Open **Supplier bills → New bill**, select the party, invoice number, dates, line items, GST rate, TDS section, and any subcontractor deductions (retention or advance recovery). Attach the scanned supplier invoice and click **Save bill**.
3. **Submit & Approve:** Click **Submit for approval**. Approvers open **Approvals** (`/c/:id/approvals`), review the bill, attachments, and amounts against thresholds, and click **Approve** (or **Return for correction** with a comment).
4. **Post & Pay:** Once approved, the Accountant posts the bill to update payables and project costs. Then the Cashier or Accountant opens **Supplier payments → New payment**, selects the supplier, chooses Cash/Bank/Cheque/Card, enters cheque/UTR reference, allocates partial or full amounts across one or more bills, and records the payment.
5. **Handle Deductions, Debit Notes, or Netting:**
   - For short-supplied goods, raise a **Debit note** directly from the posted bill.
   - If the subcontractor also owes money for materials issued by your company, create an approved **Party netting** document under **Party netting** to explicitly offset the payable and receivable.
   - When the Defect Liability Period ends, release held retention from **Retention payable**.

---

## Workflow 4: Construction Project Operations to Client Billing
**Who is involved:** Owner/Admin, Project Manager, Approver, Accountant, Cashier

1. **Set Up Project & Budgets:** Open **Projects → New project**, enter client, contract value, dates, sites (e.g., Tower A, Tower B), category budgets (Material, Labour, Subcontractor, Equipment, Travel), and assign the **Project Manager**.
2. **Record Site Operations:**
   - **Materials:** Record **Goods receipts (GRN)** on site delivery and **Material issues** to project activities.
   - **Labour:** Record daily **Labour attendance** by site and contractor; approve attendance and generate **Labour contractor bills** directly from approved attendance.
   - **Equipment:** Log **Equipment hire** entries (daily or hourly rates × duration).
3. **Monitor Variance & Classify Costs:** Check **Budget vs. actual** on the project page (or **Project reports**) to catch overspends early. Under **Billable costs**, review tagged expenses and mark them **Billable**, **Non-billable**, or **Pending review**.
4. **Variations & Milestones:** Submit **Variations** (change orders) and **Milestone progress claims** for approval.
5. **Raise Client Invoice:** Create a **Client invoice** using the method matching your contract:
   - **Exact-cost** or **Cost-plus-markup** from **Billable costs**.
   - **Agreed-rate** from approved work entries on the project.
   - **Milestone / Fixed-price** from approved milestones or variations.
   - Add client retention holdback if applicable, approve, post, and click **Print / PDF** using your customized **Document template**.
6. **Collect & Allocate Receipt:** Record incoming customer payment under **Customer receipts** and allocate it to open invoices (keeping any excess unallocated for future invoices).

---

## Workflow 5: Employee Travel Advance, TA/DA Claim & Reimbursement
**Who is involved:** Accountant/Cashier, Employee/Submitter, Approver

1. **Configure Grades & Policies (Once):** Set up **TA/DA grades** (per-km & daily allowance rates) and **Expense policies** (grade/category caps and mandatory receipt rules).
2. **Issue Travel Advance (Optional):** Open **Employee advances → New advance**, select the employee, amount, payment mode, and advance ledger.
3. **Create TA/DA Claim:** Open **TA/DA claims → New TA/DA claim**, pick the employee, travel dates, origin/destination, project, and method (**Actual bills** or **Fixed daily / km rate**). Attach and link receipt photos/PDFs.
4. **Submit & Policy Check:** Click **Submit**. If a required receipt is missing, submission is blocked; if an expense exceeds the grade limit, a policy flag alerts the Approver.
5. **Approve & Settle:**
   - If the employee took a travel advance, settle the approved claim against the advance. LedgerWorks automatically computes any unused cash to return or extra balance payable.
   - For out-of-pocket claims, post the claim and pay it through **Employee reimbursements** so the claim moves to **Settled**.

---

## Workflow 6: Site Petty Cash & Cash-Count Reconciliation
**Who is involved:** Accountant, Cashier

1. **Create Petty Cash Fund:** Open **Petty cash → New petty cash fund**, assign an employee custodian, link a petty cash ledger, set the authorized float (e.g., ₹10,000), and record the initial float transfer from Bank/Cash.
2. **Issue Daily Petty Cash Vouchers:** The Cashier opens the fund, records vouchers by expense category (auto-filling default ledgers and dimensions), and attaches receipt photos.
3. **Physical Cash-Count Reconciliation:** Periodically count physical notes and coins in the cash box, open **Reconcile cash count**, enter the counted total, and post any shortage/excess difference cleanly.
4. **Replenish Low Float:** When the fund drops below the **Low petty cash** alert threshold (e.g., 20% of float), record a **Replenishment** transfer to restore the imprest balance.

---

## Workflow 7: Windows Desktop Field Offline-to-Online Sync
**Who is involved:** Site Accountant / Cashier / Project Manager, Company Admin

1. **Initial Setup & Approval:** Install the Windows Desktop app, verify the **Server connection** (`/server`), sign in once on office LAN or Tailscale, and ask your Admin to approve your device on **Devices** with a unique voucher number prefix. Wait until **This device** shows **Offline ready**.
2. **Work Offline at Site:** Without internet, sign in with your cached password. The top bar displays **Working offline**. Record labour attendance, draft bills, material receipts, or (within role/approval limits) post petty cash or vouchers with your device prefix and attach receipt photos.
3. **Stay Within Offline Limits:** Reconnect and sync before Day 3 (reminder banner), Day 7 (posting blocked), and Day 14 (read-only lock).
4. **Resolve Any Sync Issues:** When reconnected, pending changes and attachments upload automatically. If any offline entry is rejected (e.g., dated in a month closed on the server), open **Sync issues**, review the reason, and click **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**.

---

## Workflow 8: Owner Multi-Company Review & Consolidation
**Who is involved:** Owner, Accountant

1. **Executive Overview:** Open **Owner dashboard** (`/owner-dashboard`), select one or more companies and date range, inspect the 8 KPI cards, and drill directly into any company's ledgers, ageing, cash position, or approvals.
2. **Record Inter-Company Transactions:** Open **Inter-company**, create a shared expense, loan, transfer, or charge between two group companies, submit for approval, and approve so linked vouchers post in both companies.
3. **Verify Group Account Mapping:** Open **Group account mapping** and confirm every company ledger is mapped to a Group report line (with inter-company ledgers mapped to elimination lines).
4. **Generate Consolidated Statements:** Open **Consolidated reports** and **Consolidated cash flow** to view side-by-side company columns, the **Eliminations** column (balancing inter-company entries to zero), and **Group total**, plus any inter-company mismatch alerts.
