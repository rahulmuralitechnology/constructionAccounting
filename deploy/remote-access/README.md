# LedgerWorks Remote Access (Tailscale / Headscale & Cloudflare Tunnel)

LedgerWorks supports two remote-access paths alongside the office LAN:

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
