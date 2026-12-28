#!/usr/bin/env bash
# LedgerWorks pnpm monorepo quality gates (Engineering Framework Sections 27, 28, 30).
# Reuses engineering-framework/scripts/gates/_common.sh without modifying vendored files.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

source "$REPO_ROOT/engineering-framework/scripts/gates/_common.sh"

REQUIREMENTS="$(requirements_file)"
SEMGREP_RULES_DIR="$(cd "$FRAMEWORK_SCRIPTS/../templates/semgrep" && pwd)"
SOURCE_DIRS=(
  apps/server/src
  apps/web/src
  apps/desktop/src
  packages/core/src
  packages/db/src
  packages/domain/src
  packages/ui/src
)

rm -rf reports && mkdir -p reports
gate provenance manifest_init

framework_version_gate
gate format pnpm format:check
gate lint pnpm lint
gate types pnpm typecheck

semgrep_sast() {
  (cd "$SEMGREP_RULES_DIR" && sha256sum --check --quiet RULES.sha256) \
    || { echo "Semgrep rules differ from RULES.sha256; refusing to scan with unpinned rules."; return 1; }
  command -v semgrep >/dev/null \
    || { echo "semgrep not found; install: pip install -r $FRAMEWORK_SCRIPTS/requirements-sast.txt"; return 1; }
  SEMGREP_ENABLE_VERSION_CHECK=0 semgrep scan --config "$SEMGREP_RULES_DIR/javascript-security.yml" \
    --metrics off --disable-version-check --sarif --output reports/semgrep.sarif --error --quiet \
    "${SOURCE_DIRS[@]}"
}
gate sast semgrep_sast
record_report sast semgrep "semgrep $(SEMGREP_ENABLE_VERSION_CHECK=0 semgrep --version 2>/dev/null | tail -1); rules $(cat "$SEMGREP_RULES_DIR/RULES_VERSION") sha256:$(cut -c1-12 "$SEMGREP_RULES_DIR/RULES.sha256")" reports/semgrep.sarif

gate tests pnpm test:junit
record_report tests "pnpm test:junit" "node $(node --version)" reports/junit.xml

gate dependencies pnpm audit:json
record_report dependencies "pnpm audit" "pnpm $(pnpm --version)" reports/npm-audit.json

gate sbom pnpm sbom
record_report sbom "generate-sbom" "node $(node --version)" reports/sbom.cdx.json

gate traceability traceability_gate "$REQUIREMENTS" \
  "AUTO=sarif@sast:reports/semgrep.sarif:error" \
  "AUTO=npm-audit:reports/npm-audit.json:high"

gate independent-verification independent_verification_gate
echo "ALL GATES PASSED"
