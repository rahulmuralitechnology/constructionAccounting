# LedgerWorks Administrator Handover Documentation

**Requirement:** `14.6` — Server operations, backups, remote access, devices, installers, AI/MCP, and user governance.  
**Target Environments:**

- **Live Native Windows Production (Active):** `C:\Users\User\AppData\Local\LedgerWorks\server\` with zero-downtime blue-green slots ([docs/windows-live-deployment.md](./windows-live-deployment.md)).
- **On-Premise Linux Host (Optional):** Docker Compose stack defined in `deploy/docker-compose.yml`.

---

## 1. Server Stack & Service Architecture

> **Active Windows Host:** See [docs/windows-live-deployment.md](./windows-live-deployment.md) for the live native blue-green layout (`caddy.exe` on `:8080`, `slots\blue` `:3001`, `slots\green` `:3002`, supervisor `:48081`, PostgreSQL 17 `pgdata\`, SeaweedFS `storage\`, `updates\`, and ChatGPT MCP bridge `:8090`).

For Linux Docker Compose deployments, LedgerWorks runs as a stack defined in `deploy/docker-compose.yml` (with developer mail testing overrides in `deploy/docker-compose.dev.yml`):

| Service                            | Image / Build                                       | Purpose & Persistent Volumes                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres`                         | `deploy/postgres.Dockerfile` (`postgres:17-alpine`) | Primary PostgreSQL database with `pgbackrest` WAL archiving and `restic`/`rclone` utilities. Volumes: `postgres-data`, `pgbackrest-data`, `restic-data`.            |
| `storage`                          | SeaweedFS (`chrislusf/seaweedfs`)                   | S3-compatible attachment & backup storage (`http://storage:8333`). Volume: `storage-data`.                                                                          |
| `setup`                            | `ledgerworks-api` (`node dist/seed.js`)             | One-off bootstrap job applying Drizzle migrations and configuring the restricted `ledgerworks_app` PostgreSQL role (row-level security).                            |
| `api`                              | `deploy/api.Dockerfile` (Fastify API)               | Application server listening on port `3000`, connecting as `ledgerworks_app`. Volume: `updates-data` mounted at `/app/updates`.                                     |
| `web`                              | `deploy/web.Dockerfile` (Caddy 2)                   | Terminates HTTPS (`tls internal` or custom cert), serves the React SPA, and proxies `/api/*` and `/updates/*` to `api:3000`. Volumes: `caddy-data`, `caddy-config`. |
| `tailscale` _(optional profile)_   | `tailscale/tailscale:v1.78`                         | Optional mesh VPN sidecar (`--profile tailscale`). Volume: `tailscale-data`.                                                                                        |
| `cloudflared` _(optional profile)_ | `cloudflare/cloudflared:2025.2.0`                   | Optional read-only external auditor ingress (`--profile cloudflare-tunnel`). Mounts `deploy/cloudflared-config.yml`.                                                |
| `ngrok` _(optional profile)_       | `ngrok/ngrok:alpine`                                | Optional staff remote-access sidecar (`--profile ngrok`) exposing full read/write access on a permanent ngrok static domain.                                        |

### Initial Server Boot & Configuration

1. Initialize configuration and start containers:
   ```sh
   pnpm deploy:up
   ```
   This runs `deploy/scripts/init-env.mjs` (generating secrets from `deploy/.env.example` into `deploy/.env`) and brings up the Compose services cleanly.
2. Key variables in `deploy/.env`:
   - `LEDGERWORKS_HOST`: Office LAN DNS/hostname (e.g., `ledgerworks.office.local`).
   - `LEDGERWORKS_TAILSCALE_HOST`: Tailscale MagicDNS or Headscale hostname (e.g., `ledgerworks.tail1234.ts.net`).
   - `CLOUDFLARE_AUDITOR_HOST`: Dedicated hostname exposed via Cloudflare Tunnel + Access for external auditors.
   - `CLOUDFLARE_ACCESS_REQUIRED`, `CLOUDFLARE_ACCESS_TEAM_DOMAIN`, `CLOUDFLARE_ACCESS_AUD`: Enforce Zero Trust Access identity & JWT audience verification on auditor tunnel logins.
   - `NGROK_AUTHTOKEN`, `NGROK_DOMAIN`: Optional ngrok authtoken and bare static domain hostname for `--profile ngrok` or `pnpm deploy:ngrok:host`.
   - `HTTP_PORT` / `HTTPS_PORT`: Defaults to `8080`/`8443` in `deploy/.env.example` (`80`/`443` recommended on dedicated office server).
   - `PUBLIC_URL`: Base URL embedded in password-reset and notification emails.
   - `MFA_ENCRYPTION_KEY`: Encrypts TOTP secrets at rest (must be backed up; rotating it invalidates existing TOTP enrolments).
   - `BACKUP_ENCRYPTION_KEY`: Encrypts `pgbackrest` and `restic` offsite backup repositories.
