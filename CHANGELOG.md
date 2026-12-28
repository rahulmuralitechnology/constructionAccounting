# Changelog

All notable changes to LedgerWorks are documented here in Keep a Changelog format (compatible with `engineering-framework/scripts/release.py`). Full operational release history is also maintained in [docs/release-notes-and-changelog.md](docs/release-notes-and-changelog.md).

## [Unreleased]

### Added

- Connected Engineering Framework v2.10.1 (`2bd3b607730c57b8f0ea5c0449b21aeb14f93850`) in autonomous mode (PR #3).
- Added Mode B baseline audit pack (`docs/00-project-audit/`) and `docs/decisions.md` (PR #4).
- Added `framework-version` check and pinned Gitleaks `secret-scan` to `.github/workflows/ci.yml` on branch `production` (PR #5).
- Added `docs/requirements.yml` (`production-saas`, 22 requirements) and tagged 41 existing Vitest tests (PR #6).
- Added `pnpm` monorepo quality-gate pipeline (`scripts/quality-gates.sh`, `test:junit`, `audit:json`, CycloneDX 1.5 `sbom`, pinned Semgrep SAST, `traceability.py --strict`, Sigstore attestation) (PR #7).
- Added `SECURITY.md`, `LICENSE`, `.github/dependabot.yml`, `CHANGELOG.md`, `docs/09-data/migration-rehearsal.md`, and `docs/08-security/security-review.md` (PR #9).

### Security

- Removed `rejectUnauthorized: false` in `apps/server/src/performance/load-test.ts` (CWE-295) and added optional `ca` / `LEDGERWORKS_CA_CERT` support (PR #7).
- Remediated 2 critical and 26 high dependency advisories (`cross-spawn >=7.1.1`, `tar >=8.0.2`, `react-router >=8.5.1`, `vite >=8.3.7`) (PR #7).
- Added cryptographic JWKS signature verification (`RS256`/`RS384`/`RS512`/`ES256`/`ES384`) for Cloudflare Access JWT assertions (`LW-SEC-001`, CWE-347) and `Content-Security-Policy` headers in `deploy/Caddyfile` and `apps/server/src/app.ts` (`LW-SEC-003`) (PR #8).

### Fixed

- Resolved all tracked ESLint errors and Prettier formatting drift across the repository (PR #5).
- Refactored 47 non-`child_process` `.exec()` calls (43 `RegExp.exec()` and 4 `node:sqlite` savepoint calls) to resolve Semgrep false positives without weakening SAST rules (PR #7).

## [1.0.28] - 2026-12-28

- Simplified project materials to a single direct site purchase workflow (removed the **Issue to site** tab and **Site stock** table; updated `collectProjectMaterialCostMovements` and `cost-totals.ts` so every site material purchase counts immediately as project cost without double-counting legacy `issue` rows) (`af5ba00`). See [docs/release-notes-and-changelog.md](docs/release-notes-and-changelog.md).

## [1.0.27] - 2026-12-28

- Mode-filtered account selector on customer receipts and supplier payments, direct material purchases with petty cash/cash/bank (`0098_material_direct_amount_and_cash_bank.sql`), and dynamic sub-site merge/fix (`d5bb0a5`). See [docs/release-notes-and-changelog.md](docs/release-notes-and-changelog.md).

## [1.0.26] - 2026-12-26

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.26.0`). See [docs/release-notes-and-changelog.md](docs/release-notes-and-changelog.md).
