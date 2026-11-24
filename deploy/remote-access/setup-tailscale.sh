#!/usr/bin/env sh
# Configures Tailscale / self-hosted Headscale HTTPS access and prints the HTTPS URL
# for desktop installers (`LEDGERWORKS_SERVER_TAILSCALE`).
set -eu

HOSTNAME="${TAILSCALE_HOSTNAME:-ledgerworks}"
CONTROL_URL="${TAILSCALE_CONTROL_URL:-}"
HTTPS_PORT="${HTTPS_PORT:-8443}"

UP_ARGS="--hostname=${HOSTNAME}"
if [ -n "${CONTROL_URL}" ]; then
  UP_ARGS="${UP_ARGS} --login-server=${CONTROL_URL}"
fi
if [ -n "${TAILSCALE_AUTHKEY:-}" ]; then
  UP_ARGS="${UP_ARGS} --authkey=${TAILSCALE_AUTHKEY}"
fi

echo "Connecting to Tailscale control plane (${CONTROL_URL:-Tailscale SaaS})..."
# shellcheck disable=SC2086
tailscale up ${UP_ARGS}

TS_DNS="$(tailscale status --json | sed -n 's/.*"DNSName"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 | sed 's/\.$//')"
if [ -z "${TS_DNS}" ]; then
  echo "Could not resolve Tailscale MagicDNS hostname yet. Run 'tailscale status' to inspect."
  exit 1
fi

echo "Exposing LedgerWorks HTTPS proxy over Tailscale at https://${TS_DNS}:${HTTPS_PORT}"
tailscale serve --bg --https=443 "https://127.0.0.1:${HTTPS_PORT}" || true

echo "Done. Set LEDGERWORKS_TAILSCALE_HOST=${TS_DNS} in deploy/.env"