3. Verify system health at `https://<LEDGERWORKS_HOST>/health` (or `/status`) confirming PostgreSQL and S3 storage report healthy.

---

## 2. Backups, Offsite Git Snapshots & One-Click Restore

### Live Windows Production (Active)

Full guide: **[docs/backup-and-recovery.md](./backup-and-recovery.md)**

1. **Daily Encrypted Git Branch Backups (`backup/YYYY-MM-DD_HH-MM-SS`, `v2`):** Full codebase + `LWENC1` AES-256-GCM encrypted `ledgerworks.dump.enc`, `roles.sql.enc`, **`server-config.lwpack.enc`** (server `.env`, `deploy/.env`, `s3.json`, `Caddyfile`, `active-slot.json`, operational scripts), **`attachments.lwpack.enc`** (crash-consistent S3 export of all uploaded files, auto-chunked at 45 MiB), and `manifest.json` pushed to `origin` with **7-day rolling retention** and **15-minute internet catch-up** (`LedgerWorks-DailyBackup` + supervisor timer).
2. **Local Encrypted `restic` Repository (`D:\LedgerWorks-Backups\restic-repo`):** DB dump, roles, encrypted config & attachments bundles, `repo.bundle`, SeaweedFS `storage/`, `.env`, and repo tree (30 daily / 12 weekly / 12 monthly, verified with `restic check --read-data-subset=5%`).
3. **Local SeaweedFS S3 Mirror (`ledgerworks-backups`):** Encrypted DB dump copies at `http://127.0.0.1:8333` (pruned to newest 30 dumps).
4. **Off-Server Backup Key Location:** `BACKUP_ENCRYPTION_KEY` is saved in **Google Password Manager** (`chrome://password-manager/passwords/ledgerworks.bkp`) under site `ledgerworks.bkp` (username: `BACKUP_ENCRYPTION_KEY`) on the `rahulmuralitechnology@gmail.com` Chrome profile (never store the key value itself in Git).
5. **One-Click Restore:**
   - **Owner UI (`/backups`):** Select any snapshot branch → **Database only** or **Database + Codebase** → type `RESTORE`.
   - **Windows Launcher:** Double-click `D:\LedgerWorks-Backups\Restore-From-Git.cmd` (works even if the Web UI is down).
   - **Non-Destructive Test:** `node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --test-only --yes`.

### Linux Docker Compose Stack

LedgerWorks also supports three backup tiers orchestrated by `deploy/scripts/`:

1. **Continuous WAL Archiving + Base Backups (`pgbackrest`)**: Point-in-time recovery (`--target-time`) for PostgreSQL.
2. **Attachment S3 Bucket Mirror (`rclone` -> SeaweedFS backup bucket)**: Copies attachments from `S3_BUCKET` (`ledgerworks-attachments`) into `BACKUP_S3_BUCKET` (`ledgerworks-backups`).
3. **Encrypted Offsite Snapshots (`restic`)**: Encrypted backup snapshot repository at `RESTIC_REPOSITORY` (`/var/lib/restic-offsite`) encrypted with `BACKUP_ENCRYPTION_KEY`.

### Operational Commands

- Run a manual backup (records telemetry into `backup_runs` visible at `/backups`):
  ```sh
  pnpm backup:run -- --type full      # Options: full, diff, incr
  ```
- Install automated cron jobs (nightly `02:00` full backup + Sunday `03:00` staging restore verification):
  ```sh
  ./deploy/scripts/install-backup-cron.sh          # Use --print to preview entries first
  ```
- Run a scripted staging restore verification (spawns an isolated temporary PostgreSQL container, restores via `pgbackrest` / verifies `restic`, executes `--verify-sql`):
  ```sh
  pnpm backup:restore-staging
  pnpm backup:restore-staging -- --target-time "2026-11-21 14:30:00+05:30"
  ```
- **Web Admin Monitoring:** Owners inspect recent backup runs, WAL archiver status, S3 reachability, and restic snapshot timestamps at `/backups` (`Backups & recovery`).

---

## 3. Server CLI Operations (Users, MFA, Company Grants)

Run administrative CLI tasks inside the API container (password passed over `stdin` so secrets never enter shell history):

