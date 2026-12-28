# LedgerWorks Live Windows Production & Blue-Green Deployment Guide

This guide documents the **live native Windows production host** at `C:\Users\User\AppData\Local\LedgerWorks\server\`, including zero-downtime blue-green deployments, instant rollbacks, Desktop NSIS auto-upgrades, scheduled tasks, and operational safety rules.

> **Docker / Linux deployments:** See [docs/deployment-guide/README.md](./deployment-guide/README.md).  
> **Backups & One-Click Restore:** See [docs/backup-and-recovery.md](./backup-and-recovery.md).

---

## 1. Architecture & Port Map

Production runs **natively on Windows** without Docker Compose so builds, tests, PostgreSQL 17, and SeaweedFS run at full native speed.

```mermaid
flowchart LR
  Clients["Browser / Desktop / Tailscale / ngrok"] --> Caddy["Caddy Reverse Proxy (:8080, admin 127.0.0.1:2019)"]
  Caddy --> Web["Active Slot Web (slots\\blue\\web or slots\\green\\web)"]
  Caddy --> API["Active Slot API (127.0.0.1:3001 or :3002)"]
  API --> PG["PostgreSQL 17 (pgdata\\, :5432)"]
  API --> S3["SeaweedFS S3 (storage\\, :8333)"]
  API --> Updates["Desktop Updates (updates\\)"]
  Sup["Blue-Green Supervisor (run-server.mjs, 127.0.0.1:48081)"] -. manages .-> Caddy
  Sup -. manages .-> API
  Sup -. manages .-> S3
  Sup -. manages .-> MCP["ChatGPT OAuth + MCP Bridge (127.0.0.1:8090)"]
