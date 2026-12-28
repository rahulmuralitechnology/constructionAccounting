# Chapter 3: Building, Starting & Verifying the Server Stack

This chapter walks through building container images, initializing the database and object storage buckets, starting all production services, and verifying health checks.

---

## 3.1 Production vs. Developer Compose Invocation

- **Client Production Server:** Always pass **`-f deploy/docker-compose.yml`** alone (optionally adding `--profile tailscale` and/or `--profile cloudflare-tunnel`).
- **Developer Sandbox / Mailpit Testing:** The root shortcut `pnpm deploy:up` layers `deploy/docker-compose.dev.yml` to spin up Mailpit on `127.0.0.1:8025`. Never enable `docker-compose.dev.yml` on a client production server.

---

## 3.2 Building Images and Starting Services

Notice in `deploy/docker-compose.yml` that both `setup` and `api` share the image tag `ledgerworks-api:${APP_VERSION:-0.0.0}`. Building first sequentially avoids parallel BuildKit tag collisions:

```sh
# 1. Build application images cleanly
docker compose -f deploy/docker-compose.yml build

# 2. Start postgres, storage, run one-off setup migrations, then start api and web
docker compose -f deploy/docker-compose.yml up -d --wait
```

### What Happens Automatically During Startup

1. **`postgres`** boots with custom entrypoint `deploy/scripts/lw-postgres-entrypoint.sh`, writes `/etc/pgbackrest/pgbackrest.conf`, enables `wal_level=replica` + `archive_mode=on`, and passes `pg_isready`.
2. **`storage`** (SeaweedFS S3) starts on internal port `8333` with `/tmp/s3.json` credentials from `deploy/.env` and passes `/healthz`.
3. **`setup`** waits for both `postgres` and `storage` to become healthy, then executes `node dist/seed.js` (`apps/server/src/seed.ts`), which safely:
   - Applies all pending **Drizzle SQL migrations** from `/app/migrations`.
   - Creates or updates the restricted PostgreSQL role **`ledgerworks_app`** with `APP_DB_PASSWORD` (enforcing **Row-Level Security** on company data).
   - Ensures S3 buckets **`ledgerworks-attachments`** (`S3_BUCKET`) and **`ledgerworks-backups`** (`BACKUP_S3_BUCKET`) exist.
   - Records `deploymentId` and `APP_VERSION` in `system_info`.
4. **`api`** starts **only after `setup` exits `0`**, connecting to PostgreSQL strictly as `ledgerworks_app`.
5. **`web`** (Caddy 2) starts once `api` is healthy and begins serving HTTPS.

---

## 3.3 Verifying Container & Service Health

### Step 1: Check Container Status

Verify every long-running service reports `Up (healthy)` and `setup` shows `Exited (0)`:

```sh
docker compose -f deploy/docker-compose.yml ps -a
```

### Step 2: Check Setup Logs (Confirm Clean Bootstrap)

```sh
docker compose -f deploy/docker-compose.yml logs setup
```

You should see:

- `Database migrations applied`
- `Application database role ready`
- `Storage bucket "ledgerworks-attachments" ready`
- `Backup bucket "ledgerworks-backups" ready`
- `Installation recorded (version ...)`

### Step 3: Probe the API Health Endpoint via HTTPS

Run from the server (using `-k` until Caddy's internal root CA is trusted on the host):

```sh
curl -sk https://localhost:${HTTPS_PORT:-443}/api/health
```

Expected HTTP `200` JSON response:

```json
{
  "status": "ok",
  "services": {
    "database": { "status": "healthy", "latencyMs": 9 },
    "storage": { "status": "healthy", "latencyMs": 14 }
  }
}
```

### Step 4: Check the Web System Status Page (`/status`)

Open `https://<LEDGERWORKS_HOST>/status` in a browser to visually confirm both **Database** and **File storage** report healthy status and check live latency metrics.

![System Status and Health page at /status](../screenshots/01-system-status-health.png)
_Figure 1: Live LedgerWorks `/status` system health diagnostic screen verifying PostgreSQL and SeaweedFS S3 connectivity._

> **Important:** After confirming health on the server, run an initial full backup right away (or after bootstrapping the Owner user and companies) as covered in [Chapter 9](09-backups-cron-disaster-recovery.md) so the `pgbackrest` stanza (`ledgerworks`) is initialized and WAL archiving stays green.
