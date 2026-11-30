#!/usr/bin/env sh
# Starts a permanent ngrok static-domain tunnel to LedgerWorks's local HTTP listener.
# Reads NGROK_DOMAIN, NGROK_AUTHTOKEN, and NGROK_UPSTREAM_PORT from deploy/.env when unset.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
DEPLOY_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${DEPLOY_DIR}/.env"

read_env_value() {
  key="$1"
  [ -f "${ENV_FILE}" ] || return 0
  awk -v k="${key}" '
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    {
      line = $0
      sub(/^[[:space:]]*export[[:space:]]+/, "", line)
      idx = index(line, "=")
      if (idx == 0) next
      name = substr(line, 1, idx - 1)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", name)
      if (name != k) next
      val = substr(line, idx + 1)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
      if ((val ~ /^".*"$/) || (val ~ /^\x27.*\x27$/)) {
        val = substr(val, 2, length(val) - 2)
      }
      last = val
    }
    END { if (last != "") print last }
  ' "${ENV_FILE}"
}

if [ -z "${NGROK_DOMAIN:-}" ]; then
  NGROK_DOMAIN="$(read_env_value NGROK_DOMAIN)"
fi
if [ -z "${NGROK_AUTHTOKEN:-}" ]; then
  NGROK_AUTHTOKEN="$(read_env_value NGROK_AUTHTOKEN)"
fi
if [ -z "${NGROK_UPSTREAM_PORT:-}" ]; then
  NGROK_UPSTREAM_PORT="$(read_env_value NGROK_UPSTREAM_PORT)"
fi

# Strip accidental scheme or trailing slashes from NGROK_DOMAIN.
NGROK_DOMAIN="${NGROK_DOMAIN#https://}"
NGROK_DOMAIN="${NGROK_DOMAIN#http://}"
NGROK_DOMAIN="${NGROK_DOMAIN%/}"

if [ -z "${NGROK_DOMAIN}" ]; then
  echo "NGROK_DOMAIN is not set." >&2
  echo "Claim your free static domain at https://dashboard.ngrok.com/domains and set NGROK_DOMAIN in deploy/.env." >&2
  exit 1
fi

if ! command -v ngrok >/dev/null 2>&1; then
  echo "ngrok CLI is not installed or not on PATH." >&2
  exit 1
fi

UPSTREAM_PORT="${NGROK_UPSTREAM_PORT:-8081}"

echo "Exposing LedgerWorks full staff access at https://${NGROK_DOMAIN} -> http://127.0.0.1:${UPSTREAM_PORT}"
if [ -n "${NGROK_AUTHTOKEN:-}" ]; then
  export NGROK_AUTHTOKEN
fi

exec ngrok http "http://127.0.0.1:${UPSTREAM_PORT}" --url="https://${NGROK_DOMAIN}"
