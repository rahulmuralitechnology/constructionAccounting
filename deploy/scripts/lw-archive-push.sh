#!/bin/sh
set -eu

WAL_PATH="$1"
if [ -f /var/lib/pgbackrest/archive/ledgerworks/archive.info ]; then
  exec pgbackrest --stanza=ledgerworks archive-push "$WAL_PATH"
fi
exit 0
