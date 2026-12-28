# Technical Debt Register

| ID | Priority | Item | Evidence | Target Stage |
| --- | --- | --- | --- | --- |
| TD-001 | P1 | 38 ESLint errors + 49 React hooks warnings + 477 Prettier-unformatted files | `pnpm lint`, `pnpm format:check` (2026-12-28) | Stage 1 (lint errors & Prettier first; hooks warnings tracked separately) |
| TD-002 | P1 | `eslint.config.js` & `.prettierignore` missing `engineering-framework/` exclusion | `eslint.config.js:8-15`, `.prettierignore:1-7` | Stage 1 |
| TD-003 | P1 | `ci.yml` targets `main` instead of `production`; no `workflow_dispatch` | `.github/workflows/ci.yml:5` | Stage 1 |
| TD-004 | P1 | `scripts/gates/node.sh` assumes `npm ci` + `package-lock.json` (repo uses `pnpm`) | `pnpm-lock.yaml`, `engineering-framework/scripts/gates/node.sh` | Stage 3 |
| TD-005 | P2 | Vitest lacks JUnit XML & LCOV coverage reporters | `apps/*/package.json`, `packages/*/package.json` | Stage 2/3 |
| TD-006 | P2 | Four tax route modules commented out without documented ADR/feature flag | `apps/server/src/app.ts:42,48-50,173-175,187` | Stage 2 |
| TD-007 | P3 | Missing OpenAPI contract, `CHANGELOG.md`, `SECURITY.md`, `LICENSE`, `.github/dependabot.yml` | Repository root & `docs/` | Stage 4 |
| TD-008 | P4 | Large PDF (`docs/deployment-guide/LedgerWorks-Installation-and-Deployment-Guide.pdf`, >1 MB) in Git | `scripts/discover.py` | Optional cleanup |
