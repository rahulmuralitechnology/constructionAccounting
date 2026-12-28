# Project Gap Analysis

Summary of gaps between LedgerWorks' current state (`2b85da0`) and Engineering Framework `v2.10.1` (`production-saas` profile). Full structured entries with IDs, risks, priorities, recommendations, efforts, and evidence live in [findings.json](./findings.json) and [baseline.md](./baseline.md).

## Key Gaps by Priority

- **P0 (Critical):** None discovered during read-only baseline inspection.
- **P1 (High):**
  - `LW-SEC-001`: Cryptographic signature verification missing in `inspectCloudflareAccessJwt` (CWE-347).
  - `LW-CI-001`: `.github/workflows/ci.yml` targets `main` instead of `production`.
  - `LW-CI-002`: `eslint.config.js` and `.prettierignore` do not ignore `engineering-framework/`.
  - `LW-QUAL-001`: 38 ESLint errors and 477 Prettier-unformatted files blocking CI.
  - `LW-CI-003`: Framework's default `node.sh` assumes `npm`, requiring a `pnpm` monorepo CI gate pipeline.
- **P2 (Medium):**
  - `LW-SEC-002`: No Gitleaks, Semgrep, `pnpm audit`, or CycloneDX SBOM in CI.
  - `BL-REQ-001`: Missing `docs/requirements.yml` and requirement/evidence tags on LedgerWorks tests.
  - `LW-TEST-001`: Missing Vitest JUnit XML and LCOV reports.
  - `LW-SEC-003`: Missing `Content-Security-Policy` header.
  - `BL-DATA-001`: No committed database migration rehearsal/rollback record.
  - `LW-ARCH-001`: Undocumented disabled tax route registrations in `apps/server/src/app.ts`.
- **P3/P4 (Low/Optional):**
  - `BL-API-001` (OpenAPI), `BL-SEC-001` (Dependabot), `BL-SEC-002` (`SECURITY.md`), `BL-LIC-001` (`LICENSE`), `LW-DOC-001` (`CHANGELOG.md`), `LW-SEC-004` (`x-ledgerworks-slot` header), `LW-SEC-005` (`/mcp` wildcard CORS note), `LW-DOC-002` (ADRs), `BL-REPO-001` (>1 MB PDF).
