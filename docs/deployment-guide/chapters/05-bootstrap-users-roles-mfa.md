# Chapter 5: Bootstrapping Users, Company Access & MFA

On a fresh database, LedgerWorks has no pre-created login accounts (`setup` only runs schema migrations, DB role setup, and S3 bucket creation). Use the built-in server CLI (`apps/server/dist/cli.js`) inside the `api` container to create the initial **Owner** account, and optionally provision or repair any user's access, MFA, or password reset.

---

## 5.1 Creating the First Group Owner

Always pass `--password-stdin` so passwords never appear in `ps` output or shell history. Passwords must be **at least 12 characters** (`validatePasswordPolicy` in `apps/server/src/auth/password.ts`).

```sh
docker compose -f deploy/docker-compose.yml exec -i api \
  node dist/cli.js create-user \
  --email owner@clientcompany.in \
  --name "Managing Director" \
  --password-stdin \
  --owner <<'EOF'
Replace-With-Strong-12Plus-Char-Password!
EOF
```

- `--owner` sets `users.isOwner = true`, granting automatic organization-wide access to **Companies**, **Owner dashboard**, **Consolidated reports**, **Backups & recovery**, **Users**, **Devices**, and every company created later.

---

## 5.2 Creating Standard Users & Granting Company Roles via CLI

While day-to-day staff onboarding should use the web UI (`/users` → **Invite user**, which emails an accept-invite token), administrators can also script user creation and role grants via CLI:

### Create a Standard Non-Owner User
```sh
docker compose -f deploy/docker-compose.yml exec -i api \
  node dist/cli.js create-user \
  --email accountant@clientcompany.in \
  --name "Senior Accountant" \
  --password-stdin <<'EOF'
Temporary-Initial-Password-2026!
EOF
```

### Grant Company Access & Built-In Role
Available role keys (`packages/domain/src/users.ts`):
- `company_admin` (Company Administrator)
- `accountant` (Accountant)
- `project_manager` (Project Manager — project-scoped)
- `approver` (Approver — supports optional rupee approval ceiling)
- `cashier` (Cashier)
- `auditor` (Read-only Auditor — default if `--role` omitted)

```sh
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js grant-company \
  --email accountant@clientcompany.in \
  --company APEXB \
  --role accountant
```

For an **Approver** with a `₹5,00,000` (`50,000,000` paise) approval ceiling:

```sh
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js grant-company \
  --email approver@clientcompany.in \
  --company APEXB \
  --role approver \
  --approval-limit-paise 50000000
```

*(Pass `--approval-limit-paise null` or `""` to remove an approval cap later.)*

---

## 5.3 Requiring Two-Step Verification (MFA), Resetting Lost Phones & Forcing Password Resets

```sh
# Require TOTP two-step verification (blocks turning MFA off; forces enrollment at next login)
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js require-mfa --email owner@clientcompany.in

# Remove TOTP authenticator & recovery codes (for example, if a user lost their phone)
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js reset-mfa --email user@clientcompany.in

# Revoke all active sessions and email a forced 24-hour password reset link
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js force-password-reset --email user@clientcompany.in
```

---

## 5.4 Web UI Handover (`/users`)

Once the Owner signs in via browser and creates the initial companies under **Companies** (`/companies`), ongoing user invitations, project assignments for Project Managers, approval limit updates, and user deactivation can all be managed directly in the web UI under **Users** (`/users`):

![Users administration list at /users](../screenshots/08-users-admin-list.png)
*Figure 2: Web UI `/users` administration screen used by Owners and Company Administrators to invite colleagues and manage company roles.*
