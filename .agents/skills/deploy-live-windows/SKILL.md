---
name: deploy-live-windows
description: >-
  Use this skill whenever the user asks to test and deploy LedgerWorks to web,
  desktop, and/or server on the Windows production host (including short prompts
  like "test and deploy in all web, desktop and server").
---

# Fast Test & Deploy LedgerWorks (Live Native Windows Production)

Live production runs **natively on Windows** out of `C:\Users\User\AppData\Local\LedgerWorks\server\` (Caddy on `:8080`, API on `:3000`, live Postgres in `pgdata\`, storage in `storage\`, Desktop auto-updates in `updates\`).

## Hard Rules (Speed & Safety)

1. **Always run `pnpm` builds/tests/deploy via Windows PowerShell — NEVER via Linux `pnpm` in WSL `/mnt/c/`.**
   - `node_modules` is Windows-native (NTFS junctions + Windows bindings like `@rolldown/binding-win32-x64-msvc`). Running Linux `pnpm` over `/mnt/c/` is 5×–15× slower and fails on native bindings.
2. **Use the single one-command pipeline `deploy/scripts/deploy-live.ps1`** instead of running separate sequential tool calls.
3. **Never run `pnpm deploy:up` (Docker Compose)** for live production (port `8080` is owned by live Caddy), and **never** overwrite or delete `pgdata\`, `storage\`, `.env`, `s3.json`, `pgsql\`, or `bin\`.

## One-Command Deploy (Run via Windows PowerShell from WSL)

- **Deploy everything (Web + API + Desktop `.exe`):**
  ```bash
  deploy-live -Targets all
  ```
- **Deploy only what changed (fastest!):**
  - Web UI only (hot-swap, zero downtime): `-Targets web`
  - API / Server only (API-only restart, Postgres & Caddy stay up): `-Targets api`
  - Web + API (skip rebuilding Desktop `.exe` when only web/API needed): `-Targets web,api`
  - Desktop installer only: `-Targets desktop`
- **Optional flags:**
  - `-Backup` — force a `backup-now.cmd` run (already runs automatically whenever `packages/db/migrations/` changes).
  - `-NoBump` — skip auto-incrementing the patch version in `apps/desktop/package.json`.

## What `deploy-live.ps1` Does Automatically

1. Runs `pnpm turbo run typecheck test build` in parallel on native Windows (scoped to requested targets so unchanged packages hit Turborepo cache). Stops immediately if anything fails.
2. Automatically runs `backup-now.cmd` if DB migrations changed (or `-Backup` is passed).
3. Hot-swaps `apps/web/dist` → `server\web\` via `robocopy /MIR` (zero restart).
4. Restarts **only** the API `node.exe` process after syncing `apps/server/dist` and `packages/db/migrations` (`run-server.mjs` respawns API in ~3s while PostgreSQL, SeaweedFS, and Caddy stay online).
5. When `desktop` is targeted: bumps patch version in `apps/desktop/package.json`, runs `pnpm --filter @ledgerworks/desktop package:win` (with `LEDGERWORKS_ALLOW_UNSIGNED=1` if no signing cert is set), and publishes `latest.yml`, `.exe`, and `.blockmap` to `server\updates\`.
6. Verifies live health on `http://127.0.0.1:8080/api/health`, `http://127.0.0.1:8080/`, `https://ledgerworks.tail1a01a7.ts.net/`, and `http://127.0.0.1:8080/updates/latest.yml`, and prints total elapsed time.

## Mandatory Post-Deploy Git Push (`origin`)

After every successful deployment (and after any `apps/desktop/package.json` version bump), **always commit and push the deployed source code to GitHub** (`git@github.com:rahulmuralitechnology/constructionAccounting.git`):

1. Inspect `git status --short` and confirm **no secrets or build/media artifacts** (`.env`, `.env.*`, keys/certs, `dist-installer/`, `*.exe`, `*.mp4`, `pgdata/`) are included.
2. Stage, commit, and push the current branch (default `windows-live-sync`; never force-push or push directly to `production` unless explicitly asked):
   ```bash
   git add -A
   git diff --cached --quiet || git commit -m "deploy(<targets>): <concise summary of deployed changes>"
   git push -u origin HEAD
   ```
3. Report the pushed branch name and commit SHA alongside the live health-check results. If `git push` fails due to missing SSH/GitHub auth on the host, report the exact error clearly so the user can reconnect auth.
