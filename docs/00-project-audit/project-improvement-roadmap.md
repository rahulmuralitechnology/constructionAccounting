# Project Improvement Roadmap (Staged Framework Adoption)

**Status:** Approved by the owner (autonomous mode), 2026-12-28 (see `docs/decisions.md` D-005).  
Each stage lands on its own branch and pull request, preserving existing behaviour and never weakening tests or gates.

| Stage | Scope | Addresses | Merge Authority |
| --- | --- | --- | --- |
| **Stage 0 (Done)** | Preserve uncommitted work (PR #2), connect Engineering Framework v2.10.1 (`--stack none`, PR #3), complete baseline audit & decisions log (this PR) | Framework setup, `LW-DOC-002` | PR #3: `approval` (CI/agent policy) |
| **Stage 1 — CI Hygiene, Lint/Format & Secret Scan** | Exclude `engineering-framework/` in `eslint.config.js` & `.prettierignore`; fix 38 ESLint errors & Prettier drift; update `ci.yml` branch to `production` + add `workflow_dispatch`; add pinned `reusable-secret-scan.yml` | `LW-CI-001`, `LW-CI-002`, `LW-QUAL-001`, `LW-SEC-002` (secrets) | `approval` (workflow edit) |
| **Stage 2 — Requirements & Profile** | Create `docs/requirements.yml` (`profile: production-saas`) from existing modules, routes, `ROADMAP.md`, and tests; document disabled tax routes; tag existing tests with requirement IDs and `[evidence:TYPE]` | `BL-REQ-001`, `LW-ARCH-001` | `auto` (docs + test names) |
| **Stage 3 — `pnpm` Monorepo Quality Gates** | Configure Vitest JUnit XML + LCOV reports; wire full framework gate sequence in CI (`framework_check.py`, format, lint, typecheck, Semgrep pinned rules, Vitest JUnit/LCOV, `pnpm audit`, CycloneDX SBOM, `traceability.py --strict`, `verification_gate.py`, evidence bundle + attestation) | `LW-CI-003`, `LW-TEST-001`, `LW-SEC-002` | `approval` (workflow edit) |
| **Stage 4 — P1/P2 Security Fixes & Governance** | Verify Cloudflare Access JWT signature against JWKS (`LW-SEC-001`); add `Content-Security-Policy` header (`LW-SEC-003`); add `SECURITY.md`, `LICENSE`, `.github/dependabot.yml`, `CHANGELOG.md`, migration rehearsal note (`BL-DATA-001`) | `LW-SEC-001`, `LW-SEC-003`, `BL-SEC-001`, `BL-SEC-002`, `BL-LIC-001`, `LW-DOC-001`, `BL-DATA-001` | `approval` (security code) / `auto` (docs) |
| **Stage 5 — Security Review, Rebase PR #2 & Release Readiness** | Run `prompts/security-review.md`, fix findings, rebase/merge PR #2 (`feat/mode-filtered-account-selector`), verify `reports/traceability.json` from CI, run `scripts/release.py check` | `LW-SEC-004`, `LW-SEC-005`, release readiness | Per `merge-authority` |
