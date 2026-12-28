# Chapter 9: Backups, Automated Cron & Disaster Recovery

> **Live Windows Production Host:** For the native Windows server (`C:\Users\User\AppData\Local\LedgerWorks\server\`), including **complete daily encrypted Git branch backups (`v2`: DB + roles + encrypted `.env`/server config + crash-consistent S3 attachments + codebase, 7-day rolling retention, 15-min internet catch-up)**, `restic check`, S3 30-dump pruning, and **one-click restore** via `/backups` or `Restore-From-Git.cmd`, see [docs/backup-and-recovery.md](../../backup-and-recovery.md).

LedgerWorks implements an automated **three-tier backup architecture** inside `deploy/postgres.Dockerfile` and `deploy/scripts/` so financial data and uploaded contracts/receipts are encrypted, point-in-time recoverable, and continuously verified.

{{SVG:backups}}

---

## 9.1 Three-Tier Backup Architecture

1. **Tier 1 — Continuous WAL Archiving + `pgbackrest` (`postgres` container):**
   - `lw-postgres-entrypoint.sh` configures PostgreSQL with `wal_level=replica`, `archive_mode=on`, `archive_timeout=60`, and pushes WAL segments continuously via `/usr/local/bin/lw-pgbackrest-archive-push` (`repo1-cipher-type=aes-256-cbc` encrypted with `BACKUP_ENCRYPTION_KEY`, retention `7` full / `14` differential backups).
2. **Tier 2 — SeaweedFS S3 Backup Mirror (`rclone`):**
   - Mirrors both `/var/lib/pgbackrest` and the live `S3_BUCKET` (`ledgerworks-attachments`) into `BACKUP_S3_BUCKET` (`ledgerworks-backups`) inside `storage`.
3. **Tier 3 — Encrypted Offsite Snapshots (`restic`):**
   - Snapshots both the `pgbackrest` repo and attachment mirror into `RESTIC_REPOSITORY` (`/var/lib/restic-offsite`, encrypted with `BACKUP_ENCRYPTION_KEY`) and validates data integrity with `restic check --read-data-subset=5%`.

---

## 9.2 Running Manual Backups & Staging PITR Restore Drills

> **Production Note:** Pass `--mode prod` (or run when `mail` dev container is not running) so scripts target `deploy/docker-compose.yml` cleanly.

### Run a Full / Differential / Incremental Backup

```sh
pnpm backup:run -- --type full --mode prod
# Also supported: --type diff  |  --type incr
```

The script runs `pgbackrest stanza-create`, executes `pgbackrest backup`, switches WAL (`pg_switch_wal()`), verifies `pgbackrest check`, syncs S3 via `rclone`, commits & verifies a `restic` snapshot, and records run telemetry via `node dist/cli.js record-backup --json-stdin`.

### Run an Isolated Staging Restore Verification Drill

```sh
# Restore latest backup into a temporary PostgreSQL container (port 5433) and verify SQL
pnpm backup:restore-staging -- --mode prod

# Test Point-in-Time Recovery (PITR) to an exact timestamp
pnpm backup:restore-staging -- --mode prod \
  --target-time "2026-11-24 14:30:00+05:30" \
  --verify-sql "SELECT count(*) FROM companies;"
```

`restore-staging.mjs` spawns a completely isolated read-only-mount staging container (`ledgerworks-staging-*`), restores `pgbackrest`, tests decrypting `restic` latest snapshot, boots PostgreSQL on isolated port `5433` with `archive_mode=off`, runs `--verify-sql`, destroys the staging container, and logs the drill result.

---

## 9.3 Installing Automated Nightly Cron Jobs

Preview the generated cron schedule first:

```sh
./deploy/scripts/install-backup-cron.sh --print
```

Install into the host user's `crontab`:

```sh
./deploy/scripts/install-backup-cron.sh
```

This schedules:

- **Nightly `02:00`:** `backup-run.sh --type full` → `/var/log/ledgerworks/backup-nightly.log`
- **Weekly Sunday `03:00`:** `restore-staging.sh` → `/var/log/ledgerworks/restore-verify.log`

_(Ensure `/var/log/ledgerworks` is writable or override `LEDGERWORKS_BACKUP_LOG_DIR`.)_

---

## 9.4 Monitoring Backup Health in the Owner UI (`/backups`)

Business Owners can verify backup status, PITR recovery windows, recent staging restore verifications, and click **Verify storage & archiver** directly on `/backups`:

![Backups and recovery status dashboard at /backups](../screenshots/07-backups-recovery-dashboard.png)
_Figure 8: Owner `/backups` UI displaying automated backup telemetry, PITR timestamps, and live storage/archiver checks._

---

## 9.5 Bare-Metal Disaster Recovery Procedure

If the client server hardware fails completely and you are restoring onto a clean Linux host:

1. Install Docker Engine + Node 22 + `pnpm` on the replacement server and deploy the matching LedgerWorks version directory.
2. Restore the saved **`deploy/.env`** file (especially matching `BACKUP_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, and `APP_DB_PASSWORD`).
3. Restore the backed-up `pgbackrest-data` / `restic-data` volume contents (and `caddy-data` if preserved, or re-distribute new CA cert).
4. Start only `storage` and verify S3 availability, or extract `/var/lib/pgbackrest` and attachments from `restic` using `RESTIC_PASSWORD="$BACKUP_ENCRYPTION_KEY" restic restore latest --target /restore-stage`.
5. Populate `postgres-data` via `pgbackrest --stanza=ledgerworks restore` (optionally with `--type=time --target="..." --target-action=promote`) while PostgreSQL is stopped, restore attachment objects into `storage` (`rclone sync /restore-stage/... lw:ledgerworks-attachments`), then start the full stack:
   ```sh
   docker compose -f deploy/docker-compose.yml up -d --wait
   ```
6. Run `curl -sk https://localhost/api/health` and sign in as Owner to inspect `/backups` and Trial Balance totals.
