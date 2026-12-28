# SPDX-License-Identifier: Apache-2.0
# Shared helpers for the gate scripts (framework Section 30). Source, do not execute.
# Each gate runs in order; the first failing gate stops the run and is named in the output
# as "GATE FAILED: <name>", so CI logs and negative tests can tell which gate rejected.
set -euo pipefail

FRAMEWORK_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export FRAMEWORK_SCRIPTS

gate() {
  local name="$1"; shift
  echo "::group::gate ${name}"
  if "$@"; then
    echo "::endgroup::"
    echo "GATE PASSED: ${name}"
  else
    local rc=$?
    echo "::endgroup::"
    echo "GATE FAILED: ${name} (exit ${rc})"
    echo "::error title=Gate failed::${name}"
    exit 1
  fi
}

# Requirements file: $REQUIREMENTS if set, else docs/requirements.yml, else the legacy
# docs/requirements.md (compatibility mode, v1.4.3 rules).
requirements_file() {
  if [ -n "${REQUIREMENTS:-}" ]; then echo "$REQUIREMENTS"
  elif [ -f docs/requirements.yml ]; then echo docs/requirements.yml
  else echo docs/requirements.md; fi
}

# Requirement IDs that reports are linked to. Unset means AUTO: traceability.py links a
# report only to requirements whose contract lists its evidence type (no implicit SEC-001).
# SECURITY_REQ is deprecated but still honoured for SAST and dependency reports.
COVERAGE_BIND="${COVERAGE_REQ:-AUTO}"
SAST_BIND="${SAST_REQ:-${SECURITY_REQ:-AUTO}}"
DEPENDENCY_BIND="${DEPENDENCY_REQ:-${SECURITY_REQ:-AUTO}}"
if [ -n "${SECURITY_REQ:-}" ]; then
  echo "WARNING: SECURITY_REQ is deprecated; set SAST_REQ and DEPENDENCY_REQ instead (removal no earlier than 3.0)."
fi

# Evidence manifest (v1.5 AC-7): binds each report to this commit and run.
MANIFEST=reports/evidence-manifest.json
manifest_init() {
  python3 "$FRAMEWORK_SCRIPTS/evidence_manifest.py" init --manifest "$MANIFEST"
}
# record_report GATE TOOL VERSION PATH [STATE]   STATE: ran (default) | skipped | error
record_report() {
  python3 "$FRAMEWORK_SCRIPTS/evidence_manifest.py" record --manifest "$MANIFEST" \
    --gate "$1" --tool "$2" --tool-version "$3" --report "$4" --state "${5:-ran}"
}
# First line of a tool's version output, or "unknown".
tool_version() { "$@" 2>&1 | head -1 || echo unknown; }

# Runs the traceability gate. $1 = requirements file; remaining = --evidence specs.
traceability_gate() {
  local reqs="$1"; shift
  local args=()
  for spec in "$@"; do args+=(--evidence "$spec"); done
  # In CI with a token, waivers count only when their GitHub review approval checks out.
  if [ "${GITHUB_ACTIONS:-}" = true ] && [ -n "${GITHUB_TOKEN:-}" ]; then
    args+=(--verify-approvals)
    echo "Approval verification: ON (waivers are checked against GitHub pull-request reviews)"
  else
    echo "Approval verification: OFF (no CI token; waivers fail closed)"
  fi
  # EXTRA_JUNIT: more JUnit reports (space-separated paths), e.g. from browser tests. Each must
  # exist; a listed report that is missing fails the gate rather than being skipped.
  local junit=(reports/junit.xml)
  for jp in ${EXTRA_JUNIT:-}; do
    if [ ! -f "$jp" ]; then echo "EXTRA_JUNIT report not found: $jp"; return 1; fi
    junit+=("$jp")
  done
  python3 "$FRAMEWORK_SCRIPTS/traceability.py" --requirements "$reqs" --junit "${junit[@]}" \
    "${args[@]}" --manifest "$MANIFEST" \
    --out-md reports/traceability.md --out-json reports/traceability.json --strict
}

# Independent verification gate (2.11, Section 11.9): enforced-risk requirements that the
# traceability report marks VERIFIED need a passing, current, independent verifier report.
independent_verification_gate() {
  python3 "$FRAMEWORK_SCRIPTS/verification_gate.py" --root . --traceability reports/traceability.json
}

# Framework version gate: only in projects connected with scripts/connect.sh (they have a manifest).
framework_version_gate() {
  if [ -f .engineering-framework.json ]; then
    gate framework-version python3 "$FRAMEWORK_SCRIPTS/framework_check.py" --root .
  fi
}
