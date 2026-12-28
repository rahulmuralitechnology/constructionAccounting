---
name: existing-project-audit
description: Use when adopting the framework into an existing or partially built repository, or when asked for a project audit, gap analysis or baseline assessment.
---

# Existing / partially built project audit

Follows framework Section 0 (Modes B and C) and `EXISTING_SOFTWARE_PROJECT.md`.

## Steps

1. **Detect mode.** Record the signals (code volume, manifests, history, tests, CI, docs, uncommitted changes) and choose Mode B or C, with a confidence level. Ask the user if the signals conflict.
2. **Discover (read-only).** Run `python3 engineering-framework/scripts/discover.py . --out-json $TMPDIR/discovery.json --out-md $TMPDIR/discovery.md` (outputs outside the project; it refuses to write inside and fails if anything changes). Then read the code for what the inventory cannot show: architecture, data, APIs, auth. Do not modify files.
3. **Baseline.** Run the existing build, tests and scans where possible (the stack gate script gives `reports/traceability.json`). Record actual results, existing failures and flaky tests. Then run `scripts/baseline.py --discovery … [--traceability reports/traceability.json] --out-dir $TMPDIR/baseline`. Anything not measured stays "Unable to verify".
4. **Assess.** Rate each area as Compliant (evidenced), Partial, Not implemented, Not applicable or Unable to verify. Include traceability, CI gates, metrics, AI, data and tenancy, resilience and supply chain.
5. **Mode C only.** Separate verified working parts from unverified or broken parts, and plan to continue from the current state.
6. **Gap analysis.** Review and extend the generated findings (add what only reading the code reveals), then propose them in `docs/00-project-audit/` through a pull request: the baseline is a DRAFT until a reviewer other than its author merges it. Each finding needs an ID, condition, expected condition, risk, priority P0–P4, recommendation, effort and evidence.
7. **Plan.** Produce an incremental adoption roadmap: P0/P1 fixes first, then CLAUDE.md and skills, CI gates, tests and docs.
8. **Stop for approval** before changing application code.
9. **Every later change:** run `scripts/impact.py` on the branch. Use its affected tests, requirements and suggested change class (never lower it) to choose the checks from framework Section 28.2, and preserve existing behaviour with regression tests.

## Never

- Assume the code is poor because docs are missing.
- Delete modules, reset history, replace the stack or rewrite the application without approval.
- Blame existing failures on new changes.
