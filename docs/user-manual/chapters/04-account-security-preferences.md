# Chapter 4: Customer Profile, Security & Preferences

This chapter explains how to inspect your user profile and company role assignments, protect your account with **Two-Step Verification (MFA)**, save recovery codes, manage your notification preferences, and understand how password or name changes work.

---

## 4.1 Viewing Your Profile & Company Assignments

LedgerWorks does not expose a self-service "Edit profile" screen—your name, email address, and company role permissions are controlled centrally by your **Owner** or **Company Administrator** to preserve audit integrity.

1. Click **Home** (`/home`) in the left navigation drawer.
2. At the top of the page, check your **Display Name** and **Email address**.
3. Under **Your companies**, check every company you can access and your exact **Role** (and monetary **Approval limit**, if applicable).

> **Need to change your name, email, or role?** Contact your **Owner** or **Company Administrator**. They can update your user details and company roles from the **Users** screen (see [Chapter 18](18-organization-administration.md)).

> **Need to change your password?** LedgerWorks uses verified email reset tokens instead of an in-session password form. Sign out and use **Forgot password?** on the Sign-In page as shown in [Section 2.6](02-getting-started.md#26-forgot-password-and-password-reset).

---

## 4.2 Enabling Two-Step Verification (TOTP MFA)

Two-Step Verification adds an extra layer of protection so someone who guesses or steals your password still cannot sign in without your phone's authenticator code. Your organization can also require MFA for sensitive roles such as Owner, Company Administrator, or Accountant.

### Setting Up an Authenticator App

**Step 1:** Click **Security settings** (`/security`) in the left navigation drawer (Group Menu).

**Step 2:** Verify that **Two-step verification** currently shows `Off`, then click **Set up two-step verification**.

![Screenshot 10: Security settings page before enabling Two-step verification](../screenshots/010-security-mfa-off.png)
*Screenshot 10: Security settings page before enabling Two-step verification.*

**Step 3:** Open an authenticator app on your phone (such as Google Authenticator, Microsoft Authenticator, or Authy) and scan the **QR code** displayed on screen (or copy the **Setup key** manually into your app).

**Step 4:** Enter the **6-digit code** currently shown in your authenticator app into the **6-digit code** field, then click **Turn on**.

![Screenshot 11: Scanning the QR code and entering the 6-digit authenticator code](../screenshots/011-security-mfa-qr.png)
*Screenshot 11: Scanning the QR code and entering the 6-digit authenticator code.*

### Saving Your 10 Single-Use Recovery Codes

**Step 5:** LedgerWorks immediately generates **10 single-use recovery codes**. Print them, write them down, or store them in a secure password manager in case you lose or replace your phone.

**Step 6:** Click **I have saved my recovery codes**.

![Screenshot 12: Saving your 10 single-use recovery codes safely](../screenshots/012-security-recovery-codes.png)
*Screenshot 12: Saving your 10 single-use recovery codes safely.*

**Step 7:** Confirm that the **Security settings** screen now displays **On** next to Two-step verification.

![Screenshot 13: Security settings showing Two-step verification active](../screenshots/013-security-mfa-on.png)
*Screenshot 13: Security settings showing Two-step verification active.*

**Expected Outcome:** From your next sign-in onward, LedgerWorks prompts you for a 6-digit code (or one unused recovery code) after verifying your password (see Screenshot 14 in [Chapter 2](02-getting-started.md)).

### Turning Off or Resetting MFA
- You can turn off Two-Step Verification directly on `/security` by confirming with a valid code—unless your organization policy marks your role as requiring MFA.
- If you lose both your authenticator phone and all recovery codes, contact your **Owner** or **Company Administrator** to reset your MFA from **Users**.

---

## 4.3 Remote Access Channels *(Owner View)*

If you hold the **Owner** role, **Security settings** (`/security`) also displays the **Remote access** card showing which remote connection channels (such as Office LAN, Tailscale private network, or Read-only auditor access) are configured for your server.

![Screenshot 20: Security settings page showing Remote access channels (Owner view)](../screenshots/020-owner-remote-access.png)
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

![Screenshot 23: Alert settings tab for toggling in-app/email alerts and low petty cash threshold](../screenshots/023-alert-settings.png)
*Screenshot 23: Alert settings tab for toggling in-app/email alerts and low petty cash threshold.*

**Expected Outcome:** Your notification bell, Notification Centre, and email digests reflect your chosen alert rules immediately. (See [Chapter 17](17-search-notifications-help.md) for viewing active alerts and sending an email digest.)
