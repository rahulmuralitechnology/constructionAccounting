# LedgerWorks Remote Access (Tailscale / Headscale, Cloudflare Tunnel & ngrok)

LedgerWorks supports three remote-access paths alongside the office LAN:

## 1. Staff Remote Access via Tailscale or Self-Hosted Headscale

1. Enable MagicDNS and HTTPS Certificates in Tailscale (or configure your self-hosted Headscale `base_domain`).
2. Set in `deploy/.env`:
   - `LEDGERWORKS_HOST=ledgerworks.office.local` (office LAN hostname)
   - `LEDGERWORKS_TAILSCALE_HOST=ledgerworks.tail1234.ts.net` (Tailscale/Headscale hostname)
3. Start the optional `tailscale` sidecar or run `./deploy/remote-access/setup-tailscale.sh`:
   ```sh
   docker compose -f deploy/docker-compose.yml --profile tailscale up -d
   ```
4. Configure the Windows Desktop installer / `/server` connection settings with:
   - Office LAN address: `https://ledgerworks.office.local:8443`
   - Tailscale address: `https://ledgerworks.tail1234.ts.net:8443`
     The desktop app tries the LAN address first and automatically switches to Tailscale when LAN becomes unavailable.

## 2. External Auditor Portal via Cloudflare Tunnel + Cloudflare Access (Read-Only)

1. Point Cloudflare Tunnel (`deploy/cloudflared-config.yml`) at your dedicated auditor hostname:
   - `CLOUDFLARE_AUDITOR_HOST=audit.yourcompany.in`
2. Protect `audit.yourcompany.in` in **Cloudflare Zero Trust -> Access -> Applications** so only approved external auditor emails pass SSO/OTP.
3. Enable strict enforcement in `deploy/.env`:
   ```env
   CLOUDFLARE_AUDITOR_HOST=audit.yourcompany.in
   CLOUDFLARE_ACCESS_REQUIRED=true
   CLOUDFLARE_ACCESS_TEAM_DOMAIN=yourcompany.cloudflareaccess.com
   CLOUDFLARE_ACCESS_AUD=<access-aud-tag>
   ```
4. Start the tunnel sidecar:
   ```sh
   docker compose -f deploy/docker-compose.yml --profile cloudflare-tunnel up -d
   ```
5. Caddy injects `X-LedgerWorks-Tunnel: cloudflare-auditor` exclusively on the auditor virtual host and strips it on LAN/Tailscale hosts. Fastify enforces:
   - Only read-only `auditor` accounts may sign in on this hostname (`403 TUNNEL_ACCESS_DENIED` for owners/staff or CF Access identity mismatches).
   - Every non-auth write request (`POST`, `PUT`, `PATCH`, `DELETE`) is blocked server-side with `403 TUNNEL_READ_ONLY`.

## 3. Permanent Random URL via ngrok (Full Read/Write Staff Access)

If you do not own a custom domain and want a permanent URL that keeps working even when your ISP or office IP changes, use ngrok's free static domain:

1. Create or open a free ngrok account, claim your **1 free static domain** at <https://dashboard.ngrok.com/domains>, and copy your authtoken from <https://dashboard.ngrok.com/get-started/your-authtoken>.
2. Add the bare hostname (for example `happy-turtle-1234.ngrok-free.app`) and token to `deploy/.env`:
   ```env
   NGROK_AUTHTOKEN=<your-ngrok-authtoken>
   NGROK_DOMAIN=<your-static-domain>.ngrok-free.app
   PUBLIC_URL=https://<your-static-domain>.ngrok-free.app
   ```
3. Start the tunnel using either option:
   - **Self-healing Docker sidecar (recommended):**
     - Dev / single machine: `pnpm deploy:ngrok:up`
     - Production office server: `docker compose -f deploy/docker-compose.yml --profile ngrok up -d`
   - **Host ngrok CLI (uses the local `ngrok` binary against `127.0.0.1:8081`):**
     ```sh
     pnpm deploy:ngrok:host
     ```
4. The `https://<your-static-domain>.ngrok-free.app` URL stays identical across IP changes and restarts and provides full read/write staff access. On the ngrok free tier, first-time browser visitors see a one-click ngrok warning screen; the LedgerWorks Desktop app sends `ngrok-skip-browser-warning` automatically so desktop sync and health checks bypass it.
