#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "${SCRIPT_DIR}/../.." && pwd)"
LOG_DIR="${LEDGERWORKS_BACKUP_LOG_DIR:-/var/log/ledgerworks}"
NIGHTLY_CRON="0 2 * * * cd ${REPO_ROOT} && ${SCRIPT_DIR}/backup-run.sh --type full >> ${LOG_DIR}/backup-nightly.log 2>&1"
RESTORE_CRON="0 3 * * 0 cd ${REPO_ROOT} && ${SCRIPT_DIR}/restore-staging.sh >> ${LOG_DIR}/restore-verify.log 2>&1"

if [ "${1:-}" = "--print" ]; then
  printf '%s\n%s\n' "$NIGHTLY_CRON" "$RESTORE_CRON"
  exit 0
fi

mkdir -p "$LOG_DIR"
CURRENT="$(crontab -l 2>/dev/null || true)"
FILTERED="$(printf '%s\n' "$CURRENT" | grep -v "${SCRIPT_DIR}/backup-run.sh" | grep -v "${SCRIPT_DIR}/restore-staging.sh" || true)"
{
  printf '%s\n' "$FILTERED"
  printf '%s\n' "$NIGHTLY_CRON"
  printf '%s\n' "$RESTORE_CRON"
} | crontab -
echo "Installed nightly backup (02:00) and weekly staging restore verification (Sun 03:00) cron entries."
