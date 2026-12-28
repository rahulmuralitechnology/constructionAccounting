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

### Unsigned Dry-Run Verification Build _(Non-Production Only)_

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
_Figure 4: Desktop first-run `/server` screen configuring Office LAN and Tailscale endpoints._

### Step 3: Sign In & Automatic Device Registration

Have the staff member sign in. New desktop installations are **auto-approved** (`0092_remove_device_approvals.sql`) and automatically assigned a unique two-character voucher **Number prefix** (e.g., `D01`, `D02`) so offline postings never collide across workstations:

![Desktop This device registration status card](../screenshots/04-desktop-device-registration.png)
_Figure 5: Desktop `/home` This device card showing the unique Device ID and connection status._

### Step 4: Owner Device Governance & Offline Limits (`/devices`)

The **Owner** opens **Devices** (`/devices`) on the web app anytime to review registered workstations, verify their assigned voucher prefixes, adjust offline time-limit policy (reminder **Day 3**, posting block **Day 7**, read-only **Day 14**), or remotely revoke/wipe a lost laptop:

![Admin Devices management and approval screen](../screenshots/05-devices-admin-approval.png)
_Figure 6: Owner `/devices` console to inspect auto-approved workstations, configure offline time limits, or wipe lost laptops._

### Step 5: Initialize Encrypted Local Sync

Back on the Windows PC, once the device status reads **`Offline ready`**, permitted companies and attachments sync cleanly to `offline.db`.

---

## 7.4 Lost / Stolen Laptop Response (Remote Wipe)

If a registered field laptop is lost or stolen:

1. Immediately open `/devices` as **Owner** and **Revoke / De-register** that device.
2. The API immediately rejects that device's sessions (`403 DEVICE_DEREGISTERED`), revokes sync tokens, and instructs the Desktop main process (`bridge.checkStartupWipe()` + mid-session wipe handler) to physically wipe `offline.db` and rotate its local keys the next time the laptop reaches any network.
