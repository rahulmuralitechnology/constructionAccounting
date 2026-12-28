# Chapter 11: Security Hardening & Compliance Controls

LedgerWorks applies defense-in-depth across network proxies, PostgreSQL Row-Level Security, authentication rate limits, encrypted desktop storage, and statutory tax controls. Use this chapter as a security verification baseline on every client deployment.

---

## 11.1 Network, Proxy & Firewall Isolation

| Layer                                   | Security Control Implemented                                                                                                                                           | Developer Verification                                                                                            |
| :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| **Host Firewall (`ufw` / `firewalld`)** | Only ports `80` and `443` should accept LAN connections; SSH (`22`) restricted to IT admin IPs.                                                                        | Confirm `postgres:5432`, `storage:8333`, and `api:3000` have no `ports:` mappings in `deploy/docker-compose.yml`. |
| **Caddy Security Headers**              | `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`.                                          | Inspect `curl -skI https://<HOST>/` headers.                                                                      |
| **Proxy Spoofing Protection**           | Caddy deletes incoming `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` headers on LAN and Tailscale hosts (`deploy/Caddyfile`).                                | External auditor read-only headers cannot be bypassed or forged on staff hosts.                                   |
| **Cloudflare Access (`audit.*`)**       | Setting `CLOUDFLARE_ACCESS_REQUIRED=true` enforces Cloudflare Access identity/JWT verification alongside `auditor`-only login & `403 TUNNEL_READ_ONLY` write blocking. | Confirm non-auditor login returns `403 TUNNEL_ACCESS_DENIED` on the auditor hostname.                             |

---

## 11.2 Database & Storage Isolation

- **PostgreSQL Row-Level Security (`ledgerworks_app`):** The privileged `POSTGRES_USER` runs only during `setup` migrations (`dist/seed.js`) and backup jobs. Runtime `api` traffic always connects using the restricted `ledgerworks_app` role (`APP_DB_PASSWORD`), enforcing database-level company isolation.
- **S3 Attachment Credentials:** `storage` (SeaweedFS) runs on the internal Compose network only, accessed via random 48-char `S3_ACCESS_KEY` / `S3_SECRET_KEY`.
- **Encrypted Desktop Storage:** On Windows workstations, `offline.db` and cached credentials use Chromium/Electron `safeStorage` (Windows DPAPI tied to the OS user account) and support remote wipe on device revocation.

---

## 11.3 Authentication, Sessions & Secret Custody

| Policy Setting (`apps/server/src/config.ts`)   | Default                          | Purpose                                                                                                                                         |
| :--------------------------------------------- | :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| Password Minimum Length                        | `12 characters`                  | Enforced on invite acceptance, password reset, and `cli.js create-user`.                                                                        |
| `SESSION_IDLE_TIMEOUT_MINUTES`                 | `30`                             | Expires inactive sessions automatically.                                                                                                        |
| `SESSION_ABSOLUTE_TIMEOUT_HOURS`               | `12`                             | Forces re-authentication after a full workday shift.                                                                                            |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCKOUT_MINUTES` | `5` / `15`                       | Locks out brute-force password guessing per account (+ IP cap `50`).                                                                            |
| `MFA_ENCRYPTION_KEY`                           | Auto 48-hex                      | Encrypts TOTP secrets at rest; back up offline alongside `deploy/.env`.                                                                         |
| Mandatory MFA Rollout                          | CLI `require-mfa`                | Enforce Two-Step Verification for **Owner** and **Accountant** accounts before go-live.                                                         |
| AI & MCP Access (`/mcp`)                       | Hashed Bearer Token              | Strictly **read-only** `POST /api/mcp` queries scoped by user RBAC and PostgreSQL RLS (`ledgerworks_app`); revocable instantly on `/mcp`.       |
| Offsite Git Backups (`v2`)                     | `LWENC1` AES-256-GCM + `LWPACK1` | DB dump, roles, `server/.env`, `deploy/.env`, configs, and S3 attachments are encrypted before push — zero plaintext secrets ever reach GitHub. |

---

## 11.4 File Permissions & Financial Governance

- Keep `deploy/.env` permissions at `0600` (`chmod 600 deploy/.env`), owned by the deployment service user only—never commit `deploy/.env` or `ledgerworks-ca.crt` private keys to Git.
- Store `BACKUP_ENCRYPTION_KEY` off-server (on the active production deployment: **Google Password Manager** → `chrome://password-manager/passwords/ledgerworks.bkp`, site `ledgerworks.bkp`, username `BACKUP_ENCRYPTION_KEY`, profile `rahulmuralitechnology@gmail.com`).
- **Posted Entry & Period Controls:** Posted **Project Period Bills** remain locked against direct edits until explicitly unlocked by the **Owner** (`0095_period_bill_edit_lock.sql`). Audited edits/deletions of standalone posted vouchers (`0096_allow_audited_posted_voucher_mutation.sql`) preserve full audit history.
- Coordinate with the client's **Chartered Accountant** before go-live to inspect GST codes and TDS sections and record **CA tax sign-off** inside `/c/:id/tax-codes`.
