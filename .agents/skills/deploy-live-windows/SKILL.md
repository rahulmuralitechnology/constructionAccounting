---
name: deploy-live-windows
description: >-
  Use this skill whenever the user asks to test and deploy LedgerWorks to web,
  desktop, and/or server on the Windows production host (including short prompts
  like "test and deploy in all web, desktop and server").
---

# Fast Test & Deploy LedgerWorks (Live Native Windows Production — Blue-Green)

Live production runs **natively on Windows** out of `C:\Users\User\AppData\Local\LedgerWorks\server\` with **zero-downtime blue-green slots**:
- **Public reverse proxy**: Caddy on `:8080` (with loopback-only admin API on `127.0.0.1:2019` for atomic zero-downtime `caddy reload`)
- **Blue slot (`slots\blue\`)**: API on `127.0.0.1:3001`, Web static files in `slots\blue\web\`
- **Green slot (`slots\green\`)**: API on `127.0.0.1:3002`, Web static files in `slots\green\web\`
- **Supervisor control plane**: `run-server.mjs` + `blue-green-lib.mjs` on `127.0.0.1:48081` (`GET /status`, `POST /slots/:slot/start`, `POST /slots/:slot/stop`, `POST /switch`), persisting state in `active-slot.json`
- **Shared stateful infrastructure**: live PostgreSQL 17 in `pgdata\`, SeaweedFS in `storage\`, Desktop auto-updates in `updates\`, plus `server\api\` mirrored from the active slot for CLI tools (`backup-run.mjs`, `restore-verify.mjs`, `create-owner.ps1`)

## Hard Rules (Speed & Safety)

1. **Always run `pnpm` builds/tests/deploy via Windows PowerShell — NEVER via Linux `pnpm` in WSL `/mnt/c/`.**
   - `node_modules` is Windows-native (NTFS junctions + Windows bindings like `@rolldown/binding-win32-x64-msvc`). Running Linux `pnpm` over `/mnt/c/` is 5×–15× slower and fails on native bindings.
2. **Use the single one-command pipeline `deploy/scripts/deploy-live.ps1`** instead of running separate sequential tool calls.
3. **Never run `pnpm deploy:up` (Docker Compose)** for live production (port `8080` is owned by live Caddy), and **never** overwrite or delete `pgdata\`, `storage\`, `.env`, `s3.json`, `pgsql\`, or `bin\`.

## One-Command Deploy & Operations (Run via Windows PowerShell from WSL)

- **Deploy everything (Web + API + Desktop `.exe`):**
  ```bash
  deploy-live -Targets all < /dev/null
  ```
- **Deploy only what changed (fastest!):**
  - Web UI only (staged to inactive slot + atomic Caddy cutover, zero downtime): `-Targets web`
  - API / Server only (staged & verified on inactive slot before Caddy reload, zero downtime): `-Targets api`
  - Web + API (skip rebuilding Desktop `.exe` when only web/API needed): `-Targets web,api`
  - Desktop installer only: `-Targets desktop`
- **Blue-Green Operations & Rollback:**
  - Inspect active/previous slot, ports, PIDs, and release metadata:
    ```bash
    deploy-live -Status < /dev/null
    ```
  - Instant rollback to previous slot (restarts standby slot, verifies health, reloads Caddy with zero downtime; note: forward DB migrations are not automatically reverted):
    ```bash
    deploy-live -Rollback < /dev/null
    # or: winps -File deploy\scripts\rollback-live.ps1 < /dev/null
    ```
- **Optional flags:**
  - `-Backup` — force a `backup-now.cmd` run (already runs automatically whenever `packages/db/migrations/` changes).
  - `-NoBump` — skip auto-incrementing the patch version in `apps/desktop/package.json`.
  - `-KeepStandby` — keep the previous slot's Node process running after cutover instead of draining and stopping it.
  - `-DrainSeconds <N>` — seconds to wait before stopping the previous slot after Caddy cutover (default `5`).
  - `-Slot blue|green` — explicitly target the inactive slot.

## What `deploy-live.ps1` Does Automatically

1. Runs `pnpm turbo run typecheck test build` in parallel on native Windows (scoped to requested targets so unchanged packages hit Turborepo cache). Stops immediately if anything fails.
2. Ensures the blue-green supervisor (`127.0.0.1:48081`) is running and up to date (automatically invoking `deploy/scripts/setup-blue-green.ps1` if needed).
3. Automatically runs `backup-now.cmd` if DB migrations changed relative to the active slot (or `-Backup` is passed).
4. Stops the inactive slot (`blue` or `green`), mirrors staged `web` and `api` artifacts into `slots\<target>\`, and runs `seed.js` DB migrations if needed.
5. Starts the inactive slot on its dedicated loopback port (`3001` or `3002`) and runs pre-cutover health & `X-LedgerWorks-Slot` smoke checks directly against it — **if this fails, the active slot remains untouched and live traffic experiences zero impact**.
6. Atomically validates and reloads Caddy (`caddy.exe reload --force`) to flip `:8080` to the new slot, waits `-DrainSeconds` (default `5s`), stops the old slot (unless `-KeepStandby`), and mirrors `slots\<target>\api\` → `server\api\`.
7. When `desktop` is targeted: bumps patch version in `apps/desktop/package.json`, runs `pnpm --filter @ledgerworks/desktop package:win` (with `LEDGERWORKS_ALLOW_UNSIGNED=1` if no signing cert is set), publishes `latest.yml`, `.exe`, and `.blockmap` to `server\updates\`, and automatically runs the new NSIS installer silently (`--updated /S`) to upgrade the locally installed `LedgerWorks.exe` on `ledgerworks` (verifying its `ProductVersion`).
8. Verifies live health and slot headers (`X-LedgerWorks-Web-Slot`, `X-LedgerWorks-Slot`) on `http://127.0.0.1:8080/api/health`, `http://127.0.0.1:8080/`, `https://ledgerworks.tail1a01a7.ts.net/`, and `http://127.0.0.1:8080/updates/latest.yml`, and prints total elapsed time.

## Mandatory Post-Deploy Git Push (`origin`)

After every successful deployment (and after any `apps/desktop/package.json` version bump), **always commit and push the deployed source code to GitHub** (`git@github.com:rahulmuralitechnology/constructionAccounting.git`):

1. Inspect `git status --short` and confirm **no secrets or build/media artifacts** (`.env`, `.env.*`, keys/certs, `dist-installer/`, `*.exe`, `*.mp4`, `pgdata/`) are included.
2. Stage, commit, and push the current branch (never force-push):
   ```bash
   git add -A
   git diff --cached --quiet || git commit -m "deploy(<targets>): <concise summary of deployed changes>"
   git push -u origin HEAD
   ```
3. Report the pushed branch name and commit SHA alongside the live health-check results. If `git push` fails due to missing SSH/GitHub auth on the host, report the exact error clearly so the user can reconnect auth.
