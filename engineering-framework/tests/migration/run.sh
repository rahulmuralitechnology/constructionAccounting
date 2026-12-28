#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Compatibility and migration test (v1.5 spec AC-9): an adopter with a v1.4.3
# docs/requirements.md is not silently broken, and migrates cleanly.
#  1. Scaffold a Python project at THIS framework commit, then put back the real v1.4.3
#     requirements table (no requirements.yml).
#  2. Gates must pass in compatibility mode, with a deprecation warning.
#  3. scripts/migrate_requirements.py converts it, flagging decisions for review.
#  4. Gates must pass on the migrated requirements.yml with the v1.5 rules.
# Needs the Python starter's tools (INSTALL=1 installs them) and git.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
proj="$(mktemp -d)/legacy-project"
fails=0
ok()  { echo "OK:   $*"; }
bad() { echo "FAIL: $*"; fails=$((fails + 1)); }

"$root/scripts/adopt.sh" python "$proj" >/dev/null
cd "$proj"
git rm -q docs/requirements.yml && mkdir -p docs
cp "$root/tests/scripts/fixtures/legacy-1.4.3/templates-starters-python.md" docs/requirements.md
git add docs/requirements.md && git commit -qm "Use the v1.4.3 requirements table"

echo "=== 1. v1.4.3 requirements.md, unchanged"
if INSTALL=1 bash engineering-framework/scripts/gates/python.sh . > gates-legacy.log 2>&1; then
  ok "gates pass in compatibility mode"
else
  bad "gates failed in compatibility mode"; grep -E "GATE FAILED|ERROR" gates-legacy.log | head -5
fi
grep -q "Compatibility mode" reports/traceability.md && ok "report says compatibility mode" || bad "no compatibility-mode notice"
grep -q "deprecated" gates-legacy.log && ok "deprecation warning shown" || bad "no deprecation warning"
grep -q "| SEC-001 |.*| GATE-VERIFIED |" reports/traceability.md && ok "v1.4.3 outcome labels kept" || bad "outcome labels changed"

echo "=== 2. migrate"
set +e; python3 engineering-framework/scripts/migrate_requirements.py 2> migrate.err; rc=$?; set -e
[ "$rc" = 2 ] && ok "migration written, decisions flagged (exit 2)" || bad "migration exit $rc"
grep -q "SEC-001: confirm this requirement is about scanning" migrate.err && ok "SEC-001 flagged for review" || bad "SEC-001 not flagged"
python3 engineering-framework/scripts/requirements_model.py docs/requirements.yml >/dev/null && ok "migrated file is valid" || bad "migrated file invalid"
git rm -q docs/requirements.md && git add docs/requirements.yml && git commit -qm "Migrate requirements to requirements.yml"

echo "=== 3. v1.5 rules on the migrated file"
if INSTALL=1 bash engineering-framework/scripts/gates/python.sh . > gates-v15.log 2>&1; then
  ok "gates pass after migration"
else
  bad "gates failed after migration"; grep -E "GATE FAILED|ERROR" gates-v15.log | head -5
fi
grep -q "| SEC-001 |.*| VERIFIED | OK |" reports/traceability.md && ok "SEC-001 VERIFIED by its declared scanners" || bad "SEC-001 not verified"
! grep -q "Compatibility mode" reports/traceability.md && ok "v1.5 mode active" || bad "still in compatibility mode"

echo "Migration test: $fails failure(s)"
[ "$fails" -eq 0 ]
