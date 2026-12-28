# Chapter 1: Architecture & Deployment Prerequisites

This guide covers everything a developer or systems engineer needs to install, configure, secure, back up, upgrade, and hand over **LedgerWorks** on a client's on-premise infrastructure and Windows workstations.

---

## 1.1 Deployment Topology Overview

LedgerWorks ships as either:

1. A **Native Windows Blue-Green Production Host** _(active production deployment)_ — see [Live Windows Production & Blue-Green Deployment](../../windows-live-deployment.md) and [Complete Encrypted Backup v2](../../backup-and-recovery.md) — with zero-downtime `blue`/`green` slots, Caddy `:8080`, supervisor `:48081`, and the optional **ChatGPT OAuth 2.1 + MCP Bridge** (`:8090`).
2. A self-contained **Docker Compose** stack on an on-premise Linux server (documented throughout this guide) paired with **Web browsers**, an optional **Windows Desktop Electron Application** (`LedgerWorks-Setup-<version>.exe`) for offline-capable construction sites, and the built-in read-only **AI & MCP server** (`POST /api/mcp`, see [docs/ai-mcp-integration.md](../../ai-mcp-integration.md)).

{{SVG:architecture}}

### Core Services (`deploy/docker-compose.yml`)

| Service                                            | Image / Dockerfile                                                                     | Internal Port       | Exposed Host Ports                                                                             | Persistent Volumes                                | Purpose                                                                                                                                                                                                |
| :------------------------------------------------- | :------------------------------------------------------------------------------------- | :------------------ | :--------------------------------------------------------------------------------------------- | :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`web`**                                          | `deploy/web.Dockerfile` (`caddy:2-alpine` + built SPA)                                 | `80`, `443`, `8081` | `${HTTP_PORT:-80}:80`, `${HTTPS_PORT:-443}:443`, `127.0.0.1:${NGROK_UPSTREAM_PORT:-8081}:8081` | `caddy-data`, `caddy-config`                      | Serves the React web app, terminates HTTPS (`tls internal`), exposes loopback `:8081` for TLS-terminating tunnels, injects/strips tunnel headers, and proxies `/api/*` and `/updates/*` to `api:3000`. |
| **`api`**                                          | `deploy/api.Dockerfile` (`node:22-alpine` + Fastify)                                   | `3000`              | None _(internal only)_                                                                         | `updates-data` (`/app/updates`)                   | Runs the Fastify API connecting as the RLS-restricted `ledgerworks_app` PostgreSQL role.                                                                                                               |
| **`setup`**                                        | `deploy/api.Dockerfile` (`node dist/seed.js`)                                          | —                   | None _(one-off init)_                                                                          | —                                                 | Runs Drizzle DB migrations, creates/updates the `ledgerworks_app` RLS role, creates S3 buckets (`ledgerworks-attachments`, `ledgerworks-backups`), and writes `system_info`.                           |
| **`postgres`**                                     | `deploy/postgres.Dockerfile` (`postgres:17-alpine` + `pgbackrest`, `restic`, `rclone`) | `5432`              | None _(internal only)_                                                                         | `postgres-data`, `pgbackrest-data`, `restic-data` | Primary PostgreSQL 17 database with `wal_level=replica` and continuous `pgbackrest` WAL archiving (`archive_timeout=60`).                                                                              |
| **`storage`**                                      | `chrislusf/seaweedfs:4.50` (`weed server -dir=/data -s3 -s3.port=8333`)                | `8333`              | None _(internal only)_                                                                         | `storage-data`                                    | S3-compatible object storage for party contracts, receipts, logos, and mirrored backups.                                                                                                               |
| **`tailscale`** _(profile: `tailscale`)_           | `tailscale/tailscale:v1.78`                                                            | Host/Overlay        | Optional VPN overlay                                                                           | `tailscale-data`                                  | Optional mesh VPN sidecar for staff accessing LedgerWorks away from the office LAN.                                                                                                                    |
| **`cloudflared`** _(profile: `cloudflare-tunnel`)_ | `cloudflare/cloudflared:2025.2.0`                                                      | Outbound TLS        | None _(outbound tunnel)_                                                                       | Mounts `./cloudflared-config.yml`                 | Optional Zero Trust tunnel exposing a strictly read-only portal to external Chartered Accountants/auditors.                                                                                            |
| **`ngrok`** _(profile: `ngrok`)_                   | `ngrok/ngrok:alpine`                                                                   | Outbound TLS        | None _(outbound tunnel)_                                                                       | —                                                 | Optional sidecar exposing full read/write staff access on a permanent ngrok static domain (survives ISP IP changes).                                                                                   |
| **`mail`** _(dev overlay only)_                    | `axllent/mailpit:v1.32.0`                                                              | `1025`, `8025`      | `127.0.0.1:8025:8025`                                                                          | —                                                 | Enabled only by `deploy/docker-compose.dev.yml` for local testing (`SMTP_HOST=mail`, `SMTP_PORT=1025`). **Do not layer `docker-compose.dev.yml` in client production.**                                |

---

## 1.2 Server Hardware & Software Prerequisites

### Client On-Premise Server (Linux Host)

- **Operating System:** Ubuntu 22.04/24.04 LTS, Debian 12, or RHEL/Rocky 9 (x86_64 or arm64).
- **CPU & Memory:** Minimum **4 vCPU / 8 GB RAM** recommended (**8 vCPU / 16 GB RAM** for 25+ concurrent staff or heavy group consolidation).
- **Disk Storage:** Minimum **100 GB SSD/NVMe** (expandable for attachments and WAL retention). Mount an external/network/second disk if keeping offsite `restic` snapshots on separate media.
- **Software Required on Host:**
  - **Docker Engine `>= 26`** and **Docker Compose v2 (`docker compose`)**
  - **Node.js `>= 22`** and **`pnpm@9.15.0`** _(for running `init-env.mjs`, `pnpm backup:*`, or building Windows Desktop installers from source)_
  - **OpenSSL / curl** _(for health verification and CA certificate checks)_

### Network & Firewall Requirements

- **Inbound on Office Server:** Allow TCP **`80`** (HTTP redirect to HTTPS) and TCP **`443`** (HTTPS) from the Office LAN (and VPN subnet if Tailscale runs directly on host).
- **Keep Blocked from LAN/Internet:** Never publish PostgreSQL (`5432`), SeaweedFS (`8333`), or Fastify (`3000`) directly on host network interfaces; all client traffic enters exclusively through Caddy (`web`).
- **Local DNS / Hostname:** Assign a static LAN IP and internal DNS name (for example, `ledgerworks.office.local` or `accounts.client.local`) matching `LEDGERWORKS_HOST` in `deploy/.env`.

### Client Workstations (Browsers & Windows Desktop)

- **Web Browsers:** Current Chrome, Edge, Firefox, or Safari.
- **Windows Desktop Offline App:** Windows 10 or Windows 11 (64-bit, `x64`), trusted Caddy root CA certificate (`root.crt`), and an optional Windows Authenticode `.pfx` code-signing certificate when building signed production installers.
