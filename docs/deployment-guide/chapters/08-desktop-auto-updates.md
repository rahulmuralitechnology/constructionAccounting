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
  - `releaseNotes` _(optional)_ — Release summary shown to users on `/about` (max 4,000 chars).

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

![Desktop About and software updates screen](../screenshots/06-desktop-about-updates.png)
_Figure 7: Desktop `/about` screen checking the on-premise `/updates/latest.yml` feed and verifying SHA-512 installer downloads._

3. Click **Download** and **Restart to install**. Local settings (`server.json`) and encrypted offline books (`offline.db`) remain intact across upgrades.

---

## 8.4 Automated Build, Publish & Local Upgrade (Live Windows Host)

On the native Windows production host (`C:\Users\User\AppData\Local\LedgerWorks\server\`), `deploy-live` automates the entire Desktop release flow in one command:

```bash
deploy-live -Targets desktop < /dev/null
# or alongside Web and API:
deploy-live -Targets all < /dev/null
```

This automatically bumps the patch version in `apps/desktop/package.json`, runs `package:win` (setting `LEDGERWORKS_ALLOW_UNSIGNED=1` if no signing cert is configured), copies `latest.yml`, `LedgerWorks-Setup-*.exe`, and `.blockmap` into `server\updates\`, silently upgrades the locally installed `LedgerWorks.exe` (`--updated /S`), and verifies its `ProductVersion` and live `/updates/latest.yml` feed. See [docs/windows-live-deployment.md](../../windows-live-deployment.md).
