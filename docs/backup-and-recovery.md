# LedgerWorks Backup & Recovery Guide

This guide documents how automated backups, offsite Git snapshots, verification drills, and one-click restores work on the **live Windows production host** (`C:\Users\User\AppData\Local\LedgerWorks\server\`).

> **Docker / Linux deployments:** See [Chapter 9: Backups, Automated Cron & Disaster Recovery](./deployment-guide/chapters/09-backups-cron-disaster-recovery.md) for the `pgBackRest` continuous WAL/PITR, `rclone`, and `restic` container architecture.

---

## 1. Backup Architecture Overview

LedgerWorks maintains **three backup layers** on the Windows production host so both the **PostgreSQL database** and the **full codebase** are encrypted, versioned, and recoverable:

```mermaid
flowchart LR
  PG["PostgreSQL 17 (live)"] --> Dump["pg_dump -Fc -Z 6 + pg_dumpall --roles-only"]
  Dump --> Enc["LWENC1 AES-256-GCM Encrypt"]
  Code["Codebase (working tree + HEAD)"] --> GitIdx["Temp GIT_INDEX_FILE (zero-touch)"]
  Enc --> GitIdx
  GitIdx --> GH["GitHub: backup/YYYY-MM-DD_HH-MM-SS (7 days retained)"]
  Enc --> S3["Local SeaweedFS S3 (ledgerworks-backups)"]
  Dump --> Restic["Local restic-repo (D:\\LedgerWorks-Backups)"]
  Storage["SeaweedFS storage/ + .env + repo.bundle + code"] --> Restic
```

| Layer                                    | Location / Target                                                                                           | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Encryption                                                                          | Retention                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **1. Offsite Git Backup Branches**       | `origin` (`git@github.com:rahulmuralitechnology/constructionAccounting.git`) → `backup/YYYY-MM-DD_HH-MM-SS` | Full codebase (respecting `.gitignore`, excluding plaintext `.env` files) + `backups/db/ledgerworks.dump.enc`, `backups/db/roles.sql.enc`, **`backups/db/server-config.lwpack.enc`** (encrypted `server/.env`, `deploy/.env`, `s3.json`, `Caddyfile`, `active-slot.json`, bridge/helper scripts), **`backups/db/attachments.lwpack.enc`** (crash-consistent S3 export of all receipts/contracts, auto-chunked at 45 MiB), and `backups/db/manifest.json` (`ledgerworks-git-backup-v2`) | `LWENC1` AES-256-GCM (`SHA-256(BACKUP_ENCRYPTION_KEY)`); bundles use gzip `LWPACK1` | **7 distinct backup days** (older `backup/*` branches are pruned automatically) |
| **2. Local Encrypted Restic Repository** | `D:\LedgerWorks-Backups\restic-repo`                                                                        | DB dump, roles SQL, encrypted server-config & attachments bundles, manifest, `repo.bundle`, SeaweedFS `storage/`, `.env`, and working repo tree (verified with `restic check --read-data-subset=5%`)                                                                                                                                                                                                                                                                                   | AES-256 (`restic`, password = `BACKUP_ENCRYPTION_KEY`)                              | 30 daily, 12 weekly, 12 monthly                                                 |
| **3. Local SeaweedFS S3 Mirror**         | `http://127.0.0.1:8333` (`ledgerworks-backups` bucket)                                                      | `db/ledgerworks-<timestamp>.dump.enc`                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `LWENC1` AES-256-GCM                                                                | Newest **30** dumps (`BACKUP_S3_KEEP_COUNT`)                                    |

### How Git Backup Works Without Disrupting Your Repo

- `deploy/windows/git-backup-lib.mjs` builds each backup commit using a **temporary `GIT_INDEX_FILE`**, commits it via `git commit-tree`, and pushes `<commit>:refs/heads/backup/YYYY-MM-DD_HH-MM-SS`.
- Your checked-out branch (`production`), `HEAD`, working tree, and `.git/index` are **never modified**.
- On Windows hosts without native `git.exe`, the library automatically invokes Git through WSL (`wsl.exe -d Ubuntu -- sh -eu <temp-script>`) using a temporary script file to avoid argument-quoting issues.
- The safety guard removes `.env`, `deploy/.env`, and any `.env.*` file (except `.env.example` / `deploy/.env.example`) from the temporary index before committing.
- Encrypted dumps larger than **95 MiB** are rejected before push to stay safely under GitHub's 100 MiB blob limit.

---

## 2. Scheduling, Triggers & Internet Catch-Up

Backups run automatically through multiple triggers so a day is never missed even if the server is offline earlier in the day:

| Trigger                                                | Source                                         | Behavior                                                                                                 |
| ------------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Windows Scheduled Task (`LedgerWorks-DailyBackup`)** | `deploy/windows/install-daily-backup-task.ps1` | Runs `backup-run.mjs --if-due` at **Windows logon** and **every 15 minutes** while running.              |
| **Supervisor Scheduler**                               | `deploy/windows/run-server.mjs`                | Checks local daily due status and `isGitBackupDueToday()` every **15 minutes** (and 60s after startup).  |
| **App Sign-In Trigger**                                | `apps/server/src/auth/routes.ts`               | Calls `POST http://127.0.0.1:48081/backups/trigger-if-due` in production without blocking login.         |
| **Pre-Migration Deploy Hook**                          | `deploy/scripts/deploy-live.ps1`               | Automatically runs `backup-now.cmd` whenever `packages/db/migrations/` changes (or `-Backup` is passed). |
| **Manual Run**                                         | `D:\LedgerWorks-Backups\Backup-Now.cmd`        | Runs an immediate full local + Git backup (`backup-run.mjs` without `--if-due`).                         |

### Offline / Internet Catch-Up Logic

- If today's **local backup** already succeeded (`last-backup.txt`) but today's **Git branch backup** has not yet been pushed (`last-git-backup.json` date ≠ today), the next 15-minute run enters **catch-up mode**.
- In catch-up mode, `backup-run.mjs --if-due` first opens a quick TCP check (`5s` timeout) to the Git remote host/port (e.g., `github.com:22`).
  - **Offline:** exits silently (`0`) without acquiring the lock or dumping PostgreSQL, and retries 15 minutes later.
  - **Online:** dumps and encrypts the DB, pushes `backup/YYYY-MM-DD_HH-MM-SS`, prunes branches older than 7 distinct calendar dates, updates `last-git-backup.json`, and records the run in `backup_runs`.
- A PID-aware `backup.lock` file prevents overlapping backup or restore jobs.

---

## 3. Configuration Reference

All settings live in `C:\Users\User\AppData\Local\LedgerWorks\server\.env`. Defaults apply automatically if optional keys are omitted.

| Variable                    | Default                                                                                       | Purpose                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `BACKUP_ENCRYPTION_KEY`     | _(required)_                                                                                  | Master passphrase used for `LWENC1` AES-256-GCM encryption/decryption and the `restic` repository. |
| `BACKUP_INTERVAL_HOURS`     | `24`                                                                                          | Minimum interval before the local `restic` + S3 backup runs again.                                 |
| `BACKUP_S3_BUCKET`          | `ledgerworks-backups`                                                                         | SeaweedFS S3 bucket for encrypted DB dump copies.                                                  |
| `RESTIC_REPOSITORY`         | `D:\LedgerWorks-Backups\restic-repo`                                                          | Path to the local encrypted `restic` repository.                                                   |
| `CODE_REPO_DIR`             | `C:\Users\User\Downloads\constructionAccounting-production\constructionAccounting-production` | Source Git repository backed up to `backup/*` branches and `repo.bundle`.                          |
| `GIT_BACKUP_ENABLED`        | `true`                                                                                        | Set to `false` to disable daily Git branch pushes.                                                 |
| `GIT_BACKUP_REMOTE`         | `origin`                                                                                      | Git remote name used for daily backup pushes, listing, pruning, and restores.                      |
| `GIT_BACKUP_RETENTION_DAYS` | `7`                                                                                           | Number of distinct calendar backup dates to keep on the remote.                                    |
| `GIT_BACKUP_WSL_DISTRO`     | `Ubuntu`                                                                                      | WSL distribution used when native `git.exe` is not installed on Windows.                           |

> [!CAUTION]
> **Key Management Rules:**
>
> - **Where `BACKUP_ENCRYPTION_KEY` is stored off-server:** Google Password Manager (`chrome://password-manager/passwords/ledgerworks.bkp`) — **Site:** `ledgerworks.bkp`, **Username:** `BACKUP_ENCRYPTION_KEY`, **Chrome / Google profile:** `rahulmuralitechnology@gmail.com`. Keep Chrome password sync turned on (or also store a copy in an office safe) so it survives a PC failure.
> - **Never** paste the actual `BACKUP_ENCRYPTION_KEY` value into `README.md` or any tracked file inside the Git repository. Because daily Git backups run `git add -A`, any secret saved in a tracked file would be uploaded into the next `backup/*` branch alongside the encrypted database dump.

---

## 4. One-Click Restore from Git

You can restore any of the retained `backup/YYYY-MM-DD_HH-MM-SS` branches using either the Owner UI or the standalone Windows launcher.

### Option A — Owner Web/Desktop UI (`/backups`)

1. Sign in as the **Group Owner** and open **Backups & recovery** (`/backups`).
2. Under **Git backup snapshots (one-click restore)**:
   - Click **Restore latest from Git** for the newest branch, or click **Restore** beside any specific date/time branch.
3. Choose the **Restore scope**:
   - **Database only (recommended, ~10s):** Restores PostgreSQL and keeps the currently deployed Web & API version.
   - **Database + Codebase:** Restores PostgreSQL, checks out the backup branch onto `restored/<timestamp>` (after saving the prior state to `pre-restore/<timestamp>`), and runs `deploy-live.ps1 -Targets web,api -SkipTests`.
4. Type `RESTORE` and click **Restore now**.
5. Progress updates automatically every 3 seconds (brief 502s are expected while the API slot restarts) until the status reports success or failure.

### Option B — Windows Double-Click Launcher (Offline-Safe Fallback)

Works even if the Web UI or API slot is down:

1. Double-click **`D:\LedgerWorks-Backups\Restore-From-Git.cmd`** (also installed at `C:\Users\User\AppData\Local\LedgerWorks\server\Restore-From-Git.cmd`).
2. Press **Enter** to select `[1]` (latest snapshot), or enter the number of an older snapshot.
3. Choose **`[1]` Database only** or **`[2]` Database + Codebase**.
4. Type `RESTORE` to confirm.

### CLI Flags for `restore-from-git.mjs`

```powershell
# Interactive selection
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs

# Non-interactive restore of latest DB only
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --mode db --yes

# Restore a specific branch (DB + Codebase)
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --branch backup/2026-12-26_13-22-52 --mode full --yes

# Non-destructive verification of DB + server config (.env/MFA key) + S3 attachments
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --test-only --yes

# Live restore including server config files (backs up existing .env/s3.json/Caddyfile first)
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --mode db --restore-config --yes
```

### Built-In Restore Safety Guarantees

1. **Pre-flight integrity check:** Verifies encrypted and decrypted SHA-256 checksums against `backups/db/manifest.json` and runs `pg_restore.exe --list` **before** touching PostgreSQL or stopping the API.
2. **Pre-restore safety dump:** Dumps the current live database to `D:\LedgerWorks-Backups\pre-restore-safety\ledgerworks-before-restore-<timestamp>.dump` (automatically keeping the newest **5** safety dumps).
3. **Zero-orphan slot management:** Stops only the active API slot (`blue` or `green`) via `127.0.0.1:48081`, terminates lingering DB sessions, drops/recreates the database, restores with `pg_restore.exe --no-owner`, verifies `users`, `companies`, and `ledgerworks_app` row access, and guarantees slot restart in a `finally` block.
4. **Automatic rollback:** If `pg_restore.exe` fails mid-restore, the script immediately recreates the database and restores from the pre-restore safety dump before reporting failure.
5. **Code preservation (`full` mode):** Saves current `HEAD` (and any uncommitted tracked/untracked changes via a temp index, excluding `.env`) to branch `pre-restore/<timestamp>` before switching to `restored/<timestamp>` and stripping `backups/db/` from the working tree.

---

## 5. Verification Drills & Manual Decryption

### Test Restoring the Latest Git Backup (Non-Destructive)

```powershell
node C:\Users\User\AppData\Local\LedgerWorks\server\restore-from-git.mjs --latest --test-only --yes
```

Restores into a temporary database (`ledgerworks_git_restore_test`), checks company/user counts as both `POSTGRES_USER` and `ledgerworks_app`, and drops the temporary database immediately.

### Test Restoring the Local `restic` Repository

Double-click **`D:\LedgerWorks-Backups\Verify-Restore.cmd`** (runs `C:\Users\User\AppData\Local\LedgerWorks\server\restore-verify.mjs`).

### Manual Decryption & Unpacking Helper (`decrypt-backup.mjs`)

To decrypt any `LWENC1` `.enc` file or unpack an `LWPACK1` bundle (including auto-chunked `.part001`, `.part002`, ... files) extracted from GitHub or S3:

```powershell
node deploy\windows\decrypt-backup.mjs backups\db\ledgerworks.dump.enc ledgerworks.dump
node deploy\windows\decrypt-backup.mjs backups\db\roles.sql.enc roles.sql
node deploy\windows\decrypt-backup.mjs --unpack backups\db\server-config.lwpack.enc .\restored-config
node deploy\windows\decrypt-backup.mjs --unpack backups\db\attachments.lwpack.enc .\restored-attachments

# Or supply the key explicitly on a new machine:
node deploy\windows\decrypt-backup.mjs ledgerworks.dump.enc ledgerworks.dump --key "<BACKUP_ENCRYPTION_KEY>"
```

The script checks `--key`, then the `BACKUP_ENCRYPTION_KEY` environment variable, then `.env` next to the script, and finally `%LOCALAPPDATA%\LedgerWorks\server\.env`.

---

## 6. Bare-Metal Recovery on a New Windows PC

1. Install **Node.js 22+**, **PostgreSQL 17**, and clone the repository (checking out the desired `backup/YYYY-MM-DD_HH-MM-SS` branch from GitHub).
2. Restore your saved server `.env` file (matching `BACKUP_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, and S3 credentials). Retrieve `BACKUP_ENCRYPTION_KEY` from **Google Password Manager** (`chrome://password-manager/passwords/ledgerworks.bkp`, Site: `ledgerworks.bkp`, Username: `BACKUP_ENCRYPTION_KEY`, profile: `rahulmuralitechnology@gmail.com`).
3. Decrypt the database files from the backup branch:
   ```powershell
   node deploy\windows\decrypt-backup.mjs backups\db\ledgerworks.dump.enc C:\Temp\ledgerworks.dump --key "<BACKUP_ENCRYPTION_KEY>"
   node deploy\windows\decrypt-backup.mjs backups\db\roles.sql.enc C:\Temp\roles.sql --key "<BACKUP_ENCRYPTION_KEY>"
   ```
4. Initialize PostgreSQL, create roles (if empty cluster), create the database, and restore:
   ```powershell
   psql -h 127.0.0.1 -p 5432 -U postgres -f C:\Temp\roles.sql
   createdb -h 127.0.0.1 -p 5432 -U ledgerworks ledgerworks
   pg_restore -h 127.0.0.1 -p 5432 -U ledgerworks -d ledgerworks --no-owner C:\Temp\ledgerworks.dump
   ```
5. Remove `backups\db\` from the working tree if you intend to develop from that checkout, and delete the plaintext temporary files in `C:\Temp\`.
6. Deploy LedgerWorks via `deploy-live -Targets all` (and restore SeaweedFS `storage/` attachments from your `restic` repository if available).

---

## 7. Files, State Markers, API Endpoints & Logs

### Scripts & Launchers

| Path                                           | Purpose                                                                                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `deploy/windows/git-backup-lib.mjs`            | Shared Git backup/restore library (`LWENC1` crypto, temp index commit/push, 7-day pruning, binary extract, safe checkout, WSL adapter). |
| `deploy/windows/git-backup-lib.test.mjs`       | Unit tests (`node --test deploy\windows\git-backup-lib.test.mjs`).                                                                      |
| `deploy/windows/backup-run.mjs`                | Orchestrates local dump, S3 copy, `repo.bundle`, `restic`, daily Git push, and internet catch-up.                                       |
| `deploy/windows/restore-from-git.mjs`          | Safe interactive & CLI restore engine (including `--test-only`).                                                                        |
| `deploy/windows/decrypt-backup.mjs`            | Standalone CLI decryptor for `LWENC1` `.enc` files.                                                                                     |
| `deploy/windows/Restore-From-Git.cmd`          | Double-click Windows restore launcher (synced to `server\` and `D:\LedgerWorks-Backups\`).                                              |
| `deploy/windows/install-daily-backup-task.ps1` | Registers `LedgerWorks-DailyBackup` scheduled task (logon + every 15 minutes).                                                          |
| `deploy/windows/run-server.mjs`                | Blue-green supervisor hosting backup/restore control endpoints and 15-min timer.                                                        |

### State Markers & Logs (`C:\Users\User\AppData\Local\LedgerWorks\server\`)

| File                    | Contents                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `last-backup.txt`       | ISO timestamp of the last successful local `restic` + S3 backup.                                                 |
| `last-git-backup.json`  | Date, branch, commit SHA, remote, and pruned branches from the latest Git backup push.                           |
| `last-git-restore.json` | Live progress & outcome of the most recent Git restore (`status`, `stage`, `safetyDumpPath`, `verifiedSummary`). |
| `backup.lock`           | Active PID lock file preventing concurrent backup/restore runs.                                                  |
| `logs\backup.log`       | Combined output from scheduled and login-triggered backups.                                                      |
| `logs\restore.log`      | Output from UI-triggered Git restore runs.                                                                       |

### Control & Admin API Endpoints

- **Owner-only API (`apps/server/src/operations/backups.ts`):**
  - `GET /admin/backups` — overall status, tiers, and `backup_runs` history
  - `POST /admin/backups/verify` — checks S3 bucket reachability and PostgreSQL archiver settings
  - `GET /admin/backups/git-branches` — lists remote `backup/*` snapshots + last restore state
  - `POST /admin/backups/restore-git` — body `{ branch, mode: "db" | "full" }`; returns `202` when started, `400` on invalid branch name, `409` if busy, `503` if supervisor unreachable
- **Loopback Supervisor (`http://127.0.0.1:48081`):**
  - `POST /backups/trigger-if-due`
  - `GET /backups/git-branches`
  - `GET /backups/restore-status`
  - `POST /backups/restore-git`

---

## 8. Troubleshooting

| Symptom                                                   | Cause & Fix                                                                                                                                                                                                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today's Git backup hasn't pushed yet**                  | Check `logs\backup.log`. If the server was offline, it will catch up automatically within 15 minutes of reconnecting to the internet. Test manually with `node C:\Users\User\AppData\Local\LedgerWorks\server\backup-run.mjs --if-due`.                                   |
| **WSL / SSH push fails**                                  | Run `winps -Command "wsl.exe -d Ubuntu -- git -C /mnt/c/Users/User/Downloads/constructionAccounting-production/constructionAccounting-production ls-remote --heads origin"` to verify the SSH deploy key in `~/.ssh/github_deploy_ed25519` is still authorized on GitHub. |
| **`Restore-From-Git.cmd` says `backup.lock held`**        | Wait for the running backup/restore to finish. Stale locks older than 2 hours or belonging to a dead PID are cleared automatically.                                                                                                                                       |
| **`GET /admin/backups/git-branches` returns unavailable** | Check that the supervisor is running (`deploy-live -Status`). You can still restore directly via `D:\LedgerWorks-Backups\Restore-From-Git.cmd`.                                                                                                                           |
| **Want to store backups in a separate private repo**      | Add the new remote (e.g. `git remote add backup <ssh-url>`) and set `GIT_BACKUP_REMOTE=backup` in `C:\Users\User\AppData\Local\LedgerWorks\server\.env`.                                                                                                                  |
| **Verify button on `/backups` warns about WAL archiving** | Expected on Windows native deployments using daily `pg_dump` snapshots (continuous `pgBackRest` WAL archiving is used in the Docker/Linux stack). Check **Git backup snapshots** and run `--test-only` to verify recoverability.                                          |
