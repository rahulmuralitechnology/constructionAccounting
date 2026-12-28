#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Rule tests for the framework's Semgrep rules (v1.5 spec, "Semgrep pinning"):
#  1. the rules match their pinned SHA-256 (templates/semgrep/RULES.sha256);
#  2. every "ruleid:" line in the fixtures is flagged and no "ok:" line is (semgrep --test).
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
(cd "$root/templates/semgrep" && sha256sum --check RULES.sha256)
work="$(mktemp -d)"
for rules in "$root"/templates/semgrep/*.yml; do
  name="$(basename "$rules" .yml)"
  cp "$rules" "$work/"
  cp "$root"/tests/semgrep/"$name".* "$work/"
done
SEMGREP_ENABLE_VERSION_CHECK=0 semgrep --test --metrics off "$work"
