# LedgerWorks — Complete Customer User Manual

**Application:** LedgerWorks Multi-Company Accounting & Construction Operations (Web & Windows Desktop)  
**Edition:** Complete Customer Documentation · **21 Chapters** · **106 Live Annotated Screenshots**  
**Currency & Date Conventions:** Indian Rupee (`₹` / INR) · `DD/MM/YYYY`

---

## Table of Contents

- Chapter 1: Introduction to LedgerWorks
- Chapter 2: Getting Started
- Chapter 3: Customer Dashboard & Navigation
- Chapter 4: Customer Profile, Security & Preferences
- Chapter 5: Core Accounting & Period Controls
- Chapter 6: Parties, Documents & Netting
- Chapter 7: Supplier Bills, Payables, Retention & Payments
- Chapter 8: Client Invoicing, Billable Costs & Customer Receipts
- Chapter 9: Expenses, TA/DA Claims, Advances & Petty Cash
- Chapter 10: Construction Projects & Site Operations
- Chapter 11: Cash, Banking & Reconciliation
- Chapter 12: GST, TDS & Tax Compliance
- Chapter 13: Approvals & Workflows
- Chapter 14: Financial, Operational & Group Reports
- Chapter 15: Bulk Import, Data Migration & Document Templates
- Chapter 16: Windows Desktop App & Offline Operations
- Chapter 17: Search, Notifications & In-App Help
- Chapter 18: Organization Administration (Owner & Company Administrator)
- Chapter 19: End-to-End Customer Workflows
- Chapter 20: Frequently Asked Questions (FAQ)
- Chapter 21: Troubleshooting & Support Information

---

# Chapter 1: Introduction to LedgerWorks

## 1.1 Purpose of LedgerWorks

LedgerWorks is a complete **multi-company accounting and construction operations application**. It is built specifically for construction, contracting, and infrastructure businesses that manage multiple legal entities, active construction sites, subcontractors, material inventories, employee travel expenses, and client billing.

Instead of keeping separate spreadsheets for site expenses, labour attendance, supplier bills, bank statements, and client invoices, LedgerWorks brings everything together in one secure system:

- Every operational entry—such as a supplier bill, site petty cash voucher, employee travel claim, or client invoice—automatically connects to your company's double-entry accounting books.
- Every company keeps completely separate financial records, tax registrations, and financial years, while group owners can view consolidated performance across all companies in real time.

---

## 1.2 Who Should Use This Application

LedgerWorks is designed for every business team member involved in accounting, site operations, approvals, cash handling, and financial review. Your administrator assigns you one of **seven built-in roles** for each company you can access:

| Role | Typical Team Member | What You Can Do |
| :--- | :--- | :--- |
| **Owner** | Business Owner / Managing Director | Full access across every company, Owner Dashboard, company setup, consolidated reports, year-end hard close, backups, user/device approvals. |
| **Company Administrator** | Finance Controller / Office Admin | Full access within assigned companies, user invitations and roles, desktop device approvals, approval workflows, period reopening. |
| **Accountant** | Accounts Executive / Senior Accountant | Record and post vouchers, supplier bills, client invoices, payments, receipts, bank reconciliations, GST/TDS reports, bulk imports, data migration. |
| **Project Manager** | Site Engineer / Project Lead | Manage assigned projects and sites, budgets, daily labour attendance, material receipts and issues, equipment hire, billable cost classification, and project reports. |
| **Approver** | Department Head / Project Director | Review pending bills, invoices, expenses, TA/DA claims, netting documents, and project variations; approve, reject, or return items with comments. |
| **Cashier** | Site Cashier / Accounts Assistant | Manage petty cash funds, record petty cash vouchers, upload receipt photos, perform cash-count reconciliations, record supplier payments and customer receipts. |
| **Read-only Auditor** | Internal or External Chartered Accountant | Inspect financial statements, ledgers, tax reports, migration reconciliations, and audit history; export reports to Excel, CSV, or PDF without modifying any data. |

> **Note on Project Access:** If your role is **Project Manager**, you only see and manage the specific construction projects assigned to you.

---

## 1.3 Key Benefits for Customers

- **One System for Accounting and Construction:** Track project budgets, material stock, labour attendance, subcontractor deductions, and financial statements (Trial Balance, Profit & Loss, Balance Sheet, Cash Flow) in one place.
- **Built-in Indian Compliance:** Native support for Indian Rupees (`₹`), `DD/MM/YYYY` dates, April–March financial years, CGST/SGST/IGST splits, TDS sections (such as 194C and 194J), and Chartered Accountant tax sign-off tracking.
- **Strict Maker-Checker Controls:** Configurable multi-step approvals, monetary approval limits, expense policy warnings, and an uneditable record change history (`Record history`) ensure accountability.
- **Separate Payables and Receivables:** Contractor bills and recoverable amounts are never silently netted together—you always see exact payable and receivable balances, with an explicit, approved **Party netting** document when both sides agree to offset.
- **Works Both Online and Offline:** Use the **Web Application** from any supported browser, or install the **Windows Desktop Application** at construction sites with intermittent internet to keep working offline and sync automatically when reconnected.

---

## 1.4 Overview of Available Services and Features

LedgerWorks organizes its capabilities into clear, role-based areas:

1. **Access & Account Security:** Invitation-based onboarding, password reset via email, optional or mandatory Two-Step Verification (authenticator app + recovery codes), and single-device or all-device sign-out.
2. **Home, Navigation & Owner Dashboard:** Instant company switching, global search (`Ctrl+K` / `Cmd+K`), live notification alerts, and an executive Owner Dashboard with multi-company KPIs and drill-downs.
3. **Core Accounting:** Hierarchical Chart of Accounts, Indian Financial Years, automatic voucher numbering, double-entry vouchers, one-click reversals, opening balances, cost dimensions, monthly soft close, and year-end hard close.
4. **Parties & Netting:** Six party types (Customer, Supplier, Subcontractor, Labour Contractor, Employee, Other), duplicate warnings, contract/tax document storage, party ledgers, and explicit AP/AR netting.
5. **Payables & Receivables:** Supplier bills with TDS and subcontractor deductions, debit notes, recurring bill templates, supplier payments, retention tracking, client invoices, credit notes, customer receipt allocation, and billable cost billing (exact-cost, cost-plus, agreed-rate, milestone).
6. **Expenses, TA/DA & Petty Cash:** Categorized office expenses, TA/DA claims (actual bills or fixed daily/km rates) with receipt upload/camera capture, policy controls, employee advances and settlements, reimbursements, and petty cash imprest management with cash-count reconciliation.
7. **Construction Projects:** Project & site setup, category budgets, labour attendance & contractor bills, material goods receipts (GRN) & site issues, equipment hire, variations/change orders, Budget vs. Actual variance, and project profitability.
8. **Banking & Tax:** Cash/bank accounts, transfers, cheque register, CSV/Excel bank statement import and reconciliation, GST & TDS configuration, CA tax sign-off, and tax reports.
9. **Reporting, Import & Desktop Offline:** Standard & consolidated financial statements with Excel/CSV/PDF exports and print templates, bulk CSV/Excel imports, Tally XML / Excel data migration, Windows Desktop offline sync, Sync Issues Inbox, and in-app Help Centre.

---

# Chapter 2: Getting Started

This chapter explains how to open LedgerWorks, understand system requirements, accept an invitation, sign in for the first time, use Two-Step Verification, reset a forgotten password, and sign out safely.

---

## 2.1 How to Access LedgerWorks

LedgerWorks is available in two forms:

1. **Web Application:** Open a supported web browser and go to your organization's LedgerWorks address (for example, `https://localhost:8443` in office or the link shared by your Company Administrator).
2. **Windows Desktop Application:** Installed on office or construction-site Windows computers for staff who need to work offline when site internet is unavailable. (See [Chapter 16](chapters/16-windows-desktop-offline.md) for Desktop setup and offline sync.)

> **Note:** LedgerWorks does **not** have a public self-registration form. For security, only an **Owner** or **Company Administrator** inside your organization can invite new staff members and assign their company roles.

---

## 2.2 System Requirements

| Requirement | Web Application | Windows Desktop Application |
| :--- | :--- | :--- |
| **Operating System** | Windows 10/11, macOS, Linux, Android, or iOS | Windows 10 or Windows 11 (64-bit) |
| **Browser** | Current version of Google Chrome, Microsoft Edge, Mozilla Firefox, or Safari | Built-in Desktop window (no separate browser required) |
| **Screen Resolution** | 1280 × 800 or higher recommended; responsive mobile layout supported at 390 × 844+ | 1280 × 800 or higher recommended |
| **Network** | Active connection to your company server | Initial connection required to sync; works offline afterwards within your company's offline limit |

---

## 2.3 Navigation Overview

Once signed in, you will always see three consistent areas:

- **Top Toolbar:** Shows your active connection status, **Global search** (`Ctrl+K` / `Cmd+K`), **Notification bell**, and the **Company Switcher** (if you work in more than one company).
- **Left Navigation Drawer:** Divided into your **Active Company Menu** (accounting, parties, bills, invoices, expenses, projects, banking, tax, reports) and the **Group Menu** (Home, Search, Notifications, Organization & Security links).
- **Main Workspace:** Displays the selected list, form, dashboard, or report.

---

## 2.4 Accepting Your Invitation (First-Time Registration)

Before you can sign in for the first time, your **Owner** or **Company Administrator** creates your account and sends an invitation email from the **Users** screen.

**Step 1:** Open the invitation email sent by LedgerWorks and click the **Accept invitation** link.

**Step 2:** On the **Accept your invitation** page, enter your chosen **Password** (minimum **12 characters**). Use a strong mix of letters, numbers, and symbols.

**Step 3:** Enter the same password again in **Confirm password**.

**Step 4:** Click **Accept invitation**.

![Screenshot 9: Accept your invitation screen to choose your password](screenshots/009-accept-invite.png)
*Screenshot 9: Accept your invitation screen to choose your password.*

**Expected Outcome:** Your account is activated, your companies and roles are linked automatically, and LedgerWorks signs you in or directs you to the Sign-In page.

> **Important Note:** Invitation links expire after a short period for security. If your link has expired, ask your Company Administrator to resend your invitation from **Users**.

---

## 2.5 Signing In to LedgerWorks

**Step 1:** Open the LedgerWorks Web URL in your browser (or launch the LedgerWorks Windows Desktop app). The **Sign in to LedgerWorks** screen appears.

![Screenshot 1: LedgerWorks Sign-In Page](screenshots/001-login-page.png)
*Screenshot 1: LedgerWorks Sign-In Page.*

**Step 2:** Enter your registered work email address in the **Email** field and your password in the **Password** field.

![Screenshot 2: Entering your registered Email and Password](screenshots/002-login-credentials.png)
*Screenshot 2: Entering your registered Email and Password.*

**Step 3:** Click the **Sign in** button.

![Screenshot 3: Clicking the Sign in button to access your account](screenshots/003-login-signin-button.png)
*Screenshot 3: Clicking the Sign in button to access your account.*

**Step 4 (If Two-Step Verification Is Turned On):** If you have enabled Two-Step Verification (see [Chapter 4](chapters/04-account-security-preferences.md)), LedgerWorks displays the **Two-step verification** challenge. Open your authenticator app, enter the **6-digit code** in **Authentication code** (or switch to a single-use recovery code if you do not have your phone), and submit.

![Screenshot 14: Two-step verification challenge during sign-in](screenshots/014-mfa-challenge.png)
*Screenshot 14: Two-step verification challenge during sign-in.*

**Expected Outcome:** You land on your **Home** screen showing **Your companies** and your assigned role in each company.

---

## 2.6 Forgot Password and Password Reset

If you forget your password—or need to change your current password—use the self-service email reset flow.

**Step 1:** On the **Sign in to LedgerWorks** page, click the **Forgot password?** link below the form.

**Step 2:** Enter your registered **Email** address and click **Send reset link**.

![Screenshot 5: Forgot password screen with Send reset link highlighted](screenshots/005-forgot-password.png)
*Screenshot 5: Forgot password screen with Send reset link highlighted.*

**Step 3:** Open your email inbox, find the LedgerWorks reset email, and click the password reset link.

**Step 4:** On the **Choose a new password** screen, enter your **New password** (at least 12 characters) and repeat it in **Confirm new password**.

**Step 5:** Click **Set new password**.

![Screenshot 6: Choose a new password screen opened from your email reset link](screenshots/006-reset-password.png)
*Screenshot 6: Choose a new password screen opened from your email reset link.*

**Expected Outcome:** Your old password stops working immediately, any existing sessions are cleared for safety, and you can sign in with your new password.

> **Tip:** Password reset links are single-use and time-limited. If you receive an "Invalid or expired link" message, return to **Forgot password?** and request a fresh link.

---

## 2.7 Signing Out Safely

Always sign out when stepping away from a shared office computer.

**Step 1:** Click **Home** in the left navigation drawer (or go directly to `/home`).

**Step 2:** Choose one of the two sign-out options:
- Click **Sign out** to end only your current browser or desktop session.
- Click **Sign out of all devices** if you left LedgerWorks signed in on another computer or lost a device.

![Screenshot 4: Home screen with Sign out and Sign out of all devices buttons](screenshots/004-home-signout.png)
*Screenshot 4: Home screen with Sign out and Sign out of all devices buttons.*

**Expected Outcome:** You are signed out immediately and returned to the **Sign in to LedgerWorks** screen.

---

# Chapter 3: Customer Dashboard & Navigation

This chapter shows how to navigate your **Home** landing screen, switch between companies, use the toolbar quick actions, work on mobile screens, and use the **Owner Dashboard** (for Owners).

---

## 3.1 Your Home Screen (`Your companies`)

Immediately after signing in, LedgerWorks displays your **Home** page (`/home`).

- You see a personalized welcome heading along with your name, email address, and **Your companies** list.
- Each company card shows the **Company Legal Name**, **Company Code**, and your **assigned role** in that company (such as `Accountant`, `Project Manager`, `Approver`, `Cashier`, `Company Administrator`, `Owner`, or `Read-only Auditor`).
- On the **Windows Desktop Application**, the Home screen also displays the **This device** card showing your offline sync readiness (covered in [Chapter 16](chapters/16-windows-desktop-offline.md)).

