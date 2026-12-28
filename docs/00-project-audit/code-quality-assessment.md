# Code Quality Assessment

- **Overall rating:** Partial
- **Typecheck (`pnpm typecheck`):** **PASS** (7/7 packages, 2026-12-28).
- **Lint (`pnpm lint`):** **FAIL — 87 problems (38 errors, 49 warnings)** (2026-12-28):
  - `apps/server/src/netting/routes.ts:1309` — `prefer-const` (`savedVoucherId`) [1 error]
  - `demo/scripts/run-demo.mjs:149` — `no-useless-escape` [10 errors]
  - `demo/scripts/seed-staging.mjs:108,341,362` — `no-useless-assignment`, `@typescript-eslint/no-unused-vars` [3 errors]
  - `deploy/scripts/build-client-bundle.mjs:67–70` — `no-regex-spaces` [4 errors]
  - `deploy/windows/backup-run.mjs:110,154,357,496,660` — `no-empty` [5 errors]
  - `deploy/windows/git-backup-lib.mjs:650,660,909` — `no-useless-assignment` [3 errors]
  - `deploy/windows/restore-from-git.mjs:127,167,191,302,465` — `no-empty`, `no-useless-assignment` [5 errors]
  - `deploy/windows/run-server.mjs:407,465,926,929,933,941` — `no-empty` [6 errors]
  - `e2e/offline/offline-login.spec.ts:14` — `@typescript-eslint/no-unused-vars` (`randomDigits`) [1 error]
  - 49 React hooks warnings (`react-hooks/set-state-in-effect`, `react-hooks/preserve-manual-memoization`) in `apps/web/src/`.
- **Format (`pnpm format:check`):** **FAIL — 477 files** need Prettier formatting (2026-12-28).
- **Vendored exclusions (`LW-CI-002`, P1):** `eslint.config.js` and `.prettierignore` do not yet exclude `engineering-framework/`. Add ignores before running lint/format fixes or CI.
- **Debt markers:** `discover.py` found 0 `TODO`/`FIXME`/`HACK` debt markers in code.
