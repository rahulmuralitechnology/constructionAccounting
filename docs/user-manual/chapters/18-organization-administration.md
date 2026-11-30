# Chapter 18: Organization Administration (Owner & Company Administrator)

This chapter explains the organization-level administration screens available strictly inside the LedgerWorks interface to **Owners** and **Company Administrators**: managing **Companies**, **Users & invitations**, **Registered Windows desktop devices**, and **Backups & recovery verification**.

> **Note:** Server installation, Docker host configuration, and command-line maintenance are IT administrator tasks outside this Customer User Manual. All controls documented below are performed directly inside your LedgerWorks browser or Desktop screen.

---

## 18.1 Managing Companies *(Owner Only)*

### Feature Name
Companies Master (`/companies`)

### Purpose and Benefits
Lets Business Owners create new legal entities (for example, adding a new SPV or sister infrastructure company), edit GSTIN/PAN/registered office details, or deactivate dormant entities while preserving historical records.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Companies** *(Owner role only).*

### Prerequisites
- Legal Name, Company Code, Entity Type, State/State Code, GSTIN/PAN, and primary contact info for the entity.

### Step-by-Step Instructions
1. Click **Companies** in the left navigation drawer.
2. Review the list of existing companies, codes, GSTINs, and active status.
3. Click **New company**, enter **Legal name**, **Company code** (short prefix such as `APEXB`), **Entity type**, **Currency (`INR`)**, **GSTIN**, **PAN**, **State**, and contact details, then save.
4. Click an existing company row anytime to update details or deactivate/reactivate the entity.

![Screenshot 98: Companies master list (Owner view) to create, edit, or deactivate companies](../screenshots/098-companies-admin.png)
*Screenshot 98: Companies master list (Owner view) to create, edit, or deactivate companies.*

### Expected Outcome
The new company becomes selectable in **Your companies** and the **Company Switcher**, with isolated accounting books ready for setup.

### Possible Errors and Solutions
- **Duplicate company code:** Choose a unique short company code (3–10 characters) not already assigned to another entity.

### Important Notes for Customers
- Remember to grant access on the **Users** screen so Accountants, Project Managers, and Approvers can view the newly added company.

---

## 18.2 Managing Users, Invitations & Role Assignments *(Owner & Company Administrator)*

### Feature Name
Users & Roles (`/users`, `/c/:id/users`)

### Purpose and Benefits
Controls who can access LedgerWorks, sends invitation links, assigns one of the **7 customer roles** per company, configures per-user **Approval limits (`₹`)**, assigns **Projects** (for Project Managers), resets MFA if a phone is lost, and deactivates departing employees immediately.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Users** *(Owner & Company Administrator).*

### Prerequisites
- Employee's full name, work email address, target company, and intended role.

### Step-by-Step Instructions
1. Click **Users** in the left navigation drawer to view all staff members, their companies, roles, MFA status, and active status.

![Screenshot 7: Users list page showing staff members and Invite user button](../screenshots/007-users-list.png)
*Screenshot 7: Users list page showing staff members and Invite user button.*

2. Click **Invite user**.
3. Enter **Full name**, **Email**, select the **Company**, select their **Role** (`Accountant`, `Project Manager`, `Approver`, `Cashier`, `Company Administrator`, `Read-only Auditor`, etc.), and optionally enter an **Approval limit** (`₹`).
4. Click **Send invitation**. LedgerWorks emails an onboarding link directly to your colleague ([Section 2.4](02-getting-started.md#24-accepting-your-invitation-first-time-registration)).

![Screenshot 8: Invite user dialog assigning company and role](../screenshots/008-invite-user-dialog.png)
*Screenshot 8: Invite user dialog assigning company and role.*

5. Click any user row later to add/remove company roles, update project assignments, **Reset MFA** if they lose their authenticator phone, or click **Deactivate** when someone leaves the organization.

### Expected Outcome
Access stays strictly aligned with job responsibilities, and deactivated users are blocked immediately from signing in or syncing offline.

### Possible Errors and Solutions
- **Company Administrator cannot assign `Owner` role:** Only an existing `Owner` can manage Owner-level privileges across the organization.

### Important Notes for Customers
- Assign **Monetary approval limits** to `Approver` accounts so larger bills escalate automatically to Company Administrators or Owners.

---

## 18.3 Registered Windows Desktop Devices & Offline Limits *(Owner & Company Administrator)*

### Feature Name
Registered Devices (`/devices`)

### Purpose and Benefits
Provides centralized security over every site/office Windows PC running LedgerWorks offline: Admins must approve each new device with a unique voucher **Number prefix** (`PC1`, `D10`, etc.), can revoke or remotely wipe lost laptops, and can configure **Offline time limits** (warning banner day, posting block day, and read-only enforcement).

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Devices** *(Owner & Company Administrator).*

### Prerequisites
- A staff member has installed the Windows Desktop app and connected to the server (registering a pending device).

### Step-by-Step Instructions
1. Click **Devices** in the left navigation drawer.
2. Locate newly registered pending devices, assign a unique short **Number prefix** (so offline vouchers never clash), and click **Approve**.
3. Review or adjust organization-wide **Offline limits** (such as reminder banner after **3 days** offline and posting lock after **7–14 days** without syncing).
4. If a site laptop is lost, stolen, or decommissioned, click **Revoke / Wipe**—the device is locked out immediately and its local encrypted database is wiped automatically on next contact.

![Screenshot 99: Registered Windows desktop devices and configurable offline time limits](../screenshots/099-devices-admin.png)
*Screenshot 99: Registered Windows desktop devices and configurable offline time limits.*

### Expected Outcome
Only approved company PCs can hold offline accounting copies, and every offline voucher carries a traceable device prefix.

### Possible Errors and Solutions
- **"Number prefix already in use":** Pick a distinct 2–4 character prefix per physical computer.

### Important Notes for Customers
- Remember to revoke/de-register old PCs before handing them over for hardware disposal or transfer.

---

## 18.4 Backups & Recovery Status Dashboard *(Owner Only)*

### Feature Name
Backups & Recovery (`/backups`)

### Purpose and Benefits
Gives Business Owners live transparency into backup health inside the UI—showing last completed backup timestamp, encrypted off-site/storage archiver health, Point-in-Time Recovery (PITR) window, and a one-click **Verify storage & archiver** button.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Backups & recovery** *(Owner role only).*

### Prerequisites
- Signed in as **Owner**.

### Step-by-Step Instructions
1. Click **Backups & recovery** in the left navigation drawer.
2. Review the status cards showing recent automated backup status, recovery window timestamps, and storage status.
3. Click **Verify storage & archiver** whenever you want a live health verification confirming database and document storage backups are reachable and healthy.

![Screenshot 100: Backups and recovery status dashboard (Owner view)](../screenshots/100-backups-recovery.png)
*Screenshot 100: Backups and recovery status dashboard (Owner view).*

### Expected Outcome
Business Owners get verified peace of mind directly inside LedgerWorks without asking IT staff for server reports.

### Possible Errors and Solutions
- **Verification warning shown:** Share the warning message with your IT/server administrator so they inspect storage disk space or archiver connectivity.

### Important Notes for Customers
- Keeping regular automated backups healthy protects both your financial ledger database and all uploaded party contracts and receipt attachments.
