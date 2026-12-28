#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Python quality gates (framework Sections 27, 28, 30). Run from anywhere:
#   scripts/gates/python.sh <app-dir>
# Expects the conventions in templates/github/README.md and the tools from requirements-dev.txt.
# Environment: COVERAGE_REQ, SAST_REQ, DEPENDENCY_REQ name the requirements each report is
#              linked to (default: requirements whose contract lists the report's type; see
#              _common.sh). SOURCE_DIR (default src), REQUIREMENTS (default docs/requirements.yml,
#              else docs/requirements.md), MIN_COVERAGE (default 90), BANDIT_LEVEL (default MEDIUM),
#              INSTALL=1 to pip install first. EXTRA_TESTS: a command run after the unit tests
#              (e.g. browser tests); EXTRA_JUNIT: the JUnit reports it writes, read by the
#              traceability gate with reports/junit.xml.
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
cd "${1:-.}"
SOURCE_DIR="${SOURCE_DIR:-src}"
REQUIREMENTS="$(requirements_file)"
MIN_COVERAGE="${MIN_COVERAGE:-90}"
BANDIT_LEVEL="${BANDIT_LEVEL:-MEDIUM}"
rm -rf reports && mkdir -p reports
gate provenance manifest_init

framework_version_gate
if [ "${INSTALL:-0}" = 1 ]; then  # optional: install pinned tooling and the project first
  gate install bash -c "python3 -m pip install -q -r \"$FRAMEWORK_SCRIPTS/requirements.txt\" -r requirements-dev.txt && python3 -m pip install -q -e ."
fi
gate format ruff format --check .
gate lint ruff check .
gate types mypy
bandit_flag="-l"; [ "$BANDIT_LEVEL" = MEDIUM ] && bandit_flag="-ll"; [ "$BANDIT_LEVEL" = HIGH ] && bandit_flag="-lll"
gate sast bandit "$bandit_flag" -r "$SOURCE_DIR" -f json -o reports/bandit.json
record_report sast bandit "$(tool_version bandit --version)" reports/bandit.json
gate tests pytest --cov --cov-report=xml:reports/coverage.xml --cov-fail-under=0 \
  --junitxml=reports/junit.xml
record_report tests pytest "$(tool_version pytest --version)" reports/junit.xml
record_report tests coverage.py "$(tool_version python3 -m coverage --version)" reports/coverage.xml
if [ -n "${EXTRA_TESTS:-}" ]; then
  gate extra-tests bash -c "$EXTRA_TESTS"
fi
for jp in ${EXTRA_JUNIT:-}; do
  if [ -f "$jp" ]; then record_report extra-tests junit "n/a" "$jp"; fi
done
gate coverage python3 -m coverage report --fail-under="$MIN_COVERAGE"
gate dependencies pip-audit --skip-editable --progress-spinner off -f json -o reports/pip-audit.json
record_report dependencies pip-audit "$(tool_version pip-audit --version)" reports/pip-audit.json
gate sbom cyclonedx-py environment --of JSON -o reports/sbom.cdx.json
record_report sbom cyclonedx-py "$(tool_version cyclonedx-py --version)" reports/sbom.cdx.json
gate traceability traceability_gate "$REQUIREMENTS" \
  "$COVERAGE_BIND=cobertura:reports/coverage.xml:$MIN_COVERAGE" \
  "$SAST_BIND=bandit:reports/bandit.json:$BANDIT_LEVEL" \
  "$DEPENDENCY_BIND=pip-audit:reports/pip-audit.json"
gate independent-verification independent_verification_gate
echo "ALL GATES PASSED"
