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
1. Install `ledgerworks-ca.crt` into Windows `Cert:\LocalMachine\Root` ([Chapter 4](04-https-caddy-ca-trust.md)).
2. Run `LedgerWorks-Setup-<version>.exe` on the workstation.

### Step 2: Configure Server Connection (`/server`)
On first launch, enter the **Office network (LAN) address** and optional **Tailscale address**, then click **Save and connect**:

![Windows Desktop server connection screen](../screenshots/03-desktop-server-connection.png)
*Figure 4: Desktop first-run `/server` screen configuring Office LAN and Tailscale endpoints.*

### Step 3: Sign In & Capture Device Registration ID
Have the staff member sign in. On `/home`, the **This device** card displays a unique cryptographic **Device ID** and **`Pending approval`** status:

![Desktop This device registration status card](../screenshots/04-desktop-device-registration.png)
*Figure 5: Desktop `/home` This device card showing Device ID awaiting admin approval.*

### Step 4: Admin Approves Device & Assigns Voucher Prefix (`/devices`)
An **Owner** or **Company Administrator** opens **Devices** (`/devices`) on the web app, assigns a unique short **Number prefix** (e.g., `PC1`, `SITEA`), verifies offline time-limit policy (reminder **Day 3**, posting block **Day 7**, read-only **Day 14**), and clicks **Approve**:

![Admin Devices management and approval screen](../screenshots/05-devices-admin-approval.png)
*Figure 6: Admin `/devices` console to approve workstations, assign unique voucher prefixes, configure offline time limits, or wipe lost laptops.*

### Step 5: Initialize Encrypted Local Sync
Back on the Windows PC, the user clicks **Check again**. Once the device status switches to **`Offline ready`**, their permitted companies and attachments are synced cleanly to `offline.db`.

---

## 7.4 Lost / Stolen Laptop Response (Remote Wipe)

If a registered field laptop is lost or stolen:
1. Immediately open `/devices` as **Owner** or **Company Administrator** and **Revoke / De-register** that device.
2. The API immediately rejects that device's sessions (`403 DEVICE_DEREGISTERED`), revokes sync tokens, and instructs the Desktop main process (`bridge.checkStartupWipe()` + mid-session wipe handler) to physically wipe `offline.db` and rotate its local keys the next time the laptop reaches any network.
