# Existing-project baseline: LedgerWorks (`constructionAccounting`)

**Status:** Approved by the owner (autonomous mode), 2026-12-28 (see `docs/decisions.md` D-005).  
**Mode:** **B — Existing** (established codebase with tests, 98 SQL migrations, production deployment, and Git history).  
**Evidence date:** 2026-12-28 at baseline commit `2b85da0` (framework `2.10.1` connected on PR #3 at `da0abab`).

> Note: `scripts/discover.py` ran after connecting `engineering-framework/`, so its raw counts (336,362 LOC, 281 test files, 18 IDs) include vendored files under `engineering-framework/`. The application-only counts measured immediately before connection were **323,875 LOC** across **703 code files**, **243 test files** (109 Vitest unit test files executed via `pnpm test` + Playwright E2E/other specs), **0 requirement IDs referenced in LedgerWorks tests**, and **0 LedgerWorks test files declaring `[evidence:...]` tags**.

## Baseline Tool Execution Summary (`2026-12-28`)

| Check                   | Command                                                    | Result               | Details                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework version check | `python3 engineering-framework/scripts/framework_check.py` | **PASS**             | `Framework version OK: 2.10.1 at 2bd3b607730c57b8f0ea5c0449b21aeb14f93850`                                                                                                        |
| Typecheck               | `pnpm typecheck`                                           | **PASS**             | 7/7 workspace packages passed (5 cached, 24.8s)                                                                                                                                   |
| Unit tests              | `pnpm test`                                                | **PASS**             | 7/7 workspace packages passed — **109 test files, 707 tests passed, 0 failed** (`domain`: 80/561, `core`: 1/3, `server`: 23/84, `db`: 1/3, `web`: 1/27, `desktop`: 3/29, `ui`: 0) |
| Lint                    | `pnpm lint`                                                | **FAIL**             | **87 problems (38 errors, 49 warnings)** across `apps/server`, `apps/web`, `demo/scripts`, `deploy/scripts`, `deploy/windows`, and `e2e`                                          |
| Format                  | `pnpm format:check`                                        | **FAIL**             | **477 files** need Prettier formatting                                                                                                                                            |
| Build                   | `pnpm build`                                               | **Unable to verify** | Not executed during read-only baseline audit                                                                                                                                      |
| E2E (web / desktop)     | `pnpm e2e:web` / `pnpm e2e:desktop`                        | **Unable to verify** | Invokes `pnpm deploy:up` (Docker); not run against live host                                                                                                                      |
| SAST (Semgrep)          | —                                                          | **Not implemented**  | No Semgrep CI gate configured yet                                                                                                                                                 |
| Dependency audit (SCA)  | —                                                          | **Not implemented**  | No `pnpm audit` gate configured yet                                                                                                                                               |
| Secret scan (Gitleaks)  | —                                                          | **Not implemented**  | No secret-scan workflow configured yet                                                                                                                                            |
| SBOM (CycloneDX)        | —                                                          | **Not implemented**  | No SBOM generation configured yet                                                                                                                                                 |
| Coverage (LCOV)         | —                                                          | **Unable to verify** | Vitest is not configured to emit `reports/lcov.info` or `reports/junit.xml` yet                                                                                                   |

## Area Ratings

| Area                          | Rating                                        | Evidence                                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirements and traceability | Not implemented                               | No `docs/requirements.yml` or `docs/requirements.md`; 0 LedgerWorks test files contain requirement IDs or `[evidence:...]` tags (`ROADMAP.md` tracks 115/115 features manually)                                                                                                                                               |
| Software architecture         | Partial                                       | Clean pnpm monorepo (`apps/*`, `packages/*`), Drizzle ORM, RLS tenant scoping (`withCompany`), fastify plugins; missing OpenAPI spec and ADRs                                                                                                                                                                                 |
| Code quality                  | Partial                                       | TypeScript strict typecheck passes 7/7; `pnpm lint` fails (38 errors, 49 warnings); `pnpm format:check` fails (477 files); `eslint.config.js` and `.prettierignore` do not exclude `engineering-framework/`                                                                                                                   |
| Database quality              | Partial                                       | 98 SQL migrations (`0000`–`0097`), PostgreSQL 17 RLS (`app.company_id`), restricted runtime role `ledgerworks_app`; no migration rehearsal record committed                                                                                                                                                                   |
| API quality                   | Partial                                       | Zod validation on Fastify routes, consistent `ApiErrorBody`; no OpenAPI specification or contract check; 4 tax route groups commented out in `apps/server/src/app.ts`                                                                                                                                                         |
| Security                      | Partial                                       | Strong core auth (Argon2id, SHA-256 hashed sessions, `HttpOnly`/`Secure`/`SameSite=Strict` cookies, email+IP lockout, TOTP AES-256-GCM encryption, single-use GET-only MCP internal nonce); gaps: **unverified JWT signature in `inspectCloudflareAccessJwt`**, missing CSP header, no SAST/SCA/secret scan, no `SECURITY.md` |
| Privacy & data governance     | Partial                                       | Multi-company RLS isolation via transaction-local `set_config('app.company_id', ..., true)`; formal data classification / retention register not documented                                                                                                                                                                   |
| Functional & unit testing     | Compliant (unit run) / Partial (traceability) | 109 unit test files / 707 tests pass (`pnpm test`); no coverage threshold/report (`lcov.info`), no JUnit XML, no requirement IDs                                                                                                                                                                                              |
| Integration & E2E testing     | Unable to verify                              | Playwright specs exist under `e2e/` (`ROADMAP.md` marks 115/115 headed runs passed historically), but not re-executed in this audit or CI                                                                                                                                                                                     |
| Performance & accessibility   | Unable to verify                              | Load-test scripts exist (`apps/server/src/performance/`), MUI accessibility rules documented in `GEMINI.md`; no CI perf/a11y gate measured                                                                                                                                                                                    |
| Dependency management         | Not implemented                               | `pnpm-lock.yaml` committed, no `.github/dependabot.yml` / Renovate, no automated `pnpm audit` gate                                                                                                                                                                                                                            |
| CI/CD                         | Partial                                       | `.github/workflows/ci.yml` targets `branches: [main]` instead of `production`; last CI run failed on `pnpm lint`; `framework-update.yml` & `merge-authority.yml` added in PR #3; framework `node.sh` assumes `npm ci` + `package-lock.json`                                                                                   |
| Monitoring & resilience       | Partial                                       | `/health` endpoint with per-service timeout; encrypted backup/restore scripts (`deploy/windows/`, `backup_runs` table); no SLO doc or DR exercise record                                                                                                                                                                      |
| Documentation                 | Compliant                                     | Rich documentation suite (`README.md`, 29+ docs files, `ROADMAP.md`, architecture/ops/backup/MCP guides); missing `CHANGELOG.md`, `LICENSE`, `SECURITY.md`, ADRs                                                                                                                                                              |
| Supply chain (SBOM / signing) | Not implemented                               | No CycloneDX SBOM, no artifact provenance attestation                                                                                                                                                                                                                                                                         |
| AI/LLM controls               | Partial                                       | Read-only MCP server (`apps/server/src/mcp/`) with SHA-256 hashed Bearer tokens and GET-only internal auth nonce; no AI evaluation suite or formal threat model                                                                                                                                                               |
| Framework adoption            | Compliant (pending PR #3 merge)               | Connected to v2.10.1 (`2bd3b607730c`), `operating_mode: autonomous`, `CLAUDE.md` filled, `AGENTS.md`/`GEMINI.md`/Cursor synced, 9 skills installed                                                                                                                                                                            |

## Prioritised Findings Register (Summary)

Full machine-readable register: [findings.json](./findings.json).

| ID          | Priority | Area            | Summary                                                                                                                               | Effort |
| ----------- | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| LW-SEC-001  | **P1**   | Security        | `inspectCloudflareAccessJwt` decodes claims without verifying JWT signature (CWE-347)                                                 | M      |
| LW-CI-001   | **P1**   | CI/CD           | `.github/workflows/ci.yml` `push` trigger targets `main` instead of default branch `production`                                       | S      |
| LW-QUAL-001 | **P1**   | Code quality    | `pnpm lint` fails with 38 errors (and 49 warnings); `pnpm format:check` fails on 477 files                                            | M      |
| LW-CI-002   | **P1**   | CI/CD           | `eslint.config.js` and `.prettierignore` do not exclude vendored `engineering-framework/`                                             | S      |
| LW-CI-003   | **P1**   | CI/CD           | Framework `scripts/gates/node.sh` assumes `npm ci`/`package-lock.json`, incompatible with `pnpm` monorepo                             | M      |
| LW-SEC-002  | **P2**   | Security        | No secret scan (Gitleaks), SAST (Semgrep), SCA (`pnpm audit`), or SBOM (CycloneDX) in CI                                              | M      |
| BL-REQ-001  | **P2**   | Traceability    | No `docs/requirements.yml`; 0 LedgerWorks tests carry requirement IDs or `[evidence:...]` tags                                        | L      |
| LW-TEST-001 | **P2**   | Testing         | Vitest does not emit `reports/junit.xml` or `reports/lcov.info` for traceability/coverage gates                                       | S      |
| LW-SEC-003  | **P2**   | Security        | No `Content-Security-Policy` header at Caddy or Fastify layer                                                                         | S      |
| BL-DATA-001 | **P2**   | Data            | 98 SQL migrations present with no committed migration rehearsal/rollback record                                                       | M      |
| LW-ARCH-001 | **P2**   | Architecture    | Four tax route modules commented out in `apps/server/src/app.ts` (`// Tax routes hidden while tax is disabled`) — status undocumented | S      |
| BL-API-001  | **P3**   | Architecture    | No OpenAPI specification or CI contract check for Fastify API                                                                         | M      |
| BL-SEC-001  | **P3**   | Supply chain    | No `.github/dependabot.yml` or Renovate configuration                                                                                 | S      |
| BL-SEC-002  | **P3**   | Security        | No `SECURITY.md` vulnerability disclosure policy                                                                                      | S      |
| BL-LIC-001  | **P3**   | Governance      | No `LICENSE` file (or proprietary notice)                                                                                             | S      |
| LW-DOC-001  | **P3**   | Documentation   | No Keep-a-Changelog `CHANGELOG.md` (required by `scripts/release.py`; repo uses `docs/release-notes-and-changelog.md`)                | S      |
| LW-SEC-004  | **P3**   | Security        | `/health` exposes `x-ledgerworks-slot` header (`blue`/`green`)                                                                        | S      |
| LW-SEC-005  | **P3**   | Security        | `/mcp` sets `access-control-allow-origin: *` (acceptable for stateless Bearer API; document/restrict if browser origins known)        | S      |
| LW-DOC-002  | **P3**   | Architecture    | Zero ADRs committed under `docs/`                                                                                                     | S      |
| BL-REPO-001 | **P4**   | Maintainability | Large binary PDF (`docs/deployment-guide/LedgerWorks-Installation-and-Deployment-Guide.pdf`, >1 MB) tracked in Git                    | S      |

## Recommended Engineering Profile

**`production-saas`** (see `engineering-framework/profiles/production-saas.yml`):

- Customer-facing multi-company financial accounting platform with authentication, TOTP MFA, payments, GST/TDS, backups, and external AI/MCP endpoint.
- Enforces `partial_blocking_risks: [high, critical]`, `control_failed_blocking_risks: [high, critical]`, `min_risk: {security: high}`, `approvers_required: 1`, `owner_task_approval: true`.

## Hotspots (Most-Changed Files, Last 12 Months)

Highest regression risk from `scripts/discover.py`:

- `apps/desktop/package.json` (18 changes)
- `apps/desktop/src/offline/local-api.ts` (10 changes)
- `apps/server/src/parties/routes.ts` (9 changes)
- `apps/web/src/api.ts` (8 changes)
- `deploy/scripts/deploy-live.ps1` (8 changes)
- `apps/server/src/bills/routes.ts` (8 changes)
- `apps/server/src/reports/ageing.ts` (8 changes)
