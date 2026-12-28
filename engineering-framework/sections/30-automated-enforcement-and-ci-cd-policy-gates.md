<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 30 — AUTOMATED ENFORCEMENT AND CI/CD POLICY GATES

Turn rules into automated gates wherever practical. A rule that can be checked by a machine should not depend on memory.

## 30.1 Required automated gates (adapt to the stack)

| Gate | Typical tooling (choose per stack) | Blocks merge? |
|---|---|---|
| Formatting | Prettier, Black, gofmt, rustfmt | Yes |
| Linting | ESLint, Ruff, golangci-lint, Clippy | Yes |
| Type checking | tsc, mypy/pyright | Yes |
| Unit tests + coverage threshold | Project test runner | Yes |
| Integration / contract tests | Project test runner, Pact | Yes (C3+) |
| SAST | Semgrep, CodeQL | Yes on high/critical |
| Secret scanning | Gitleaks, TruffleHog, platform scanning | Yes |
| Dependency / SCA | Dependabot, OSV-Scanner, Trivy, Snyk | Yes on critical; others per SLA (Section 37) |
| IaC scanning | Checkov, tfsec, Trivy | Yes on high/critical |
| Container scanning | Trivy, Grype | Yes on critical |
| License policy | License scanner | Yes on disallowed licenses |
| Architecture rules | Section 32 fitness functions | Yes |
| Commit/PR conventions | Commit linter, PR template check | Warn or block |
| Traceability | Requirement ID present in PR | Warn (C2), block (C3+) |

## 30.2 Branch protection

- Protected default branch; no direct pushes.
- Required status checks from 30.1.
- Required reviews per change class.
- Signed commits where the organization requires them.
- CODEOWNERS for security-sensitive paths.
- **One way into the production branch.** Work lands on an integration branch (for example `staging`, which deploys the staging environment). The production branch accepts only a pull request from that branch, enforced by a CI check on the source branch. Where hosted branch protection is unavailable, a versioned pre-push hook (installed by a setup script in every clone) blocks direct pushes. If merging deploys to production, open and merge that pull request only on the owner's instruction.

## 30.3 Policy as code

Where the platform supports it, express deployment and infrastructure policies as code (for example OPA/Conftest, cloud policy engines) and version them with the repository.

A gate may only be bypassed through the exception process in Section 38.

## 30.4 Executable reference implementation

This repository ships gates that run, not only describe:

- `.github/workflows/reusable-python-quality-gates.yml`, `reusable-node-quality-gates.yml` and `reusable-secret-scan.yml`. Every third-party action in them is pinned to a full commit SHA.
- `.github/workflows/framework-ci.yml`, which runs those gates on every push to `production` against `examples/python-service` and `examples/node-service`.
- `templates/github/workflows/` caller workflows and `templates/github/README.md`, which describe the project conventions the gates expect.

v1.3 adds `reusable-java-quality-gates.yml` and puts the gates in `scripts/gates/<stack>.sh`, so CI and local runs execute identical steps. `scripts/adopt.sh <python|node|java> <dir>` scaffolds a new project from `templates/starters/`. CI runs that scaffold on every push as an adoption test. It also runs `tests/negative/run.sh`, which checks that deliberately broken projects are rejected at the expected gate.

Copy or call these for Python, Node and Java projects. For other stacks, follow the same order of gates (see `templates/github/README.md`).


**Governance is tested too (2.11).** A rule that has never been tested is an assumption. `tests/scripts/test_governance_enforcement.py` runs the real merge-authority, verification and agent-policy commands, against real Git history and a local stand-in for the GitHub API, and proves each bypass is refused: merging a high-impact change without a non-author approval, approving your own change, keeping an approval after "changes requested", a schema change without backup and rollback evidence, skipped, self-issued, stale or builder-edited verification, a changed never-change file, and a hand-deleted Claude Code deny rule. The negative cases `py-verification-bypass` and `py-verification-self-verified` run the full gate pipeline and must be rejected at `independent-verification`. Each control was also broken on purpose once, to confirm its test then fails.
## 30.5 License policy enforcement

- Maintain an allowed and denied licence list in `docs/09-supply-chain/license-policy.md`.
- Check licences in CI from the SBOM or with a licence scanner, and fail the build on denied licences. Unknown licences need review.
- Record approved exceptions (for example a commercial licence) in the exception register.

---
