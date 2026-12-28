#!/usr/bin/env bash
# Negative tests: each case scaffolds a clean starter, breaks it in one specific way, runs the
# gates and asserts that they REJECT the project at the expected gate (framework Section 30.4).
#   tests/negative/run.sh <case>     run one case
#   tests/negative/run.sh all-python | all-node | all-java
# Python cases need the starter's pinned tools installed; Node cases need npm. Needs a full
# Git history of the framework (adopt.sh vendors it with git subtree).
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

py_append() { printf '%s\n' "$2" >> "$1"; }

# Insert text before the last closing brace of a Java class (keeps google-java-format layout).
java_insert() {
  python3 - "$1" "$2" <<'PY'
import sys
from pathlib import Path
path, text = Path(sys.argv[1]), sys.argv[2]
src = path.read_text()
cut = src.rstrip().rfind("}")
path.write_text(src[:cut].rstrip("\n") + "\n" + text + "}\n")
PY
}
GREETER=src/main/java/com/example/app/Greeter.java
GREETER_TEST=src/test/java/com/example/app/GreeterTest.java

setup_case() {  # $1 = case -> echoes "stack expected-gate"
  local dir="$2"
  case "$1" in
    py-failing-test)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      py_append "$dir/tests/test_greeting.py" '

@pytest.mark.req("FR-001")
def test_deliberately_wrong() -> None:
    assert greet("Asha") == "Hi, Asha!"'
      echo "python tests" ;;
    py-low-coverage)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      py_append "$dir/src/app/greeting.py" '

def untested(values: list[int]) -> int:
    """Deliberately untested code to push coverage below the threshold."""
    total = 0
    for value in values:
        if value > 10:
            total += value * 2
        elif value > 5:
            total += value
        else:
            total -= 1
    if total > 100:
        total = 100
    return total'
      echo "python coverage" ;;
    py-sast-finding)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      cat > "$dir/src/app/unsafe.py" <<'PY'
"""Deliberately unsafe code: lint is silenced, so only the SAST gate can catch it."""

import subprocess  # noqa: S404


def run(command: str) -> int:
    """Run a shell command (command injection risk)."""
    return subprocess.call(command, shell=True)  # noqa: S602
PY
      echo "python sast" ;;
    py-untraced-requirement)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      printf '  - id: FR-003\n    title: Deliberately untested requirement.\n    risk: medium\n' >> "$dir/docs/requirements.yml"
      echo "python traceability FR-003 | Deliberately untested requirement. | medium | NO EVIDENCE" ;;
    py-scanner-only-auth)
      # AC-5: a clean SAST and dependency scan must not verify an authentication requirement.
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      printf '%s\n' '  - id: SEC-003' '    title: Users must authenticate before reading invoices.' \
        '    risk: critical' '    verification:' '      required: [integration_test]' \
        '      supporting: [sast, dependency_scan]' >> "$dir/docs/requirements.yml"
      echo "python traceability SEC-003 | Users must authenticate before reading invoices. | critical | PARTIAL" ;;
    py-verification-bypass)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      # A critical requirement that passes its own evidence, with no independent verification.
      python3 - "$dir/docs/requirements.yml" <<'PY'
import sys, re
from pathlib import Path
p = Path(sys.argv[1]); t = p.read_text()
p.write_text(re.sub(r"(id: SEC-001\n(?:.*\n)*?    risk: )high", r"\1critical", t, count=1))
PY
      echo "python independent-verification" ;;
    py-verification-self-verified)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      python3 - "$dir/docs/requirements.yml" <<'PY'
import sys, re
from pathlib import Path
p = Path(sys.argv[1]); t = p.read_text()
p.write_text(re.sub(r"(id: SEC-001\n(?:.*\n)*?    risk: )high", r"\1critical", t, count=1))
PY
      # A report that is current and complete, but the builder verified its own work.
      built="$(git -C "$dir" rev-parse HEAD)"
      mkdir -p "$dir/verification/app/reports/r1"
      # A Gherkin feature: counts as a verifier test, and the project's own lint does not read it.
      printf 'Feature: greeting API\n  Scenario: greet\n    Then the answer is a greeting\n' \
        > "$dir/verification/app/greeting.feature"
      cat > "$dir/verification/app/reports/r1/verification.json" <<JSON
{"schema": "verification/1", "module": "app", "run": "r1", "commit": "$built",
 "requirements": ["SEC-001"], "covers": ["src/"], "verifier": "claude-session",
 "builder": "claude-session", "result": "pass", "open_defects": 0}
JSON
      echo "python independent-verification" ;;
    py-framework-drift)
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      # Hand-edit one reusable-workflow pin so it no longer matches the manifest and subtree.
      sed -i "0,/@[0-9a-f]\{40\}/s//@0000000000000000000000000000000000000000/" "$dir/.github/workflows/ci.yml"
      echo "python framework-version" ;;
    node-failing-test)
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      cat >> "$dir/test/greeting.test.js" <<'JS'

