<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 27 — EVIDENCE-BASED ENGINEERING AND TRACEABILITY

Every quality, security or compliance claim must be backed by evidence that a reviewer can locate and re-check.

## 27.1 Acceptable evidence

- Test reports and CI run links (with commit SHA).
- Scan outputs (SAST, SCA, secrets, container, IaC) with tool name and version.
- Architecture Decision Records.
- Review records (pull request approvals, review comments).
- Approval records for gates and exceptions.
- Logs, dashboards or screenshots from the environment where verification ran.
- Signed build provenance and SBOMs.

A statement such as "tested" or "secure" without an evidence reference is treated as **unverified**.

## 27.2 Requirement identifiers

Use stable identifiers and carry them through the lifecycle:

| Artifact | Identifier format (example) |
|---|---|
| Business requirement | BR-001 |
| Functional requirement | FR-001 |
| Non-functional requirement | NFR-001 |
| Security requirement | SEC-001 |
| AI/model requirement | AI-001 |
| Defect | DEF-001 |
| Risk | RISK-001 |
| Exception | EXC-001 |
| Architecture decision | ADR-0001 |

## 27.3 Automated traceability

- Reference requirement IDs in branch names or commit messages (for example `feat(FR-012): ...`).
- Reference requirement IDs in pull request descriptions.
- Tag tests with the requirement IDs they verify (test names, annotations, markers or tags supported by the test framework).
- Link defects to the requirement and test that exposed them.
- Generate `requirements-traceability-matrix.md` from these links by script where practical instead of maintaining it by hand.
- At release, produce a traceability report: requirement → code change → test → result → release version.

A requirement with no linked passing test is reported as **not verified**, not as complete.

### 27.3.1 Requirement contracts (v1.5)

Each requirement declares the evidence that verifies it, in `docs/requirements.yml` (schema: `schemas/requirements.schema.json`; validator: `scripts/requirements_model.py`; example: `docs/requirements.example.yml`):

- `risk`: low, medium, high or critical. Required.
- `verification.required`: evidence types that must all pass. `any_of`: groups in which at least one type must pass. `supporting`: evidence that is reported but can never verify.
- Without `required` or `any_of`, the category default applies: BR acceptance_test or e2e_test; FR unit_test or integration_test; SEC integration_test or security_test; AI evaluation; DEF regression_test. NFR has no default and must be declared.
- Evidence types: verification (unit_test, integration_test, functional_test, e2e_test, regression_test, security_test, acceptance_test, evaluation), technical (coverage, sast, dependency_scan, secret_scan, performance_test) and governance (document, approval, adr). Governance evidence never verifies.
- A scanner verifies only a requirement that lists its type as required (for example "no known vulnerable dependencies" requires `dependency_scan`). Never list a scanner as the required evidence for authentication, authorization, session handling, cryptography or audit logging. Those need tests.
- `enforcement.waiver` (justification, owner, approved_by, expires, review_by) can cover missing evidence, never failed evidence.

### 27.3.1a Engineering profiles (v1.7)

`requirements.yml` may name a profile from `profiles/`: `standard`, `production-saas`, `enterprise-regulated` or `ai-llm`. The profile's policy is enforced, not advisory: `partial_blocking_risks` and `control_failed_blocking_risks` decide which risks make PARTIAL and CONTROL-FAILED fail the gate (high and critical always do), and `min_risk` rejects requirements rated below the profile's floor for their category. Each profile also lists the standards it relies on; `scripts/standards.py coverage --profile NAME` reports, from `standards/registry.yml`, which of them are enforced by automated controls, which partly, and which are reference-only. Implemented controls are evidence for an assessment, never conformance or certification.

### 27.3.2 Reference implementation

`scripts/traceability.py` builds the matrix from any test runner's JUnit XML and from **parsed** gate reports. Tests declare their evidence type with a JUnit property `evidence_type` (pytest: `@pytest.mark.evidence("integration_test")`) or a tag in the test name, `[evidence:integration_test]`. Reports are passed as `--evidence ID=KIND[@TYPE]:PATH[:PARAM]`, and `ID=AUTO` links a report only to requirements whose contract lists its type. Each requirement gets one outcome, first match wins:

- **FAILED:** linked verification evidence failed. A passing test never masks a failing one.
- **VERIFIED:** every required type and every any_of group has passing evidence.
- **WAIVED:** the contract is unmet, but a valid waiver covers the missing evidence. Never counted as verified.
- **PARTIAL:** some evidence passed, but a required type is missing.
- **NO EVIDENCE:** nothing passed.

Failed supporting evidence sets the **CONTROL-FAILED** flag without changing the outcome. With `--strict`, the gate fails on FAILED, NO EVIDENCE, configuration errors, undefined IDs and expired waivers, and on PARTIAL or CONTROL-FAILED at high or critical risk (warnings at low or medium).

Every report must be listed in the run's evidence manifest (`scripts/evidence_manifest.py`) with a matching SHA-256, written during the run by a tool that actually ran, at the commit being evaluated. Otherwise it fails. A missing or malformed report fails its gate.

VERIFIED is evidence for one run at one commit, not proof of correctness. Reviewers still judge whether the linked tests really exercise the requirement.

Projects with a v1.4.x `docs/requirements.md` table keep the v1.4.3 rules and labels (GATE-VERIFIED, EVIDENCE LINKED) with a deprecation warning. `scripts/migrate_requirements.py` converts the table and flags every decision it cannot make for review. Markdown support continues until at least 3.0; the exact end is an open decision.

## 27.4 Evidence store

Keep evidence in `docs/evidence/` (or link to the CI system's retained artifacts) organized by release or gate. Never fabricate, back-date or edit evidence after the fact.

Reference implementation: `scripts/evidence_bundle.py` writes `manifest.json` (file hashes, tool versions, run metadata) and `evidence-bundle.zip`. The reusable workflows sign the zip with a GitHub artifact attestation (Sigstore, SLSA provenance) and verify it with `gh attestation verify`. The attestation binds the bundle to the repository, workflow and commit. The triggering account (`github.actor`) is recorded only as unverified metadata, because an attestation does not prove a person's identity.

---
