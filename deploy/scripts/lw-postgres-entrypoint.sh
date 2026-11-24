#!/bin/sh
set -eu

mkdir -p /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/lib/restic-offsite /tmp/pgbackrest
chown -R postgres:postgres /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/lib/restic-offsite /tmp/pgbackrest

PG_DATA_DIR="${PGDATA:-/var/lib/postgresql/data}"
PG_USER_NAME="${POSTGRES_USER:-ledgerworks}"
CIPHER_PASS="${BACKUP_ENCRYPTION_KEY:-ledgerworks-default-cipher}"

cat > /etc/pgbackrest/pgbackrest.conf <<EOF
[global]
repo1-path=/var/lib/pgbackrest
repo1-retention-full=7
repo1-retention-diff=14
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=${CIPHER_PASS}
process-max=2
compress-type=zst
compress-level=3
log-path=/var/log/pgbackrest
spool-path=/tmp/pgbackrest
start-fast=y

[ledgerworks]
pg1-path=${PG_DATA_DIR}
pg1-user=${PG_USER_NAME}
pg1-socket-path=/var/run/postgresql
EOF

chmod 600 /etc/pgbackrest/pgbackrest.conf
chown postgres:postgres /etc/pgbackrest/pgbackrest.conf

if [ "${1:-}" = "postgres" ]; then
  shift
  exec docker-entrypoint.sh postgres \
    -c wal_level=replica \
    -c archive_mode=on \
    -c archive_timeout=60 \
    -c "archive_command=/usr/local/bin/lw-pgbackrest-archive-push %p" \
    "$@"
fi

exec docker-entrypoint.sh "$@"
