# Chapter 11: Security Hardening & Compliance Controls

LedgerWorks applies defense-in-depth across network proxies, PostgreSQL Row-Level Security, authentication rate limits, encrypted desktop storage, and statutory tax controls. Use this chapter as a security verification baseline on every client deployment.

---

## 11.1 Network, Proxy & Firewall Isolation

| Layer | Security Control Implemented | Developer Verification |
| :--- | :--- | :--- |
| **Host Firewall (`ufw` / `firewalld`)** | Only ports `80` and `443` should accept LAN connections; SSH (`22`) restricted to IT admin IPs. | Confirm `postgres:5432`, `storage:8333`, and `api:3000` have no `ports:` mappings in `deploy/docker-compose.yml`. |
| **Caddy Security Headers** | `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`. | Inspect `curl -skI https://<HOST>/` headers. |
| **Proxy Spoofing Protection** | Caddy deletes incoming `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` headers on LAN and Tailscale hosts (`deploy/Caddyfile`). | External auditor read-only headers cannot be bypassed or forged on staff hosts. |
| **Cloudflare Access (`audit.*`)** | Setting `CLOUDFLARE_ACCESS_REQUIRED=true` enforces Cloudflare Access identity/JWT verification alongside `auditor`-only login & `403 TUNNEL_READ_ONLY` write blocking. | Confirm non-auditor login returns `403 TUNNEL_ACCESS_DENIED` on the auditor hostname. |

---

## 11.2 Database & Storage Isolation

- **PostgreSQL Row-Level Security (`ledgerworks_app`):** The privileged `POSTGRES_USER` runs only during `setup` migrations (`dist/seed.js`) and backup jobs. Runtime `api` traffic always connects using the restricted `ledgerworks_app` role (`APP_DB_PASSWORD`), enforcing database-level company isolation.
- **S3 Attachment Credentials:** `storage` (SeaweedFS) runs on the internal Compose network only, accessed via random 48-char `S3_ACCESS_KEY` / `S3_SECRET_KEY`.
- **Encrypted Desktop Storage:** On Windows workstations, `offline.db` and cached credentials use Chromium/Electron `safeStorage` (Windows DPAPI tied to the OS user account) and support remote wipe on device revocation.

---

## 11.3 Authentication, Sessions & Secret Custody

| Policy Setting (`apps/server/src/config.ts`) | Default | Purpose |
| :--- | :--- | :--- |
| Password Minimum Length | `12 characters` | Enforced on invite acceptance, password reset, and `cli.js create-user`. |
| `SESSION_IDLE_TIMEOUT_MINUTES` | `30` | Expires inactive sessions automatically. |
| `SESSION_ABSOLUTE_TIMEOUT_HOURS` | `12` | Forces re-authentication after a full workday shift. |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCKOUT_MINUTES` | `5` / `15` | Locks out brute-force password guessing per account (+ IP cap `50`). |
| `MFA_ENCRYPTION_KEY` | Auto 48-hex | Encrypts TOTP secrets at rest; back up offline alongside `deploy/.env`. |
| Mandatory MFA Rollout | CLI `require-mfa` | Enforce Two-Step Verification for `owner`, `company_admin`, and `accountant` accounts before go-live. |

---

## 11.4 File Permissions & Financial Governance

- Keep `deploy/.env` permissions at `0600` (`chmod 600 deploy/.env`), owned by the deployment service user only—never commit `deploy/.env` or `ledgerworks-ca.crt` private keys to Git.
- Coordinate with the client's **Chartered Accountant** before go-live to inspect GST codes and TDS sections and record **CA tax sign-off** inside `/c/:id/tax-codes`.