test('[FR-001] deliberately wrong expectation', () => {
  assert.equal(greet('Asha'), 'Hi, Asha!');
});
JS
      echo "node tests" ;;
    node-untraced-requirement)
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      printf '  - id: FR-003\n    title: Deliberately untested requirement.\n    risk: medium\n' >> "$dir/docs/requirements.yml"
      # Keep the format gate green so the traceability gate is the one that must reject.
      (cd "$dir" && npm ci --no-audit --no-fund -s >/dev/null && npx prettier -w docs/requirements.yml >/dev/null)
      echo "node traceability FR-003 | Deliberately untested requirement. | medium | NO EVIDENCE" ;;
    node-scanner-only-auth)
      # AC-5: a clean dependency scan must not verify an authentication requirement.
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      printf '%s\n' '  - id: SEC-003' '    title: Users must authenticate before reading data.' \
        '    risk: critical' '    verification:' '      required: [integration_test]' \
        '      supporting: [dependency_scan]' >> "$dir/docs/requirements.yml"
      (cd "$dir" && npm ci --no-audit --no-fund -s >/dev/null && npx prettier -w docs/requirements.yml >/dev/null)
      echo "node traceability SEC-003 | Users must authenticate before reading data. | critical | PARTIAL" ;;
    node-low-coverage)
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      cat >> "$dir/src/greeting.js" <<'JS'

/**
 * Deliberately untested code that pushes coverage below the threshold.
 * @param {number[]} values
 * @returns {number}
 */
export function untested(values) {
  let total = 0;
  for (const value of values) {
    if (value > 10) total += value * 2;
    else if (value > 5) total += value;
    else total -= 1;
  }
  return Math.min(total, 100);
}
JS
      echo "node tests" ;;
    node-sast-finding)
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      cat >> "$dir/src/greeting.js" <<'JS'

/**
 * Deliberately unsafe: evaluates its input (code injection). Lint is silenced, so only
 * the SAST gate can catch it.
 * @param {string} expression
 * @returns {unknown}
 */
export function calculate(expression) {
  // eslint-disable-next-line no-eval
  return eval(expression);
}
JS
      echo "node sast" ;;
    node-vulnerable-dependency)
      "$root/scripts/adopt.sh" node "$dir" >/dev/null
      # lodash 4.17.20 has known high-severity advisories (prototype pollution, command injection).
      (cd "$dir" && npm install --save-exact --no-audit --no-fund -s lodash@4.17.20 >/dev/null)
      echo "node dependencies" ;;
    java-failing-test)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      sed -i 's/"Hello, "/"Hi, "/' "$dir/$GREETER"
      echo "java build-and-tests" ;;
    java-low-coverage)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      java_insert "$dir/$GREETER" '
  /**
   * Deliberately untested code that lowers coverage below the threshold.
   *
   * @param values input values
   * @return a bounded total
   */
  public static int untested(int[] values) {
    int total = 0;
    for (int value : values) {
      if (value > 10) {
        total += value * 2;
      } else if (value > 5) {
        total += value;
      } else {
        total -= 1;
      }
    }
    return Math.min(total, 100);
  }
'
      echo "java coverage" ;;
    java-sast-finding)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      # MD5 is a FindSecBugs finding; the test keeps coverage up so only SAST can reject.
      java_insert "$dir/$GREETER" '
  /**
   * Returns an MD5 fingerprint of a name (deliberately weak hash).
   *
   * @param name the name
   * @return the digest
   * @throws java.security.NoSuchAlgorithmException never for MD5
   */
  public static byte[] fingerprint(String name) throws java.security.NoSuchAlgorithmException {
    return java.security.MessageDigest.getInstance("MD5")
        .digest(name.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }
'
      java_insert "$dir/$GREETER_TEST" '
  @Test
  @DisplayName("[FR-001] [evidence:unit_test] fingerprints a name")
  void fingerprintsName() throws Exception {
    assertEquals(16, Greeter.fingerprint("Asha").length);
  }
'
      echo "java sast" ;;
    java-vulnerable-dependency)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      # commons-collections 3.2.1 has a critical deserialization vulnerability (CVE-2015-7501).
      python3 - "$dir/pom.xml" <<'PY'
import sys
from pathlib import Path
pom = Path(sys.argv[1])
dep = """    <dependency>
      <groupId>commons-collections</groupId>
      <artifactId>commons-collections</artifactId>
      <version>3.2.1</version>
    </dependency>
  </dependencies>

  <build>"""
