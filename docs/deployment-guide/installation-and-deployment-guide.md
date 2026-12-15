# LedgerWorks — Installation & Client-Side Deployment Guide

**Audience:** Developers, DevOps & Client IT Systems Engineers  
**Target Environment:** On-Premise Linux Server (Docker Compose) + Windows Desktop Workstations  
**Edition:** 12 Deployment Chapters · 3 Engineering Appendices · 8 Annotated Screenshots

---

## Table of Contents

- Chapter 1: Architecture & Deployment Prerequisites
- Chapter 2: Server Preparation & Environment Configuration
- Chapter 3: Building, Starting & Verifying the Server Stack
- Chapter 4: HTTPS, Caddy Reverse Proxy & Client CA Trust
- Chapter 5: Bootstrapping Users, Company Access & MFA
- Chapter 6: Remote Access (Tailscale / Headscale & External Auditor Tunnel)
- Chapter 7: Building & Deploying the Windows Desktop Client
- Chapter 8: Publishing Windows Desktop Auto-Updates
- Chapter 9: Backups, Automated Cron & Disaster Recovery
- Chapter 10: Safe Upgrades & Ongoing Maintenance
- Chapter 11: Security Hardening & Compliance Controls
- Chapter 12: Deployment Troubleshooting Runbook

---

# Chapter 1: Architecture & Deployment Prerequisites

This guide covers everything a developer or systems engineer needs to install, configure, secure, back up, upgrade, and hand over **LedgerWorks** on a client's on-premise infrastructure and Windows workstations.

---

## 1.1 Deployment Topology Overview

LedgerWorks ships as a self-contained **Docker Compose** stack on an on-premise Linux server (recommended) paired with **Web browsers** and an optional **Windows Desktop Electron Application** (`LedgerWorks-Setup-<version>.exe`) for offline-capable construction sites.



### Core Services (`deploy/docker-compose.yml`)

| Service | Image / Dockerfile | Internal Port | Exposed Host Ports | Persistent Volumes | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`web`** | `deploy/web.Dockerfile` (`caddy:2-alpine` + built SPA) | `80`, `443`, `8081` | `${HTTP_PORT:-80}:80`, `${HTTPS_PORT:-443}:443`, `127.0.0.1:${NGROK_UPSTREAM_PORT:-8081}:8081` | `caddy-data`, `caddy-config` | Serves the React web app, terminates HTTPS (`tls internal`), exposes loopback `:8081` for TLS-terminating tunnels, injects/strips tunnel headers, and proxies `/api/*` and `/updates/*` to `api:3000`. |
| **`api`** | `deploy/api.Dockerfile` (`node:22-alpine` + Fastify) | `3000` | None *(internal only)* | `updates-data` (`/app/updates`) | Runs the Fastify API connecting as the RLS-restricted `ledgerworks_app` PostgreSQL role. |
| **`setup`** | `deploy/api.Dockerfile` (`node dist/seed.js`) | — | None *(one-off init)* | — | Runs Drizzle DB migrations, creates/updates the `ledgerworks_app` RLS role, creates S3 buckets (`ledgerworks-attachments`, `ledgerworks-backups`), and writes `system_info`. |
| **`postgres`** | `deploy/postgres.Dockerfile` (`postgres:17-alpine` + `pgbackrest`, `restic`, `rclone`) | `5432` | None *(internal only)* | `postgres-data`, `pgbackrest-data`, `restic-data` | Primary PostgreSQL 17 database with `wal_level=replica` and continuous `pgbackrest` WAL archiving (`archive_timeout=60`). |
| **`storage`** | `chrislusf/seaweedfs:4.50` (`weed server -dir=/data -s3 -s3.port=8333`) | `8333` | None *(internal only)* | `storage-data` | S3-compatible object storage for party contracts, receipts, logos, and mirrored backups. |
| **`tailscale`** *(profile: `tailscale`)* | `tailscale/tailscale:v1.78` | Host/Overlay | Optional VPN overlay | `tailscale-data` | Optional mesh VPN sidecar for staff accessing LedgerWorks away from the office LAN. |
| **`cloudflared`** *(profile: `cloudflare-tunnel`)* | `cloudflare/cloudflared:2025.2.0` | Outbound TLS | None *(outbound tunnel)* | Mounts `./cloudflared-config.yml` | Optional Zero Trust tunnel exposing a strictly read-only portal to external Chartered Accountants/auditors. |
| **`ngrok`** *(profile: `ngrok`)* | `ngrok/ngrok:alpine` | Outbound TLS | None *(outbound tunnel)* | — | Optional sidecar exposing full read/write staff access on a permanent ngrok static domain (survives ISP IP changes). |
| **`mail`** *(dev overlay only)* | `axllent/mailpit:v1.32.0` | `1025`, `8025` | `127.0.0.1:8025:8025` | — | Enabled only by `deploy/docker-compose.dev.yml` for local testing (`SMTP_HOST=mail`, `SMTP_PORT=1025`). **Do not layer `docker-compose.dev.yml` in client production.** |

---

## 1.2 Server Hardware & Software Prerequisites

### Client On-Premise Server (Linux Host)
- **Operating System:** Ubuntu 22.04/24.04 LTS, Debian 12, or RHEL/Rocky 9 (x86_64 or arm64).
- **CPU & Memory:** Minimum **4 vCPU / 8 GB RAM** recommended (**8 vCPU / 16 GB RAM** for 25+ concurrent staff or heavy group consolidation).
- **Disk Storage:** Minimum **100 GB SSD/NVMe** (expandable for attachments and WAL retention). Mount an external/network/second disk if keeping offsite `restic` snapshots on separate media.
- **Software Required on Host:**
  - **Docker Engine `>= 26`** and **Docker Compose v2 (`docker compose`)**
  - **Node.js `>= 22`** and **`pnpm@9.15.0`** *(for running `init-env.mjs`, `pnpm backup:*`, or building Windows Desktop installers from source)*
  - **OpenSSL / curl** *(for health verification and CA certificate checks)*

