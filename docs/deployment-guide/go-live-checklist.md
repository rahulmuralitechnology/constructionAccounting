# Appendix C: Client-Site Go-Live & Deployment Sign-Off Checklist

Use this checklist before handing over a client installation to the organization's Owner and accounting team.

---

## C.1 Server & Container Readiness

- [ ] Host OS updated, Docker Engine + Compose v2 installed, and static LAN IP / internal DNS (`LEDGERWORKS_HOST`) configured.
- [ ] Firewall restricts inbound LAN ports strictly to `80` and `443` (ports `5432`, `8333`, and `3000` remain internal to Docker).
- [ ] `deploy/.env` created via `node deploy/scripts/init-env.mjs` with `0600` permissions, `HTTP_PORT=80`, `HTTPS_PORT=443`, and accurate `PUBLIC_URL`.
- [ ] Production SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`) configured and test reset email verified.
- [ ] **`MFA_ENCRYPTION_KEY`** and **`BACKUP_ENCRYPTION_KEY`** backed up securely off-server in the client's password vault / IT safe.
- [ ] Production containers built and running (`docker compose -f deploy/docker-compose.yml ps -a`), `setup` exited `0`, and `https://<HOST>/status` reports both Database and Storage healthy.

---

## C.2 HTTPS Trust & Identity Bootstrap

- [ ] Caddy root CA certificate (`ledgerworks-ca.crt`) exported from `web:/data/caddy/pki/authorities/local/root.crt` (or enterprise/public TLS configured).
- [ ] Root CA installed in **Trusted Root Certification Authorities** across all office and site Windows/macOS/Linux workstations.
- [ ] Initial **Owner** account created via `dist/cli.js create-user --owner` and MFA enabled/enforced (`require-mfa`).
- [ ] Legal companies created via `/companies`, initial staff invited via `/users`, and project access / approval limits configured.

---

## C.3 Remote Access _(If Enabled)_

- [ ] **Tailscale / Headscale:** `LEDGERWORKS_TAILSCALE_HOST` configured, `--profile tailscale` (or host `setup-tailscale.sh`) connected, and LAN → Tailscale failover tested off-LAN.
- [ ] **External Auditor Portal:** `CLOUDFLARE_AUDITOR_HOST`, `CLOUDFLARE_ACCESS_REQUIRED=true`, `CLOUDFLARE_ACCESS_TEAM_DOMAIN`, `CLOUDFLARE_ACCESS_AUD`, and `CLOUDFLARED_TUNNEL_TOKEN` configured; confirmed external auditor signs in read-only and staff accounts receive `403 TUNNEL_ACCESS_DENIED`.

---

## C.4 Windows Desktop Rollout _(If Used)_

- [ ] Windows NSIS installer packaged & signed (`LedgerWorks-Setup-<ver>.exe`), and optionally uploaded to `/updates` via `POST /api/admin/desktop-updates`.
- [ ] Workstation installs connected over Office LAN / Tailscale, registered under `/devices` with unique voucher prefixes, and confirmed `Offline ready`.
- [ ] Offline time-limit policy configured on `/devices` and test `/about` update check passed.

---

## C.5 Backups, Disaster Recovery & Documentation Sign-Off

- [ ] Initial full backup executed cleanly (`pnpm backup:run -- --type full --mode prod`).
- [ ] Isolated staging restore drill executed and verified (`pnpm backup:restore-staging -- --mode prod`).
- [ ] Nightly `02:00` full backup and weekly Sunday `03:00` restore verification cron jobs installed (`install-backup-cron.sh`).
- [ ] Owner verified green backup telemetry on `/backups` (`Verify storage & archiver`).
- [ ] **Windows Native Production:** Blue-green supervisor healthy (`deploy-live -Status`), `LedgerWorks-DailyBackup` task registered (`Ready`, 15-min interval), latest `backup/YYYY-MM-DD_HH-MM-SS` pushed to GitHub, `D:\LedgerWorks-Backups\Restore-From-Git.cmd` present, and `restore-from-git.mjs --latest --test-only --yes` passed.
- [ ] **AI & MCP (if enabled):** Verified `/mcp` token creation and read-only query response against `/api/mcp`.
- [ ] Client IT Administrator received copies of `deploy/.env` keys (stored **outside** Git), `ledgerworks-ca.crt`, [Backup & Recovery Guide](../backup-and-recovery.md), and the [Customer User Manual](../user-manual/README.md).

| Sign-Off Role               | Name | Signature | Date |
| :-------------------------- | :--- | :-------- | :--- |
| **Deployment Engineer**     |      |           |      |
| **Client IT Administrator** |      |           |      |
| **Business Owner**          |      |           |      |
