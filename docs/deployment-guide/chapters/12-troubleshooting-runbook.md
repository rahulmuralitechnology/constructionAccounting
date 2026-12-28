# Chapter 12: Deployment Troubleshooting Runbook

Use this diagnostic runbook to resolve build, startup, TLS, email, backup, remote access, and desktop workstation issues during deployment or support calls.

---

## 12.1 Container Build & Startup Issues

### Parallel Image Build Conflict (`image "ledgerworks-api:0.0.0": already exists`)

- **Cause:** Running `docker compose up --build` on older/parallel BuildKit versions builds `setup` and `api` concurrently into the same target tag.
- **Fix:** Build sequentially once before bringing containers up:
  ```sh
  docker compose -f deploy/docker-compose.yml build && \
  docker compose -f deploy/docker-compose.yml up -d --wait
  ```

### `api` Does Not Start (`setup` Failed)

- **Diagnostic:**
  ```sh
  docker compose -f deploy/docker-compose.yml logs setup
  ```
- **Common Causes & Fixes:**
  - `APP_DB_PASSWORD` < 16 chars or `MFA_ENCRYPTION_KEY` < 32 chars → re-run `node deploy/scripts/init-env.mjs` or lengthen keys in `deploy/.env`.
  - `postgres` or `storage` failed healthcheck → inspect `docker compose -f deploy/docker-compose.yml logs postgres storage`.

### Port `80` or `443` Already in Use

- **Diagnostic:** `sudo ss -tulpn | grep -E ':(80|443)\s'`
- **Fix:** Stop conflicting host nginx/apache service (`sudo systemctl disable --now nginx`), or set `HTTP_PORT=8080` and `HTTPS_PORT=8443` temporarily in `deploy/.env`.

---

## 12.2 HTTPS, Email & Login Failures

### Browser Shows Certificate Warning (`ERR_CERT_AUTHORITY_INVALID`)

- **Cause:** Client workstation does not trust Caddy's internal root CA, or `LEDGERWORKS_HOST` does not match the hostname typed in the browser.
- **Fix:** Export `./ledgerworks-ca.crt` (`docker compose -f deploy/docker-compose.yml cp web:/data/caddy/pki/authorities/local/root.crt ./ledgerworks-ca.crt`), install into Windows `Cert:\LocalMachine\Root` ([Chapter 4](04-https-caddy-ca-trust.md)), and access using the exact `LEDGERWORKS_HOST` hostname.

### Password Reset / Invite Emails Not Arriving

- **Diagnostic:** Inspect `docker compose -f deploy/docker-compose.yml logs api | grep -i -E 'mail|smtp|error'`
- **Fixes:**
  - Confirm `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASSWORD` are set in `deploy/.env` (when `SMTP_HOST` is blank and dev Mailpit isn't running, emails only log to `api` stdout).
  - Verify `PUBLIC_URL` matches the reachable client URL so emailed tokens point to the right host.

### Account Locked Out After Failed Logins

- **Cause:** `LOGIN_MAX_FAILURES` (`5`) triggered `15`-minute lockout (`LOGIN_LOCKOUT_MINUTES`).
- **Fix:** Wait 15 minutes, or if the password is forgotten, wait/reset via `cli.js force-password-reset --email <user>`.

---

## 12.3 Remote Access (`tailscale` & `cloudflared`) Issues

### Auditor Gets `403 TUNNEL_ACCESS_DENIED` or `403 TUNNEL_READ_ONLY`

- **Cause:** Expected security enforcement when:
  1. An Owner or Accountant tries signing in via `CLOUDFLARE_AUDITOR_HOST` (`TUNNEL_ACCESS_DENIED` — auditor role only).
  2. Cloudflare Access email header mismatches the LedgerWorks email when `CLOUDFLARE_ACCESS_REQUIRED=true`.
  3. Any write action is attempted over the auditor tunnel (`TUNNEL_READ_ONLY`).

### Desktop Cannot Fail Over to Tailscale

- **Fix:** Confirm both `LEDGERWORKS_TAILSCALE_HOST` is set in `deploy/.env` **and** the workstation has the exact HTTPS Tailscale URL configured under **Server connection** (`/server` or `LEDGERWORKS_SERVER_TAILSCALE`).

---

## 12.4 Backup, Restore & Windows Desktop Issues

### `pnpm backup:run` Fails on Missing Stanza or Encryption Key

- **Fix:** Ensure `BACKUP_ENCRYPTION_KEY` is populated in `deploy/.env` and containers are running with production mode explicitly specified (`pnpm backup:run -- --type full --mode prod`). Inspect `/var/log/pgbackrest/` inside `postgres` container if WAL push reports errors.

### Desktop Shows Unreachable / Fails Auto-Update Check

- **Fixes:**
  - Confirm Caddy root CA is trusted in Windows `Cert:\LocalMachine\Root` (or passed via `LEDGERWORKS_CA_CERT`).
  - Confirm `latest.yml` returns HTTP `200`: `curl -sk https://<HOST>/updates/latest.yml`.
  - Remember `apps/desktop/electron-builder.yml` sets `verifyUpdateCodeSignature: true`—production auto-updates must be Authenticode-signed with the `.pfx` certificate.

### Disk Space Growing Due to WAL or Attachments

- **Diagnostic:**
  ```sh
  df -h
  docker system df -v
  ```
- **Fix:** Run a scheduled full backup (`pnpm backup:run -- --type full --mode prod`) so expired `pgbackrest` diffs/WAL beyond `repo1-retention-full=7` prune cleanly. Never manually delete files inside `postgres-data` or `pgbackrest-data`.

---

## 12.5 Live Windows Blue-Green, Git Backup/Restore & AI/MCP Issues

### Checking Live Slots or Rolling Back (`deploy-live`)

```bash
deploy-live -Status < /dev/null
deploy-live -Rollback < /dev/null   # Zero-downtime cutover back to previous slot
```

If the supervisor control plane (`127.0.0.1:48081`) is unresponsive, inspect `C:\Users\User\AppData\Local\LedgerWorks\server\logs\supervisor.log` and restart via `winps -File 'deploy\scripts\setup-blue-green.ps1' -Force < /dev/null`.

### Daily Git Backup Deferred or Failed

- **Check logs:** `C:\Users\User\AppData\Local\LedgerWorks\server\logs\backup.log` and `last-git-backup.json`.
- **Offline catch-up:** If the server had no internet earlier, `LedgerWorks-DailyBackup` retries automatically every **15 minutes** and pushes once online.
- **SSH / WSL Git auth check:**
  ```bash
  winps -Command "wsl.exe -d Ubuntu -- git -C /mnt/c/Users/User/Downloads/constructionAccounting-production/constructionAccounting-production ls-remote --heads origin" < /dev/null
  ```

### `Restore-From-Git.cmd` Reports `backup.lock held` or Needs Dry-Run Testing

- Wait for any active backup/restore to finish (locks older than 2 hours or belonging to a dead PID clear automatically).
- Dry-run the latest v2 GitHub backup safely against a temporary DB without touching live data:
  ```bash
  winps -Command 'node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --test-only --yes' < /dev/null
  ```
- If the Web UI is down, double-click **`D:\LedgerWorks-Backups\Restore-From-Git.cmd`** directly on the server PC.

### AI Assistant Receives `401` from `/api/mcp`

- Tokens are revoked or expired, or the `Authorization: Bearer <token>` header is missing. Open **AI & MCP** (`/mcp`) in LedgerWorks, create a fresh token, and update the AI client configuration. (Remember `GET /api/mcp` returns `405` by design — use `POST /api/mcp`.)