### Network & Firewall Requirements
- **Inbound on Office Server:** Allow TCP **`80`** (HTTP redirect to HTTPS) and TCP **`443`** (HTTPS) from the Office LAN (and VPN subnet if Tailscale runs directly on host).
- **Keep Blocked from LAN/Internet:** Never publish PostgreSQL (`5432`), SeaweedFS (`8333`), or Fastify (`3000`) directly on host network interfaces; all client traffic enters exclusively through Caddy (`web`).
- **Local DNS / Hostname:** Assign a static LAN IP and internal DNS name (for example, `ledgerworks.office.local` or `accounts.client.local`) matching `LEDGERWORKS_HOST` in `deploy/.env`.

### Client Workstations (Browsers & Windows Desktop)
- **Web Browsers:** Current Chrome, Edge, Firefox, or Safari.
- **Windows Desktop Offline App:** Windows 10 or Windows 11 (64-bit, `x64`), trusted Caddy root CA certificate (`root.crt`), and an optional Windows Authenticode `.pfx` code-signing certificate when building signed production installers.

---

# Chapter 2: Server Preparation & Environment Configuration

This chapter explains how to prepare the deployment directory, generate cryptographic secrets cleanly using `deploy/scripts/init-env.mjs`, and configure `deploy/.env` for a client production environment.

---

## 2.1 Repository / Server Directory Layout

Clone or transfer the LedgerWorks release directory onto the client server (for example, `/opt/ledgerworks`):

```sh
sudo mkdir -p /opt/ledgerworks
sudo chown "$USER":"$USER" /opt/ledgerworks
cd /opt/ledgerworks
# Extract release archive or clone repository here
```

Key deployment files inside `deploy/`:
- `deploy/docker-compose.yml` — Production stack definition (`postgres`, `storage`, `setup`, `api`, `web`, optional `tailscale` & `cloudflared`).
- `deploy/docker-compose.dev.yml` — Developer-only Mailpit overlay (not used on client servers).
- `deploy/.env.example` — Template containing all environment variables and `change-me` secret placeholders.
- `deploy/Caddyfile` — Reverse proxy, internal TLS, security headers, and auditor tunnel isolation rules.
- `deploy/scripts/init-env.mjs` — Safe secret initializer and upgrader (`chmod 0600`).

---

## 2.2 Generating `deploy/.env` and Cryptographic Secrets

Run `init-env.mjs` **before** editing `deploy/.env`. It creates `deploy/.env` with strict `0600` file permissions and replaces every `=change-me` placeholder with a fresh **48-character (24-byte) hex cryptographic secret**:

```sh
node deploy/scripts/init-env.mjs
```

Expected output:
```text
Created /opt/ledgerworks/deploy/.env with generated secrets. Keep this file safe and backed up.
```

> **Re-run Safe Behavior:** When upgrading in the future, running `node deploy/scripts/init-env.mjs` again inspects `deploy/.env.example` for any newly introduced `=change-me` keys and appends only missing keys—it **never** overwrites existing database passwords, `MFA_ENCRYPTION_KEY`, or `BACKUP_ENCRYPTION_KEY`.

---

## 2.3 Configuring Production Values in `deploy/.env`

Open `deploy/.env` in your editor and update the following non-secret environment settings for the client environment:

### 1. Hostnames & Standard Ports
`deploy/.env.example` ships with `HTTP_PORT=8080` and `HTTPS_PORT=8443` to avoid root-port conflicts on developer laptops. On a dedicated client Linux server, switch to standard `80` and `443` and set the client's office LAN hostname:

```env
LEDGERWORKS_HOST=ledgerworks.office.local
HTTP_PORT=80
HTTPS_PORT=443
PUBLIC_URL=https://ledgerworks.office.local
APP_VERSION=1.0.0
```

> **Note:** If you keep a non-standard HTTPS port such as `8443`, include the port in `PUBLIC_URL` (e.g., `PUBLIC_URL=https://ledgerworks.office.local:8443`) so password-reset and invitation email links open directly in users' browsers.

### 2. Outgoing SMTP Email (Mandatory for Production)
Without `SMTP_HOST`, the Fastify API logs outgoing invitation and password-reset emails to container stdout instead of delivering them. Configure the client's SMTP relay or Microsoft 365 / Google Workspace / transactional SMTP credentials:

```env
SMTP_HOST=smtp.clientdomain.in
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=accounts-mailer@clientdomain.in
SMTP_PASSWORD=<smtp-app-password>
MAIL_FROM=LedgerWorks <no-reply@clientdomain.in>
```

- Set `SMTP_SECURE=true` only when using implicit TLS on port `465`. With port `587` (`STARTTLS`), leave `SMTP_SECURE=false`.

### 3. Session & Lockout Security Tuning (Defaults Shown)
The following defaults are enforced automatically by `apps/server/src/config.ts` and can be overridden in `deploy/.env` if client policy requires stricter values:

```env
SESSION_IDLE_TIMEOUT_MINUTES=30
SESSION_ABSOLUTE_TIMEOUT_HOURS=12
LOGIN_MAX_FAILURES=5
LOGIN_LOCKOUT_MINUTES=15
```

---

