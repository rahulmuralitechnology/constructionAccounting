# End-to-end workflow (2.0)

One framework, two starting points, one way of proving the result. Every step leaves a file a person can review, and every gate is enforced by a script, not by trust in the agent.

## 1. Start

| New project (Mode A) | Existing project (Modes B and C) |
| --- | --- |
| Skill `greenfield-planning`: one prompt → brief, `docs/requirements.yml` (with a profile), ADRs, architecture, `docs/plan.yml` | Skill `existing-project-audit`: `scripts/discover.py` (read-only) → `scripts/baseline.py` → findings and an improvement plan |
| `scripts/plan.py validate` proves every requirement is planned and the order is sound | Nothing changes in the code until the baseline is approved |

**Approval:** a person other than the author merges the planning pull request. The plan's `status` becomes `approved`.

## 2. Build: `autonomous-delivery`

1. `scripts/autopilot.py status` lists what the agent may start. A task is done only when its requirements are VERIFIED. C4 tasks wait for an approval in `docs/approvals.yml`, which CI verifies against the GitHub review (`--verify-approvals`). Production and destructive work is human-only. Three failed attempts escalate to a person.
2. `scripts/impact.py` gives each change its affected tests, requirements and change class (Section 28).
3. The stack gate script runs format, lint, types, SAST, tests, coverage, dependency scan, SBOM and traceability. Every report is bound to the commit by `scripts/evidence_manifest.py`.
4. `scripts/autopilot.py guard` and the `autopilot-guard` workflow block changes that weaken verification.

## 3. Prove

`scripts/traceability.py` decides each requirement's outcome from typed evidence (Section 27.3). The profile decides what blocks. A waiver counts only if a person other than the author approved it in a merged pull request that changed the requirements file (two people for `enterprise-regulated`).

## 4. Release

`scripts/release.py check --version X --plan docs/plan.yml --out docs/releases/X-readiness.md` reports **READY** only when the evidence comes from CI at the release commit, every requirement is VERIFIED or WAIVED with a verified waiver, every plan task is done, and CHANGELOG.md has the entry. A person reviews the record, then tags (signed) and deploys. The tool never does either.

## What the framework does not claim

Implemented controls are evidence for an assessment. They do not establish conformance or certification to any standard (`scripts/standards.py coverage --profile …` states the real coverage).
