# Existing Project Overview — LedgerWorks

- **Repository:** `rahulmuralitechnology/constructionAccounting` (default branch `production`, public)
- **Framework mode:** **B — Existing** (established codebase with tests, CI, migrations, and live Windows production deployment)
- **Application purpose:** Multi-company Indian construction accounting, project costing, GST/TDS compliance, banking, and consolidation platform delivered as a web app, offline-capable Windows Electron desktop app, and on-premise server.
- **Scale (application only, excluding vendored `engineering-framework/`):**
  - 1,026 files, 703 code files, **323,875 lines of code**
  - TypeScript: 681 files (316,094 lines), JavaScript: 22 files (7,781 lines), SQL: 98 files (6,208 lines), Shell: 7 files, HTML: 1 file
  - 243 test files (109 Vitest unit test files passing 707 tests; remainder Playwright E2E/other specs)
  - 28 commits on `production` (2026-12-15 to 2026-12-26) by 2 contributors
- **Pre-existing uncommitted work:** 18 modified files implementing a mode-filtered account selector for receipts and payments — safely preserved on PR #2 (`feat/mode-filtered-account-selector`).
- **Existing roadmap:** `ROADMAP.md` lists 115/115 features across Phases 0–9 marked completed via headed Playwright runs.
- **Live deployment model:** Native Windows blue-green stack (Caddy `:8080`, `blue` `:3001`, `green` `:3002`, supervisor `127.0.0.1:48081`, PostgreSQL 17, SeaweedFS S3, NSIS desktop auto-updates), plus optional Docker Compose stack for dev/Linux/CI. Never run deployment commands from framework automation.
