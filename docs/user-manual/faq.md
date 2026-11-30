# Frequently Asked Questions (FAQ)

## General & Getting Started

### 1. Can I create my own account on the LedgerWorks sign-in page?
No. LedgerWorks is an invitation-only business application. Your Owner or Company Administrator must invite you from the **Users** screen. You will receive an email with a personal link to set your password and activate your account.

### 2. Why did my account get locked after entering the wrong password?
To protect your company's financial data, LedgerWorks temporarily locks sign-in after repeated failed password attempts. Wait 15 minutes and try again, or click **Forgot password?** on the sign-in screen to reset your password.

### 3. How do I change my password?
Sign out of LedgerWorks and click **Forgot password?** on the sign-in screen. Enter your email address, click **Send reset link**, open the link in your email, and enter a new password of at least 12 characters. Changing your password signs you out of all active devices.

### 4. What should I do if I lose my phone and cannot enter my Two-Step Verification code?
On the **Two-step verification** sign-in screen, click **Use a recovery code instead** and enter one of the 10 single-use recovery codes you saved during setup. If you no longer have your recovery codes, ask your administrator to reset your two-step verification.

### 5. Why do I not see the Company Switcher in the top bar?
The **Company Switcher** appears only if you have been granted access to **two or more companies**. If you belong to only one company, you are always inside that company's workspace when you open it from **Home**.

---

## Roles, Permissions & Approvals

### 6. Why can I see a screen or report, but I cannot see the "New" or "Edit" button?
Your permissions depend on your assigned role in that company. For example, a **Read-only Auditor** can view and export records everywhere but cannot create, edit, or post entries. Ask your Owner or Company Administrator if your role needs an update.

### 7. Why can a Project Manager only see certain projects?
By design, **Project Managers** are project-scoped and only see construction projects to which they are assigned as the manager or a project team member.

### 8. Why did a supplier bill or claim require two approvals instead of one?
Your Company Administrator can configure multi-step **Approval workflows** based on document type, project, or rupee threshold (for example, bills above ₹1,00,000 may require a second sign-off from a Company Administrator).

### 9. Can I approve a bill or claim that I submitted myself?
No. LedgerWorks enforces maker-checker separation: the person who submits a document cannot approve their own submission.

---

## Accounting, Payables & Receivables

### 10. Can I edit or delete a posted voucher, bill, or invoice?
No. Once posted, accounting documents are locked to preserve an accurate audit trail. To fix a mistake on a posted voucher, click **Reverse** to create an equal and opposite reversal entry, then create a corrected entry (or use **Create corrected copy**). For posted bills or invoices, issue a **Debit note** or **Credit note**.

### 11. Why does a subcontractor show both a Payable balance and a Receivable balance instead of one net balance?
LedgerWorks strictly separates Accounts Payable and Accounts Receivable on the **Party ledger** so advances, material recoveries, and bills are never silently hidden. To settle them against each other, create and post an approved **Party netting** document under **Party netting**.

### 12. Why does the system block me from posting a voucher dated last month?
The month has been soft-closed under **Period close**. Ask your Company Administrator to reopen the month with an audited reason, or use an approved late-entry request if applicable.

### 13. What does the yellow "Chartered accountant tax configuration sign-off is pending" banner mean?
It reminds your team that your company's GST tax codes and TDS rates have not yet been formally signed off by your Chartered Accountant under **Tax codes** or **TDS & summaries**. You can still enter and save bills and invoices while the banner is visible; once an Owner or Company Administrator records the CA sign-off, the banner disappears.

---

## Expenses, TA/DA & Construction Projects

### 14. Why does a TA/DA claim show a warning chip or block submission?
**Expense policies** can enforce maximum rupee limits per travel grade/expense type and require receipt uploads. If a required receipt is missing, submission is blocked until you attach and link the receipt. If an amount exceeds the policy ceiling, a visible policy flag warns the approver.

### 15. How do I settle an employee travel advance against a TA/DA claim?
First approve the employee's TA/DA claim, then settle the advance against the approved claim. LedgerWorks automatically computes whether the employee owes an unused cash return (if expenses were less than the advance) or is owed an additional reimbursement (if expenses exceeded the advance).

### 16. Why are some project expenses missing from the Billable costs invoicing screen?
Only costs marked **Billable** (and not already billed) appear in client billing selection. Costs flagged **Non-billable** or **Pending review** are excluded automatically so internal overheads are never accidentally billed to clients.

---

## Windows Desktop & Offline Mode

### 17. Can I use LedgerWorks without internet at a construction site?
Yes, using the **Windows Desktop Application** once your device has been approved under **Devices** and completed its initial sync (`Offline ready`). You can sign in offline, view records, and create drafts or site logs (plus post vouchers within your role and approval limits).

### 18. What happens if I stay offline for more than 3, 7, or 14 days?
To keep company books synchronized, LedgerWorks enforces configurable offline time limits:
- **After 3 days offline:** A reminder banner appears asking you to connect and sync.
- **After 7 days offline:** New offline posting is blocked (you can still save drafts or view data).
- **After 14 days offline:** The desktop app enters read-only mode until it reconnects and syncs with the server.

### 19. What happens if an entry I created offline is rejected when syncing?
It appears in **Sync issues** (`/sync-issues`) with the exact reason (for example, the accounting period was closed on the server while you were offline) and safe fix buttons such as **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**.
