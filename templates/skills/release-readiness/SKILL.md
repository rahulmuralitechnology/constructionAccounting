---
name: release-readiness
description: Use when preparing a release or production deployment, or when asked whether a build is ready to ship.
---

# Release readiness

Follows framework Sections 18.1, 21, 21.1, 27.3, 29.4, 29.5, 35, 36 and 41.

Start with `python3 engineering-framework/scripts/release.py check --version <X> --plan docs/plan.yml --out docs/releases/<X>-readiness.md` in CI. It checks the evidence and writes the record, and it reports NOT READY with every blocking reason. Then complete the items it cannot check.

## Checklist (each item needs evidence or N/A with reason)

**Functional**

- [ ] Every requirement in scope is VERIFIED, or WAIVED with an approved, unexpired waiver (traceability report generated). No PARTIAL at high or critical risk.
- [ ] UAT or acceptance criteria signed off.
- [ ] Every roadmap feature in scope is `Completed` with its own acceptance test passed on every target (Section 29.6), and the roadmap agrees with the traceability report.
- [ ] Documentation map rows for every change area in the release are updated (Section 18.1).

**Technical**

- [ ] CI green on the release commit; record the SHA and run link.
- [ ] No open release-blocking defects.
- [ ] Database migrations have a rehearsal record (framework Section 9.2) covering timing, data verification and a rehearsed rollback or restore.
- [ ] No breaking API changes without a new major version, and contract and compatibility checks pass (Section 9.1).

**Security & supply chain**

- [ ] No unresolved critical vulnerabilities; highs fixed or covered by an approved exception.
- [ ] SBOM generated (SPDX/CycloneDX).
- [ ] Artifacts signed and provenance attestation produced; signature verified.
- [ ] Release SBOM registered for monitoring after release (Section 36.1).
- [ ] Traceability matrix generated with `--strict` in CI (not a LOCAL run), with the evidence manifest bound to the release commit attached (Sections 27.3 and 27.4).

**Quality**

- [ ] Performance budgets met on key journeys.
- [ ] Accessibility checked for UI changes, with automated checks and manual assistive-technology testing. Accessibility Conformance Report updated where required (Section 11.7.1).
- [ ] Headed browser verification done for visual changes.

**Operational**

- [ ] `docs/15-release/production-environment.md` read before deploying; deployment run only through its single pipeline; protected state untouched; deployed commit pushed and its SHA recorded (Section 21.1).
- [ ] Deployment authorized by: <name>.
- [ ] Rollout plan defined (canary/percentage/blue-green) with abort criteria based on SLIs.
- [ ] Rollback verified for this release.
- [ ] Monitoring, alerts and SLO dashboards ready; bake period defined.
- [ ] Backups verified by a recent restore test.
- [ ] No exceptions past their expiry date.

**Docs**

- [ ] Release notes, known issues and CHANGELOG updated.

## Verdict

Return **READY**, **READY WITH ACCEPTED RISKS** (list the exception IDs) or **NOT READY** (list the blocking items). Never mark READY while a mandatory gate has failed.
