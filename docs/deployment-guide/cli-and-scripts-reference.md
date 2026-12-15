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

# Grant company access (company_admin | accountant | project_manager | approver | cashier | auditor)
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js grant-company \
  --email user@company.in --company COMP01 --role accountant

# Optional monetary approval cap in paise (e.g., 50000000 = ₹5,00,000)
docker compose -f deploy/docker-compose.yml exec -T api \
  node dist/cli.js grant-company \
  --email approver@company.in --company COMP01 --role approver --approval-limit-paise 50000000

# Enforce or reset MFA, or force password reset
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js require-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js reset-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js force-password-reset --email user@company.in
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
