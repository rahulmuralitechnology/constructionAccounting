# LedgerWorks Administrator Handover Documentation

**Requirement:** `14.6` — Server operations, backups, remote access, devices, installers, and user governance.  
**Target Environment:** On-premise Linux host running Docker Compose + Windows desktop workstations.

---

## 1. Server Stack & Service Architecture

LedgerWorks runs as a Docker Compose stack defined in `deploy/docker-compose.yml` (with developer mail testing overrides in `deploy/docker-compose.dev.yml`):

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

## 2. Three-Tier Backups, Offsite Sync & Staging Restore Drill

LedgerWorks implements three backup tiers orchestrated by `deploy/scripts/`:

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

# Grant company access with a built-in role
# Roles: company_admin | accountant | project_manager | approver | cashier | auditor
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js grant-company \
  --email accountant@company.in --company COMP01 --role accountant

# Require TOTP two-step verification or reset a lost authenticator device
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js require-mfa --email user@company.in
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js reset-mfa --email user@company.in

# Revoke sessions and require immediate password change
docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js force-password-reset --email user@company.in
```

Owners and Company Administrators can also invite users, deactivate accounts, assign roles/project scopes/approval limits, and revoke user sessions from the `/users` screen.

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

1. New desktop installations register a unique cryptographic device identity and await admin approval on `/devices`.
2. Approved devices receive a unique two-character voucher number prefix (e.g., `D01-JV/26-27/0001`) so offline postings never collide with server numbers or other devices.
3. Administrators configure offline time limits per company/device: reminder at **3 days**, posting disabled at **7 days**, read-only lock at **14 days**.
4. **Lost/Stolen Laptop Response:** De-registering a device on `/devices` immediately rejects its API sessions (`403 DEVICE_DEREGISTERED`), revokes offline sync session tokens, and forces the client's main process to physically wipe `offline.db`, rotate its device identity/key, and confirm wipe completion.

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