```

| Component                    | Path / Port                                                 | Purpose                                                                                                                                              |
| ---------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Caddy Reverse Proxy**      | `bin\caddy.exe` · `:8080` (admin `127.0.0.1:2019`)          | Serves active slot static SPA with `no-cache` HTML headers, proxies `/api/*` and `/updates/*`, supports atomic zero-downtime `caddy reload --force`. |
| **Blue Slot**                | `slots\blue\web\`, `slots\blue\api\` · `127.0.0.1:3001`     | Dedicated Web + API runtime slot (`X-LedgerWorks-Slot: blue`, `X-LedgerWorks-Web-Slot: blue`).                                                       |
| **Green Slot**               | `slots\green\web\`, `slots\green\api\` · `127.0.0.1:3002`   | Dedicated Web + API runtime slot (`X-LedgerWorks-Slot: green`, `X-LedgerWorks-Web-Slot: green`).                                                     |
| **Supervisor Control Plane** | `run-server.mjs` + `blue-green-lib.mjs` · `127.0.0.1:48081` | Single-instance process manager keeping PostgreSQL, SeaweedFS, active slot, Caddy, ngrok (if configured), and MCP Bridge running.                    |
| **PostgreSQL 17**            | `pgdata\` · `127.0.0.1:5432`                                | Primary relational database (protected across deploys).                                                                                              |
| **SeaweedFS S3**             | `storage\` · `127.0.0.1:8333`                               | Attachment and backup object storage (protected across deploys).                                                                                     |
| **Desktop Auto-Updates**     | `updates\`                                                  | Hosts `latest.yml`, `LedgerWorks-Setup-*.exe`, and `.blockmap` served at `/updates/*`.                                                               |
| **ChatGPT MCP Bridge**       | `mcp-chatgpt-bridge.mjs` · `127.0.0.1:8090`                 | OAuth 2.1 + MCP bridge managed by the supervisor ([docs/ai-mcp-integration.md](./ai-mcp-integration.md)).                                            |
| **Active API Mirror**        | `api\`                                                      | Mirrored from the active slot after each cutover so CLI tools (`backup-run.mjs`, `restore-verify.mjs`, `create-owner.ps1`) always match production.  |
| **Slot State**               | `active-slot.json`                                          | Tracks `active`, `previous`, `ports`, `updatedAt`, and per-slot release metadata.                                                                    |

---

## 2. Hard Operational Safety Rules

1. **Always build/test/deploy via Windows PowerShell (`winps` / `deploy-live`), never Linux `pnpm` inside WSL `/mnt/c/`.**  
   `node_modules` uses Windows-native NTFS junctions and native bindings (e.g., `@rolldown/binding-win32-x64-msvc`). Native Windows runs 5×–15× faster.
2. **Never run `pnpm deploy:up` (Docker Compose) on the live Windows host** — port `:8080` is owned by live Caddy.
3. **Never delete or overwrite** `pgdata\`, `storage\`, `.env`, `s3.json`, `pgsql\`, or `bin\` inside `C:\Users\User\AppData\Local\LedgerWorks\server\`.
4. **Always append `< /dev/null`** when calling `winps` or `deploy-live` from WSL bash to avoid stdin hangs.
5. **Commit and push to `origin` (`production`)** after every successful deploy (excluding secrets and build/media artifacts).

---

## 3. One-Command Deploy, Status & Instant Rollback

All live deployments use `deploy/scripts/deploy-live.ps1` (aliased as `deploy-live` in WSL):

```bash
# Full deploy: Web + API + Desktop NSIS installer + local silent upgrade
deploy-live -Targets all < /dev/null

# Scoped deploys (fastest — Turborepo skips unchanged packages)
deploy-live -Targets web < /dev/null
deploy-live -Targets api < /dev/null
deploy-live -Targets web,api < /dev/null
deploy-live -Targets desktop < /dev/null

# Inspect active/standby slots, ports, PIDs, and Caddy health
deploy-live -Status < /dev/null

# Zero-downtime instant rollback to previous slot
deploy-live -Rollback < /dev/null
# or: winps -File 'deploy\scripts\rollback-live.ps1' < /dev/null
```

### Optional `deploy-live.ps1` Flags

| Flag                | Purpose                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| `-Targets <list>`   | `all`, `web`, `api`, `server`, or `desktop` (comma-separated). Default: `all`.  |
| `-SkipTests`        | Runs `typecheck` and `build` only (used during automated rollback redeploys).   |
| `-Backup`           | Forces `backup-now.cmd` even if `packages/db/migrations/` did not change.       |
| `-NoBump`           | Skips auto-incrementing the patch version in `apps/desktop/package.json`.       |
| `-KeepStandby`      | Leaves the previous slot running after cutover instead of stopping it.          |
| `-DrainSeconds <N>` | Seconds to wait before stopping the previous slot after cutover (default: `5`). |
| `-Slot blue\|green` | Explicitly targets the inactive slot.                                           |

### What `deploy-live.ps1` Executes Automatically

1. Runs `pnpm turbo run typecheck test build` in parallel natively on Windows (scoped to requested targets).
2. Ensures the blue-green supervisor (`127.0.0.1:48081`) is running and syncs `backup-run.mjs`, `git-backup-lib.mjs`, `decrypt-backup.mjs`, `restore-from-git.mjs`, and `Restore-From-Git.cmd` (plus copies `Restore-From-Git.cmd` to `D:\LedgerWorks-Backups\`).
3. Runs `backup-now.cmd` automatically whenever `packages/db/migrations/` differs from the active slot (or `-Backup` is passed).
4. Stages Web/API build artifacts into the inactive slot (`blue` or `green`) and runs `seed.js` migrations if needed.
5. Starts the inactive slot on its loopback port (`3001` or `3002`) and verifies `/health` and `X-LedgerWorks-Slot` **before** shifting any traffic.
6. Atomically reloads Caddy (`caddy.exe reload --force`), waits `-DrainSeconds`, stops the old slot (unless `-KeepStandby`), and mirrors `slots\<target>\api\` → `server\api\`.
7. When `desktop` is targeted: bumps the patch version in `apps/desktop/package.json`, packages the NSIS installer (`LEDGERWORKS_ALLOW_UNSIGNED=1` if no signing cert), publishes `latest.yml`, `.exe`, and `.blockmap` to `server\updates\`, and upgrades the locally installed `C:\Users\User\AppData\Local\Programs\LedgerWorks\LedgerWorks.exe` silently (`--updated /S`), verifying its `ProductVersion`.
8. Smoke-checks `http://127.0.0.1:8080/api/health`, `http://127.0.0.1:8080/`, `https://ledgerworks.tail1a01a7.ts.net/`, and `http://127.0.0.1:8080/updates/latest.yml`.

> **Note on Rollback:** `deploy-live -Rollback` switches Web/API code back to the previous slot with zero downtime. Forward database migrations are not automatically reverted; use [One-Click Restore from Git](./backup-and-recovery.md#4-one-click-restore-from-git) if you also need to revert database state.

---

## 4. Supervisor Control Plane API (`127.0.0.1:48081`)

Loopback-only HTTP API hosted by `run-server.mjs`:

| Method | Path                      | Description                                                                                          |
| ------ | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET`  | `/status`                 | Active/previous slot state, health, PIDs, ports, Caddy admin/proxy status, release metadata.         |
| `POST` | `/slots/:slot/start`      | Starts `blue` or `green` API process and waits up to 30s for `/health`.                              |
| `POST` | `/slots/:slot/stop`       | Stops inactive slot (refuses active slot with `409` unless `{ "force": true }`).                     |
| `POST` | `/switch`                 | Validates & reloads Caddy to target slot, updates `active-slot.json`, drains old slot.               |
| `POST` | `/backups/trigger-if-due` | Starts `backup-run.mjs --if-due` if local or Git daily backup is pending.                            |
| `GET`  | `/backups/git-branches`   | Lists remote `backup/*` branches plus `lastGitBackup`, `restoreState`, and `restoreInFlight`.        |
| `GET`  | `/backups/restore-status` | Returns current Git restore progress from `last-git-restore.json`.                                   |
| `POST` | `/backups/restore-git`    | Starts `restore-from-git.mjs --branch <branch> --mode <db\|full> --yes` (`202` started, `409` busy). |

---

## 5. Windows Scheduled Tasks

| Task Name                 | Script                                         | Purpose                                                                                           |
| ------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `LedgerWorks-Server`      | `install-autostart.ps1`                        | Starts `run-server.mjs` at Windows boot (S4U before login), at logon, and checks every 5 minutes. |
| `LedgerWorks-DailyBackup` | `deploy/windows/install-daily-backup-task.ps1` | Runs `backup-run.mjs --if-due` at logon and every **15 minutes** (supports internet catch-up).    |
| `Ledgerworks-WSL-SSH`     | Windows Task Scheduler                         | Keeps the Ubuntu WSL distro alive for SSH access and WSL Git backup/restore operations.           |

To bootstrap or forcefully restart the supervisor cleanly:

```bash
winps -File 'deploy\scripts\setup-blue-green.ps1' -Force < /dev/null
```

---

## 6. Logs & Diagnostics (`C:\Users\User\AppData\Local\LedgerWorks\server\logs\`)

- `supervisor.log` — supervisor lifecycle, PostgreSQL watchdog, slot switches, and control API errors.
- `api-blue.log` / `api-green.log` — Fastify API stdout/stderr per slot.
- `caddy.log` / `seaweedfs.log` / `postgres.log` — infrastructure service logs.
- `ngrok.log` / `mcp-bridge.log` — optional tunnel & ChatGPT MCP bridge logs.
- `backup.log` / `restore.log` — automated backup and UI-triggered Git restore logs.
