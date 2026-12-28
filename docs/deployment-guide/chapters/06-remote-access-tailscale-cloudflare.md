# Chapter 6: Remote Access (Tailscale / Headscale, Cloudflare Tunnel & ngrok)

LedgerWorks supports three optional zero-inbound-firewall remote access profiles defined in `deploy/docker-compose.yml` and `deploy/Caddyfile`:

1. **Staff Remote Access (`tailscale` profile):** Full read/write access over an encrypted WireGuard mesh (Tailscale SaaS or self-hosted Headscale) for traveling directors, site engineers, and remote accountants.
2. **External Auditor Read-Only Portal (`cloudflare-tunnel` profile):** Dedicated Cloudflare Tunnel + Cloudflare Zero Trust Access portal for external Chartered Accountants and statutory auditors, strictly locked to read-only auditor sessions.
3. **Permanent Random URL for Staff (`ngrok` profile):** Full read/write access on a permanent ngrok free static domain that survives ISP IP changes without buying a custom domain.

{{SVG:remote-access}}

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

![Remote access status panel at /security](../screenshots/02-remote-access-status.png)
_Figure 3: Owner `/security` screen confirming configured remote access channels._
