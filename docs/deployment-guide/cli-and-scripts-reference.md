# Appendix B: CLI, Docker & Scripts Reference

Quick-reference command sheet for deploying, administering, backing up, and packaging LedgerWorks.

---

## B.1 Server Lifecycle (Docker Compose)

```sh
# Generate deploy/.env with secure 48-hex secrets (safe on re-run)
node deploy/scripts/init-env.mjs

# Build & start production stack cleanly (postgres, storage, setup, api, web)
docker compose -f deploy/docker-compose.yml build
docker compose -f deploy/docker-compose.yml up -d --wait

# Include optional remote access profiles
docker compose -f deploy/docker-compose.yml --profile tailscale --profile cloudflare-tunnel up -d
docker compose -f deploy/docker-compose.yml --profile ngrok up -d

# Developer / single-machine ngrok stack helpers
pnpm deploy:ngrok:up
pnpm deploy:ngrok:down
pnpm deploy:ngrok:host

# Inspect service health & logs
docker compose -f deploy/docker-compose.yml ps -a
docker compose -f deploy/docker-compose.yml logs -f api web

# Stop stack cleanly (NEVER pass -v in production, which deletes data volumes)
docker compose -f deploy/docker-compose.yml down
```

---

## B.2 TLS Certificate & Health Verification

```sh
# Export Caddy internal root CA for workstation trust
docker compose -f deploy/docker-compose.yml cp \
  web:/data/caddy/pki/authorities/local/root.crt ./ledgerworks-ca.crt

# Check API health over HTTPS
curl -sk https://localhost:443/api/health
```

```powershell
# Trust CA certificate on Windows workstation (Run as Administrator)
Import-Certificate -FilePath "C:\Temp\ledgerworks-ca.crt" -CertStoreLocation "Cert:\LocalMachine\Root"
```

---

## B.3 User, Role & MFA CLI (`apps/server/dist/cli.js`)

```sh
# Create initial Group Owner
docker compose -f deploy/docker-compose.yml exec -i api \
  node dist/cli.js create-user \
  --email owner@company.in --name "Director Name" --password-stdin --owner

# Create standard user
docker compose -f deploy/docker-compose.yml exec -i api \
  node dist/cli.js create-user \
  --email user@company.in --name "Full Name" --password-stdin

# Grant company access (`accountant` is the company role; Owners automatically access every company)
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js grant-company \
  --email user@company.in --company COMP01 --role accountant

# Enforce or reset MFA, or force password reset
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js require-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js reset-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js force-password-reset --email user@company.in

# Record backup telemetry from JSON stdin or run data-integrity backfills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js record-backup --json-stdin
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-equipment-hire-bills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-material-receipt-bills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-cash-party-lines
```

---

## B.4 Backup, Restore Drill & Cron Scripts

```sh
# Run backup (full | diff | incr) against production compose
pnpm backup:run -- --type full --mode prod

# Run isolated staging PITR verification drill
pnpm backup:restore-staging -- --mode prod
pnpm backup:restore-staging -- --mode prod \
  --target-time "2026-11-24 14:30:00+05:30" \
  --verify-sql "SELECT count(*) FROM companies;"

# Preview and install nightly cron jobs (02:00 full backup, Sun 03:00 staging restore)
./deploy/scripts/install-backup-cron.sh --print
./deploy/scripts/install-backup-cron.sh
```

---

## B.5 Windows Desktop Packaging & Update Publishing

```powershell
# Package signed NSIS installer (requires Authenticode .pfx)
$env:CSC_LINK = "C:\Certs\ledgerworks-codesign.pfx"
$env:CSC_KEY_PASSWORD = "<cert-password>"
pnpm --filter @ledgerworks/desktop run package:win

# Dry-run unsigned build (non-production verification only)
$env:LEDGERWORKS_ALLOW_UNSIGNED = "1"
pnpm --filter @ledgerworks/desktop run package:win
```

*(Publish built `.exe` to `/updates` via Owner session `POST /api/admin/desktop-updates` as detailed in [Chapter 8](chapters/08-desktop-auto-updates.md).)*

---

## B.6 Live Windows Native Blue-Green Deploy, Rollback & Git Backup/Restore CLI

Run via **Windows PowerShell (`winps` / `deploy-live`)** — append `< /dev/null` from WSL bash:

```bash
# Deploy Web + API + Desktop (tests, stages inactive slot, reloads Caddy, upgrades local Desktop)
deploy-live -Targets all < /dev/null
deploy-live -Targets web,api < /dev/null
deploy-live -Targets desktop < /dev/null

# Status and zero-downtime instant rollback
deploy-live -Status < /dev/null
deploy-live -Rollback < /dev/null

# Bootstrap/upgrade supervisor or register 15-min daily backup task
winps -File 'deploy\scripts\setup-blue-green.ps1' -Force < /dev/null
winps -File 'deploy\windows\install-daily-backup-task.ps1' < /dev/null

# Run Windows helper unit tests
winps -Command "node --test deploy\windows\git-backup-lib.test.mjs deploy\windows\blue-green-lib.test.mjs" < /dev/null

# Manual backup, non-destructive Git restore test, and standalone decryptor
winps -Command 'node C:\Users\User\AppData\Local\LedgerWorks\server\backup-run.mjs' < /dev/null
winps -Command 'node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --test-only --yes' < /dev/null
winps -Command 'node deploy\windows\decrypt-backup.mjs backups\db\ledgerworks.dump.enc ledgerworks.dump' < /dev/null
winps -Command 'node deploy\windows\decrypt-backup.mjs --unpack backups\db\server-config.lwpack.enc .\restored-config' < /dev/null
winps -Command 'node deploy\windows\decrypt-backup.mjs --unpack backups\db\attachments.lwpack.enc .\restored-attachments' < /dev/null
```

Full guides: [Live Windows Deployment](../windows-live-deployment.md) · [Backup & Recovery](../backup-and-recovery.md)