## 2.4 Safeguarding Critical Keys (`MFA` & `BACKUP`)

Immediately back up `deploy/.env` (or specifically store `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `MFA_ENCRYPTION_KEY`, and `BACKUP_ENCRYPTION_KEY`) in the client's offline password vault / sealed IT safe:

- **`MFA_ENCRYPTION_KEY`** *(minimum 32 chars)*: Encrypts all user TOTP authenticator secrets in PostgreSQL. Rotating or losing this key invalidates every user's enrolled authenticator app until reset.
- **`BACKUP_ENCRYPTION_KEY`**: Encrypts both AES-256-CBC `pgbackrest` database archives and offsite `restic` snapshots. **Without this key, encrypted backups cannot be restored on a new server.**

---

# Chapter 3: Building, Starting & Verifying the Server Stack

This chapter walks through building container images, initializing the database and object storage buckets, starting all production services, and verifying health checks.

---

## 3.1 Production vs. Developer Compose Invocation

- **Client Production Server:** Always pass **`-f deploy/docker-compose.yml`** alone (optionally adding `--profile tailscale` and/or `--profile cloudflare-tunnel`).
- **Developer Sandbox / Mailpit Testing:** The root shortcut `pnpm deploy:up` layers `deploy/docker-compose.dev.yml` to spin up Mailpit on `127.0.0.1:8025`. Never enable `docker-compose.dev.yml` on a client production server.

---

## 3.2 Building Images and Starting Services

Notice in `deploy/docker-compose.yml` that both `setup` and `api` share the image tag `ledgerworks-api:${APP_VERSION:-0.0.0}`. Building first sequentially avoids parallel BuildKit tag collisions:

```sh
# 1. Build application images cleanly
docker compose -f deploy/docker-compose.yml build

# 2. Start postgres, storage, run one-off setup migrations, then start api and web
docker compose -f deploy/docker-compose.yml up -d --wait
```

### What Happens Automatically During Startup
1. **`postgres`** boots with custom entrypoint `deploy/scripts/lw-postgres-entrypoint.sh`, writes `/etc/pgbackrest/pgbackrest.conf`, enables `wal_level=replica` + `archive_mode=on`, and passes `pg_isready`.
2. **`storage`** (SeaweedFS S3) starts on internal port `8333` with `/tmp/s3.json` credentials from `deploy/.env` and passes `/healthz`.
3. **`setup`** waits for both `postgres` and `storage` to become healthy, then executes `node dist/seed.js` (`apps/server/src/seed.ts`), which safely:
   - Applies all pending **Drizzle SQL migrations** from `/app/migrations`.
   - Creates or updates the restricted PostgreSQL role **`ledgerworks_app`** with `APP_DB_PASSWORD` (enforcing **Row-Level Security** on company data).
   - Ensures S3 buckets **`ledgerworks-attachments`** (`S3_BUCKET`) and **`ledgerworks-backups`** (`BACKUP_S3_BUCKET`) exist.
   - Records `deploymentId` and `APP_VERSION` in `system_info`.
4. **`api`** starts **only after `setup` exits `0`**, connecting to PostgreSQL strictly as `ledgerworks_app`.
5. **`web`** (Caddy 2) starts once `api` is healthy and begins serving HTTPS.

---

## 3.3 Verifying Container & Service Health

### Step 1: Check Container Status
Verify every long-running service reports `Up (healthy)` and `setup` shows `Exited (0)`:

```sh
docker compose -f deploy/docker-compose.yml ps -a
```

### Step 2: Check Setup Logs (Confirm Clean Bootstrap)
```sh
docker compose -f deploy/docker-compose.yml logs setup
```
You should see:
- `Database migrations applied`
- `Application database role ready`
- `Storage bucket "ledgerworks-attachments" ready`
- `Backup bucket "ledgerworks-backups" ready`
- `Installation recorded (version ...)`

### Step 3: Probe the API Health Endpoint via HTTPS
Run from the server (using `-k` until Caddy's internal root CA is trusted on the host):

```sh
curl -sk https://localhost:${HTTPS_PORT:-443}/api/health
```
Expected HTTP `200` JSON response:
```json
{"status":"ok","services":{"database":{"status":"healthy","latencyMs":9},"storage":{"status":"healthy","latencyMs":14}}}
```

### Step 4: Check the Web System Status Page (`/status`)
Open `https://<LEDGERWORKS_HOST>/status` in a browser to visually confirm both **Database** and **File storage** report healthy status and check live latency metrics.

![System Status and Health page at /status](screenshots/01-system-status-health.png)
*Figure 1: Live LedgerWorks `/status` system health diagnostic screen verifying PostgreSQL and SeaweedFS S3 connectivity.*

> **Important:** After confirming health on the server, run an initial full backup right away (or after bootstrapping the Owner user and companies) as covered in [Chapter 9](chapters/09-backups-cron-disaster-recovery.md) so the `pgbackrest` stanza (`ledgerworks`) is initialized and WAL archiving stays green.

---

# Chapter 4: HTTPS, Caddy Reverse Proxy & Client CA Trust

LedgerWorks forces HTTPS everywhere via **Caddy 2** (`deploy/Caddyfile`). By default, Caddy uses `tls internal` to run an on-premise local Certificate Authority inside the `caddy-data` Docker volume so internal LAN servers work with zero dependency on public internet DNS.

---

## 4.1 How `deploy/Caddyfile` Routes Traffic

`deploy/Caddyfile` defines two distinct HTTPS listener blocks:

1. **Staff LAN & Tailscale Block (`{$LEDGERWORKS_HOST}`, `{$LEDGERWORKS_TAILSCALE_HOST}`):**
   - Applies strict security headers (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`).
   - Proxies `/api/*` to `api:3000` while **explicitly stripping** `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` headers so no staff request can spoof tunnel headers.
   - Proxies `/updates/*` directly to `api:3000` for Windows Desktop auto-updates.
   - Serves the compiled React SPA (`/srv`) with SPA fallback (`/index.html`).
2. **External Auditor Block (`{$CLOUDFLARE_AUDITOR_HOST}`):**
   - Injects `X-LedgerWorks-Tunnel: cloudflare-auditor` and `X-LedgerWorks-Auditor-Host` toward `api:3000`, forcing Fastify into strict read-only auditor mode (detailed in [Chapter 6](chapters/06-remote-access-tailscale-cloudflare.md)).

---

## 4.2 Exporting Caddy's Local Root CA Certificate

Every browser workstation and Windows Desktop PC must trust Caddy's local root CA certificate so HTTPS connects without certificate warnings (and so Electron/Desktop `httpProbe` and `electron-updater` accept TLS without errors).

Export the certificate from the running `web` container:

```sh
docker compose -f deploy/docker-compose.yml cp \
  web:/data/caddy/pki/authorities/local/root.crt \
  ./ledgerworks-ca.crt
```

Verify the exported certificate is valid X.509 PEM:

```sh
openssl x509 -in ./ledgerworks-ca.crt -noout -subject -issuer -dates
```

> **Persistence Note:** The Caddy PKI keypair lives inside the persistent `caddy-data` Docker volume. Never run `docker compose down -v` unless wiping the entire server, as deleting `caddy-data` regenerates a new CA certificate and breaks trust on all client PCs.

---

## 4.3 Installing Trust on Client Machines

### Windows 10 / 11 Workstations (PowerShell — Administrator)
Copy `ledgerworks-ca.crt` to the workstation and install it into the **Trusted Root Certification Authorities** store for the local computer:

```powershell
Import-Certificate -FilePath "C:\Temp\ledgerworks-ca.crt" -CertStoreLocation "Cert:\LocalMachine\Root"
```

*(GUI alternative: Double-click `ledgerworks-ca.crt` → **Install Certificate...** → **Local Machine** → **Place all certificates in the following store** → **Trusted Root Certification Authorities**.)*

For organizations using Active Directory, push `ledgerworks-ca.crt` across all domain-joined Windows PCs via **Group Policy (`Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities`)**.

### Windows Desktop App Explicit CA Path (`LEDGERWORKS_CA_CERT`)
Electron Desktop builds also support passing the CA certificate directly via `LEDGERWORKS_CA_CERT` (useful during automated rollout or standalone testing where OS root store trust hasn't been pushed yet):

```powershell
# Example environment launch override
$env:LEDGERWORKS_CA_CERT = "C:\ProgramData\LedgerWorks\ledgerworks-ca.crt"
```

### macOS Workstations
```sh
sudo security add-trusted-cert -d -r trustRoot \
  -k /Library/Keychains/System.keychain ./ledgerworks-ca.crt
```

### Ubuntu / Debian Linux Clients
```sh
sudo cp ./ledgerworks-ca.crt /usr/local/share/ca-certificates/ledgerworks-ca.crt
sudo update-ca-certificates
```

### Mobile Devices (iOS / Android — Field Site Claims)
- **iOS:** AirDrop or download `ledgerworks-ca.crt`, install under **Settings → General → VPN & Device Management**, then **Settings → General → About → Certificate Trust Settings → Enable full trust**.
- **Android:** **Settings → Security → Encryption & credentials → Install a certificate → CA certificate**.

---

## 4.4 Using a Public or Enterprise-Issued TLS Certificate *(Optional)*

If the client already owns an internal enterprise PKI or public DNS + Let's Encrypt wildcard/domain certificate:
1. Mount the `.crt` and `.key` files into the `web` container and replace `tls internal` in `deploy/Caddyfile` with `tls /etc/caddy/certs/server.crt /etc/caddy/certs/server.key` (or remove `tls internal` completely when using a publicly reachable domain so Caddy acquires ACME/Let's Encrypt certificates automatically).
2. Restart `web`: `docker compose -f deploy/docker-compose.yml up -d web`.

---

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

![Users administration list at /users](screenshots/08-users-admin-list.png)
*Figure 2: Web UI `/users` administration screen used by Owners and Company Administrators to invite colleagues and manage company roles.*

---

# Chapter 6: Remote Access (Tailscale / Headscale, Cloudflare Tunnel & ngrok)

LedgerWorks supports three optional zero-inbound-firewall remote access profiles defined in `deploy/docker-compose.yml` and `deploy/Caddyfile`:

1. **Staff Remote Access (`tailscale` profile):** Full read/write access over an encrypted WireGuard mesh (Tailscale SaaS or self-hosted Headscale) for traveling directors, site engineers, and remote accountants.
2. **External Auditor Read-Only Portal (`cloudflare-tunnel` profile):** Dedicated Cloudflare Tunnel + Cloudflare Zero Trust Access portal for external Chartered Accountants and statutory auditors, strictly locked to read-only auditor sessions.
3. **Permanent Random URL for Staff (`ngrok` profile):** Full read/write access on a permanent ngrok free static domain that survives ISP IP changes without buying a custom domain.



---

## 6.1 Option A: Staff Remote Access via Tailscale or Headscale

### Step 1: Prepare DNS & HTTPS Certificates in Tailscale / Headscale
- In the Tailscale admin console (or self-hosted Headscale config), enable **MagicDNS** and **HTTPS Certificates**.
- Generate a reusable or ephemeral node **Auth Key** (`TAILSCALE_AUTHKEY`).

### Step 2: Update `deploy/.env`
```env
LEDGERWORKS_HOST=ledgerworks.office.local
LEDGERWORKS_TAILSCALE_HOST=ledgerworks.tail1234.ts.net
TAILSCALE_HOSTNAME=ledgerworks
TAILSCALE_AUTHKEY=tskey-auth-xxxxxxxxxxxxx
# Optional: set only for self-hosted Headscale
# TAILSCALE_CONTROL_URL=https://headscale.clientdomain.in
```

### Step 3: Start the `tailscale` Sidecar or Run Host Setup
Using the Docker Compose profile:
```sh
docker compose -f deploy/docker-compose.yml --profile tailscale up -d
```

Or run the helper script directly on a Linux host running system `tailscaled`:
```sh
HTTPS_PORT=443 ./deploy/remote-access/setup-tailscale.sh
```
The script runs `tailscale up`, detects the assigned MagicDNS hostname (`TS_DNS`), configures `tailscale serve --bg --https=443 "https://127.0.0.1:443"`, and prints the exact `LEDGERWORKS_TAILSCALE_HOST` value to place in `deploy/.env`.

### How Desktop Failover Works
In `apps/desktop/src/server-connection.ts`, `detectServer()` probes `LEDGERWORKS_SERVER_LAN` (`https://ledgerworks.office.local`) first and automatically switches to `LEDGERWORKS_SERVER_TAILSCALE` (`https://ledgerworks.tail1234.ts.net`) within a 3-second timeout whenever LAN is unreachable.

---

## 6.2 Option B: External Auditor Read-Only Portal (Cloudflare Tunnel + Access)

### Security Guarantee at the Proxy + API Boundary
Look at `deploy/Caddyfile`:
- On `{$LEDGERWORKS_HOST}` and `{$LEDGERWORKS_TAILSCALE_HOST}`, Caddy **strips** `X-LedgerWorks-Tunnel` (`header_up -X-LedgerWorks-Tunnel`).
- On `{$CLOUDFLARE_AUDITOR_HOST}`, Caddy **injects** `X-LedgerWorks-Tunnel: cloudflare-auditor` and `X-LedgerWorks-Auditor-Host`.
- Fastify checks this header on every request and enforces two hard walls:
  1. Only users holding `auditor` role may authenticate (`403 TUNNEL_ACCESS_DENIED` for Owners, Admins, Accountants, etc.).
  2. Every write verb (`POST`, `PUT`, `PATCH`, `DELETE`) except login, MFA verification, and logout returns **`403 TUNNEL_READ_ONLY`**.

### Step 1: Configure Cloudflare Tunnel & Access
1. Create a Tunnel in **Cloudflare Zero Trust → Networks → Tunnels** and copy the tunnel token (`CLOUDFLARED_TUNNEL_TOKEN`).
2. Add a public hostname (e.g., `audit.clientdomain.in`) pointing to internal service `https://web:443` with TLS SNI `originServerName: audit.clientdomain.in` (configured in `deploy/cloudflared-config.yml`).
3. Protect `audit.clientdomain.in` with a **Cloudflare Access Application Policy** allowing only your external auditor's email address(es), and copy the **Team Domain** and **Application Audience (`AUD`) Tag**.

### Step 2: Update `deploy/.env` & Start `cloudflared`
```env
CLOUDFLARE_AUDITOR_HOST=audit.clientdomain.in
CLOUDFLARE_ACCESS_REQUIRED=true
CLOUDFLARE_ACCESS_TEAM_DOMAIN=clientcompany.cloudflareaccess.com
CLOUDFLARE_ACCESS_AUD=<application-aud-tag>
CLOUDFLARED_TUNNEL_TOKEN=<tunnel-token>
```

Restart `web` and `api` to pick up the updated environment variables, and start the tunnel sidecar:
```sh
docker compose -f deploy/docker-compose.yml --profile cloudflare-tunnel up -d
```

---

## 6.3 Option C: Permanent Random URL via ngrok (Full Read/Write Staff Access)

When an office site has a dynamic ISP IP and no custom domain, ngrok provides a permanent `*.ngrok-free.app` URL that routes outbound over TLS without opening router ports.

### Step 1: Claim a Free Static Domain & Authtoken
1. Create or sign in to a free ngrok account and claim your **1 free static domain** at <https://dashboard.ngrok.com/domains> (for example, `happy-turtle-1234.ngrok-free.app`).
2. Copy your authtoken from <https://dashboard.ngrok.com/get-started/your-authtoken>.

### Step 2: Update `deploy/.env`
```env
NGROK_AUTHTOKEN=<your-ngrok-authtoken>
NGROK_DOMAIN=<your-static-domain>.ngrok-free.app
PUBLIC_URL=https://<your-static-domain>.ngrok-free.app
```

### Step 3: Start the `ngrok` Sidecar or Host CLI
Start the self-healing Docker Compose sidecar:
```sh
# Production office server
docker compose -f deploy/docker-compose.yml --profile ngrok up -d

# Developer / single-machine stack (with Mailpit)
pnpm deploy:ngrok:up
```
Or run the local `ngrok` binary on the host against Caddy's loopback `:8081` listener:
```sh
pnpm deploy:ngrok:host
# or directly: ./deploy/remote-access/setup-ngrok.sh
```

### How Caddy & Desktop Clients Handle ngrok
- **Internal HTTP listener (`http://:8081`):** Because ngrok terminates real HTTPS at its edge, Caddy exposes an internal plain-HTTP listener on `:8081` (mapped on the host strictly to `127.0.0.1:${NGROK_UPSTREAM_PORT:-8081}:8081`) using the shared `(app_routes)` snippet, which strips `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` so staff retain full read/write access.
- **Client IP preservation:** Caddy's global `servers { trusted_proxies static private_ranges }` setting preserves `X-Forwarded-For` from the tunnel proxy so Fastify's per-IP login throttling remains accurate.
- **Desktop client interstitial bypass:** `apps/desktop/src/server-connection.ts` and `apps/desktop/src/api-bridge.ts` send `ngrok-skip-browser-warning: 1` automatically so health probes and sync traffic bypass ngrok's free-tier warning screen.

---

## 6.4 Verifying Remote Access Posture in the UI

Have the **Owner** sign in and open **Security settings** (`/security`) to confirm the live **Remote access** panel reflects your configured LAN, Tailscale, and Read-only External Auditor endpoints:

![Remote access status panel at /security](screenshots/02-remote-access-status.png)
*Figure 3: Owner `/security` screen confirming configured remote access channels.*

---

# Chapter 7: Building & Deploying the Windows Desktop Client

The **LedgerWorks Windows Desktop App** (`@ledgerworks/desktop`) bundles the React UI together with an Electron main process, an encrypted local SQLite database (`offline.db` encrypted via Windows DPAPI `safeStorage`), automatic background sync, and SHA-512 verified updates.

---

## 7.1 Building & Code-Signing the Windows NSIS Installer

Packaging is configured in `apps/desktop/electron-builder.yml` and orchestrated by `apps/desktop/scripts/package-win.mjs`.

### Build Prerequisites (Windows Build Machine or Wine/Cross-Build CI)
- Node.js `>= 22` and `pnpm@9.15.0`
- Installed workspace dependencies (`pnpm install --frozen-lockfile`)
- **Production Authenticode Signing Certificate (`.pfx`):** Required unless running an unsigned internal dry build (`verifyUpdateCodeSignature: true` is enforced by `electron-builder.yml` for auto-updates).

### Signed Production Build
```powershell
$env:CSC_LINK = "C:\Certs\ledgerworks-codesign.pfx"
$env:CSC_KEY_PASSWORD = "<certificate-password>"
pnpm --filter @ledgerworks/desktop run package:win
```

### Unsigned Dry-Run Verification Build *(Non-Production Only)*
```sh
LEDGERWORKS_ALLOW_UNSIGNED=1 pnpm --filter @ledgerworks/desktop run package:win
```

### Output Artifacts (`apps/desktop/dist-installer/`)
- `LedgerWorks-Setup-<version>.exe` — NSIS interactive installer (x64, desktop + start menu shortcuts).
- `latest.yml` — `electron-updater` generic update manifest containing file SHA-512 hash and byte size.

---

## 7.2 Pre-Configuring Client Endpoints & Environment Overrides

Desktop resolves server URLs in priority order (`apps/desktop/src/server-connection.ts`):
1. Saved per-PC `server.json` inside Electron `userData` (updated whenever a user edits `/server`).
2. Environment variables / preconfigured defaults:
   - **`LEDGERWORKS_SERVER_LAN`** (e.g., `https://ledgerworks.office.local`)
   - **`LEDGERWORKS_SERVER_TAILSCALE`** (e.g., `https://ledgerworks.tail1234.ts.net`)
   - **`LEDGERWORKS_CA_CERT`** — Optional filesystem path to Caddy's `ledgerworks-ca.crt` (only needed if the CA is not already installed in Windows `Cert:\LocalMachine\Root`).
   - **`LEDGERWORKS_USER_DATA`** — Optional profile directory override for side-by-side testing.

> **Important Build Check:** Update `publish[0].url` in `apps/desktop/electron-builder.yml` to point to the client's real server URL (e.g., `https://ledgerworks.office.local/updates`) before packaging client installers if they should poll the client's server for native NSIS updates. (Note: `auto-updater.ts` also queries the active connected `ServerConnection` at runtime.)

---

## 7.3 Installing & Registering a Client Workstation

### Step 1: Install Root CA & Run Setup
1. Install `ledgerworks-ca.crt` into Windows `Cert:\LocalMachine\Root` ([Chapter 4](chapters/04-https-caddy-ca-trust.md)).
2. Run `LedgerWorks-Setup-<version>.exe` on the workstation.

### Step 2: Configure Server Connection (`/server`)
On first launch, enter the **Office network (LAN) address** and optional **Tailscale address**, then click **Save and connect**:

![Windows Desktop server connection screen](screenshots/03-desktop-server-connection.png)
*Figure 4: Desktop first-run `/server` screen configuring Office LAN and Tailscale endpoints.*

### Step 3: Sign In & Capture Device Registration ID
Have the staff member sign in. On `/home`, the **This device** card displays a unique cryptographic **Device ID** and **`Pending approval`** status:

![Desktop This device registration status card](screenshots/04-desktop-device-registration.png)
*Figure 5: Desktop `/home` This device card showing Device ID awaiting admin approval.*

### Step 4: Admin Approves Device & Assigns Voucher Prefix (`/devices`)
An **Owner** or **Company Administrator** opens **Devices** (`/devices`) on the web app, assigns a unique short **Number prefix** (e.g., `PC1`, `SITEA`), verifies offline time-limit policy (reminder **Day 3**, posting block **Day 7**, read-only **Day 14**), and clicks **Approve**:

![Admin Devices management and approval screen](screenshots/05-devices-admin-approval.png)
*Figure 6: Admin `/devices` console to approve workstations, assign unique voucher prefixes, configure offline time limits, or wipe lost laptops.*

### Step 5: Initialize Encrypted Local Sync
Back on the Windows PC, the user clicks **Check again**. Once the device status switches to **`Offline ready`**, their permitted companies and attachments are synced cleanly to `offline.db`.

---

## 7.4 Lost / Stolen Laptop Response (Remote Wipe)

If a registered field laptop is lost or stolen:
1. Immediately open `/devices` as **Owner** or **Company Administrator** and **Revoke / De-register** that device.
2. The API immediately rejects that device's sessions (`403 DEVICE_DEREGISTERED`), revokes sync tokens, and instructs the Desktop main process (`bridge.checkStartupWipe()` + mid-session wipe handler) to physically wipe `offline.db` and rotate its local keys the next time the laptop reaches any network.

---

# Chapter 8: Publishing Windows Desktop Auto-Updates

LedgerWorks serves Desktop software updates directly from your client's on-premise server (`updates-data` volume mounted at `/app/updates` inside `api`) over HTTPS (`/updates/latest.yml` and `/updates/<installer>.exe`). Workstations never need public internet access to receive application upgrades.

---

## 8.1 How On-Premise Update Delivery Works

1. Caddy proxies `/updates/*` directly to `api:3000` (`apps/server/src/operations/updates.ts`).
2. `GET /updates/latest.yml` serves the current release manifest with `Cache-Control: no-store`.
3. `GET /updates/:filename` streams the signed `.exe` installer artifact with `Cache-Control: no-store`.
4. `apps/desktop/src/auto-updater.ts` compares semantic versions (`isUpdateAvailable`), downloads the installer over the active HTTPS connection (LAN or Tailscale), **verifies its SHA-512 digest** against `latest.yml`, and triggers update installation on user confirmation.

---

## 8.2 Publishing a New Desktop Release (`POST /api/admin/desktop-updates`)

Only an authenticated **Owner** can query or publish Desktop update releases (`apps/server/src/operations/updates.ts`).

### Request Contract (`POST /api/admin/desktop-updates`)
- **Auth:** Authenticated Owner session cookie (`POST /api/auth/login` first).
- **JSON Body Fields:**
  - `version` — Semantic version string (`>= 5` chars, e.g., `"1.1.0"`).
  - `fileName` — Safe filename matching `/^[A-Za-z0-9._-]+$/` (e.g., `"LedgerWorks-Setup-1.1.0.exe"`).
  - `contentBase64` — Base64-encoded binary contents of the signed NSIS `.exe` installer.
  - `releaseNotes` *(optional)* — Release summary shown to users on `/about` (max 4,000 chars).

### Example Upload Script (Node.js / Bash via `curl`)

```sh
# 1. Authenticate as Owner and save session cookie
curl -sk -c owner-cookies.txt \
  -H "Content-Type: application/json" \
  -H "Origin: https://ledgerworks.office.local" \
  -d '{"email":"owner@clientcompany.in","password":"<owner-password>"}' \
  https://ledgerworks.office.local/api/auth/login

# 2. Construct JSON payload with base64-encoded installer and upload
node -e '
const fs = require("fs");
const exePath = "apps/desktop/dist-installer/LedgerWorks-Setup-1.1.0.exe";
const payload = {
  version: "1.1.0",
  fileName: "LedgerWorks-Setup-1.1.0.exe",
  contentBase64: fs.readFileSync(exePath).toString("base64"),
  releaseNotes: "GST report speed improvements and sync stability fixes."
};
fs.writeFileSync("/tmp/release-payload.json", JSON.stringify(payload));
'

curl -sk -b owner-cookies.txt \
  -H "Content-Type: application/json" \
  -H "Origin: https://ledgerworks.office.local" \
  -d @/tmp/release-payload.json \
  https://ledgerworks.office.local/api/admin/desktop-updates

rm -f owner-cookies.txt /tmp/release-payload.json
```

---

## 8.3 Verifying the Published Feed & Workstation Upgrade

1. Confirm the active release metadata from the server:
   ```sh
   curl -sk https://ledgerworks.office.local/updates/latest.yml
   ```
   Verify `version`, `path`, `sha512`, and `size` match your built `.exe`.
2. Open the Windows Desktop app on a client PC, click **About** (`/about`), and click **Check for updates**:

![Desktop About and software updates screen](screenshots/06-desktop-about-updates.png)
*Figure 7: Desktop `/about` screen checking the on-premise `/updates/latest.yml` feed and verifying SHA-512 installer downloads.*

3. Click **Download** and **Restart to install**. Local settings (`server.json`) and encrypted offline books (`offline.db`) remain intact across upgrades.

---

# Chapter 9: Backups, Automated Cron & Disaster Recovery

LedgerWorks implements an automated **three-tier backup architecture** inside `deploy/postgres.Dockerfile` and `deploy/scripts/` so financial data and uploaded contracts/receipts are encrypted, point-in-time recoverable, and continuously verified.



---

## 9.1 Three-Tier Backup Architecture

1. **Tier 1 — Continuous WAL Archiving + `pgbackrest` (`postgres` container):**
   - `lw-postgres-entrypoint.sh` configures PostgreSQL with `wal_level=replica`, `archive_mode=on`, `archive_timeout=60`, and pushes WAL segments continuously via `/usr/local/bin/lw-pgbackrest-archive-push` (`repo1-cipher-type=aes-256-cbc` encrypted with `BACKUP_ENCRYPTION_KEY`, retention `7` full / `14` differential backups).
2. **Tier 2 — SeaweedFS S3 Backup Mirror (`rclone`):**
   - Mirrors both `/var/lib/pgbackrest` and the live `S3_BUCKET` (`ledgerworks-attachments`) into `BACKUP_S3_BUCKET` (`ledgerworks-backups`) inside `storage`.
3. **Tier 3 — Encrypted Offsite Snapshots (`restic`):**
   - Snapshots both the `pgbackrest` repo and attachment mirror into `RESTIC_REPOSITORY` (`/var/lib/restic-offsite`, encrypted with `BACKUP_ENCRYPTION_KEY`) and validates data integrity with `restic check --read-data-subset=5%`.

---

## 9.2 Running Manual Backups & Staging PITR Restore Drills

> **Production Note:** Pass `--mode prod` (or run when `mail` dev container is not running) so scripts target `deploy/docker-compose.yml` cleanly.

### Run a Full / Differential / Incremental Backup
```sh
pnpm backup:run -- --type full --mode prod
# Also supported: --type diff  |  --type incr
```
The script runs `pgbackrest stanza-create`, executes `pgbackrest backup`, switches WAL (`pg_switch_wal()`), verifies `pgbackrest check`, syncs S3 via `rclone`, commits & verifies a `restic` snapshot, and records run telemetry via `node dist/cli.js record-backup --json-stdin`.

### Run an Isolated Staging Restore Verification Drill
```sh
# Restore latest backup into a temporary PostgreSQL container (port 5433) and verify SQL
pnpm backup:restore-staging -- --mode prod

# Test Point-in-Time Recovery (PITR) to an exact timestamp
pnpm backup:restore-staging -- --mode prod \
  --target-time "2026-11-24 14:30:00+05:30" \
  --verify-sql "SELECT count(*) FROM companies;"
```
`restore-staging.mjs` spawns a completely isolated read-only-mount staging container (`ledgerworks-staging-*`), restores `pgbackrest`, tests decrypting `restic` latest snapshot, boots PostgreSQL on isolated port `5433` with `archive_mode=off`, runs `--verify-sql`, destroys the staging container, and logs the drill result.

---

## 9.3 Installing Automated Nightly Cron Jobs

Preview the generated cron schedule first:
```sh
./deploy/scripts/install-backup-cron.sh --print
```

Install into the host user's `crontab`:
```sh
./deploy/scripts/install-backup-cron.sh
```
This schedules:
- **Nightly `02:00`:** `backup-run.sh --type full` → `/var/log/ledgerworks/backup-nightly.log`
- **Weekly Sunday `03:00`:** `restore-staging.sh` → `/var/log/ledgerworks/restore-verify.log`

*(Ensure `/var/log/ledgerworks` is writable or override `LEDGERWORKS_BACKUP_LOG_DIR`.)*

---

## 9.4 Monitoring Backup Health in the Owner UI (`/backups`)

Business Owners can verify backup status, PITR recovery windows, recent staging restore verifications, and click **Verify storage & archiver** directly on `/backups`:

![Backups and recovery status dashboard at /backups](screenshots/07-backups-recovery-dashboard.png)
*Figure 8: Owner `/backups` UI displaying automated backup telemetry, PITR timestamps, and live storage/archiver checks.*

---

## 9.5 Bare-Metal Disaster Recovery Procedure

If the client server hardware fails completely and you are restoring onto a clean Linux host:

1. Install Docker Engine + Node 22 + `pnpm` on the replacement server and deploy the matching LedgerWorks version directory.
2. Restore the saved **`deploy/.env`** file (especially matching `BACKUP_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, and `APP_DB_PASSWORD`).
3. Restore the backed-up `pgbackrest-data` / `restic-data` volume contents (and `caddy-data` if preserved, or re-distribute new CA cert).
4. Start only `storage` and verify S3 availability, or extract `/var/lib/pgbackrest` and attachments from `restic` using `RESTIC_PASSWORD="$BACKUP_ENCRYPTION_KEY" restic restore latest --target /restore-stage`.
5. Populate `postgres-data` via `pgbackrest --stanza=ledgerworks restore` (optionally with `--type=time --target="..." --target-action=promote`) while PostgreSQL is stopped, restore attachment objects into `storage` (`rclone sync /restore-stage/... lw:ledgerworks-attachments`), then start the full stack:
   ```sh
   docker compose -f deploy/docker-compose.yml up -d --wait
   ```
6. Run `curl -sk https://localhost/api/health` and sign in as Owner to inspect `/backups` and Trial Balance totals.

---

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
3. If the release includes a newer Windows Desktop client, package and publish it via `POST /api/admin/desktop-updates` ([Chapter 8](chapters/08-desktop-auto-updates.md)).

---

## 10.4 Routine Maintenance Tasks

- **Monthly Log & Docker Prune:** Clean dangling unused build cache (`docker image prune -f`) while keeping active volumes untouched. **Never run `docker volume prune` or `docker compose down -v`.**
- **Monthly Disaster Recovery Drill Check:** Inspect `/backups` or `/var/log/ledgerworks/restore-verify.log` to confirm Sunday staging restore checks succeed continuously.
- **Quarterly Offsite Volume Verification:** Copy an encrypted `restic` snapshot directory off-server to cold/NAS storage and test decryption using `BACKUP_ENCRYPTION_KEY`.

---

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

---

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
- **Fix:** Export `./ledgerworks-ca.crt` (`docker compose -f deploy/docker-compose.yml cp web:/data/caddy/pki/authorities/local/root.crt ./ledgerworks-ca.crt`), install into Windows `Cert:\LocalMachine\Root` ([Chapter 4](chapters/04-https-caddy-ca-trust.md)), and access using the exact `LEDGERWORKS_HOST` hostname.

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
