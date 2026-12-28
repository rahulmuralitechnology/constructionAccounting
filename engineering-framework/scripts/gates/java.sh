#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Java (Maven) quality gates (framework Sections 27, 28, 30). Run from anywhere:
#   scripts/gates/java.sh <app-dir>
# Expects a pom.xml wired like examples/java-service: Spotless check, compile, Surefire JUnit
# XML with requirement IDs in display names, JaCoCo report, SpotBugs + FindSecBugs, CycloneDX.
# Dependency scanning uses Grype on the SBOM: set GRYPE to the grype executable (CI uses
# anchore/scan-action/download-grype). Without GRYPE the dependency gate FAILS unless
# ALLOW_SKIP_SCA=1 is set explicitly (local use only; never in CI).
# Environment: COVERAGE_REQ, SAST_REQ, DEPENDENCY_REQ (see _common.sh), REQUIREMENTS,
# MIN_COVERAGE (90), GRYPE_FAIL_ON (high).
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
cd "${1:-.}"
REQUIREMENTS="$(requirements_file)"
MIN_COVERAGE="${MIN_COVERAGE:-90}"
GRYPE_FAIL_ON="${GRYPE_FAIL_ON:-high}"
rm -rf reports && mkdir -p reports
gate provenance manifest_init
MVN=(mvn -B -ntp -q)

framework_version_gate
# Download dependencies and plugins first, retrying only this network step (never a check).
resolve() {
  local attempt
  # Maven Central can rate-limit shared CI runners (HTTP 429); back off 30s, 60s, 120s.
  for attempt in 1 2 3 4; do
    if "${MVN[@]}" dependency:go-offline spotless:check -DskipTests -Dspotless.check.skip=true; then
      return 0
    fi
    [ "$attempt" -lt 4 ] || break
    echo "Dependency download attempt $attempt failed; retrying in $((15 * 2 ** attempt))s."
    sleep $((15 * 2 ** attempt))
  done
  return 1
}
gate resolve-dependencies resolve
gate format "${MVN[@]}" spotless:check
gate build-and-tests "${MVN[@]}" verify -Dspotbugs.skip=true -Djacoco.haltOnFailure=false
cp target/surefire-reports/TEST-*.xml reports/ 2>/dev/null || true
python3 - <<'PY'
import glob, xml.etree.ElementTree as ET
root = ET.Element("testsuites")
for f in sorted(glob.glob("reports/TEST-*.xml")):
    root.append(ET.parse(f).getroot())
ET.ElementTree(root).write("reports/junit.xml", encoding="utf-8", xml_declaration=True)
PY
cp target/site/jacoco/jacoco.xml reports/jacoco.xml
MAVEN_VERSION="$(tool_version mvn -v)"
record_report build-and-tests "maven surefire" "$MAVEN_VERSION" reports/junit.xml
record_report build-and-tests jacoco "$MAVEN_VERSION" reports/jacoco.xml
gate coverage "${MVN[@]}" jacoco:check -Djacoco.minimum="$(python3 -c "print($MIN_COVERAGE/100)")"
gate sast "${MVN[@]}" spotbugs:check
cp target/spotbugsSarif.json reports/spotbugs.sarif
record_report sast "spotbugs+findsecbugs" "$MAVEN_VERSION" reports/spotbugs.sarif
gate sbom "${MVN[@]}" org.cyclonedx:cyclonedx-maven-plugin:makeAggregateBom
cp target/bom.json reports/sbom.cdx.json
record_report sbom cyclonedx-maven "$MAVEN_VERSION" reports/sbom.cdx.json
sca() {
  if [ -n "${GRYPE:-}" ]; then
    # Inside gate (an `if` context) set -e does not apply: propagate Grype's exit status
    # explicitly, or a vulnerable project would pass this gate.
    "$GRYPE" sbom:reports/sbom.cdx.json -o sarif --file reports/grype.sarif --fail-on "$GRYPE_FAIL_ON" \
      || return 1
    record_report dependencies grype "$(tool_version "$GRYPE" version)" reports/grype.sarif
  elif [ "${ALLOW_SKIP_SCA:-0}" = 1 ]; then
    echo "WARNING: dependency scan SKIPPED (ALLOW_SKIP_SCA=1). Not valid for CI evidence."
    printf '{"version":"2.1.0","runs":[]}' > reports/grype.sarif
    # Recorded as skipped: traceability treats it as a failed report, never a clean scan.
    record_report dependencies grype none reports/grype.sarif skipped
  else
    echo "GRYPE is not set; cannot scan dependencies."; return 1
  fi
}
gate dependencies sca
gate traceability traceability_gate "$REQUIREMENTS" \
  "$COVERAGE_BIND=jacoco:reports/jacoco.xml:$MIN_COVERAGE" \
  "$SAST_BIND=sarif@sast:reports/spotbugs.sarif:error" \
  "$DEPENDENCY_BIND=sarif@dependency_scan:reports/grype.sarif:error"
gate independent-verification independent_verification_gate
echo "ALL GATES PASSED"
