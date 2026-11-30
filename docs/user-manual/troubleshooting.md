# Troubleshooting Guide

Use this guide to quickly diagnose and resolve common issues in LedgerWorks across the Web and Windows Desktop applications.

---

## 1. Sign-In & Access Issues

| Symptom | Likely Cause | How to Fix |
| :--- | :--- | :--- |
| **"Invalid email or password" or sign-in rejected** | Typo in email/password, Caps Lock is on, or password was changed. | Re-type your email and password carefully. If unsure, click **Forgot password?** on the sign-in screen to receive a reset link. |
| **Account temporarily locked message** | Five or more consecutive incorrect password attempts. | Wait 15 minutes for the automatic lock to clear, or reset your password using **Forgot password?**. |
| **"This invitation can no longer be used"** | The invitation link expired or was already accepted. | Ask your Company Administrator or Owner to open **Users**, select your profile, and click **Resend invitation**. |
| **Cannot sign in after being away from the desk** | Idle session timeout (default 30 minutes) or absolute session limit (12 hours) expired. | Sign in again on the login screen. Your previously saved drafts are preserved. |
| **Authenticator 6-digit code rejected** | Phone clock is out of sync or you entered an expired/already-used code. | Wait for the next 30-second code in your authenticator app, check that your phone's date/time is set to automatic, or click **Use a recovery code instead**. |
| **"This user is deactivated and cannot sign in"** | Your account was deactivated by the Owner. | Contact your company Owner to reactivate your account under **Users**. |

---

## 2. Permissions & Visibility Issues

| Symptom | Likely Cause | How to Fix |
| :--- | :--- | :--- |
| **A company does not appear on Home or Company Switcher** | You have not been granted access to that company, or the company is marked Inactive. | Ask your Owner or Company Administrator to verify your company membership under **Users**. |
| **"Your role does not allow you to…" error** | Your assigned role does not include that action (e.g., Cashier trying to post a Journal, or Auditor trying to create a bill). | Have an authorized team member perform the action, or ask your Company Administrator to adjust your role. |
| **A Project Manager cannot see a project** | The Project Manager is not assigned to that project. | Ask the Owner or Company Administrator to open the project and add the Project Manager under **Project team / Members**. |
| **A party or ledger is missing from a dropdown** | The party or ledger has been marked **Inactive**, or you are looking at the wrong company. | Check the **Current company** chip in the top-right corner, or ask an Accountant to reactivate the party/ledger if still needed. |

---

## 3. Accounting, Bills & Expense Issues

| Symptom | Likely Cause | How to Fix |
| :--- | :--- | :--- |
| **"Post voucher" button is disabled** | Total debits do not equal total credits, a required project/cost dimension is missing, or the date is in a closed period. | Check the live balance indicator at the bottom of the voucher lines, fill any required Project/Site/Cost Code tags, and ensure the voucher date is in an open period. |
| **Cannot submit a TA/DA claim** | An **Expense policy** requires a receipt attachment on one of your expense lines. | Upload the receipt image or PDF under **Attachments** and link it to the corresponding expense line, then click **Submit**. |
| **Duplicate warning when creating a party or supplier bill** | A party with a similar Name/PAN/GSTIN/Phone, or a bill with the same Supplier + Invoice Number + Amount, already exists. | Check the existing record first to avoid double payment. Only proceed if you have confirmed it is genuinely a separate record. |
| **Cannot close a month on Period close** | One or more items on the 5-point close checklist are still incomplete. | Resolve pending bank reconciliations, pending approvals, unsynced desktop devices, inter-company mismatches, and tax review items, then check off each item to enable **Close month**. |
| **Cannot generate Consolidated reports** | One or more company ledgers are not mapped to a Group report line. | Ask the Owner to open **Group account mapping**, map all listed unmapped ledgers, save, and re-run consolidation. |

---

## 4. Windows Desktop, Offline & Sync Issues

| Symptom | Likely Cause | How to Fix |
| :--- | :--- | :--- |
| **"Could not reach the LedgerWorks server" on Desktop** | You are away from the office LAN, Tailscale is disconnected, or the server address is incorrect. | Check your Wi-Fi/Tailscale connection. On **Server connection** (`/server`), verify the **Office network (LAN)** and **Tailscale** addresses, or click **Work offline** if offline mode is already ready. |
| **Desktop says "Waiting for approval" on Home** | Your Windows workstation has not yet been approved by an administrator. | Ask your Owner or Company Administrator to open **Devices**, locate your computer name and Device ID, and click **Approve**, then click **Check again** on your desktop. |
| **Cannot post offline on Desktop** | Either your role cannot post that document offline (e.g., Cashiers can only post petty cash offline), the amount exceeds your approval limit, or you passed the Day 7 offline limit. | Save as a draft and submit/sync once connected, or reconnect to the server to reset the offline timer. |
| **App is in Read-Only mode ("Offline time limit")** | The desktop has been offline past the configured Day 14 limit. | Connect to the office LAN or Tailscale so the desktop syncs pending changes and clears the lock automatically. |
| **Red/Amber "N sync issues" badge in top bar** | An offline change conflicted with server rules (e.g., month closed while offline, or draft edited elsewhere). | Click the **sync issues** badge (or open **Sync issues** from the Group menu) and choose **Re-date and resubmit**, **Keep offline changes**, or **Discard offline change**. |
| **Desktop wiped its local data and shows Device Registration** | An administrator de-registered the workstation (for example, if a laptop was reported lost or reassigned). | If authorized, request fresh device approval from your Company Administrator; otherwise contact IT/Finance support. |
