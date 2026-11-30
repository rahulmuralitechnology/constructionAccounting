# LedgerWorks

Construction accounting, project costing, GST/TDS compliance, banking, and multi-company consolidation platform — built as a web application and an offline-capable Windows Desktop Electron app backed by PostgreSQL, SeaweedFS, Fastify, and Caddy.

## Architecture

- **Web App (`apps/web`)**: React + Vite + MUI frontend served by Caddy.
- **Desktop App (`apps/desktop`)**: Electron offline-capable client with encrypted SQLite local store and background sync.
- **API Server (`apps/server`)**: Fastify + Drizzle ORM connecting as the row-level-security role `ledgerworks_app`.
- **Shared Packages (`packages/*`)**: `@ledgerworks/core`, `@ledgerworks/db`, `@ledgerworks/domain`, `@ledgerworks/ui`.
- **Infrastructure (`deploy/`)**: Docker Compose stack (`postgres`, `storage`, `setup`, `api`, `web`) with optional remote-access sidecars (`ngrok`, `tailscale`, `cloudflared`).

## Quick Start

### Local Development

```sh
pnpm install
pnpm dev
```

Common workspace checks:

```sh
pnpm test
pnpm typecheck
pnpm lint
```

### Local Docker Stack

```sh
pnpm deploy:up
pnpm deploy:logs
pnpm deploy:down
```

`pnpm deploy:up` initializes `deploy/.env` (generating random secrets from [deploy/.env.example](deploy/.env.example) if missing) and builds/starts the stack with Mailpit for local email testing.

## Remote Access Options (Permanent URLs Across IP Changes)

LedgerWorks supports three zero-inbound-port remote-access paths alongside the office LAN:

| Option | Use Case | Access Level | Domain Needed? | Profile / Command |
| :--- | :--- | :--- | :--- | :--- |
| **ngrok Static Domain** | Staff remote access with a free permanent random URL | Full read/write | No (1 free static domain on ngrok) | `--profile ngrok` / `pnpm deploy:ngrok:up` |
| **Tailscale / Headscale** | Staff VPN mesh (`*.ts.net`) with desktop LAN failover | Full read/write | No (MagicDNS) | `--profile tailscale` |
| **Cloudflare Tunnel + Access** | External CA / statutory auditor portal | Strictly read-only | Yes (on Cloudflare DNS) | `--profile cloudflare-tunnel` |

### Permanent URL via ngrok (Free Static Domain)

1. Claim your **1 free static domain** at <https://dashboard.ngrok.com/domains> (for example `happy-turtle-1234.ngrok-free.app`) and copy your authtoken from <https://dashboard.ngrok.com/get-started/your-authtoken>.
2. Add the bare hostname and token to `deploy/.env`:
   ```env
   NGROK_AUTHTOKEN=<your-ngrok-authtoken>
   NGROK_DOMAIN=<your-static-domain>.ngrok-free.app
   PUBLIC_URL=https://<your-static-domain>.ngrok-free.app
   ```
3. Start the self-healing Docker sidecar (or run the local host CLI):
   ```sh
   # Dev / single-machine stack with ngrok sidecar
   pnpm deploy:ngrok:up

   # Production office server stack with ngrok sidecar
   docker compose -f deploy/docker-compose.yml --profile ngrok up -d

   # Or run the local ngrok CLI on the host against 127.0.0.1:8081
   pnpm deploy:ngrok:host
   ```

The `https://<your-static-domain>.ngrok-free.app` URL stays permanent even when your ISP or office IP changes. Caddy routes it through its internal `:8081` HTTP listener (stripping auditor-only headers and preserving client IPs), and the desktop client automatically sends `ngrok-skip-browser-warning` to bypass the free-tier interstitial.

See [deploy/remote-access/README.md](deploy/remote-access/README.md) for Tailscale, Cloudflare Tunnel, and full ngrok setup details.

## Packaging & Documentation

- **Build Zero-Source Client Bundle:** `pnpm deploy:bundle` (see [deploy/scripts/build-client-bundle.mjs](deploy/scripts/build-client-bundle.mjs))
- **Remote Access Guide:** [deploy/remote-access/README.md](deploy/remote-access/README.md)
- **Installation & Deployment Guide:** [docs/deployment-guide/README.md](docs/deployment-guide/README.md)
- **Go-Live Documentation Packs:** [docs/README.md](docs/README.md)
- **Administrator Handover Guide:** [docs/admin-handover.md](docs/admin-handover.md)
- **Feature Roadmap:** [ROADMAP.md](ROADMAP.md)
