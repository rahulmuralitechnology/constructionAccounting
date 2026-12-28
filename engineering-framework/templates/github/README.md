# CI gates, evidence and adoption (framework Section 30)

These gates are **executed, not just described**. On every push, this repository's CI (`.github/workflows/framework-ci.yml`) does the following:

1. Runs the reusable gates on `examples/python-service`, `examples/node-service` and `examples/java-service`, then signs and verifies each evidence bundle.
2. Scaffolds a brand-new project per stack with `scripts/adopt.sh` and runs that project's own gates. This is the adoption test.
3. Runs `tests/negative/run.sh`. Deliberately broken projects (a failing test, low coverage, a SAST finding, an untraced requirement) must be rejected at the named gate.
4. Unit-tests the traceability and evidence scripts.

## Quick start

Paste [CLAUDE_CODE_SETUP_PROMPT.md](../../CLAUDE_CODE_SETUP_PROMPT.md) into Claude Code at your project's root. It scaffolds a new project or connects an existing one, pins everything to one framework commit and runs the gates. To add these gates to an existing project in stages, paste [prompts/adopt-quality-gates.md](../../prompts/adopt-quality-gates.md). Every other process: [prompts/README.md](../../prompts/README.md).

(Underneath, the prompts run `scripts/adopt.sh` or `scripts/connect.sh` from an up-to-date `production` clone, then `engineering-framework/scripts/gates/<stack>.sh`.)

## Framework updates (Section 45.2)

| Piece | Role |
|---|---|
| `.engineering-framework.json` | Records the framework version and the exact commit the project uses. |
| `engineering-framework/` | The vendored framework (Git subtree). Never edit it in the project. |
| `framework-version` gate | Fails unless the manifest and the subtree agree, and every workflow pin names the manifest's `workflow_commit`. |
| `.github/workflows/framework-update.yml` | Runs daily (and on demand) and calls `reusable-framework-update.yml`. |

When `production` moves, the update workflow merges the new commit into the subtree and updates the manifest. It repins the workflows (`workflow_commit`) only when the framework's reusable workflows changed.

**Automatic merge, no token or setting (2.7).** For a non-breaking update that changes no workflow file, the workflow pushes `automation/framework-update` with the default `GITHUB_TOKEN`, starts `ci.yml` on it (`workflow_dispatch`), waits, and merges into the default branch only if CI passed. It then starts `ci.yml` on the default branch and closes any open update issue. Turn it off with `auto-merge: off` in `framework-update.yml`.

**Otherwise** (breaking update, workflow files must change, CI failed, merge conflict, or branch rules block the push) it opens one issue with the reason and the migration report, labelled `framework-update` (plus `breaking-change` for major versions or "Breaking" changelog sections), and [START_HERE_PROMPT.md](../../START_HERE_PROMPT.md) applies it with the developer's `gh` login. Projects connected before 2.7 need that once: the update that installs 2.7 changes workflow files, and also adds `workflow_dispatch` to `ci.yml` and `actions: write` to `framework-update.yml`, so later updates merge automatically. Optionally, the `FRAMEWORK_UPDATE_TOKEN` secret (fine-grained token or GitHub App, Contents, Pull requests and Workflows read/write) makes the workflow open the update pull request itself: see [prompts/enable-automatic-updates.md](../../prompts/enable-automatic-updates.md).

Releases of the framework follow Semantic Versioning. `VERSION` must match the newest CHANGELOG entry, and CI checks this.

## Files

| File | Purpose |
|---|---|
| `scripts/gates/python.sh`, `node.sh`, `java.sh` | The gates, in order. The first failure stops the run with `GATE FAILED: <name>`. |
| `.github/workflows/reusable-{python,node,java}-quality-gates.yml` | Runs the gate script, then builds, attests and verifies the evidence bundle and uploads it. |
| `.github/workflows/reusable-secret-scan.yml` | Gitleaks over the full Git history. |
| `templates/github/workflows/{python,node,java}-ci.yml` | Caller workflows; `adopt.sh` copies the matching one. |
| `templates/starters/{python,node,java}` | Minimal conforming projects that `adopt.sh` scaffolds from. |
| `scripts/traceability.py` | Traceability gate based on parsed evidence (see below). |
| `scripts/evidence_bundle.py` | Writes the manifest, hashes, run metadata and zip. |

Every third-party action is pinned to a full commit SHA, with its release tag in a comment.

## Gate order per stack

| Stack | Gates |
|---|---|
| Python | install (optional) → format (ruff) → lint (ruff) → types (mypy) → SAST (Bandit) → tests (pytest) → coverage → dependencies (pip-audit) → SBOM (CycloneDX) → traceability |
| Node | install (npm ci) → format → lint → types → tests (+coverage) → dependencies (npm audit) → SBOM (npm sbom) → traceability |
| Java | format (Spotless/google-java-format) → build and tests (Maven, JUnit 5) → coverage (JaCoCo) → SAST (SpotBugs + FindSecBugs) → SBOM (CycloneDX) → dependencies (Grype on the SBOM) → traceability |

