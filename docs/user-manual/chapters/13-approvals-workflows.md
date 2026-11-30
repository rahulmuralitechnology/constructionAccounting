# Chapter 13: Approvals & Workflows

This chapter explains how organizations configure multi-step **Approval workflows** with monetary thresholds and how designated **Approvers** review, approve, return, or reject submitted items from the **Approval inbox**.

---

## 13.1 Configuring Approval Workflows

### Feature Name
Approval Workflows (`/c/:id/approval-workflows`)

### Purpose and Benefits
Enforces strong maker-checker controls by defining who must approve **Supplier bills**, **Client invoices**, **Office expenses**, **TA/DA claims**, **Party netting**, **Project variations**, and **Inter-company** entries—with optional monetary escalation limits.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Approval workflows** *(Manage: Owner, Company Administrator; View: all).*

### Prerequisites
- Users with appropriate roles (`Approver`, `Company Administrator`, `Owner`) already belong to the company ([Chapter 18](18-organization-administration.md)).

### Step-by-Step Instructions
1. Click **Approval workflows** in the left navigation drawer.
2. Select or review the workflow rule for a document type (for example, `Supplier bill` or `TA/DA claim`).
3. Configure the ordered approval steps—choosing the required **Role** (`Approver`, `Company Administrator`, `Owner`) and optional **Minimum/Maximum threshold (`₹`)** so high-value bills escalate automatically to senior management.
4. Save the workflow configuration.

![Screenshot 80: Configurable multi-step approval workflows and monetary escalation thresholds](../screenshots/080-approval-workflows.png)
*Screenshot 80: Configurable multi-step approval workflows and monetary escalation thresholds.*

### Expected Outcome
Every newly submitted document automatically enters the matching approval queue and notifies eligible approvers.

### Possible Errors and Solutions
- **Approval step rejected because no user holds that role:** Ensure at least one active company user is assigned that role (e.g., `Company Administrator` or `Approver`) under **Users**.

### Important Notes for Customers
- You can also configure per-user **Approval limit (`₹`)** caps on individual **Approver** accounts in **Users** ([Chapter 18](18-organization-administration.md)).

---

## 13.2 Approval Inbox & Decision Panel

### Feature Name
Approval Inbox (`/c/:id/approvals`)

### Purpose and Benefits
Gives **Approvers**, **Company Administrators**, and **Owners** a single unified queue to inspect every pending bill, invoice, expense, TA/DA claim, netting document, or project variation—complete with **Policy control flags** and attachments—and **Approve**, **Return**, or **Reject** with comments.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Approvals** *(Approve/Return/Reject: Owner, Company Administrator, Approver).*

### Prerequisites
- One or more documents have been submitted for approval.

### Step-by-Step Instructions
1. Click **Approvals** in the left navigation drawer (or click a pending-approval link from your Notification Bell).
2. Browse the **Approval inbox** grid. Pay special attention to any **Policy flags** column warning (for instance, a TA/DA claim exceeding grade caps).

![Screenshot 81: Approval inbox showing pending bills and claims with policy flags](../screenshots/081-approval-inbox.png)
*Screenshot 81: Approval inbox showing pending bills and claims with policy flags.*

3. Click any row in the **Approval inbox** to open the document detail and decision panel.
4. Inspect the line items, project/site tagging, tax calculations, uploaded receipt/bill attachments, and any policy alerts.
5. Enter optional **Comments** (mandatory when returning or rejecting) and click one of the three decision buttons:
   - **Approve:** Advances to the next step or marks the document `Approved` and ready for posting.
   - **Return:** Sends the document back to the preparer with your comments so they can correct and resubmit it.
   - **Reject:** Permanently declines the submission with your recorded reason.

![Screenshot 82: Document approval panel with Approve, Return, and Reject buttons](../screenshots/082-approval-decision-panel.png)
*Screenshot 82: Document approval panel with Approve, Return, and Reject buttons.*

### Expected Outcome
Your decision is stamped immediately into the document's **Record history**, and the preparer is notified. Approved items can then be posted by Accounting.

### Possible Errors and Solutions
- **"Approval amount exceeds your user approval limit":** Ask an Owner or a higher-limit Approver to review items above your configured rupee ceiling.
- **Cannot approve your own submission:** Maker-checker rules prevent the same user who created/submitted a document from approving it if another approver is required.

### Important Notes for Customers
- When returning a document for a missing receipt or wrong GST code, write a clear one-line comment so the preparer fixes it on the first try.
