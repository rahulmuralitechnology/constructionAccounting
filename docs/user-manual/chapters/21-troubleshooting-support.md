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