**Step 1:** Review the list under **Your companies**.

**Step 2:** Click the company you want to work in.

![Screenshot 15: Home screen displaying Your companies and assigned roles](screenshots/015-home-companies.png)
*Screenshot 15: Home screen displaying Your companies and assigned roles.*

**Expected Outcome:** LedgerWorks opens that company's workspace and loads all company-scoped menus in the left navigation drawer.

---

## 3.2 Left Navigation Drawer & Company Switcher

Once you enter a company, you do not need to go back to **Home** to change screens or change companies.

### Using the Left Navigation Drawer
- **Desktop (`1280px+`):** The left navigation drawer remains pinned open on the left side of the screen.
- **Active Company Menu:** Shows modules scoped to your currently selected company (Accounting, Banking, Parties, Bills, Invoices, Expenses, Projects, Tax, Reports, Imports).
- **Group Menu:** Appears below the company links and holds cross-company tools (**Home**, **Search**, **Notifications**, **Inter-company**, **Help centre**, **About**, **Security settings**, plus Owner/Admin tools if your role grants them).

### Switching Companies Anytime
- Look at the top-right corner of the screen for the **Current company** selector.
- Click it and choose another company you belong to. LedgerWorks immediately switches to that company's books while keeping your current screen type when applicable.

![Screenshot 16: Company workspace showing Left Navigation Drawer and Company Switcher](screenshots/016-sidebar-company-switcher.png)
*Screenshot 16: Company workspace showing Left Navigation Drawer and Company Switcher.*

---

## 3.3 Top Toolbar Quick Actions & Status Indicators

At the top of every screen, the toolbar gives you one-click access to:

1. **Global search (`Ctrl+K` / `Cmd+K`):** Opens an instant search popup across ledgers, parties, vouchers, bills, invoices, and projects.
2. **Notification bell:** Displays a numeric badge when active alerts need attention (overdue bills, overdue invoices, pending approvals, low petty cash, or project budget warnings). Click it for a quick summary or to open the full **Notifications & alerts** centre.
3. **Desktop / Connection Status Badges *(when applicable)*:** On the Windows Desktop app, status chips show `Office LAN`, `Tailscale`, `Working offline`, `N pending change(s)`, or `N sync issue(s)`. Auditors using a remote tunnel see a `Read-only tunnel` indicator.

![Screenshot 17: Top toolbar with Global search (Ctrl+K) and Notification bell](screenshots/017-topbar-search-notifications.png)
*Screenshot 17: Top toolbar with Global search (Ctrl+K) and Notification bell.*

---

## 3.4 Working on Mobile & Tablet Screens

If you open LedgerWorks on a phone or small tablet (for example at a construction site to submit a TA/DA claim or snap a receipt photo), the interface adapts automatically:

- The left navigation drawer collapses cleanly so tables and forms have full screen width.
- Tap the **`☰` Open navigation** button in the top-left corner whenever you need to switch screens.

![Screenshot 21: Responsive mobile layout (390×844) with navigation drawer toggle](screenshots/021-mobile-responsive-view.png)
*Screenshot 21: Responsive mobile layout (390×844) with navigation drawer toggle.*

---

## 3.5 Owner Dashboard (Multi-Company Executive View)

> **Access:** Available to users with the **Owner** role.

The **Owner dashboard** (`/owner-dashboard`) brings together financial health, cash position, overdue items, pending approvals, and project budgets across all companies in one executive overview.

### Viewing Group KPI Summary Cards

**Step 1:** Click **Owner dashboard** in the left navigation drawer (Group Menu).

**Step 2:** Use the **Company filter** and **Date range** controls at the top if you want to focus on specific entities or a specific financial period.

**Step 3:** Review the **8 summary KPI cards**, covering Total Cash & Bank, Receivables, Payables, Revenue, Expenses, Net Profit, Pending Approvals, and Budget Variance.

![Screenshot 18: Owner dashboard filters and 8 group KPI summary cards](screenshots/018-owner-dashboard-kpis.png)
*Screenshot 18: Owner dashboard filters and 8 group KPI summary cards.*

### Drilling Down by Company & Pending Items

**Step 4:** Scroll down to the **By company** table to compare cash, receivables, payables, and profit side by side for every company. Click any company name to open that company's workspace directly.

**Step 5:** Review the **Pending items** and **Project summary** panels below to spot overdue bills, approval queues, or over-budget construction sites immediately.

![Screenshot 19: Owner dashboard By company drill-down table and Pending items](screenshots/019-owner-dashboard-companies.png)
*Screenshot 19: Owner dashboard By company drill-down table and Pending items.*

**Expected Outcome:** Owners can spot cash bottlenecks, overdue receivables, approval backlogs, or construction budget overruns across the entire organization in seconds.

---

# Chapter 4: Customer Profile, Security & Preferences

This chapter explains how to inspect your user profile and company role assignments, protect your account with **Two-Step Verification (MFA)**, save recovery codes, manage your notification preferences, and understand how password or name changes work.

---

## 4.1 Viewing Your Profile & Company Assignments

LedgerWorks does not expose a self-service "Edit profile" screen—your name, email address, and company role permissions are controlled centrally by your **Owner** or **Company Administrator** to preserve audit integrity.

1. Click **Home** (`/home`) in the left navigation drawer.
2. At the top of the page, check your **Display Name** and **Email address**.
3. Under **Your companies**, check every company you can access and your exact **Role** (and monetary **Approval limit**, if applicable).

> **Need to change your name, email, or role?** Contact your **Owner** or **Company Administrator**. They can update your user details and company roles from the **Users** screen (see [Chapter 18](chapters/18-organization-administration.md)).

