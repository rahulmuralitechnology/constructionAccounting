# Chapter 2: Server Preparation & Environment Configuration

This chapter explains how to prepare the deployment directory, generate cryptographic secrets cleanly using `deploy/scripts/init-env.mjs`, and configure `deploy/.env` for a client production environment.

---

## 2.1 Repository / Server Directory Layout

Clone or transfer the LedgerWorks release directory onto the client server (for example, `/opt/ledgerworks`):

```sh
sudo mkdir -p /opt/ledgerworks
sudo chown "$USER":"$USER" /opt/ledgerworks
cd /opt/ledgerworks
# Extract release archive or clone repository here
```

Key deployment files inside `deploy/`:

- `deploy/docker-compose.yml` — Production stack definition (`postgres`, `storage`, `setup`, `api`, `web`, optional `tailscale` & `cloudflared`).
- `deploy/docker-compose.dev.yml` — Developer-only Mailpit overlay (not used on client servers).
- `deploy/.env.example` — Template containing all environment variables and `change-me` secret placeholders.
- `deploy/Caddyfile` — Reverse proxy, internal TLS, security headers, and auditor tunnel isolation rules.
- `deploy/scripts/init-env.mjs` — Safe secret initializer and upgrader (`chmod 0600`).

---

## 2.2 Generating `deploy/.env` and Cryptographic Secrets

Run `init-env.mjs` **before** editing `deploy/.env`. It creates `deploy/.env` with strict `0600` file permissions and replaces every `=change-me` placeholder with a fresh **48-character (24-byte) hex cryptographic secret**:

```sh
node deploy/scripts/init-env.mjs
```

Expected output:

```text
Created /opt/ledgerworks/deploy/.env with generated secrets. Keep this file safe and backed up.
```

> **Re-run Safe Behavior:** When upgrading in the future, running `node deploy/scripts/init-env.mjs` again inspects `deploy/.env.example` for any newly introduced `=change-me` keys and appends only missing keys—it **never** overwrites existing database passwords, `MFA_ENCRYPTION_KEY`, or `BACKUP_ENCRYPTION_KEY`.

---

## 2.3 Configuring Production Values in `deploy/.env`

Open `deploy/.env` in your editor and update the following non-secret environment settings for the client environment:

### 1. Hostnames & Standard Ports

`deploy/.env.example` ships with `HTTP_PORT=8080` and `HTTPS_PORT=8443` to avoid root-port conflicts on developer laptops. On a dedicated client Linux server, switch to standard `80` and `443` and set the client's office LAN hostname:

```env
LEDGERWORKS_HOST=ledgerworks.office.local
HTTP_PORT=80
HTTPS_PORT=443
PUBLIC_URL=https://ledgerworks.office.local
APP_VERSION=1.0.0
```

> **Note:** If you keep a non-standard HTTPS port such as `8443`, include the port in `PUBLIC_URL` (e.g., `PUBLIC_URL=https://ledgerworks.office.local:8443`) so password-reset and invitation email links open directly in users' browsers.

### 2. Outgoing SMTP Email (Mandatory for Production)

Without `SMTP_HOST`, the Fastify API logs outgoing invitation and password-reset emails to container stdout instead of delivering them. Configure the client's SMTP relay or Microsoft 365 / Google Workspace / transactional SMTP credentials:

```env
SMTP_HOST=smtp.clientdomain.in
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=accounts-mailer@clientdomain.in
SMTP_PASSWORD=<smtp-app-password>
MAIL_FROM=LedgerWorks <no-reply@clientdomain.in>
```

- Set `SMTP_SECURE=true` only when using implicit TLS on port `465`. With port `587` (`STARTTLS`), leave `SMTP_SECURE=false`.

### 3. Session & Lockout Security Tuning (Defaults Shown)

The following defaults are enforced automatically by `apps/server/src/config.ts` and can be overridden in `deploy/.env` if client policy requires stricter values:

```env
SESSION_IDLE_TIMEOUT_MINUTES=30
SESSION_ABSOLUTE_TIMEOUT_HOURS=12
LOGIN_MAX_FAILURES=5
LOGIN_LOCKOUT_MINUTES=15
```

---

## 2.4 Safeguarding Critical Keys (`MFA` & `BACKUP`)

Immediately back up `deploy/.env` (or specifically store `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `MFA_ENCRYPTION_KEY`, and `BACKUP_ENCRYPTION_KEY`) in the client's offline password vault / sealed IT safe:

- **`MFA_ENCRYPTION_KEY`** _(minimum 32 chars)_: Encrypts all user TOTP authenticator secrets in PostgreSQL. Rotating or losing this key invalidates every user's enrolled authenticator app until reset.
- **`BACKUP_ENCRYPTION_KEY`**: Encrypts `pgbackrest`, `restic`, and `LWENC1` / `LWPACK1` offsite Git backups. **Without this key, encrypted backups cannot be restored on a new server.** On the active Windows production host, this key is stored off-server in **Google Password Manager** (`chrome://password-manager/passwords/ledgerworks.bkp`, site `ledgerworks.bkp`, username `BACKUP_ENCRYPTION_KEY`, profile `rahulmuralitechnology@gmail.com`). Never paste the actual key value into any Git-tracked file.
- For Windows native blue-green and automated Git backup variables, see [Appendix A.5](../env-reference.md#a5-live-windows-production--automated-git-backup-variables-serverenv).