## What the traceability gate checks

`traceability.py --strict` reads `docs/requirements.yml` (or a legacy `docs/requirements.md`) and the JUnit XML, and **parses** each gate report. With `requirements.yml`, a requirement is VERIFIED only when every evidence type it declares as mandatory has passed; scanner reports never stand in for tests. Full rules: `scripts/traceability.py --help` and `docs/specs/v1.5-technical-specification.md`.

| Evidence kind | Passes only if |
|---|---|
| `cobertura`, `lcov`, `jacoco` | Line coverage ≥ the threshold. |
| `bandit` | No finding at or above the level (default MEDIUM). |
| `pip-audit` | No dependency has a known vulnerability. |
| `npm-audit` | No vulnerability at or above the level (default high). |
| `sarif` | No result at or above the level (default error). |
| `file` | Never passes on its own. It only produces EVIDENCE LINKED. |

Each requirement gets one outcome:

- **GATE-VERIFIED:** linked tests or parsed gates passed.
- **EVIDENCE LINKED:** only unparsed files are linked.
- **FAILED:** a linked test or gate failed.
- **NO EVIDENCE:** nothing is linked.

The gate fails on FAILED, NO EVIDENCE or IDs that are referenced but not defined. Add `--require-gate` to also reject EVIDENCE LINKED. A missing or malformed report fails its gate.

**GATE-VERIFIED is evidence for one run, not proof of correctness.** Reviewers still judge whether the linked checks really exercise the requirement.

## Signed evidence

Each reusable workflow produces `evidence-out/evidence-bundle.zip`, containing the reports and `manifest.json`. It then does two things:

1. **Attests** the zip with `actions/attest` (Sigstore-signed SLSA build provenance), which needs `id-token: write` and `attestations: write`.
2. **Verifies** it in the same job with `gh attestation verify`, and saves the result as `attestation-verification.json`.

To verify a downloaded bundle, paste [prompts/verify-evidence.md](../../prompts/verify-evidence.md) into Claude Code (it runs `gh attestation verify` and checks the manifest against the commit).

The attestation proves which repository, workflow and commit produced the bundle. `manifest.json` also records `github.actor` under `unverified_metadata`, because it is the account the CI platform reports, not a verified human identity. Private repositories need a GitHub plan that supports attestations for them. Otherwise set `attest: false`, and the bundle is still hashed but unsigned.

## Project conventions

- **All stacks:** `docs/requirements.yml` lists the requirements and the evidence each needs (see `docs/requirements.example.yml`; validate with `scripts/requirements_model.py`). Coverage, SAST and dependency reports link only to requirements whose `verification` lists their type (`coverage`, `sast`, `dependency_scan`), so there is no implicit `SEC-001`. Override with `COVERAGE_REQ`, `SAST_REQ` and `DEPENDENCY_REQ`. A report no requirement lists still runs and still fails the gate if it fails.
- **Evidence types for tests:** Python uses `@pytest.mark.evidence("integration_test")` (or a module-level `pytestmark`). Untyped tests count as `unit_test` at low/medium risk and as no evidence at high/critical risk.
- **Legacy:** a `docs/requirements.md` table still works with the v1.4.3 rules (`NFR-001` coverage, `SEC-001` security, `SECURITY_REQ` honoured) and prints a deprecation warning.
- **Python:**
  - `pyproject.toml` configures ruff, mypy (`files`), pytest and coverage.
  - `requirements-dev.txt` pins the tools.
  - Source code is in `src/`.
  - Tests use `@pytest.mark.req("FR-001")` with the starter's `conftest.py`.
- **Node:**
  - `package-lock.json` is committed.
  - npm scripts are defined for `format:check`, `lint`, `typecheck` and `test`. The `test` script writes `reports/junit.xml` and `reports/lcov.info`.
  - npm scripts `audit` and `sbom` are also defined.
  - Test titles contain `[FR-001]`.
- **Java:**
  - Maven, configured like `templates/starters/java/pom.xml`.
  - `@DisplayName("[FR-001] ...")` on tests, with Surefire set to use display names in its XML.
  - Grype is provided via `GRYPE`. Locally, `ALLOW_SKIP_SCA=1` skips that gate with a loud warning; never use it in CI.

## Other stacks

Write `scripts/gates/<stack>.sh` with the same order: install, then static checks and SAST, then tests and coverage, then dependency scan, SBOM and `traceability.py --strict`. Then add a starter and a negative case.