> **Need to change your password?** LedgerWorks uses verified email reset tokens instead of an in-session password form. Sign out and use **Forgot password?** on the Sign-In page as shown in [Section 2.6](chapters/02-getting-started.md#26-forgot-password-and-password-reset).

---

## 4.2 Enabling Two-Step Verification (TOTP MFA)

Two-Step Verification adds an extra layer of protection so someone who guesses or steals your password still cannot sign in without your phone's authenticator code. Your organization can also require MFA for sensitive roles such as Owner, Company Administrator, or Accountant.

### Setting Up an Authenticator App

**Step 1:** Click **Security settings** (`/security`) in the left navigation drawer (Group Menu).

**Step 2:** Verify that **Two-step verification** currently shows `Off`, then click **Set up two-step verification**.

![Screenshot 10: Security settings page before enabling Two-step verification](screenshots/010-security-mfa-off.png)
*Screenshot 10: Security settings page before enabling Two-step verification.*

**Step 3:** Open an authenticator app on your phone (such as Google Authenticator, Microsoft Authenticator, or Authy) and scan the **QR code** displayed on screen (or copy the **Setup key** manually into your app).

**Step 4:** Enter the **6-digit code** currently shown in your authenticator app into the **6-digit code** field, then click **Turn on**.

![Screenshot 11: Scanning the QR code and entering the 6-digit authenticator code](screenshots/011-security-mfa-qr.png)
*Screenshot 11: Scanning the QR code and entering the 6-digit authenticator code.*

### Saving Your 10 Single-Use Recovery Codes

**Step 5:** LedgerWorks immediately generates **10 single-use recovery codes**. Print them, write them down, or store them in a secure password manager in case you lose or replace your phone.

**Step 6:** Click **I have saved my recovery codes**.

![Screenshot 12: Saving your 10 single-use recovery codes safely](screenshots/012-security-recovery-codes.png)
*Screenshot 12: Saving your 10 single-use recovery codes safely.*

**Step 7:** Confirm that the **Security settings** screen now displays **On** next to Two-step verification.

![Screenshot 13: Security settings showing Two-step verification active](screenshots/013-security-mfa-on.png)
*Screenshot 13: Security settings showing Two-step verification active.*

**Expected Outcome:** From your next sign-in onward, LedgerWorks prompts you for a 6-digit code (or one unused recovery code) after verifying your password (see Screenshot 14 in [Chapter 2](chapters/02-getting-started.md)).

### Turning Off or Resetting MFA
- You can turn off Two-Step Verification directly on `/security` by confirming with a valid code—unless your organization policy marks your role as requiring MFA.
- If you lose both your authenticator phone and all recovery codes, contact your **Owner** or **Company Administrator** to reset your MFA from **Users**.

---

## 4.3 Remote Access Channels *(Owner View)*

If you hold the **Owner** role, **Security settings** (`/security`) also displays the **Remote access** card showing which remote connection channels (such as Office LAN, Tailscale private network, or Read-only auditor access) are configured for your server.

![Screenshot 20: Security settings page showing Remote access channels (Owner view)](screenshots/020-owner-remote-access.png)
*Screenshot 20: Security settings page showing Remote access channels (Owner view).*

---

## 4.4 Managing Alert & Email Preferences

Every user can control which alerts appear in the Notification Centre, whether email notifications are enabled, and the percentage threshold for low petty cash warnings.

**Step 1:** Click **Notifications** in the left navigation drawer (or click **Open notification centre** from the top-right bell icon).

**Step 2:** Switch to the **Alert settings** tab.

**Step 3:** Choose your preferences:
- Toggle individual alert categories (**In-app** or **Email**).
- Adjust **Low petty cash threshold (%)** (for example, `20` means an alert fires whenever a petty cash fund falls below 20% of its authorized float).

**Step 4:** Save your alert settings.

![Screenshot 23: Alert settings tab for toggling in-app/email alerts and low petty cash threshold](screenshots/023-alert-settings.png)
*Screenshot 23: Alert settings tab for toggling in-app/email alerts and low petty cash threshold.*

**Expected Outcome:** Your notification bell, Notification Centre, and email digests reflect your chosen alert rules immediately. (See [Chapter 17](chapters/17-search-notifications-help.md) for viewing active alerts and sending an email digest.)

---

# Chapter 5: Core Accounting & Period Controls

This chapter covers every foundational accounting module in LedgerWorks: **Chart of accounts**, **Ledgers**, **Cost dimensions**, **Opening balances**, **Voucher numbering**, **Double-entry vouchers & reversals**, **Monthly period close**, and **Financial years**.

---

## 5.1 Chart of Accounts

### Feature Name
Chart of Accounts (`/c/:id/chart`)

### Purpose and Benefits
Organizes all accounts of a company into standard accounting groups (**Assets**, **Liabilities**, **Equity**, **Income**, **Expenses**) and nested sub-groups so every transaction rolls up cleanly into your Trial Balance, Profit & Loss, and Balance Sheet.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Chart of accounts** *(View: all company users; Create/Edit groups & ledgers: Owner, Company Administrator, Accountant).*

### Prerequisites
- You have opened the target company from **Home** or the **Company Switcher**.

### Step-by-Step Instructions
1. Click **Chart of accounts** in the left navigation drawer.
2. Expand or browse the tree of parent groups (`Assets`, `Liabilities`, `Equity`, `Income`, `Expenses`) and nested sub-groups (`Current Assets`, `Trade Payables`, `Direct Construction Costs`, etc.).
3. Click **New ledger** (or **New group**) to add an account under the selected group.
4. Enter the ledger name, select its parent group, configure any bank/tax behavior if applicable, and save.

![Screenshot 26: Chart of accounts showing hierarchical ledger groups and actions](screenshots/026-chart-of-accounts.png)
*Screenshot 26: Chart of accounts showing hierarchical ledger groups and actions.*

### Expected Outcome
The new group or ledger appears immediately in your Chart of Accounts and becomes available in voucher, bill, invoice, and report drop-downs.

### Possible Errors and Solutions
- **"Ledger cannot be deleted because transactions exist":** Ledgers with posted entries cannot be deleted; mark the ledger inactive instead or transfer balances via a Journal voucher.

### Important Notes for Customers
- You can import dozens of ledgers at once using **Bulk import** (see [Chapter 15](chapters/15-import-migration-templates.md)).

---

## 5.2 Ledgers & Ledger Statements

### Feature Name
Ledgers List & Ledger Detail (`/c/:id/ledgers`, `/c/:id/ledgers/:ledgerId`)

### Purpose and Benefits
Shows every ledger's live debit or credit balance in one searchable table and lets you drill down into every posted voucher line with a running balance.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Ledgers** *(View: all company users; Create/Edit/Delete: Owner, Company Administrator, Accountant).*

### Prerequisites
- At least one ledger exists in your company.

### Step-by-Step Instructions
1. Open **Ledgers** from the left navigation drawer.
2. Use the search box or filter controls to locate a ledger (for example, `HDFC Bank — Main Current`).

![Screenshot 27: Company ledgers list with live debit/credit balances](screenshots/027-ledgers-list.png)
*Screenshot 27: Company ledgers list with live debit/credit balances.*

3. Click any row in the **Ledgers** grid to open that ledger's detailed statement.
4. Review the date range, opening balance, voucher numbers, narrations, Debit (`Dr`), Credit (`Cr`), and running balance.

![Screenshot 28: Individual ledger view showing transaction entries and running balance](screenshots/028-ledger-detail.png)
*Screenshot 28: Individual ledger view showing transaction entries and running balance.*

### Expected Outcome
You see the exact audit-ready movement and running balance of any account, with direct links back to source vouchers.

### Possible Errors and Solutions
- **Ledger shows zero balance unexpectedly:** Check the active **Financial year** or date filter at the top of the ledger detail view.

### Important Notes for Customers
- Amounts in tables are formatted in Indian Rupees (`₹`) and right-aligned for easy visual checking.

---

## 5.3 Cost Allocation Dimensions

### Feature Name
Cost Dimensions (`/c/:id/dimensions`)

### Purpose and Benefits
Lets you tag transactions with **Sites**, **Departments**, **Cost codes**, and **Cost centres** so management can slice expenses and project costs beyond standard Chart of Accounts ledgers.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Cost dimensions** *(Manage: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- An open company workspace.

### Step-by-Step Instructions
1. Click **Cost dimensions** in the left navigation drawer.
2. Select the dimension tab or category you want to maintain (**Site**, **Department**, **Cost code**, or **Cost centre**).
3. Click **New** (for example, **New cost centre**), enter the code and name, and save.

![Screenshot 29: Cost allocation dimensions (Sites, Departments, Cost codes, Cost centres)](screenshots/029-cost-dimensions.png)
*Screenshot 29: Cost allocation dimensions (Sites, Departments, Cost codes, Cost centres).*

### Expected Outcome
Dimension tags appear as selectable fields on voucher lines, supplier bills, office expenses, and project entries.

### Possible Errors and Solutions
- **Duplicate dimension code error:** Each code must be unique within its dimension type; pick a distinct code such as `CC-HO` or `DEPT-PROC`.

### Important Notes for Customers
- Deactivating an unused dimension hides it from new entries without altering historical reports.

---

## 5.4 Opening Balances

### Feature Name
Opening Balances (`/c/:id/opening-balances`)

### Purpose and Benefits
Captures starting debit and credit balances for each ledger when setting up a company or migrating from an earlier accounting system.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Opening balances** *(Save: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- Your company's opening **Financial year** exists and is open.
- Your Chart of Accounts ledgers have been created.

### Step-by-Step Instructions
1. Click **Opening balances** in the left navigation drawer.
2. Enter the opening **Debit (`Dr`)** or **Credit (`Cr`)** amount for each applicable ledger (Assets/Expenses normally Debit; Liabilities/Equity/Income normally Credit).
3. Watch the live totals at the bottom: **Total Debit must equal Total Credit** (`Difference = ₹0.00`).
4. Click **Save** once the difference is zero.

![Screenshot 30: Opening balances screen showing balanced debit and credit totals](screenshots/030-opening-balances.png)
*Screenshot 30: Opening balances screen showing balanced debit and credit totals.*

### Expected Outcome
LedgerWorks records the opening balances and immediately reflects them in your **Trial balance**, **Balance sheet**, and **Ledger detail** screens.

### Possible Errors and Solutions
- **"Opening balances do not balance":** Review any non-zero difference at the bottom and adjust the missing ledger entry (or check if an Equity / Retained Earnings balance was omitted).

### Important Notes for Customers
- You can also upload large opening balance sheets using **Bulk import** or **Data migration** ([Chapter 15](chapters/15-import-migration-templates.md)).

---

## 5.5 Voucher Numbering Rules

### Feature Name
Voucher Numbering (`/c/:id/voucher-numbering`)

### Purpose and Benefits
Controls automatic sequential voucher prefixes and zero-padding per voucher type (`Journal`, `Payment`, `Receipt`, `Contra`/`Transfer`, etc.) and financial year so your voucher numbers follow your CA's preferred series.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Voucher numbering** *(Edit: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- At least one Financial Year exists.

### Step-by-Step Instructions
1. Click **Voucher numbering** in the left navigation drawer.
2. Select the **Financial year** you want to configure.
3. For each voucher type, set the **Prefix** (for example, `JV/26-27/`), **Padding width**, and starting number, then save.

![Screenshot 31: Voucher numbering rules per voucher type and financial year](screenshots/031-voucher-numbering.png)
*Screenshot 31: Voucher numbering rules per voucher type and financial year.*

### Expected Outcome
Every newly posted voucher receives the next sequential number in that series automatically (on the Windows Desktop offline app, your approved device prefix is included so offline vouchers never collide).

### Possible Errors and Solutions
- **Prefix change rejected after posting:** Numbering format changes are restricted once vouchers have already been posted in that year to prevent numbering gaps.

### Important Notes for Customers
- Sequential automatic numbering simplifies statutory audit checks and avoids duplicate voucher references.

---

## 5.6 Double-Entry Vouchers, Reversals & Audit History

### Feature Name
Vouchers (`/c/:id/vouchers`, `/c/:id/vouchers/new`, `/c/:id/vouchers/:voucherId`)

### Purpose and Benefits
Lets accountants record manual **Journal**, **Payment**, **Receipt**, and **Adjustment** double-entry vouchers with cost dimensions and attachments, safely reverse mistakes without silent edits, and inspect the permanent **Record history**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Vouchers** *(Create/Post/Reverse: Owner, Company Administrator, Accountant; View/History: all).*

### Prerequisites
- The transaction date falls inside an **open** monthly accounting period.

### Step-by-Step Instructions

#### Creating and Posting a Voucher
1. Click **Vouchers** in the left navigation drawer, then click **New voucher** (or go to `/c/:id/vouchers/new`).
2. Select the **Voucher type** (`Journal`, `Receipt`, `Payment`, or `Adjustment`), enter the **Date**, **Reference**, and **Narration**.
3. Add two or more line items: choose the **Ledger**, optional **Party** or **Project / Cost dimensions**, and enter **Debit** or **Credit** amounts.
4. Verify that **Total Debit equals Total Credit** in the live balance summary, then click **Post voucher** (or save as Draft first).

![Screenshot 32: New double-entry voucher form with line items, dimensions, and live balance check](screenshots/032-voucher-new.png)
*Screenshot 32: New double-entry voucher form with line items, dimensions, and live balance check.*

#### Inspecting, Reversing, Printing & Viewing Record History
5. From the **Vouchers** list, click any posted voucher row to open its detail view.
6. Review the debit/credit lines and scroll to **Record history** to see who created and posted the entry and when.
7. If an error was discovered after posting, click **Reverse** (never silently delete a posted voucher) to post an equal-and-opposite reversal entry, or click **Print** for a formatted voucher PDF.

![Screenshot 33: Posted voucher detail with Reverse / Print actions and Record history](screenshots/033-voucher-detail-history.png)
*Screenshot 33: Posted voucher detail with Reverse / Print actions and Record history.*

### Expected Outcome
The posted voucher updates all affected ledgers, financial reports, and party/project balances immediately, with an immutable audit trail.

### Possible Errors and Solutions
- **"Vouchers must be balanced before posting":** Total Debits and Total Credits do not match. Check the difference indicator at the bottom of the line-items table.
- **"Selected date is in a closed period":** Pick a date in an open month or ask your Owner/Company Administrator to reopen the period briefly.

### Important Notes for Customers
- Posted vouchers cannot be edited in place; always use **Reverse** and optionally create a corrected copy so auditors can trace every correction.

---

## 5.7 Monthly Period Close

### Feature Name
Monthly Period Close (`/c/:id/period-close`)

### Purpose and Benefits
Provides a guided **5-point readiness checklist** before locking a month (`Soft close`), protecting finalized monthly numbers from accidental backdated edits while allowing controlled admin reopen if required.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Period close** *(Close/Reopen month: Owner, Company Administrator; View checklist: Accountant, Auditor, etc.).*

### Prerequisites
- Monthly bookkeeping for that period is complete.

### Step-by-Step Instructions
1. Click **Period close** in the left navigation drawer.
2. Select the **Month** you want to review.
3. Check the 5 readiness items displayed on screen (for example: draft vouchers, pending approvals, unposted bills, unreconciled bank lines, unallocated items). Resolve any flagged items first.
4. Click **Close month** to lock the period. *(If you later need to post an adjustment, a Company Administrator or Owner can click **Reopen month** and provide a mandatory audit reason.)*

![Screenshot 34: Monthly period close screen with 5-point readiness checklist](screenshots/034-period-close.png)
*Screenshot 34: Monthly period close screen with 5-point readiness checklist.*

### Expected Outcome
Once a month is closed, no user can backdate or post new entries into that month unless it is formally reopened with an audited reason.

### Possible Errors and Solutions
- **Checklist warning prevents hasty closing:** Open the listed pending items via the direct links shown in the checklist, clear or defer them, and re-run **Close month**.

### Important Notes for Customers
- Always verify bank reconciliations and approvals before soft-closing a month.

---

## 5.8 Financial Years & Year-End Hard Close

### Feature Name
Financial Years (`/c/:id/financial-years`)

### Purpose and Benefits
Manages Indian April–March (or custom) financial years, displays all 12 monthly period statuses at a glance, and lets the **Owner** perform a permanent **year-end hard close** once statutory audits finish.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Financial years** *(Create FY: Owner, Company Administrator, Accountant; Year-end Hard Close: Owner only).*

### Prerequisites
- For year-end hard close, all 12 months in that financial year should be reconciled and approved by your Chartered Accountant.

### Step-by-Step Instructions
1. Click **Financial years** in the left navigation drawer.
2. Inspect the list of financial years and their 12 monthly status badges (`Open`, `Soft closed`, `Hard closed`).
3. To start a new accounting year, click **New financial year**, verify the start/end dates (for example, `01/04/2026` to `31/03/2027`), and save.
4. When annual accounts are finalized and audited, an **Owner** can click **Close year** to roll profit/loss balances into Retained Earnings and permanently lock that financial year.

![Screenshot 35: Financial years and 12 monthly periods with year-end hard close option](screenshots/035-financial-years.png)
*Screenshot 35: Financial years and 12 monthly periods with year-end hard close option.*

### Expected Outcome
Opening balances roll cleanly into the next financial year and historical audited books remain permanently protected.

### Possible Errors and Solutions
- **Cannot close year while months remain open or pending:** Complete monthly closes for all 12 periods first.

### Important Notes for Customers
- A **Hard close** is final. Run and archive your annual Trial Balance, Profit & Loss, Balance Sheet, and Tax Reports before clicking **Close year**.

---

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

![Screenshot 36: Parties directory showing Customers, Suppliers, Subcontractors, Labour, and Employees](screenshots/036-parties-list.png)
*Screenshot 36: Parties directory showing Customers, Suppliers, Subcontractors, Labour, and Employees.*

4. Enter the **Party code**, **Name**, **Party type**, **GSTIN**, **PAN**, **Default TDS section** (if applicable), contact phone/email, and address.
5. Watch for any **duplicate warning alert** as you leave the Name, PAN, GSTIN, or Phone field—LedgerWorks automatically checks for fuzzy matches against existing parties so you do not accidentally create the same vendor twice.
6. Click **Save party**.

![Screenshot 37: Party creation form with fuzzy duplicate warning alert](screenshots/037-party-form-duplicate.png)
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

![Screenshot 38: Party ledger showing separate Payable and Receivable balances (never auto-offset)](screenshots/038-party-ledger-separate.png)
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

![Screenshot 39: Party document storage section with uploaded contract and download link](screenshots/039-party-documents.png)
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

![Screenshot 40: Posted AP/AR netting document linking settled payable and recoverable items](screenshots/040-party-netting-detail.png)
*Screenshot 40: Posted AP/AR netting document linking settled payable and recoverable items.*

### Expected Outcome
Both the linked payable bill balance and receivable invoice/item balance decrease by the netted amount, leaving a clear approved accounting paper trail.

### Possible Errors and Solutions
- **"Total payable and receivable amounts must match":** Adjust the allocated offset amounts so both sides equal the smaller agreed settlement amount.

### Important Notes for Customers
- You can inspect all netting documents in **Record history** or reverse/void draft entries before posting if settlement terms change.

---

# Chapter 7: Supplier Bills, Payables, Retention & Payments

This chapter explains how to record and post supplier and subcontractor bills (including GST, TDS withholding, and retention), issue **Debit notes**, automate **Recurring bills**, monitor **Payables**, record **Supplier payments**, and release **Retention payable**.

---

## 7.1 Supplier & Subcontractor Bills

### Feature Name
Supplier Bills (`/c/:id/bills`, `/c/:id/bills/new`, `/c/:id/bills/:billId`)

### Purpose and Benefits
Captures vendor invoices and subcontractor running-account bills in a structured workflow (`Draft` → `Submitted` → `Approved` → `Posted`) with automated **GST** split, **TDS** withholding (`194C`, `194J`, etc.), **Retention holdback**, **Project/Site tagging**, attachments, and duplicate bill-number checks.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Supplier bills** *(Create/Edit/Post: Owner, Company Administrator, Accountant; View: all accounting users).*

### Prerequisites
- The supplier or subcontractor exists in **Parties** ([Chapter 6](chapters/06-parties-netting.md)).
- Relevant **Tax codes** (GST) and **TDS sections** are configured ([Chapter 12](chapters/12-tax-gst-tds.md)).

### Step-by-Step Instructions
1. Click **Supplier bills** in the left navigation drawer to open the register and see each bill's status (`Draft`, `Submitted`, `Approved`, `Posted`) and balance due.

![Screenshot 41: Supplier bills register showing Draft, Submitted, and Posted status chips](screenshots/041-bills-list.png)
*Screenshot 41: Supplier bills register showing Draft, Submitted, and Posted status chips.*

2. Click **New bill**.
3. Select the **Party** (Supplier or Subcontractor), enter the vendor's **Bill number**, **Bill date**, **Due date**, and optional **Project / Site**.
4. Add line items: select the **Expense/Asset ledger**, enter **Description**, **Amount**, **GST tax code**, **TDS section** (if applicable), and any **Subcontractor deductions / Retention %**.
5. Click **Save bill** to store the draft, then attach any scanned vendor invoice PDF/image if needed, and click **Submit for approval** (or **Post** if below approval limits).

![Screenshot 42: New supplier bill form with line items, GST, TDS withholding, and project tagging](screenshots/042-bill-form.png)
*Screenshot 42: New supplier bill form with line items, GST, TDS withholding, and project tagging.*

### Expected Outcome
Once approved and posted, LedgerWorks generates the double-entry journal automatically—booking the expense/asset, Input GST, TDS payable, retention holdback, and net payable to the vendor.

### Possible Errors and Solutions
- **Duplicate Vendor Bill Number Warning:** LedgerWorks alerts you if the same vendor + bill number already exists in the company; verify you are not double-booking the same bill.
- **"Cannot post directly — approval required":** Click **Submit for approval** so an Approver can approve it in the Approval Inbox ([Chapter 13](chapters/13-approvals-workflows.md)).

### Important Notes for Customers
- Always select the **Project** and **Cost dimension** on site supply and subcontractor bills so project profitability and Budget vs. Actual reports update accurately.

---

## 7.2 Posted Bill Details, TDS Deductions & Debit Notes

### Feature Name
Bill Detail & Debit Notes (`/c/:id/bills/:billId`)

### Purpose and Benefits
Lets you inspect exact GST, TDS (for example, `194C`), retention deductions, and payment history on any posted bill, and create a linked **Debit note** whenever damaged goods are returned or an overcharge is credited back by the supplier.

### Where to Find It
Open **Supplier bills** and click any posted bill row.

### Prerequisites
- The supplier bill has status `Posted`.

### Step-by-Step Instructions
1. Click a posted bill from **Supplier bills** to view its GST, TDS deduction, retention holdback, and remaining open payable balance.
2. To record a purchase return or vendor credit reduction, scroll to the **Debit notes** section and click **New debit note** (or **Create debit note**).
3. Enter the **Note date**, **Reason**, **Return ledger**, **Amount**, and applicable **Tax rate/ledger**, then save and post the debit note.

![Screenshot 43: Posted supplier bill showing GST, TDS 194C deduction, retention, and debit notes](screenshots/043-bill-detail-tds-debitnote.png)
*Screenshot 43: Posted supplier bill showing GST, TDS 194C deduction, retention, and debit notes.*

### Expected Outcome
The Debit Note posts a reduction to your expense/purchase ledger and GST input, and lowers the open payable balance on that supplier bill.

### Possible Errors and Solutions
- **Debit note exceeds remaining open balance:** Check if part of the bill has already been paid; a debit note cannot exceed the unpaid bill balance unless adjusted separately.

### Important Notes for Customers
- Attached PDF bills and approval comments remain permanently visible on the bill detail page.

---

## 7.3 Recurring Bills & Due Reminders

### Feature Name
Recurring Bills (`/c/:id/recurring-bills`)

### Purpose and Benefits
Saves templates for predictable monthly/quarterly expenses (such as site office rent, security services, or internet bills) and shows **Due reminders** so recurring bills are generated consistently in one click without re-typing every month.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Recurring bills** *(Create/Generate: Owner, Company Administrator, Accountant; View: all).*

### Prerequisites
- Vendor party and expense ledger already exist.

### Step-by-Step Instructions
1. Click **Recurring bills** in the left navigation drawer.
2. Check the **Due reminders** panel at the top for templates ready to generate for the current cycle.
3. To add a new recurring template, click **New recurring bill**, choose the **Party**, **Frequency** (`Monthly`, `Quarterly`, etc.), **Next due date**, and line amounts, then save.
4. When a template comes due, click **Generate bill** to create a pre-filled draft Supplier Bill ready for quick review and posting.

![Screenshot 44: Recurring expense bills templates and due reminders panel](screenshots/044-recurring-bills.png)
*Screenshot 44: Recurring expense bills templates and due reminders panel.*

### Expected Outcome
LedgerWorks generates a regular draft Supplier Bill with all ledger, GST, and cost tags pre-populated and advances the template's next due date.

### Possible Errors and Solutions
- **Template did not advance date:** Only generating a bill via **Generate bill** (or updating the schedule) moves `Next due date` forward.

### Important Notes for Customers
- You can pause or deactivate a recurring template any time when a rental or site contract ends.

---

## 7.4 Tracking Open & Overdue Payables

### Feature Name
Payables Tracker (`/c/:id/payables`)

### Purpose and Benefits
Provides an instant single-screen view of all unpaid supplier and subcontractor bills, highlighting **Overdue** bills so finance teams can prioritize vendor payments and avoid interest or supply delays.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Payables** *(View: all accounting users).*

### Prerequisites
- At least one posted supplier bill exists.

### Step-by-Step Instructions
1. Click **Payables** in the left navigation drawer.
2. Use the filters (such as **Status: Overdue**, **Due soon**, or **Party**) to isolate bills needing immediate settlement.
3. Review the **Bill total**, **Paid**, **Credit/Netting applied**, and **Balance due** columns.
4. Click a bill to inspect details or proceed to **Supplier payments** to pay it.

![Screenshot 45: Payables tracker highlighting overdue supplier bills and open balances](screenshots/045-payables-tracking.png)
*Screenshot 45: Payables tracker highlighting overdue supplier bills and open balances.*

### Expected Outcome
You get an accurate, real-time payable schedule across all suppliers and subcontractors.

### Possible Errors and Solutions
- **Paid bill still appears open:** Check whether the Supplier Payment was saved as a Draft instead of being allocated and posted.

### Important Notes for Customers
- Overdue payables also generate automatic alerts in your **Notifications & alerts** centre ([Chapter 17](chapters/17-search-notifications-help.md)).

---

## 7.5 Recording Supplier Payments

### Feature Name
Supplier Payments (`/c/:id/payments`, `/c/:id/payments/new`)

### Purpose and Benefits
Records **full**, **partial**, or **multi-bill** vendor payments across payment modes (`Bank transfer / NEFT / RTGS`, `Cheque`, `UPI`, `Cash`), automatically checks for **duplicate cheque numbers**, and reduces open bill balances.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Supplier payments** → **New payment** *(Create: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- The supplier has at least one posted bill with an open balance (or you are recording an on-account advance).
- A Bank or Cash account exists in **Cash & bank** ([Chapter 11](chapters/11-cash-banking-reconciliation.md)).

### Step-by-Step Instructions
1. Click **Supplier payments** in the left navigation drawer, then click **New payment**.
2. Select the **Party** (Supplier or Subcontractor). LedgerWorks loads their open posted bills automatically.
3. Choose the **Payment date**, **Cash / Bank account**, **Payment mode** (`NEFT`, `Cheque`, `UPI`, `Cash`), and enter the **Reference / Cheque number**.
4. Enter the **Amount to allocate** beside one or more open bills (partial payments are fully supported).
5. Click **Record payment** (or **Save**).

![Screenshot 46: New supplier payment screen for allocating partial or full payments across bills](screenshots/046-supplier-payment-form.png)
*Screenshot 46: New supplier payment screen for allocating partial or full payments across bills.*

### Expected Outcome
The accounting voucher is posted, the selected Bank/Cash account balance decreases, any cheque entry appears automatically in the **Cheque register**, and the allocated bill's open balance updates immediately.

### Possible Errors and Solutions
- **"Duplicate cheque number" warning:** Verify you are not reusing a cheque leaf number already issued from that bank account.
- **Total allocated exceeds payment amount:** Adjust either the total payment amount or individual bill allocations so they balance.

### Important Notes for Customers
- Cashiers can record supplier payments efficiently without needing full chart-of-accounts modification rights.

---

## 7.6 Subcontractor Retention Payable & Release

### Feature Name
Retention Payable (`/c/:id/retention-payable`)

### Purpose and Benefits
Tracks money withheld as security/defect-liability retention from subcontractor bills separately from current payables, and lets accountants schedule and release retention once defect-liability periods finish.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Retention payable** *(Release: Owner, Company Administrator, Accountant; View: all accounting users).*

### Prerequisites
- At least one posted subcontractor bill with retention withheld.

### Step-by-Step Instructions
1. Click **Retention payable** in the left navigation drawer.
2. Filter by **Subcontractor** or **Project** to review held vs. released retention amounts and release due dates.
3. When work passes inspection and retention is due for payout, click **Release retention**, enter the release amount and date, and post the release so it becomes payable for payout.

![Screenshot 47: Subcontractor retention payable register tracking holdbacks and releases](screenshots/047-retention-payable.png)
*Screenshot 47: Subcontractor retention payable register tracking holdbacks and releases.*

### Expected Outcome
The retention payable liability transfers cleanly to settled subcontractor payable for bank/cheque payment, with full historical retention tracking.

### Possible Errors and Solutions
- **Release exceeds available retained amount:** Check previous partial releases for that subcontractor/bill before entering the release amount.

### Important Notes for Customers
- Retention payable is tracked on the supplier side, while client-side retention holdbacks are tracked separately under **Client invoices** ([Chapter 8](chapters/08-receivables-invoices-receipts.md)).

---

# Chapter 8: Client Invoicing, Billable Costs & Customer Receipts

This chapter covers billing your construction clients and customers through **Client invoices**, handling **Client retention**, issuing **Credit notes**, converting **Billable costs** (`Exact-Cost` and `Cost-Plus`), and recording **Customer receipts**.

---

## 8.1 Creating, Approving & Posting Client Invoices

### Feature Name
Client Invoices (`/c/:id/invoices`, `/c/:id/invoices/new`)

### Purpose and Benefits
Creates GST-compliant customer invoices (including project/site links and retention holdbacks), enforces optional approval before posting, and prints branded PDFs using your company's document template.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Client invoices** *(Create/Post: Owner, Company Administrator, Accountant; Approve: Owner, Company Administrator, Approver; View: all).*

### Prerequisites
- The customer exists in **Parties** ([Chapter 6](chapters/06-parties-netting.md)).
- Income ledgers and GST tax codes exist ([Chapter 5](chapters/05-core-accounting.md) & [Chapter 12](chapters/12-tax-gst-tds.md)).

### Step-by-Step Instructions
1. Click **Client invoices** in the left navigation drawer to view all Draft, Submitted, Approved, and Posted invoices along with open receivables.

![Screenshot 48: Client invoices register showing billed totals and open receivables](screenshots/048-invoices-list.png)
*Screenshot 48: Client invoices register showing billed totals and open receivables.*

2. Click **New invoice**.
3. Select the **Customer**, optional **Project / Site**, **Invoice date**, **Due date**, and **Place of supply** (which determines CGST+SGST vs. IGST).
4. Add invoice lines: description, income ledger, quantity/amount, GST tax code, and optional **Client retention %** holdback.
5. Click **Save invoice**, then submit for approval or post once approved.

![Screenshot 49: New client invoice form with GST split and retention holdback fields](screenshots/049-invoice-form.png)
*Screenshot 49: New client invoice form with GST split and retention holdback fields.*

### Expected Outcome
Posting a Client Invoice records Accounts Receivable, Output GST, Income, and any Client Retention Receivable automatically in your general ledger.

### Possible Errors and Solutions
- **Wrong GST type (CGST+SGST vs. IGST):** Check the customer's state code and the **Place of supply** selected on the invoice.

### Important Notes for Customers
- Customize your company logo, bank details, and invoice terms under **Document templates** ([Chapter 15](chapters/15-import-migration-templates.md)).

---

## 8.2 Posted Invoice Detail, Credit Notes, Retention Release & PDF Print

### Feature Name
Client Invoice Detail (`/c/:id/invoices/:invoiceId`)

### Purpose and Benefits
Lets you inspect a posted invoice's tax breakdown, open balance, receipt allocations, and contract terms; issue a linked **Credit note**; initiate **Client retention release**; or print/download a formatted PDF copy to email to your client.

### Where to Find It
Open **Client invoices** and click any posted invoice row.

### Prerequisites
- The invoice is in `Posted` status.

### Step-by-Step Instructions
1. Open the posted invoice from **Client invoices**.
2. Click **Print** (or **Download PDF**) to preview or save a customer-ready tax invoice PDF using your active Document Template.
3. If a billing correction or client rebate is needed, use the **Credit notes** section to record and post a linked Credit Note.
4. If the invoice includes **Client retention**, use the **Retention release** action when the client certifies completion of the defect-liability period.

![Screenshot 50: Posted client invoice detail with Credit notes, Retention release, and Print PDF](screenshots/050-invoice-detail.png)
*Screenshot 50: Posted client invoice detail with Credit notes, Retention release, and Print PDF.*

### Expected Outcome
You get a clean client PDF, accurate net receivable balances after credit notes, and clear tracking of retention receivable until released and collected.

### Possible Errors and Solutions
- **Logo or bank details missing on PDF:** Configure them in **Document templates** ([Chapter 15](chapters/15-import-migration-templates.md)).

### Important Notes for Customers
- Credit notes reduce Output GST and open Accounts Receivable cleanly without altering the original posted invoice.

---

## 8.3 Billable Costs (Exact-Cost & Cost-Plus Billing)

### Feature Name
Billable Costs (`/c/:id/billable-costs`)

### Purpose and Benefits
Allows Project Managers and Accountants to review posted project supplier bills and expenses, classify them as **Billable**, **Non-billable**, or **Pending review**, and generate draft Client Invoices either at **Exact cost** or **Cost-plus markup %**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Billable costs** *(Classify: Owner, Admin, Accountant, Project Manager; Create invoices: Owner, Admin, Accountant).*

### Prerequisites
- Posted bills, expenses, or costs linked to a **Project**.

### Step-by-Step Instructions
1. Click **Billable costs** in the left navigation drawer.
2. Filter by **Project** or classification status (`Pending review`, `Billable`, `Non-billable`).
3. Mark eligible items as **Billable** (or exclude overhead items as **Non-billable**).
4. Select one or more unbilled **Billable** items and click **Bill exact cost** (or **Bill cost-plus** with your agreed markup percentage) to generate a Client Invoice automatically.

![Screenshot 51: Billable costs register to classify costs and create Exact-Cost or Cost-Plus invoices](screenshots/051-billable-costs.png)
*Screenshot 51: Billable costs register to classify costs and create Exact-Cost or Cost-Plus invoices.*

### Expected Outcome
Each billed cost item is marked as `Invoiced` so the same expense can never be billed twice to a client by mistake.

### Possible Errors and Solutions
- **Cannot mark cost item belonging to another project:** Project Managers only see costs for projects explicitly assigned to them.

### Important Notes for Customers
- For fixed milestones, agreed-rate schedules, or change-order variations, see **Construction Projects** ([Chapter 10](chapters/10-construction-projects.md)).

---

## 8.4 Customer Receipts & Invoice Allocation

### Feature Name
Customer Receipts (`/c/:id/receipts`, `/c/:id/receipts/new`)

### Purpose and Benefits
Records money received from clients (NEFT, RTGS, Cheque, UPI, Cash), supports **partial**, **multi-invoice**, or **unallocated advance** receipts, and tracks TDS deducted by the customer if applicable.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Customer receipts** *(Create/Allocate: Owner, Company Administrator, Accountant, Cashier).*

### Prerequisites
- Customer exists in **Parties** and Bank/Cash account exists in **Cash & bank**.

### Step-by-Step Instructions
1. Click **Customer receipts** in the left navigation drawer to review existing receipts and spot any unallocated customer advances.

![Screenshot 52: Customer receipts list showing allocated and unallocated receipts](screenshots/052-receipts-list.png)
*Screenshot 52: Customer receipts list showing allocated and unallocated receipts.*

2. Click **New receipt**.
3. Select the **Customer**, **Receipt date**, **Deposit Bank / Cash account**, **Mode**, **Amount received**, and **Reference / UTR / Cheque number**.
4. Under **Allocate to invoices**, enter the amount applied to each open invoice (or leave part/all unallocated as an on-account advance to allocate later).
5. Save and post the receipt.

![Screenshot 53: New customer receipt screen for allocating payments to open invoices](screenshots/053-receipt-form.png)
*Screenshot 53: New customer receipt screen for allocating payments to open invoices.*

### Expected Outcome
Your Bank/Cash balance increases, received cheques appear in the **Cheque register**, and the allocated invoices immediately reflect reduced balances or `Paid` status.

### Possible Errors and Solutions
- **Customer paid less due to TDS deduction (Section 194C/194J):** Record the net bank receipt and pass the TDS Receivable credit line (or allocate later via Journal) so the invoice settles cleanly.

### Important Notes for Customers
- Unallocated customer receipts remain visible on the **Customer receipts** list so finance can match them once the client clarifies which RA bill was paid.

---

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

![Screenshot 54: Office expenses register with category, status, and New expense button](screenshots/054-office-expenses-list.png)
*Screenshot 54: Office expenses register with category, status, and New expense button.*

### Expected Outcome
LedgerWorks posts the expense to the category's mapped ledger automatically and updates Expense Reports.

### Possible Errors and Solutions
- **Cannot submit expense without receipt:** Your **Expense policy** requires a receipt attachment above a configured limit; attach a scan or photo first.

### Important Notes for Customers
- Office expenses appear under the dedicated **Office expenses** tab in **Expense reports** ([Chapter 14](chapters/14-reports-group-consolidation.md)).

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

![Screenshot 55: Expense categories mapped to default expense ledgers and cost dimensions](screenshots/055-expense-categories.png)
*Screenshot 55: Expense categories mapped to default expense ledgers and cost dimensions.*

2. Open **Expense policies** to define maximum allowed amounts per employee grade or category, and whether receipts are mandatory.

![Screenshot 56: Expense policy controls defining grade limits and mandatory receipt rules](screenshots/056-expense-policies.png)
*Screenshot 56: Expense policy controls defining grade limits and mandatory receipt rules.*

3. Open **TA/DA grades** to set travel grades (for example, `G1`, `G2`, `Site Supervisor`) with permitted claim modes (**Actual bills**, **Fixed daily/km rates**, or both), **Per-km rate (`₹`)**, and **Daily allowance (`₹`)**.

![Screenshot 57: TA/DA employee grades configuring per-km and daily allowance rates](screenshots/057-tada-grades.png)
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

![Screenshot 58: New TA/DA claim form supporting Actual bills and Fixed daily/km rates](screenshots/058-tada-claim-form.png)
*Screenshot 58: New TA/DA claim form supporting Actual bills and Fixed daily/km rates.*

4. If any line exceeds your **Expense policy** cap (for example, hotel spend above the grade limit) or misses a required receipt, LedgerWorks clearly displays a **Policy control flag** banner on the submitted claim for both the claimant and the Approver.

![Screenshot 59: Submitted TA/DA claim displaying Policy control flag alert and receipt attachment](screenshots/059-tada-claim-policy-flag.png)
*Screenshot 59: Submitted TA/DA claim displaying Policy control flag alert and receipt attachment.*

### Expected Outcome
The claim routes into the **Approval inbox** with all attachments and policy flags clearly highlighted. Approved claims can either settle an open Employee Advance or enter Employee Reimbursements for payout.

### Possible Errors and Solutions
- **Submitted claim missing receipt:** If a claim is returned by an Approver for missing receipts, edit the draft/returned claim, attach the receipt image/PDF, and re-submit.

### Important Notes for Customers
- You can use the mobile browser layout ([Chapter 3](chapters/03-dashboard-navigation.md)) directly from the site or hotel to attach bill photos on the go.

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

![Screenshot 60: Employee advance detail showing linked TA/DA claim settlement](screenshots/060-employee-advance-settlement.png)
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

![Screenshot 61: Employee reimbursements screen listing open payable claims and settlement payouts](screenshots/061-employee-reimbursements.png)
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

![Screenshot 62: Petty cash fund showing authorized float, expected balance, vouchers, and replenishment](screenshots/062-petty-cash-fund.png)
*Screenshot 62: Petty cash fund showing authorized float, expected balance, vouchers, and replenishment.*

3. Periodically (and before monthly Period Close), count the physical notes and coins in the cash box and click **Reconcile** / **Cash count**.
4. Enter the **Counted cash (`₹`)** and any explanation if there is a cash short/over variance, then submit.

![Screenshot 63: Petty cash physical cash-count reconciliation dialog](screenshots/063-petty-cash-reconciliation.png)
*Screenshot 63: Petty cash physical cash-count reconciliation dialog.*

### Expected Outcome
Cash payouts stay documented with receipts, physical cash counts are logged for audit, and when the balance dips below your configured **Low petty cash threshold (%)**, LedgerWorks triggers an automatic alert so the Cashier can request replenishment in time.

### Possible Errors and Solutions
- **Voucher blocked — insufficient petty cash balance:** Request a **Replenishment** from the main bank/cash account before issuing more cash vouchers.

### Important Notes for Customers
- You can adjust your low petty cash alert percentage anytime in **Notifications → Alert settings** ([Chapter 4](chapters/04-account-security-preferences.md)).

---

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

![Screenshot 64: Construction projects register showing contract value and status](screenshots/064-projects-list.png)
*Screenshot 64: Construction projects register showing contract value and status.*

3. Inside the project workspace, review the **Project overview** showing contract value, linked sites, assigned team members, and category budget setup.

![Screenshot 65: Project workspace overview with contract value, sites, budgets, and team members](screenshots/065-project-overview.png)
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

![Screenshot 66: Budget versus actual table highlighting material overspend and project profitability](screenshots/066-project-budget-profitability.png)
*Screenshot 66: Budget versus actual table highlighting material overspend and project profitability.*

### Expected Outcome
Project leads and Owners spot budget overruns immediately (and receive automatic notifications when thresholds are crossed).

### Possible Errors and Solutions
- **Actual cost shows zero even though a bill was entered:** Verify the Supplier Bill is **Posted** (not still in `Draft`/`Submitted`) and tagged with the correct **Project**.

### Important Notes for Customers
- Budgets can also be imported in bulk when setting up multiple projects ([Chapter 15](chapters/15-import-migration-templates.md)).

---

## 10.3 Daily Labour Attendance & Labour Bills

### Feature Name
Labour Attendance & Contractor Billing (`/c/:id/projects/:projectId`)

### Purpose and Benefits
Records daily mason, helper, fitter, and supervisor headcount per Labour Contractor and project site, then converts verified attendance sheets directly into a draft Supplier/Labour Bill without manual re-calculation.

### Where to Find It
Open the project workspace and scroll to **Labour attendance** *(Record attendance: Owner, Company Administrator, Project Manager; Create/Approve labour bill: Owner, Company Administrator, Accountant).*

### Prerequisites
- A `Labour Contractor` party exists in **Parties** ([Chapter 6](chapters/06-parties-netting.md)).

### Step-by-Step Instructions
1. Scroll to **Labour attendance** inside your project workspace.
2. Click **Record attendance**, choose the **Date**, **Site**, **Labour Contractor**, trade/skill category, worker count/days, and agreed daily rate, then save.
3. At the end of the week or billing cycle, select verified attendance entries and click **Create labour bill**.

![Screenshot 67: Labour attendance register and Create labour bill button](screenshots/067-project-labour-attendance.png)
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

![Screenshot 68: Site materials tracking: stock balances, Goods receipts (GRN), and Site issues](screenshots/068-project-materials.png)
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

![Screenshot 69: Equipment and hire costs recorded against project sites](screenshots/069-project-equipment-hire.png)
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

![Screenshot 70: Project milestones, agreed-rate schedules, and variation orders](screenshots/070-project-milestones-variations.png)
*Screenshot 70: Project milestones, agreed-rate schedules, and variation orders.*

### Expected Outcome
Every milestone claim, measurement bill, and approved variation ties back to the project's revised contract value and Client Invoices cleanly.

### Possible Errors and Solutions
- **Cannot convert milestone/variation to Client Invoice:** Make sure the item has been **Approved** first by an Approver, Owner, or Company Administrator.

### Important Notes for Customers
- Remember that Cost-Plus and Exact-Cost billing from supplier bills is handled on **Billable costs** ([Chapter 8](chapters/08-receivables-invoices-receipts.md)).

---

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

![Screenshot 71: Cash and bank accounts page with balances and Transfer button](screenshots/071-banking-accounts.png)
*Screenshot 71: Cash and bank accounts page with balances and Transfer button.*

3. Click any bank account row (such as `HDFC Bank — Main Current`) to open its **Account transaction history**, inspect inflows/outflows with running balance, or launch **Reconcile**.

![Screenshot 72: Bank account transaction history with running balance and Reconcile button](screenshots/072-bank-account-history.png)
*Screenshot 72: Bank account transaction history with running balance and Reconcile button.*

### Expected Outcome
Internal transfers post automatically as balanced double-entry vouchers, updating both accounts' running balances at once.

### Possible Errors and Solutions
- **Transfer button missing:** Only Owner, Company Administrator, and Accountant roles can post inter-account transfers.

### Important Notes for Customers
- Petty cash imprest funds have their own dedicated module under **Petty cash** ([Chapter 9](chapters/09-expenses-tada-petty-cash.md)), while Petty Cash replenishments move money from a Cash & Bank account into the float.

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

![Screenshot 73: Bank statement import and reconciliation showing matched and unmatched lines](screenshots/073-bank-reconciliation.png)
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

![Screenshot 74: Cheque register tracking issued and received cheques](screenshots/074-cheque-register.png)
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

![Screenshot 75: Company cash position summary across cash, petty cash, and bank accounts](screenshots/075-cash-position.png)
*Screenshot 75: Company cash position summary across cash, petty cash, and bank accounts.*

### Expected Outcome
Decision-makers immediately know how much cash is available across accounts before releasing large vendor payment runs.

### Possible Errors and Solutions
- **Cash position differs from net-banking portal balance:** Check the **Bank reconciliation** screen for unpresented cheques or unimported bank entries.

### Important Notes for Customers
- Owners can also inspect total group cash alongside receivables and payables on the **Owner dashboard** ([Chapter 3](chapters/03-dashboard-navigation.md)).

---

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

![Screenshot 76: Tax codes screen showing pending Chartered Accountant tax sign-off banner](screenshots/076-tax-signoff-warning.png)
*Screenshot 76: Tax codes screen showing pending Chartered Accountant tax sign-off banner.*

4. Once your Chartered Accountant reviews and confirms the GST and TDS setup, click **Record CA sign-off**.
5. In the dialog, enter your **CA Name**, **Sign-off Date**, and review **Notes**, then confirm.

![Screenshot 77: Recording Chartered Accountant review sign-off](screenshots/077-tax-signoff-dialog.png)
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

![Screenshot 78: TDS sections configuration and party-wise TDS deduction summary](screenshots/078-tds-sections-summary.png)
*Screenshot 78: TDS sections configuration and party-wise TDS deduction summary.*

### Expected Outcome
Supplier bills automatically calculate the right TDS deduction based on section defaults, and finance gets instant party-wise deduction totals for monthly TDS challan payment.

### Possible Errors and Solutions
- **TDS not auto-filled on a subcontractor bill:** Check that the subcontractor has a **Default TDS section** saved on their card in **Parties** ([Chapter 6](chapters/06-parties-netting.md)).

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

![Screenshot 79: GST output/input and TDS tax reports with Excel/CSV export](screenshots/079-tax-reports.png)
*Screenshot 79: GST output/input and TDS tax reports with Excel/CSV export.*

### Expected Outcome
Your CA or Accountant receives complete, audit-traceable GST and TDS summaries matching your posted General Ledger balances to the rupee.

### Possible Errors and Solutions
- **Posted invoice missing GSTIN in Tax Report:** Open the Customer/Supplier in **Parties**, enter their GSTIN, and save; tax reports pull current party tax details cleanly.

### Important Notes for Customers
- Remember that **Read-only Auditors** can open and export Tax Reports directly without requesting screenshots or manual files from accounting staff.

---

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
- Users with appropriate roles (`Approver`, `Company Administrator`, `Owner`) already belong to the company ([Chapter 18](chapters/18-organization-administration.md)).

### Step-by-Step Instructions
1. Click **Approval workflows** in the left navigation drawer.
2. Select or review the workflow rule for a document type (for example, `Supplier bill` or `TA/DA claim`).
3. Configure the ordered approval steps—choosing the required **Role** (`Approver`, `Company Administrator`, `Owner`) and optional **Minimum/Maximum threshold (`₹`)** so high-value bills escalate automatically to senior management.
4. Save the workflow configuration.

![Screenshot 80: Configurable multi-step approval workflows and monetary escalation thresholds](screenshots/080-approval-workflows.png)
*Screenshot 80: Configurable multi-step approval workflows and monetary escalation thresholds.*

### Expected Outcome
Every newly submitted document automatically enters the matching approval queue and notifies eligible approvers.

### Possible Errors and Solutions
- **Approval step rejected because no user holds that role:** Ensure at least one active company user is assigned that role (e.g., `Company Administrator` or `Approver`) under **Users**.

### Important Notes for Customers
- You can also configure per-user **Approval limit (`₹`)** caps on individual **Approver** accounts in **Users** ([Chapter 18](chapters/18-organization-administration.md)).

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

![Screenshot 81: Approval inbox showing pending bills and claims with policy flags](screenshots/081-approval-inbox.png)
*Screenshot 81: Approval inbox showing pending bills and claims with policy flags.*

3. Click any row in the **Approval inbox** to open the document detail and decision panel.
4. Inspect the line items, project/site tagging, tax calculations, uploaded receipt/bill attachments, and any policy alerts.
5. Enter optional **Comments** (mandatory when returning or rejecting) and click one of the three decision buttons:
   - **Approve:** Advances to the next step or marks the document `Approved` and ready for posting.
   - **Return:** Sends the document back to the preparer with your comments so they can correct and resubmit it.
   - **Reject:** Permanently declines the submission with your recorded reason.

![Screenshot 82: Document approval panel with Approve, Return, and Reject buttons](screenshots/082-approval-decision-panel.png)
*Screenshot 82: Document approval panel with Approve, Return, and Reject buttons.*

### Expected Outcome
Your decision is stamped immediately into the document's **Record history**, and the preparer is notified. Approved items can then be posted by Accounting.

### Possible Errors and Solutions
- **"Approval amount exceeds your user approval limit":** Ask an Owner or a higher-limit Approver to review items above your configured rupee ceiling.
- **Cannot approve your own submission:** Maker-checker rules prevent the same user who created/submitted a document from approving it if another approver is required.

### Important Notes for Customers
- When returning a document for a missing receipt or wrong GST code, write a clear one-line comment so the preparer fixes it on the first try.

---

# Chapter 14: Financial, Operational & Group Reports

This chapter explains how to run, filter, and export all **company financial statements**, **operational expense & project report packs**, **inter-company transactions**, and **owner-only consolidated group reports**.

---

## 14.1 Trial Balance & Export Options

### Feature Name
Trial Balance (`/c/:id/trial-balance`)

### Purpose and Benefits
Shows every ledger's **Opening balance**, **Period Debit & Credit movement**, and **Closing balance** so accountants and auditors can confirm Debits equal Credits and export clean schedules to **Excel**, **CSV**, or **PDF**.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Trial balance** *(View: all accounting users; Export: roles with export permission).*

### Prerequisites
- An active company with at least one open or closed financial year.

### Step-by-Step Instructions
1. Click **Trial balance** in the left navigation drawer.
2. Select the **Financial year** or custom **From / To dates**, and optionally filter zero-balance ledgers.
3. Verify the **Total Opening**, **Movement**, and **Total Closing** rows balance to the rupee.
4. Click **Export Excel**, **Export CSV**, or **Export PDF** in the top toolbar of the report to download a formatted copy.

![Screenshot 83: Trial balance report with opening, movement, closing balances and Excel/CSV/PDF exports](screenshots/083-trial-balance-export.png)
*Screenshot 83: Trial balance report with opening, movement, closing balances and Excel/CSV/PDF exports.*

### Expected Outcome
You get an audit-ready Trial Balance matching your posted books, downloadable in spreadsheet or printable PDF format.

### Possible Errors and Solutions
- **Missing export buttons:** Your role may have read-only viewing without export enabled, or confirm you selected a valid date range.

### Important Notes for Customers
- Clicking any ledger row inside the Trial Balance opens its underlying **General ledger** entries.

---

## 14.2 General Ledger Statement

### Feature Name
General Ledger (`/c/:id/general-ledger`)

### Purpose and Benefits
Displays chronological voucher-by-voucher transactions for any chosen ledger (or cost dimension filter) with **voucher links**, narrations, debit/credit amounts, and running balances.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **General ledger**.

### Prerequisites
- Posted entries in the chosen date range.

### Step-by-Step Instructions
1. Click **General ledger** in the left navigation drawer.
2. Select a **Ledger**, **Date range**, and optional **Site / Cost centre** filter.
3. Inspect each transaction line or click **Export** to save Excel/CSV/PDF statements.

![Screenshot 84: General ledger statement with voucher references and running balance](screenshots/084-general-ledger.png)
*Screenshot 84: General ledger statement with voucher references and running balance.*

### Expected Outcome
A complete ledger statement showing opening balance, every posted debit/credit, and closing balance.

### Possible Errors and Solutions
- **No entries displayed:** Check the selected date filter and confirm you have chosen the target ledger.

### Important Notes for Customers
- Auditors frequently export General Ledger statements for cash, bank, GST, and TDS verification.

---

## 14.3 Profit and Loss, Balance Sheet & Cash Flow Statements

### Feature Name
Core Financial Statements (`/c/:id/profit-and-loss`, `/c/:id/balance-sheet`, `/c/:id/cash-flow`)

### Purpose and Benefits
Provides statutory-ready management financial statements:
- **Profit and loss:** Summarizes Income, Direct Construction Costs, Indirect Expenses, and Net Profit with optional prior-period comparison.
- **Balance sheet:** Presents Assets, Liabilities, and Equity as at a chosen date with live balance verification.
- **Cash flow:** Uses the indirect method to break down cash generated from **Operating**, **Investing**, and **Financing** activities.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Profit and loss**, **Balance sheet**, and **Cash flow**.

### Prerequisites
- Posted accounting activity in the company.

### Step-by-Step Instructions
1. Open **Profit and loss**, choose your **Date range** and optional **Comparison period**, then review net income vs. expenses or export to Excel/CSV/PDF.

![Screenshot 85: Profit and loss statement with period comparison](screenshots/085-profit-loss.png)
*Screenshot 85: Profit and loss statement with period comparison.*

2. Open **Balance sheet**, pick the **As at date**, and verify Assets equal Liabilities + Equity.

![Screenshot 86: Balance sheet showing balanced Assets, Liabilities, and Equity](screenshots/086-balance-sheet.png)
*Screenshot 86: Balance sheet showing balanced Assets, Liabilities, and Equity.*

3. Open **Cash flow**, choose the date range, and examine cash inflows and outflows across Operating, Investing, and Financing sections.

![Screenshot 87: Cash flow statement (Operating, Investing, and Financing activities)](screenshots/087-cash-flow.png)
*Screenshot 87: Cash flow statement (Operating, Investing, and Financing activities).*

### Expected Outcome
Leadership and Chartered Accountants can monitor profitability, net worth, and liquidity at any point in the year.

### Possible Errors and Solutions
- **Working Offline badge visible on Desktop:** When running reports offline on Windows Desktop, review the **Unsynced data** banner to remember local offline entries have not yet reached the main office server.

### Important Notes for Customers
- All three statements support clean **Excel**, **CSV**, and **PDF** exports.

---

## 14.4 Accounts Receivable & Accounts Payable Ageing Reports

### Feature Name
Ageing Reports (`/c/:id/ageing`)

### Purpose and Benefits
Groups overdue customer receivables and unpaid supplier/subcontractor payables into standard ageing buckets (`Current`, `1–30 days`, `31–60 days`, `61–90 days`, `90+ days`) so collections and vendor follow-ups focus on the oldest dues first.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Ageing reports**.

### Prerequisites
- Open posted invoices or supplier bills.

### Step-by-Step Instructions
1. Click **Ageing reports** in the left navigation drawer.
2. Switch between **Receivables (AR)** and **Payables (AP)** views and choose the **As at date**.
3. Review party-wise bucket totals and click **Export** if needed.

![Screenshot 88: Accounts Receivable and Accounts Payable ageing buckets report](screenshots/088-ageing-reports.png)
*Screenshot 88: Accounts Receivable and Accounts Payable ageing buckets report.*

### Expected Outcome
You identify slow-paying clients and long-overdue subcontractor invoices immediately.

### Possible Errors and Solutions
- **Unallocated receipt not netted against old invoice:** Open **Customer receipts** and allocate unallocated advances to specific invoices so ageing buckets shrink accurately.

### Important Notes for Customers
- Retention holdbacks with future release dates are tracked separately so operational AR/AP ageing stays realistic.

---

## 14.5 Expense Reports & Project Reports Pack

### Feature Name
Operational Report Packs (`/c/:id/expense-reports`, `/c/:id/project-reports`)

### Purpose and Benefits
Gives managers specialized multi-tab analytics without exporting raw tables into external spreadsheets:
- **Expense reports:** 5 dedicated tabs covering `Office expenses`, `TA/DA claims`, `Employee advances`, `Reimbursements`, and `Petty cash`.
- **Project reports:** 5 dedicated tabs covering `Costs`, `Budget variance`, `Billing`, `Contractors`, and `Profitability` across construction projects.

### Where to Find It
Left Navigation Drawer → **Active Company Menu** → **Expense reports** and **Project reports**.

### Prerequisites
- Posted expenses/claims or active projects (Project Managers see only their assigned projects).

### Step-by-Step Instructions
1. Click **Expense reports**, filter by date, employee, or category, and switch between the 5 expense tabs.

![Screenshot 89: Expense and advance reports across Office expenses, TA/DA, Advances, Reimbursements, and Petty cash](screenshots/089-expense-reports.png)
*Screenshot 89: Expense and advance reports across Office expenses, TA/DA, Advances, Reimbursements, and Petty cash.*

2. Click **Project reports**, select the project(s) and date range, and switch across **Costs**, **Budget variance**, **Billing**, **Contractors**, and **Profitability** tabs.

![Screenshot 90: Project reports pack across Costs, Budget variance, Billing, Contractors, and Profitability](screenshots/090-project-reports.png)
*Screenshot 90: Project reports pack across Costs, Budget variance, Billing, Contractors, and Profitability.*

### Expected Outcome
Both Finance and Project Leads get instant operational visibility and one-click spreadsheet exports.

### Possible Errors and Solutions
- **Project missing from Project reports dropdown:** Confirm your user is assigned to that project (if you hold the Project Manager role).

### Important Notes for Customers
- Use the **Contractors** tab in Project Reports to compare labour and subcontractor costs across active sites.

---

## 14.6 Inter-Company Transactions & Group Consolidation *(Multi-Company)*

### Feature Name
Inter-Company (`/inter-company`), Group Account Mapping (`/group/account-mapping`), Consolidated Reports (`/group/consolidation`), Consolidated Cash Flow (`/group/cash-flow`)

### Purpose and Benefits
For business groups running multiple legal entities (such as `Apex Builders Private Limited` and `Apex Infra Services Private Limited`):
- **Inter-company transactions:** Records cross-company **Shared expenses**, **Loans**, **Fund transfers**, and **Cross-charges**, creating mirror vouchers cleanly in both companies once approved and posted.
- **Group account mapping:** Maps each company's local ledgers to standardized group reporting lines.
- **Consolidated P&L, Balance Sheet & Cash Flow:** Combines selected group companies side by side, strips out inter-company eliminations automatically, and displays a clean **Group total**.

### Where to Find It
Left Navigation Drawer → **Group Menu**:
- **Inter-company** *(Owners and users with accounting access in 2+ companies)*
- **Group account mapping**, **Consolidated reports**, and **Consolidated cash flow** *(Owner only)*

### Prerequisites
- Two or more active companies under your organization.

### Step-by-Step Instructions
1. Open **Inter-company** in the Group Menu and click **New inter-company** to record a shared expense, loan, or transfer between Company A and Company B, then submit/approve/post it.

![Screenshot 91: Inter-company transactions register linking entries across group companies](screenshots/091-inter-company.png)
*Screenshot 91: Inter-company transactions register linking entries across group companies.*

2. As an **Owner**, open **Group account mapping** to map each company's ledgers to unified group lines.

![Screenshot 92: Group account mapping linking company ledgers to consolidated report lines](screenshots/092-group-account-mapping.png)
*Screenshot 92: Group account mapping linking company ledgers to consolidated report lines.*

3. Open **Consolidated reports** to inspect side-by-side company columns, automatic **Eliminations**, and **Group total** for both Profit & Loss and Balance Sheet.

![Screenshot 93: Consolidated P&L and Balance Sheet with company columns, eliminations, and group total](screenshots/093-consolidated-reports.png)
*Screenshot 93: Consolidated P&L and Balance Sheet with company columns, eliminations, and group total.*

4. Open **Consolidated cash flow** to review group-wide cash movement across Operating, Investing, and Financing activities.

![Screenshot 94: Consolidated group cash flow report across selected companies](screenshots/094-consolidated-cash-flow.png)
*Screenshot 94: Consolidated group cash flow report across selected companies.*

### Expected Outcome
Inter-company balances stay synchronized across both entities' books, and group consolidation eliminates internal transactions automatically without error-prone spreadsheets.

### Possible Errors and Solutions
- **Ledger shows under Unmapped in Consolidation:** Open **Group account mapping** and link any newly added company ledger to its matching group line.

### Important Notes for Customers
- Group Cash Position is also available directly from **Group Menu → Group cash position**.

---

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

![Screenshot 95: Bulk import tool with downloadable CSV/Excel templates and all-or-nothing validation preview](screenshots/095-bulk-import.png)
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

![Screenshot 96: Legacy data migration importer for Tally XML and Excel workbooks with reconciliation](screenshots/096-data-migration.png)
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

![Screenshot 97: Document templates customizer for logo, terms, field visibility, and PDF preview](screenshots/097-document-templates.png)
*Screenshot 97: Document templates customizer for logo, terms, field visibility, and PDF preview.*

### Expected Outcome
Every PDF downloaded from Client Invoices, Bills, or Vouchers uses your updated branding and legal disclosures automatically.

### Possible Errors and Solutions
- **Logo looks stretched or clipped:** Use a clean horizontal PNG logo under 500 KB with crisp contrast.

### Important Notes for Customers
- You can configure separate templates per company so each group entity prints its own GSTIN, bank details, and logo.

---

# Chapter 16: Windows Desktop App & Offline Operations

The **LedgerWorks Windows Desktop Application** lets site accountants, cashiers, and project managers continue recording vouchers, bills, invoices, expenses, and reports even at remote construction sites where internet connectivity drops or is unavailable. All local data is stored in an **encrypted SQLite database** on your computer and syncs automatically once connectivity returns.

---

## 16.1 Configuring Server Connection (Office LAN & Tailscale)

### Feature Name
Server Connection (`/server`)

### Purpose and Benefits
Connects your Windows Desktop app automatically to your organization's LedgerWorks server over your **Office network (LAN)** first, falling back to **Tailscale** when you travel or work from a construction site—or letting you click **Work offline** if your computer is already offline-ready.

### Where to Find It
Shown automatically on first launch, or open via **Home → This device → Server connection** (or click the top toolbar network status chip).

### Prerequisites
- Your Company Administrator's Office LAN URL (for example, `https://ledgerworks.office:8443`) and optional Tailscale URL.

### Step-by-Step Instructions
1. Open the LedgerWorks Windows Desktop app. On first launch, the **Server connection** page appears.
2. Enter your **Office network (LAN) address** and (if provided for site/away access) your **Tailscale address**.
3. Click **Save and connect**.
4. If the server is temporarily unreachable on a device that has already synced offline data, click **Work offline** to proceed straight to sign-in.

![Screenshot 101: Windows Desktop Server connection screen for Office LAN and Tailscale addresses](screenshots/101-desktop-server-connection.png)
*Screenshot 101: Windows Desktop Server connection screen for Office LAN and Tailscale addresses.*

### Expected Outcome
LedgerWorks saves both addresses and redirects to the **Sign in to LedgerWorks** screen.

### Possible Errors and Solutions
- **"Could not reach the LedgerWorks server":** Confirm your computer is connected to office Wi-Fi or Tailscale VPN, check the URL and port, and click **Try again**.

### Important Notes for Customers
- You do not need to manually switch between Office LAN and Tailscale every day—LedgerWorks checks Office LAN first and switches automatically.

---

## 16.2 Device Registration & Admin Approval

### Feature Name
This Device & Offline Readiness (`/home` → **This device** card)

### Purpose and Benefits
Security rule ensuring only **approved** Windows PCs can store offline company books, while assigning each offline computer a unique **Number prefix** (such as `PC1`, `SITEA`, `D10`) so vouchers created offline never duplicate numbers created in the office.

### Where to Find It
**Home** (`/home`) on the Windows Desktop App under the **This device** card.

### Prerequisites
- Connected to the LedgerWorks server and signed in with your user account.

### Step-by-Step Instructions
1. Sign in on the Desktop app. Look at the **This device** card on **Home**.
2. Note your unique **Device ID** and current status (`Pending approval`). Share the Device ID with your **Owner** or **Company Administrator** so they can approve it under **Devices** ([Chapter 18](chapters/18-organization-administration.md)).
3. After your Administrator approves the device and assigns its voucher prefix, click **Check again**.

![Screenshot 102: Windows Desktop This device card showing device ID and registration status](screenshots/102-desktop-device-registration.png)
*Screenshot 102: Windows Desktop This device card showing device ID and registration status.*

### Expected Outcome
LedgerWorks downloads your authorized company data into your local encrypted SQLite database and switches status to **`Offline ready`**.

### Possible Errors and Solutions
- **Device shows `De-registered` / database wiped:** An Administrator revoked the device for security. Re-register only if your Administrator authorizes a fresh device enrollment.

### Important Notes for Customers
- Only companies and projects you are permitted to access are synced to your computer.

---

## 16.3 Working Offline & Offline Time Limits

### Feature Name
Offline Working Mode & Automatic Sync

### Purpose and Benefits
Lets you sign in offline using cached encrypted credentials, create and post vouchers, supplier bills, client invoices, TA/DA claims, petty cash vouchers, attendance, and capture attachments while completely disconnected—queuing changes safely until the next server connection.

### Where to Find It
Top Toolbar status chip (`Working offline`) and **Home → This device** card.

### Prerequisites
- Device previously reached **`Offline ready`** while online, and you signed in online at least once on that computer.

### Step-by-Step Instructions
1. When your computer loses office LAN / internet connectivity (or after clicking **Work offline** on **Server connection**), sign in with your email and password as usual.
2. Verify the **`Working offline`** badge appears in the top toolbar and inside the **This device** card on **Home**.
3. Continue recording entries normally. Any queued vouchers or receipt files appear as **`N pending change(s)`** / **`N pending attachment(s)`** in the top toolbar and sync automatically the moment LedgerWorks reconnects to the server.

![Screenshot 105: Windows Desktop Working offline indicator in top toolbar and This device card](screenshots/105-desktop-working-offline.png)
*Screenshot 105: Windows Desktop Working offline indicator in top toolbar and This device card.*

### Expected Outcome
Site work continues uninterrupted, and queued entries upload automatically without re-typing once network returns.

### Possible Errors and Solutions
- **Offline time-limit warning or posting block:** To protect financial accuracy, your organization sets offline limits (typically: reminder banner after **Day 3**, posting paused at **Day 7**, and read-only lock at **Day 14**). Connect to Office LAN or Tailscale briefly so Desktop syncs and resets the timer.

### Important Notes for Customers
- Period locks are respected during sync—avoid backdating offline entries into months already closed on the server.

---

## 16.4 Running Reports Offline

### Feature Name
Offline Reports (`Trial balance`, `Ledgers`, `Profit and loss`, etc.)

### Purpose and Benefits
Lets site managers and accountants inspect Trial Balance, Ledgers, Parties, Cash Position, and Project costs locally while offline—showing a transparent **Unsynced data** reminder banner whenever local offline entries have not yet synced to the central server.

### Where to Find It
Open any company from **Home** while in **`Working offline`** mode, then open **Trial balance** or any company report.

### Prerequisites
- Desktop app synced and signed in offline.

### Step-by-Step Instructions
1. Select your company on **Home** while working offline.
2. Click **Trial balance** (or **Ledgers**, **Parties**, **Profit and loss**, etc.) in the left navigation drawer.
3. Inspect report balances and watch for any **`Unsynced report entries`** alert banner whenever local pending changes exist.

![Screenshot 106: Viewing Trial balance offline in the Windows Desktop application](screenshots/106-desktop-offline-reports.png)
*Screenshot 106: Viewing Trial balance offline in the Windows Desktop application.*

### Expected Outcome
You maintain full visibility of local figures offline, with clear disclosure when unsynced local changes exist.

### Possible Errors and Solutions
- **Company-wide balances appear slightly behind another site's entries:** Once reconnected and synced, reports automatically include all colleagues' entries from the central server.

### Important Notes for Customers
- After reconnecting and completing automatic sync, revisit **Trial balance** to confirm your figures match the central server.

---

## 16.5 Resolving Sync Issues

### Feature Name
Sync Issues Inbox (`/sync-issues`)

### Purpose and Benefits
If an offline entry cannot be accepted cleanly on the server during sync (for example, the month was soft-closed while you were offline, another user edited the same draft, or your permission changed), LedgerWorks never discards your work silently—it places the item safely in **Sync issues** for you to resolve.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Sync issues** (or click the **`N sync issue(s)`** chip in the top toolbar).

### Prerequisites
- Desktop app reconnected after offline work produced a sync conflict or period rejection.

### Step-by-Step Instructions
1. Click **Sync issues** in the left navigation drawer (or click the top toolbar sync-issue badge).
2. Read the clear plain-English explanation shown beside each item (such as *"Period April 2026 was closed on server"* or *"Draft modified on server"*).
3. Choose the appropriate resolution button:
   - **Re-date:** Move the entry date into the currently open period and retry sync.
   - **Overwrite / Keep my changes:** Apply your local revision where permitted.
   - **Discard:** Remove the conflicted offline draft if it is no longer needed.

![Screenshot 104: Windows Desktop Sync issues inbox for resolving offline conflicts](screenshots/104-desktop-sync-issues.png)
*Screenshot 104: Windows Desktop Sync issues inbox for resolving offline conflicts.*

### Expected Outcome
Once all items are resolved, the **Sync issues** badge clears to zero and all valid work is permanently posted on the server.

### Possible Errors and Solutions
- **Issue keeps returning for closed period:** Pick a date inside an open accounting month, or ask your Company Administrator to reopen the closed period temporarily.

### Important Notes for Customers
- Always clear your **Sync issues** inbox promptly after returning from a site trip so central Trial Balance stays up to date.

---

## 16.6 About & Software Updates *(Desktop)*

### Feature Name
About & Updates (`/about`)

### Purpose and Benefits
Displays the installed LedgerWorks version and lets Desktop users check, download, and install digitally signed software updates directly from your organization's local update feed—no internet app store required.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **About**.

### Prerequisites
- Online connection to the LedgerWorks server (for Desktop update checks).

### Step-by-Step Instructions
1. Click **About** in the left navigation drawer.
2. Check your current version details.
3. On the Windows Desktop app, click **Check for updates**. If a newer version is available, click **Download** and **Restart to install**.

![Screenshot 103: Windows Desktop About and software updates screen](screenshots/103-desktop-about-updates.png)
*Screenshot 103: Windows Desktop About and software updates screen.*

### Expected Outcome
Your Windows Desktop client stays current with the latest security fixes, tax enhancements, and sync improvements.

### Possible Errors and Solutions
- **"Check for updates failed":** Confirm the Desktop app currently shows connected (`Office LAN` or `Tailscale`) rather than `Working offline`.

### Important Notes for Customers
- Your local offline settings and encrypted database remain intact across software updates.

---

# Chapter 17: Search, Notifications & In-App Help

This chapter explains how to locate any record instantly using **Global search (`Ctrl+K`)**, monitor operational alerts in **Notifications & alerts**, send an **Email digest**, and use the role-based **Help centre**.

---

## 17.1 Global Search (`Ctrl+K` / Full Search Page)

### Feature Name
Global Search Dialog & Full Search Page (`/search`)

### Purpose and Benefits
Finds matching **Ledgers**, **Parties**, **Vouchers**, **Supplier bills**, **Client invoices**, and **Projects** across companies you are allowed to access—in milliseconds, without opening each module separately.

### Where to Find It
- Click the **Global search** icon in the top toolbar from any page, OR
- Press **`Ctrl+K`** (Windows) / **`Cmd+K`** (Mac), OR
- Click **Search** in the Left Navigation Drawer (**Group Menu**).

### Prerequisites
- Signed in to LedgerWorks.

### Step-by-Step Instructions
1. Press `Ctrl+K` (or click **Global search** in the top toolbar).
2. Start typing a party name, invoice number, voucher reference, project name, or ledger name (for example, `Horizon`).
3. Review categorized live results and click any result to jump straight to that record.

![Screenshot 24: Global search dialog (Ctrl+K) showing instant cross-company results](screenshots/024-global-search-dialog.png)
*Screenshot 24: Global search dialog (Ctrl+K) showing instant cross-company results.*

### Expected Outcome
You navigate directly to the matching party, voucher, bill, invoice, or project in one click.

### Possible Errors and Solutions
- **Search does not return a restricted project or module:** Search results respect your role and project permissions—you only see companies and projects you are authorized to view.

### Important Notes for Customers
- Press `Esc` or click **Close search** anytime to dismiss the search popup.

---

## 17.2 Notifications & Alerts Centre

### Feature Name
Notifications & Alerts (`/notifications`, `/c/:id/notifications`)

### Purpose and Benefits
Brings together actionable business alerts—**Overdue supplier bills**, **Overdue client invoices**, **Pending approvals**, **Recurring bills due**, **Low petty cash**, and **Project budget overspends**—and lets you filter alerts or send a summary **Email digest**.

### Where to Find It
- Click the **Notification bell** in the top-right toolbar and choose **Open notification centre**, OR
- Click **Notifications** in the Left Navigation Drawer (**Group Menu**).

### Prerequisites
- Alert preferences configured under **Alert settings** ([Chapter 4](chapters/04-account-security-preferences.md)).

### Step-by-Step Instructions
1. Open **Notifications** from the bell icon or navigation menu.
2. Filter active alerts by **Company** or **Alert type**.
3. Click any alert row to open the exact overdue bill, low petty cash fund, pending approval, or over-budget project.
4. Click **Send email digest** whenever you want a formatted summary email delivered to your inbox on demand.

![Screenshot 22: Notifications & alerts centre showing active alerts by type](screenshots/022-notification-centre.png)
*Screenshot 22: Notifications & alerts centre showing active alerts by type.*

### Expected Outcome
Finance teams and approvers never miss overdue collections, pending approvals, or low site cash floats.

### Possible Errors and Solutions
- **Not receiving alert emails:** Check the **Alert settings** tab to verify Email alerts are toggled on and confirm your registered email address on **Home**.

### Important Notes for Customers
- You can customize the **Low petty cash threshold (%)** under the **Alert settings** tab anytime (see [Section 4.4](chapters/04-account-security-preferences.md#44-managing-alert-email-preferences)).

---

## 17.3 In-App Help Centre & Contextual Guides

### Feature Name
Help Centre (`/help`)

### Purpose and Benefits
Provides built-in quick-reference guides organized by **role** (`Accountant`, `Project Manager`, `Approver`, `Cashier`, `Owner`, `Administrator`, `Auditor`) plus instant topic search right inside the application.

### Where to Find It
Left Navigation Drawer → **Group Menu** → **Help centre** (or click contextual `?` Help links on major screens).

### Prerequisites
- Signed in to LedgerWorks.

### Step-by-Step Instructions
1. Click **Help centre** in the left navigation drawer.
2. Use the role tabs under **Help role guides** or type keywords in the guide search box to find workflow checklists for your daily role.

![Screenshot 25: In-app Help centre with role-based tabs and guide search](screenshots/025-help-centre.png)
*Screenshot 25: In-app Help centre with role-based tabs and guide search.*

### Expected Outcome
Staff get immediate workflow reminders directly inside LedgerWorks without leaving their work tab.

### Possible Errors and Solutions
- **Need deeper step-by-step screenshots?** Refer to the relevant module chapter in this Customer User Manual.

### Important Notes for Customers
- Every contextual `?` Help link inside LedgerWorks jumps straight to the matching section of the Help Centre.

---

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

![Screenshot 98: Companies master list (Owner view) to create, edit, or deactivate companies](screenshots/098-companies-admin.png)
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

![Screenshot 7: Users list page showing staff members and Invite user button](screenshots/007-users-list.png)
*Screenshot 7: Users list page showing staff members and Invite user button.*

2. Click **Invite user**.
3. Enter **Full name**, **Email**, select the **Company**, select their **Role** (`Accountant`, `Project Manager`, `Approver`, `Cashier`, `Company Administrator`, `Read-only Auditor`, etc.), and optionally enter an **Approval limit** (`₹`).
4. Click **Send invitation**. LedgerWorks emails an onboarding link directly to your colleague ([Section 2.4](chapters/02-getting-started.md#24-accepting-your-invitation-first-time-registration)).

![Screenshot 8: Invite user dialog assigning company and role](screenshots/008-invite-user-dialog.png)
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

![Screenshot 99: Registered Windows desktop devices and configurable offline time limits](screenshots/099-devices-admin.png)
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

![Screenshot 100: Backups and recovery status dashboard (Owner view)](screenshots/100-backups-recovery.png)
*Screenshot 100: Backups and recovery status dashboard (Owner view).*

### Expected Outcome
Business Owners get verified peace of mind directly inside LedgerWorks without asking IT staff for server reports.

### Possible Errors and Solutions
- **Verification warning shown:** Share the warning message with your IT/server administrator so they inspect storage disk space or archiver connectivity.

### Important Notes for Customers
- Keeping regular automated backups healthy protects both your financial ledger database and all uploaded party contracts and receipt attachments.

---

# Chapter 19: End-to-End Customer Workflows

While earlier chapters explain each screen individually, real daily work often spans several modules and team members. Use these **eight complete end-to-end journeys** to see how everything connects from beginning to end.

---

## Journey 1: From User Invitation to Your First Company Login
1. Your Owner or Company Administrator opens **Users** and sends an email invitation specifying your name, email, company, and role.
2. You open the email and click the setup link to open **Accept your invitation**, choose a password of at least 12 characters, and click **Accept invitation**.
3. On the **Sign in to LedgerWorks** screen, enter your email and password and click **Sign in**.
4. Open **Security settings** from **Home** or the **Group** sidebar and enable **Two-step verification** using an authenticator app, saving your 10 recovery codes securely.
5. Return to **Home** and click your company under **Your companies** to begin working.

---

## Journey 2: Everyday Accounting to Monthly & Year-End Close
1. Enter your opening debit and credit balances on **Opening balances** in your first financial year.
2. Record day-to-day **Vouchers** (`Receipt`, `Payment`, `Journal`, `Adjustment`) with required **Cost dimensions** (`Project`, `Site`, `Department`, `Cost Code`, `Cost Centre`).
3. Reverse any mistaken posted voucher using **Reverse** (never silently deleting history).
4. Reconcile bank statements under **Cash & bank → Reconcile**.
5. Review **Trial balance**, **General ledger**, **Profit and loss**, **Balance sheet**, and **Cash flow**.
6. Complete the 5-point readiness checklist on **Period close** and click **Close month** (Admin/Owner).
7. At financial year end (31 March), the Owner runs **Close year** on **Financial years** to transfer profit/loss to Retained Earnings and open the next year cleanly.

---

## Journey 3: Procure-to-Pay (Supplier & Subcontractor Cycle)
1. Create the Supplier or Subcontractor under **Parties → New party** with GSTIN, PAN, payment terms, and default TDS section, and upload their agreement under **Party documents**.
2. Enter their invoice on **Supplier bills → New bill** with GST, TDS withholding, subcontractor deductions (advance recovery / retention), and scanned bill attachment.
3. Click **Submit for approval**. Your **Approver** reviews the submission on **Approvals** and clicks **Approve** (or **Return for correction**).
4. The Accountant posts the approved bill, then records partial or full payouts on **Supplier payments** (selecting Cash, Bank transfer, Cheque, or Card).
5. If materials were short-supplied, raise a **Debit note** from the bill; if the subcontractor owes you for site materials, settle both cleanly through an approved **Party netting** document; when retention is due, release it from **Retention payable**.

---

## Journey 4: Construction Project Site Operations to Client Billing
1. Create the project on **Projects → New project** with client, contract value, sites, category budgets, and assigned **Project Manager**.
2. On site, record **Goods receipts (GRN)** and **Material issues**, daily **Labour attendance**, and **Equipment hire** entries.
3. Approve attendance and generate **Labour contractor bills** directly from approved man-days.
4. Monitor **Budget vs. actual** and **Project profitability**, and classify costs under **Billable costs** (**Billable** vs. **Non-billable**).
5. Submit **Milestones** and **Variations** for approval, then generate **Client invoices** (Exact-cost, Cost-plus, Agreed-rate, or Milestone) with client retention holdbacks.
6. Print formatted PDFs using **Document templates**, record incoming payments on **Customer receipts**, allocate them across invoices, and release retention on schedule.

---

## Journey 5: Employee Travel Advance, TA/DA Claim & Reimbursement
1. Configure **TA/DA grades** and **Expense policies** once at company setup.
2. Issue a travel advance under **Employee advances → New advance**.
3. After travel, submit a **TA/DA claim** (Actual bills with attached receipts, or Fixed daily/km rates).
4. Approvers inspect any policy flags on **Approvals** and approve the claim.
5. Settle the approved claim against the employee's advance (calculating any cash return or extra reimbursement due), and pay any remaining out-of-pocket balance via **Employee reimbursements**.

---

## Journey 6: Site Petty Cash & Cash-Count Reconciliation
1. Create a petty cash fund under **Petty cash → New petty cash fund**, assign an employee custodian, and record the initial float.
2. Record daily site **Petty cash vouchers** with expense categories and receipt photos.
3. Periodically count physical notes and coins in the cash box and post a **Cash-count reconciliation** (recording any shortage or excess).
4. When the balance drops below your alert threshold, record a **Replenishment** from your main bank or cash account.

---

## Journey 7: Windows Desktop Field Offline-to-Online Sync
1. Install the Windows Desktop app, confirm **Server connection** (`/server`), sign in online once, and get your workstation approved under **Devices** with a unique voucher number prefix until **Offline ready** appears.
2. At remote sites without internet, sign in offline (**Working offline** badge shown), record attendance, draft bills, or post petty cash/vouchers within your role and approval limits, and attach receipt photos.
3. Reconnect before reaching your Day 3 / Day 7 / Day 14 offline limits so queued changes and attachments sync automatically.
4. If any entry is rejected (e.g., closed period), open **Sync issues** and click **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**.

---

## Journey 8: Group Executive Review & Consolidation (Owner)
1. Open **Owner dashboard** to inspect combined cash/bank, receivables, payables, profit, project margins, and pending actions across selected companies, and drill directly into any company's records.
2. Record and approve shared costs, loans, or transfers between group companies under **Inter-company**.
3. Ensure every company ledger is mapped under **Group account mapping**.
4. Open **Consolidated reports** and **Consolidated cash flow** to review company-by-company figures alongside automatic **Eliminations** and **Group total**.

---

# Chapter 20: Frequently Asked Questions (FAQ)

This chapter answers the most common questions customers ask when using LedgerWorks for the first time.

## Access, Passwords & Two-Step Verification

1. **Can I sign up for a new account myself?**
   No. For security, LedgerWorks uses invitation-only access. Your Owner or Company Administrator invites you from the **Users** screen, and you activate your account from the personal link sent to your email.

2. **How do I change my password?**
   Sign out, click **Forgot password?** on the sign-in screen, enter your email, click **Send reset link**, and follow the link in your email to set a new password (minimum 12 characters).

3. **What happens if I enter the wrong password multiple times?**
   After repeated failed attempts, sign-in is temporarily locked for your protection. Wait 15 minutes or use **Forgot password?** to reset your password.

4. **What if I lose my phone and cannot get my 6-digit authenticator code?**
   Click **Use a recovery code instead** on the **Two-step verification** screen and enter one of your 10 saved single-use recovery codes. If you lost your recovery codes too, ask your administrator to reset two-step verification for your account.

5. **Why can I not see the Company Switcher in the top toolbar?**
   The **Company Switcher** appears only when you belong to **two or more companies**. Users with access to a single company stay inside that company automatically once opened from **Home**.

---

## Roles, Approvals & Accounting Rules

6. **Why are "New" or "Edit" buttons hidden on some screens?**
   Buttons and actions match your assigned role. For instance, **Read-only Auditors** can view and export everything without making changes, and **Cashiers** can record payments, receipts, and petty cash without editing Chart of Accounts or tax rules.

7. **Why can a Project Manager only see one or two projects?**
   Project Managers are scoped strictly to the specific projects assigned to them by an Owner or Company Administrator.

8. **Can I edit a posted voucher, supplier bill, or client invoice?**
   No. Posted accounting entries are permanently locked to protect your audit trail. Use **Reverse** on a posted voucher, a **Debit note** on a posted supplier bill, or a **Credit note** on a posted client invoice.

9. **Why does a contractor show separate Payable and Receivable figures instead of one combined figure?**
   LedgerWorks keeps Accounts Payable and Accounts Receivable separate on **Party ledger** so advances or material recoveries never hide what is owed on bills. Use **Party netting** when both sides explicitly agree to offset balances.

10. **Why can I not post a transaction dated in last month?**
    That month has been soft-closed under **Period close**. Ask your Company Administrator to reopen the month with an audited reason if an adjustment is required.

---

## Expenses, Projects & Desktop Offline Mode

11. **Why is the "Submit" button blocked on my TA/DA claim?**
    An **Expense policy** requires a receipt attachment on one of your claim lines. Upload the receipt photo or PDF under **Attachments** and link it to that line.

12. **Why did a non-billable site expense not show up on Billable costs for invoicing?**
    Only approved items marked **Billable** appear in client billing selection. **Non-billable** and **Pending review** expenses are safely excluded.

13. **Can I work on LedgerWorks without internet?**
    Yes, using the **Windows Desktop Application** after your device is approved on **Devices** and completes its first sync (**Offline ready**). Keep an eye on the **Working offline** badge and sync before reaching your Day 3 / Day 7 / Day 14 offline limits.

14. **Where do rejected offline entries go after I reconnect?**
    Open **Sync issues** (or click the **sync issue(s)** chip in the top bar) to see why an entry was rejected and choose **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**.

---

# Chapter 21: Troubleshooting & Support Information

## 21.1 Quick Troubleshooting Reference

### Sign-In & Security
- **"Invalid email or password":** Check for extra spaces or Caps Lock. Use **Forgot password?** on the sign-in screen to reset your password via email.
- **Account temporarily locked:** Wait 15 minutes after repeated failed sign-in attempts, or reset your password.
- **Invitation link invalid or expired:** Ask your Owner or Company Administrator to open **Users**, click your name, and click **Resend invitation**.
- **6-digit authenticator code fails:** Ensure your phone's date and time are set to **Automatic**, wait for the next 30-second code, or click **Use a recovery code instead**.
- **Session ended unexpectedly:** LedgerWorks signs out inactive sessions after the idle timeout (default 30 minutes). Sign back in to continue; saved drafts are safe.

### Accounting, Approvals & Reports
- **"Post voucher" is disabled:** Confirm Total Debits equal Total Credits, fill all mandatory Cost Dimensions (`Project`, `Site`, `Cost Code`, etc.) highlighted on lines, and check that the date is in an open month.
- **Cannot close a month on Period close:** Complete all 5 readiness checklist items (bank reconciliations, pending approvals, unsynced devices, inter-company matches, and tax review) and tick each checkbox.
- **Consolidated report blocked:** Open **Group account mapping** (Owner) and map every unmapped ledger listed in the warning banner.
- **CA tax sign-off warning banner still showing:** An Owner or Company Administrator must click **Record CA sign-off** on **Tax codes**, **TDS & summaries**, or **Tax reports** and record the Chartered Accountant's review details.

### Windows Desktop & Sync
- **"Could not reach the LedgerWorks server":** Verify your Wi-Fi or Tailscale VPN connection, check the **Office network (LAN)** and **Tailscale** URLs on **Server connection** (`/server`), or click **Work offline** if your device is already **Offline ready**.
- **Device stuck on "Waiting for approval":** Ask your Owner or Company Administrator to approve your workstation on **Devices** and assign a voucher number prefix, then click **Check again** on **Home**.
- **App switched to Read-Only offline mode:** Your desktop exceeded the Day 14 offline limit. Reconnect to your Office LAN or Tailscale to sync automatically and unlock editing.
- **Pending changes rejected after sync:** Open **Sync issues** from the Group menu (or click the top-bar chip) and fix each item using **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**.

---

## 21.2 Built-In Help & Support Resources

LedgerWorks provides self-service help directly inside the application:

1. **In-App Help Centre (`/help`):**
   - Click **Help centre** in the **Group** section of the left navigation drawer (or click a contextual **Help** link on screens such as Claims, Vouchers, Bills, Projects, or Petty Cash).
   - Browse step-by-step guides tailored to your role, or type keywords (such as `TDS`, `petty cash`, `reconcile`, or `migration`) in **Search help guides**.
2. **Application Version & Update Status (`/about`):**
   - Click **About** in the **Group** menu to check which version of LedgerWorks Web or Windows Desktop you are running before reporting an issue.
3. **Who to Contact in Your Organization:**
   - **Account access, new invitations, role changes, or password/MFA resets:** Contact your **Company Administrator** or **Owner**.
   - **Closed accounting periods, unmapped ledgers, or approval delays:** Contact your **Accountant**, **Approver**, or **Company Administrator**.
   - **Desktop installation, LAN/Tailscale server addresses, or device approvals:** Contact your **Company Administrator** or internal **IT Support**.

> **Important Tip:** When asking your administrator or IT team for help, always include:
> 1. Your **Company Name** (shown in the top-right Company Switcher)
> 2. The **Screen Name** or document number (e.g., `Bill SCT/2026/001`)
> 3. The exact **Error Message** displayed on screen
> 4. Whether you are using the **Web browser** or **Windows Desktop app** (and whether **Working offline** is shown).
