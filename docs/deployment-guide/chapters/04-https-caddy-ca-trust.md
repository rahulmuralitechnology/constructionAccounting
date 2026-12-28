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
   - Injects `X-LedgerWorks-Tunnel: cloudflare-auditor` and `X-LedgerWorks-Auditor-Host` toward `api:3000`, forcing Fastify into strict read-only auditor mode (detailed in [Chapter 6](06-remote-access-tailscale-cloudflare.md)).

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

_(GUI alternative: Double-click `ledgerworks-ca.crt` → **Install Certificate...** → **Local Machine** → **Place all certificates in the following store** → **Trusted Root Certification Authorities**.)_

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

## 4.4 Using a Public or Enterprise-Issued TLS Certificate _(Optional)_

If the client already owns an internal enterprise PKI or public DNS + Let's Encrypt wildcard/domain certificate:

1. Mount the `.crt` and `.key` files into the `web` container and replace `tls internal` in `deploy/Caddyfile` with `tls /etc/caddy/certs/server.crt /etc/caddy/certs/server.key` (or remove `tls internal` completely when using a publicly reachable domain so Caddy acquires ACME/Let's Encrypt certificates automatically).
2. Restart `web`: `docker compose -f deploy/docker-compose.yml up -d web`.
