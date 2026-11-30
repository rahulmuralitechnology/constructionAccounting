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

![Screenshot 101: Windows Desktop Server connection screen for Office LAN and Tailscale addresses](../screenshots/101-desktop-server-connection.png)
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
2. Note your unique **Device ID** and current status (`Pending approval`). Share the Device ID with your **Owner** or **Company Administrator** so they can approve it under **Devices** ([Chapter 18](18-organization-administration.md)).
3. After your Administrator approves the device and assigns its voucher prefix, click **Check again**.

![Screenshot 102: Windows Desktop This device card showing device ID and registration status](../screenshots/102-desktop-device-registration.png)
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

![Screenshot 105: Windows Desktop Working offline indicator in top toolbar and This device card](../screenshots/105-desktop-working-offline.png)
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

![Screenshot 106: Viewing Trial balance offline in the Windows Desktop application](../screenshots/106-desktop-offline-reports.png)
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

![Screenshot 104: Windows Desktop Sync issues inbox for resolving offline conflicts](../screenshots/104-desktop-sync-issues.png)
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

![Screenshot 103: Windows Desktop About and software updates screen](../screenshots/103-desktop-about-updates.png)
*Screenshot 103: Windows Desktop About and software updates screen.*

### Expected Outcome
Your Windows Desktop client stays current with the latest security fixes, tax enhancements, and sync improvements.

### Possible Errors and Solutions
- **"Check for updates failed":** Confirm the Desktop app currently shows connected (`Office LAN` or `Tailscale`) rather than `Working offline`.

### Important Notes for Customers
- Your local offline settings and encrypted database remain intact across software updates.
