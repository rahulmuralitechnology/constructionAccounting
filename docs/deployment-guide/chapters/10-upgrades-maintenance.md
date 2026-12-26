# Chapter 10: Safe Upgrades & Ongoing Maintenance

Follow this zero-surprise checklist whenever deploying a newer LedgerWorks version onto an existing client server.

---

## 10.1 Pre-Upgrade Safety Steps

1. **Notify Staff:** Schedule upgrades outside business hours (or ask Windows Desktop users to sync pending offline entries cleanly first).
2. **Run a Fresh Full Backup & Staging Verify:**
   ```sh
   pnpm backup:run -- --type full --mode prod
   pnpm backup:restore-staging -- --mode prod
   ```
3. **Inspect Any Pending Migrations / Release Notes:** Verify disk free space (`df -h`) before building new images.

---

## 10.2 Upgrade Execution Steps

1. **Pull / Extract New Release Code:**
   ```sh
   cd /opt/ledgerworks
   git pull --ff-only   # Or extract verified release archive
   ```
2. **Update `APP_VERSION` in `deploy/.env`:**
   ```env
   APP_VERSION=1.1.0
   ```
3. **Check for Newly Added Environment Secrets:**
   Run `init-env.mjs`—if the newer release added new `=change-me` keys in `deploy/.env.example`, it appends only those missing keys without touching existing passwords or `MFA_ENCRYPTION_KEY` / `BACKUP_ENCRYPTION_KEY`:
   ```sh
   node deploy/scripts/init-env.mjs
   ```
4. **Build Updated Images & Restart Stack:**
   ```sh
   docker compose -f deploy/docker-compose.yml build
   docker compose -f deploy/docker-compose.yml up -d --wait
   ```
   *(Add `--profile tailscale` and/or `--profile cloudflare-tunnel` if those sidecars are active.)*

---

## 10.3 Automatic Migration & Post-Upgrade Verification

1. During startup, **`setup`** automatically applies any new Drizzle SQL migrations, updates the `ledgerworks_app` permissions if needed, and records the new `APP_VERSION` in `system_info`.
2. Confirm clean completion:
   ```sh
   docker compose -f deploy/docker-compose.yml ps -a
   docker compose -f deploy/docker-compose.yml logs setup
   curl -sk https://localhost:${HTTPS_PORT:-443}/api/health
   ```
3. If the release includes a newer Windows Desktop client, package and publish it via `POST /api/admin/desktop-updates` ([Chapter 8](08-desktop-auto-updates.md)).

---

## 10.4 Routine Maintenance Tasks

- **Monthly Log & Docker Prune:** Clean dangling unused build cache (`docker image prune -f`) while keeping active volumes untouched. **Never run `docker volume prune` or `docker compose down -v`.**
- **Monthly Disaster Recovery Drill Check:** Inspect `/backups` or `/var/log/ledgerworks/restore-verify.log` to confirm Sunday staging restore checks succeed continuously.
- **Quarterly Offsite Volume Verification:** Copy an encrypted `restic` snapshot directory off-server to cold/NAS storage and test decryption using `BACKUP_ENCRYPTION_KEY`.

---

## 10.5 Zero-Downtime Blue-Green Upgrades on Live Windows Host

For the native Windows production host (`C:\Users\User\AppData\Local\LedgerWorks\server\`), use **`deploy-live`** instead of Docker Compose:

```bash
deploy-live -Targets all < /dev/null      # Web + API + Desktop NSIS upgrade
deploy-live -Targets web,api < /dev/null  # Web + API only (fastest)
deploy-live -Status < /dev/null           # Inspect active/previous slots
deploy-live -Rollback < /dev/null         # Instant zero-downtime rollback
```

The script tests/builds natively on Windows, auto-backs up before DB migrations, stages and smoke-checks the inactive slot (`blue` `:3001` or `green` `:3002`), atomically reloads Caddy (`:8080`), and drains the old slot. Full details: [docs/windows-live-deployment.md](../../windows-live-deployment.md).