text = pom.read_text()
assert text.count("  </dependencies>\n\n  <build>") == 1
pom.write_text(text.replace("  </dependencies>\n\n  <build>", dep, 1))
PY
      echo "java dependencies" ;;
    java-untraced-requirement)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      printf '  - id: FR-003\n    title: Deliberately untested requirement.\n    risk: medium\n' >> "$dir/docs/requirements.yml"
      echo "java traceability FR-003 | Deliberately untested requirement. | medium | NO EVIDENCE" ;;
    java-scanner-only-auth)
      "$root/scripts/adopt.sh" java "$dir" >/dev/null
      printf '%s\n' '  - id: SEC-003' '    title: Users must authenticate before reading data.' \
        '    risk: critical' '    verification:' '      required: [integration_test]' \
        '      supporting: [sast, dependency_scan]' >> "$dir/docs/requirements.yml"
      echo "java traceability SEC-003 | Users must authenticate before reading data. | critical | PARTIAL" ;;
    py-extra-tests-fail)
      # Extra tests (e.g. browser tests) that fail must stop the run at their own gate.
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      mkdir -p "$dir/extra"
      printf '%s\n' 'def test_deliberately_failing_extra() -> None:' '    raise AssertionError("deliberately failing extra test")' \
        > "$dir/extra/test_extra.py"
      printf '%s\n' 'EXTRA_TESTS="python3 -m pytest -q extra --junitxml=reports/extra-junit.xml"' \
        'EXTRA_JUNIT=reports/extra-junit.xml' > "$dir/.gate-env"
      echo "python extra-tests" ;;
    py-extra-junit-missing)
      # A listed extra report that was never written must fail, not be skipped silently.
      "$root/scripts/adopt.sh" python "$dir" >/dev/null
      printf '%s\n' 'EXTRA_TESTS=true' 'EXTRA_JUNIT=reports/never-written.xml' > "$dir/.gate-env"
      echo "python traceability" ;;
    *) echo "unknown case $1" >&2; exit 2 ;;
  esac
}

run_case() {
  local name="$1" dir log stack expected reason
  dir="$(mktemp -d)/$name"; log="$(mktemp)"
  # setup_case prints: stack expected-gate [text that must appear in reports/traceability.md]
  read -r stack expected reason < <(setup_case "$name" "$dir")
  # Commit the deliberate break: in CI the provenance gate refuses uncommitted changes, and a
  # committed defect is the realistic case the gates must reject.
  git -C "$dir" add -A && git -C "$dir" commit -qm "Deliberately broken: $name" --allow-empty
  echo "=== $name: expecting gate '$expected' to reject the project"
  # A case may set gate environment (EXTRA_TESTS, EXTRA_JUNIT) in .gate-env.
  if (if [ -f "$dir/.gate-env" ]; then set -a; . "$dir/.gate-env"; set +a; fi
      INSTALL=$([ "$stack" = python ] && echo 1 || echo 0) \
        "$dir/engineering-framework/scripts/gates/$stack.sh" "$dir") >"$log" 2>&1; then
    echo "FAIL: gates passed a deliberately broken project ($name)"; tail -30 "$log"; return 1
  fi
  if grep -q "GATE FAILED: ${expected} " "$log"; then
    # A rejection for the wrong reason (missing tool, bad config) must not count as a pass.
    if [ -n "$reason" ] && ! grep -qF "$reason" "$dir/reports/traceability.md" 2>/dev/null; then
      echo "FAIL: rejected at gate '$expected', but not for the expected reason: '$reason'"
      grep -E "ERROR|GATE FAILED" "$log" | head -5
      return 1
    fi
    echo "OK: rejected at gate '$expected'${reason:+ (${reason})}"
  else
    echo "FAIL: rejected, but not at gate '$expected':"; grep -E "GATE (FAILED|PASSED)" "$log" || tail -30 "$log"
    echo "--- output of gate '$expected':"
    sed -n "/::group::gate ${expected}\$/,/GATE [A-Z]*: ${expected} /p" "$log" | tail -25
    if [ -f "$dir/reports/traceability.md" ]; then
      echo "--- traceability findings:"
      grep -E "\| (FAIL|WARN) \||^- " "$dir/reports/traceability.md" | head -20
    fi
    return 1
  fi
}

case "${1:?usage: run.sh <case>|all-python|all-node|all-java}" in
  all-python) cases=(py-failing-test py-low-coverage py-sast-finding py-untraced-requirement py-scanner-only-auth py-framework-drift
                    py-extra-tests-fail py-verification-bypass py-verification-self-verified py-extra-junit-missing) ;;
  all-node) cases=(node-failing-test node-low-coverage node-sast-finding node-vulnerable-dependency
                  node-untraced-requirement node-scanner-only-auth) ;;
  all-java) cases=(java-failing-test java-low-coverage java-sast-finding java-vulnerable-dependency
                  java-untraced-requirement java-scanner-only-auth) ;;
  *) cases=("$1") ;;
esac
failures=0
for c in "${cases[@]}"; do run_case "$c" || failures=$((failures + 1)); done
echo "Negative tests: ${#cases[@]} run, $failures failed"
[ "$failures" -eq 0 ]
