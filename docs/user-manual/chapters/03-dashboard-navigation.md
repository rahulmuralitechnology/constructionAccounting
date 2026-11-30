# Chapter 3: Customer Dashboard & Navigation

This chapter shows how to navigate your **Home** landing screen, switch between companies, use the toolbar quick actions, work on mobile screens, and use the **Owner Dashboard** (for Owners).

---

## 3.1 Your Home Screen (`Your companies`)

Immediately after signing in, LedgerWorks displays your **Home** page (`/home`).

- You see a personalized welcome heading along with your name, email address, and **Your companies** list.
- Each company card shows the **Company Legal Name**, **Company Code**, and your **assigned role** in that company (such as `Accountant`, `Project Manager`, `Approver`, `Cashier`, `Company Administrator`, `Owner`, or `Read-only Auditor`).
- On the **Windows Desktop Application**, the Home screen also displays the **This device** card showing your offline sync readiness (covered in [Chapter 16](16-windows-desktop-offline.md)).

**Step 1:** Review the list under **Your companies**.

**Step 2:** Click the company you want to work in.

![Screenshot 15: Home screen displaying Your companies and assigned roles](../screenshots/015-home-companies.png)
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

![Screenshot 16: Company workspace showing Left Navigation Drawer and Company Switcher](../screenshots/016-sidebar-company-switcher.png)
*Screenshot 16: Company workspace showing Left Navigation Drawer and Company Switcher.*

---

## 3.3 Top Toolbar Quick Actions & Status Indicators

At the top of every screen, the toolbar gives you one-click access to:

1. **Global search (`Ctrl+K` / `Cmd+K`):** Opens an instant search popup across ledgers, parties, vouchers, bills, invoices, and projects.
2. **Notification bell:** Displays a numeric badge when active alerts need attention (overdue bills, overdue invoices, pending approvals, low petty cash, or project budget warnings). Click it for a quick summary or to open the full **Notifications & alerts** centre.
3. **Desktop / Connection Status Badges *(when applicable)*:** On the Windows Desktop app, status chips show `Office LAN`, `Tailscale`, `Working offline`, `N pending change(s)`, or `N sync issue(s)`. Auditors using a remote tunnel see a `Read-only tunnel` indicator.

![Screenshot 17: Top toolbar with Global search (Ctrl+K) and Notification bell](../screenshots/017-topbar-search-notifications.png)
*Screenshot 17: Top toolbar with Global search (Ctrl+K) and Notification bell.*

---

## 3.4 Working on Mobile & Tablet Screens

If you open LedgerWorks on a phone or small tablet (for example at a construction site to submit a TA/DA claim or snap a receipt photo), the interface adapts automatically:

- The left navigation drawer collapses cleanly so tables and forms have full screen width.
- Tap the **`☰` Open navigation** button in the top-left corner whenever you need to switch screens.

![Screenshot 21: Responsive mobile layout (390×844) with navigation drawer toggle](../screenshots/021-mobile-responsive-view.png)
*Screenshot 21: Responsive mobile layout (390×844) with navigation drawer toggle.*

---

## 3.5 Owner Dashboard (Multi-Company Executive View)

> **Access:** Available to users with the **Owner** role.

The **Owner dashboard** (`/owner-dashboard`) brings together financial health, cash position, overdue items, pending approvals, and project budgets across all companies in one executive overview.

### Viewing Group KPI Summary Cards

**Step 1:** Click **Owner dashboard** in the left navigation drawer (Group Menu).

**Step 2:** Use the **Company filter** and **Date range** controls at the top if you want to focus on specific entities or a specific financial period.

**Step 3:** Review the **8 summary KPI cards**, covering Total Cash & Bank, Receivables, Payables, Revenue, Expenses, Net Profit, Pending Approvals, and Budget Variance.

![Screenshot 18: Owner dashboard filters and 8 group KPI summary cards](../screenshots/018-owner-dashboard-kpis.png)
*Screenshot 18: Owner dashboard filters and 8 group KPI summary cards.*

### Drilling Down by Company & Pending Items

**Step 4:** Scroll down to the **By company** table to compare cash, receivables, payables, and profit side by side for every company. Click any company name to open that company's workspace directly.

**Step 5:** Review the **Pending items** and **Project summary** panels below to spot overdue bills, approval queues, or over-budget construction sites immediately.

![Screenshot 19: Owner dashboard By company drill-down table and Pending items](../screenshots/019-owner-dashboard-companies.png)
*Screenshot 19: Owner dashboard By company drill-down table and Pending items.*

**Expected Outcome:** Owners can spot cash bottlenecks, overdue receivables, approval backlogs, or construction budget overruns across the entire organization in seconds.
