# Chapter 2: Getting Started

This chapter explains how to open LedgerWorks, understand system requirements, accept an invitation, sign in for the first time, use Two-Step Verification, reset a forgotten password, and sign out safely.

---

## 2.1 How to Access LedgerWorks

LedgerWorks is available in two forms:

1. **Web Application:** Open a supported web browser and go to your organization's LedgerWorks address (for example, `https://localhost:8443` in office or the link shared by your Company Administrator).
2. **Windows Desktop Application:** Installed on office or construction-site Windows computers for staff who need to work offline when site internet is unavailable. (See [Chapter 16](16-windows-desktop-offline.md) for Desktop setup and offline sync.)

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

![Screenshot 9: Accept your invitation screen to choose your password](../screenshots/009-accept-invite.png)
*Screenshot 9: Accept your invitation screen to choose your password.*

**Expected Outcome:** Your account is activated, your companies and roles are linked automatically, and LedgerWorks signs you in or directs you to the Sign-In page.

> **Important Note:** Invitation links expire after a short period for security. If your link has expired, ask your Company Administrator to resend your invitation from **Users**.

---

## 2.5 Signing In to LedgerWorks

**Step 1:** Open the LedgerWorks Web URL in your browser (or launch the LedgerWorks Windows Desktop app). The **Sign in to LedgerWorks** screen appears.

![Screenshot 1: LedgerWorks Sign-In Page](../screenshots/001-login-page.png)
*Screenshot 1: LedgerWorks Sign-In Page.*

**Step 2:** Enter your registered work email address in the **Email** field and your password in the **Password** field.

![Screenshot 2: Entering your registered Email and Password](../screenshots/002-login-credentials.png)
*Screenshot 2: Entering your registered Email and Password.*

**Step 3:** Click the **Sign in** button.

![Screenshot 3: Clicking the Sign in button to access your account](../screenshots/003-login-signin-button.png)
*Screenshot 3: Clicking the Sign in button to access your account.*

**Step 4 (If Two-Step Verification Is Turned On):** If you have enabled Two-Step Verification (see [Chapter 4](04-account-security-preferences.md)), LedgerWorks displays the **Two-step verification** challenge. Open your authenticator app, enter the **6-digit code** in **Authentication code** (or switch to a single-use recovery code if you do not have your phone), and submit.

![Screenshot 14: Two-step verification challenge during sign-in](../screenshots/014-mfa-challenge.png)
*Screenshot 14: Two-step verification challenge during sign-in.*

**Expected Outcome:** You land on your **Home** screen showing **Your companies** and your assigned role in each company.

---

## 2.6 Forgot Password and Password Reset

If you forget your password—or need to change your current password—use the self-service email reset flow.

**Step 1:** On the **Sign in to LedgerWorks** page, click the **Forgot password?** link below the form.

**Step 2:** Enter your registered **Email** address and click **Send reset link**.

![Screenshot 5: Forgot password screen with Send reset link highlighted](../screenshots/005-forgot-password.png)
*Screenshot 5: Forgot password screen with Send reset link highlighted.*

**Step 3:** Open your email inbox, find the LedgerWorks reset email, and click the password reset link.

**Step 4:** On the **Choose a new password** screen, enter your **New password** (at least 12 characters) and repeat it in **Confirm new password**.

**Step 5:** Click **Set new password**.

![Screenshot 6: Choose a new password screen opened from your email reset link](../screenshots/006-reset-password.png)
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

![Screenshot 4: Home screen with Sign out and Sign out of all devices buttons](../screenshots/004-home-signout.png)
*Screenshot 4: Home screen with Sign out and Sign out of all devices buttons.*

**Expected Outcome:** You are signed out immediately and returned to the **Sign in to LedgerWorks** screen.