```sh
# Create group owner (run once on new install)
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js create-user \
  --email owner@company.in --name "Managing Director" --password-stdin --owner

# Create standard user
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js create-user \
  --email accountant@company.in --name "Chief Accountant" --password-stdin

# Grant company access with the built-in company role (`accountant`; Owners automatically access every company)
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js grant-company \
  --email accountant@company.in --company COMP01 --role accountant

# Require TOTP two-step verification or reset a lost authenticator device
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js require-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js reset-mfa --email user@company.in

# Revoke sessions and require immediate password change
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js force-password-reset --email user@company.in

# Record backup telemetry from stdin or run data-integrity backfills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js record-backup --json-stdin
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-equipment-hire-bills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-material-receipt-bills
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js backfill-cash-party-lines
```

Owners can also invite users, deactivate accounts, assign companies, reset MFA, and revoke sessions from the `/users` screen.

---

## 4. Windows Desktop Devices, Installers & Auto-Updates

### Building & Signing Windows Installers

Package the Electron Windows NSIS installer via `apps/desktop/package.json` (`apps/desktop/electron-builder.yml` + `apps/desktop/scripts/package-win.mjs`):

```sh
# Requires Windows Authenticode code-signing certificate:
CSC_LINK=/path/to/cert.pfx CSC_KEY_PASSWORD=secret pnpm --filter @ledgerworks/desktop run package:win

# Dry-run unsigned build (non-production verification only):
LEDGERWORKS_ALLOW_UNSIGNED=1 pnpm --filter @ledgerworks/desktop run package:win
```

Installers read Caddy's local root CA certificate and preconfigured LAN/Tailscale addresses (`LEDGERWORKS_SERVER_LAN`, `LEDGERWORKS_SERVER_TAILSCALE`).

### Device Registration, Limits & Remote Wipe (`/devices`)

1. New desktop installations register a unique cryptographic device identity and are **auto-approved** (`0092_remove_device_approvals.sql`) with a unique two-character voucher number prefix (e.g., `D01-JV/26-27/0001`) so offline postings never collide with server numbers or other devices.
2. Administrators configure offline time limits per company/device: reminder at **3 days**, posting disabled at **7 days**, read-only lock at **14 days**.
3. **Lost/Stolen Laptop Response:** De-registering a device on `/devices` immediately rejects its API sessions (`403 DEVICE_DEREGISTERED`), revokes offline sync session tokens, and forces the client's main process to physically wipe `offline.db`, rotate its device identity/key, and confirm wipe completion.

### Publishing Desktop Auto-Updates

Desktop clients poll `/updates/latest.yml` (`electron-updater` generic provider) and verify SHA-512 installer digests before applying updates (`apps/desktop/src/auto-updater.ts`):

- Owners upload signed NSIS artifacts + release notes via `POST /api/admin/desktop-updates`, which writes the binary and updates `/updates/latest.yml` on the `updates-data` volume.
- Staff can inspect current version, check for updates, download, and relaunch from `/about`.

---

## 5. Remote Access (Tailscale / Headscale, External Auditors & ngrok)

Refer to `deploy/remote-access/README.md` for full network setup commands. Key guarantees enforced at the Caddy + Fastify boundary:

- **Staff Remote Access (`LEDGERWORKS_TAILSCALE_HOST`)**: Caddy strips any client-supplied `X-LedgerWorks-Tunnel` headers on both LAN and Tailscale hosts; staff retain normal role permissions over HTTPS. Desktop clients prefer Office LAN first and automatically fail over mid-session to Tailscale if LAN becomes unreachable.
- **Permanent ngrok URL (`NGROK_DOMAIN`)**: Routed via Caddy's internal `http://:8081` listener (`127.0.0.1:${NGROK_UPSTREAM_PORT:-8081}:8081`), which strips `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` so staff keep full read/write access across ISP IP changes. Desktop clients automatically send `ngrok-skip-browser-warning: 1`.
- **External Auditor Access (`CLOUDFLARE_AUDITOR_HOST`)**: Caddy injects `X-LedgerWorks-Tunnel: cloudflare-auditor` strictly on the Cloudflare Tunnel host. Fastify:
  1. Rejects logins/sessions for owners and non-auditor roles (`403 TUNNEL_ACCESS_DENIED`).
  2. Rejects every business/configuration mutation (`POST`, `PUT`, `PATCH`, `DELETE` outside login/MFA-verify/logout) with `403 TUNNEL_READ_ONLY`.
- Owners can review live endpoints and access posture under `/security` (`Remote access`).

---

## 6. AI & MCP Integration (`/mcp`, `/api/mcp`)

LedgerWorks exposes a strictly read-only **Model Context Protocol (MCP)** Streamable HTTP server at `POST /api/mcp` authenticated by personal bearer tokens managed under **AI & MCP** (`/mcp`). On the live Windows host, the supervisor also manages the optional **ChatGPT OAuth 2.1 + MCP Bridge** on `127.0.0.1:8090`. See **[docs/ai-mcp-integration.md](./ai-mcp-integration.md)** for setup, security guarantees, and the full tool catalog.
