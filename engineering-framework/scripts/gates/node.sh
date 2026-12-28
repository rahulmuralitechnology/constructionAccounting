#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Node.js quality gates (framework Sections 27, 28, 30). Run from anywhere:
#   scripts/gates/node.sh <app-dir>
# Expects package-lock.json and npm scripts: format:check, lint, typecheck, test (writes
# reports/junit.xml and reports/lcov.info), audit (reports/npm-audit.json), sbom
# (reports/sbom.cdx.json). Environment: COVERAGE_REQ, DEPENDENCY_REQ (see _common.sh), REQUIREMENTS,
# MIN_COVERAGE (90), AUDIT_LEVEL (high), SOURCE_DIR (src, scanned by Semgrep).
# SAST: Semgrep (scripts/requirements-sast.txt) with the framework's local rules in
# templates/semgrep; the rules' SHA-256 is checked first and nothing is downloaded.
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
cd "${1:-.}"
REQUIREMENTS="$(requirements_file)"
MIN_COVERAGE="${MIN_COVERAGE:-90}"
AUDIT_LEVEL="${AUDIT_LEVEL:-high}"
SOURCE_DIR="${SOURCE_DIR:-src}"
SEMGREP_RULES_DIR="$(cd "$FRAMEWORK_SCRIPTS/../templates/semgrep" && pwd)"
rm -rf reports && mkdir -p reports
gate provenance manifest_init

framework_version_gate
gate install npm ci --no-audit --no-fund
gate format npm run format:check
gate lint npm run lint
gate types npm run typecheck
semgrep_sast() {
  (cd "$SEMGREP_RULES_DIR" && sha256sum --check --quiet RULES.sha256) \
    || { echo "Semgrep rules differ from RULES.sha256; refusing to scan with unpinned rules."; return 1; }
  command -v semgrep >/dev/null \
    || { echo "semgrep not found; install: pip install -r $FRAMEWORK_SCRIPTS/requirements-sast.txt"; return 1; }
  # --error: exit 1 on findings; exit codes >= 2 (scanner errors) fail the gate as well.
  SEMGREP_ENABLE_VERSION_CHECK=0 semgrep scan --config "$SEMGREP_RULES_DIR/javascript-security.yml" \
    --metrics off --disable-version-check --sarif --output reports/semgrep.sarif --error --quiet \
    "$SOURCE_DIR"
}
gate sast semgrep_sast
record_report sast semgrep "semgrep $(SEMGREP_ENABLE_VERSION_CHECK=0 semgrep --version 2>/dev/null | tail -1); rules $(cat "$SEMGREP_RULES_DIR/RULES_VERSION") sha256:$(cut -c1-12 "$SEMGREP_RULES_DIR/RULES.sha256")" reports/semgrep.sarif
gate tests npm test
record_report tests "npm test" "node $(node --version)" reports/junit.xml
record_report tests "npm test (lcov)" "node $(node --version)" reports/lcov.info
gate dependencies npm run audit
record_report dependencies "npm audit" "npm $(npm --version)" reports/npm-audit.json
gate sbom npm run sbom
record_report sbom "npm sbom" "npm $(npm --version)" reports/sbom.cdx.json
gate traceability traceability_gate "$REQUIREMENTS" \
  "$COVERAGE_BIND=lcov:reports/lcov.info:$MIN_COVERAGE" \
  "$SAST_BIND=sarif@sast:reports/semgrep.sarif:error" \
  "$DEPENDENCY_BIND=npm-audit:reports/npm-audit.json:$AUDIT_LEVEL"
gate independent-verification independent_verification_gate
echo "ALL GATES PASSED"
