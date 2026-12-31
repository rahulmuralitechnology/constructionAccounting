# LedgerWorks Developer Architecture & API Map

Technical handbook for engineers working on the **LedgerWorks** monorepo (`apps/*`, `packages/*`, `deploy/`, and `e2e/`).

---

## 1. Monorepo Structure

| Path              | Package / Purpose                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | React + Vite + React Router + MUI web frontend (served by Caddy in production and reused inside Electron).                                                                                  |
| `apps/server`     | Fastify API server + Drizzle ORM + CLI (`dist/cli.js`) + DB seed/migration runner (`dist/seed.js`).                                                                                         |
| `apps/desktop`    | Electron offline-capable Windows client with encrypted local SQLite store, sync worker, and SHA-512 auto-updater.                                                                           |
| `packages/core`   | Shared API error codes/types (`ApiErrorCode`, `ApiErrorBody`), auth headers, and utility primitives.                                                                                        |
| `packages/db`     | Drizzle schema, UUIDv7 helper, PostgreSQL RLS policies, and SQL migrations (`0000`–`0098`).                                                                                                 |
| `packages/domain` | Pure business rules, validators, GST/TDS calculators, reporting math, permissions, help guides, and TypeScript DTOs.                                                                        |
| `packages/ui`     | Shared MUI theme (`packages/ui/src/theme.ts`), `AppThemeProvider`, and reusable UI components exported from `packages/ui/src/index.ts`.                                                     |
| `deploy/`         | Docker Compose production/dev stack (`docker-compose.yml`, `Caddyfile`), Linux scripts (`deploy/scripts/`), and Windows native blue-green + Git backup/restore scripts (`deploy/windows/`). |
| `e2e/`            | Playwright end-to-end specs for web, desktop, operations, and full-flow application testing (`e2e/full-flow/`).                                                                             |
| `scripts/`        | Documentation portal and E2E helper runners (`run-e2e-full-flow.mjs`, `build-user-guide-portal.mjs`).                                                                                       |

---

## 2. Frontend Architecture & UI Standards (`apps/web`, `packages/ui`)

All UI in LedgerWorks follows the mandatory rules in [GEMINI.md](../GEMINI.md):

- Built exclusively with **MUI** (`@mui/material`, `@mui/icons-material`, `@mui/x-data-grid`, `@mui/x-date-pickers` with `AdapterDayjs` and `en-IN` locale).
- No Tailwind classes or ad-hoc CSS files; use `sx`, `styled()`, and theme tokens from `packages/ui/src/theme.ts`.
- All monetary values are stored and calculated in **integer paise** and formatted as right-aligned INR strings using the shared formatter.
- Accessibility conventions for Playwright: every `TextField` has a `label`, icon-only buttons have `aria-label`, and every page renders one `h1`.
- Sidebar navigation is centralized in `apps/web/src/layout/AppLayout.tsx` (supports collapsible groups and Simple Sidebar mode).
- Client network & session resilience (`apps/web/src/networkResilience.ts`, `api.ts`, `session.ts`, `main.tsx`, `layout/AppLayout.tsx`, `pages/ErrorPage.tsx`):
  - Idempotent `GET` requests (excluding `/health`, which returns structured `503` bodies) automatically retry up to 2 times (`300ms`, `900ms` abort-aware backoff) on `502`/`503`/`504` or transient network `TypeError`s. Non-`GET` mutations are never auto-retried.
  - `AppLayout.tsx` sends an activity-aware `GET /auth/session` keep-alive ping at most once every 5 minutes while the tab is visible, online, and the user interacted within the last 5 minutes. Genuinely idle users receive zero pings so the server's 30-minute idle timeout remains enforced.
  - Route loaders in `main.tsx` await `requireSession()` sequentially before fetching company resources so expired sessions redirect deterministically.
  - A cooldown-guarded `vite:preloadError` listener and `ErrorPage.tsx` stale-chunk check auto-reload once after deployments; `ErrorPage.tsx` redirects `401` responses via `resolveAuthRedirectPath`, preserves `403`/`404` messaging, and displays concise diagnostics with **Try again**, **Go back**, and **Go to home** actions for genuine network/5xx errors.

---

## 3. Backend API Modules (`apps/server/src/`)

Fastify registers routes inside `apps/server/src/app.ts` connecting to PostgreSQL as the restricted RLS role **`ledgerworks_app`**.

| Domain Area                          | Modules (`apps/server/src/*`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Auth, Security & Sessions**        | `auth/` (login, lockout, logout, password reset, TOTP MFA, device deregistration checks), `users/`, `devices/`, `audit/`, `notifications/`, `search/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Company & Group Oversight**        | `companies/`, `financial-years/`, `periods/`, `group/` (account mapping, consolidation, consolidated cash flow, inter-company, owner dashboard, group cash position)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Core Accounting**                  | `chart/`, `ledgers/` (optional `registerBankAccount`/`bankAccountType` on `POST /c/:companyId/ledgers`; exact delete blocker diagnostics for posted/draft vouchers, opening balances, petty cash funds, bank accounts, and FK tables; `GET /c/:companyId/ledgers/:ledgerId` includes `linkedBankAccount` and `linkedPettyCashFunds` for one-click cross-navigation; `LedgerStatement` includes `recordedOpeningBalancePaise`, `priorPostedEntryCount`, `earliestPostedDate`, `draftEntryCount`), `dimensions/`, `opening-balances/`, `vouchers/` (including audited posted voucher mutation, `backfill-party-lines`, and workflow guardrails on `/vouchers/new`) |
| **Contacts, Payables & Receivables** | `parties/` (shared non-client contacts, documents, duplicate detection, smart delete), `netting/`, `bills/` (`GET /c/:companyId/bills` enriches `sourceKind` and `sourceProjectId` for auto-created Labour/Materials/Equipment bills with clickable badges on Purchase Bills; `?status=draft` filter), `recurring-bills/`, `payments/` (supplier advances), `invoices/` (`?status=draft` filter), `billable-costs/`, `receipts/` |
| **Expenses & Petty Cash**            | `expenses/`, `claims/`, `advances/`, `reimbursements/`, `petty-cash/` (imprest enhancements; optional `createLedger: true` on `POST /c/:companyId/petty-cash` creates/reuses a dedicated `Cash-in-Hand` asset ledger in one step and auto-registers its linked `petty_cash` row in `bank_accounts`; `DELETE /c/:companyId/petty-cash/:fundId?deleteAccount=true` removes unused funds and cleans up any unreferenced linked `bank_accounts` row and ledger in a savepoint) |
| **Construction Projects**            | `projects/` (budgets, variations, milestones, agreed-rate, period billing + edit lock, labour attendance + OT + auto-post, equipment hire + readings + auto-post, materials direct-purchase workflow + auto-post via `collectProjectMaterialCostMovements` with legacy-issue non-double-counting, profitability; advisory-locked idempotent `resolveOptionalProjectSiteInTx` preventing duplicate `-MAIN-2/3/4` auto-sites; `DELETE /c/:companyId/projects/:projectId/sites/:siteId` with optional `reassignToSiteId` dynamically discovering all foreign-key columns referencing `public.dimension_values` via `pg_constraint`—no hardcoded table list—and reassigning non-empty tables under transaction-scoped `app.allow_posted_voucher_mutation = 'true'`) |
| **Banking, Tax & Reports**           | `banking/` (statement import, reconciliation, cheque register; `listBankAccountsInTx` dynamically syncs missing `petty_cash` rows via `syncMissingPettyCashBankAccountsInTx` for active petty cash funds and non-zero/posted petty cash ledgers; `GET /c/:companyId/cash-position` includes `unclearedChequeCount` for unreconciled cheque hints; `DELETE /c/:companyId/bank-accounts/:accountId?deleteLedger=true` removes unused linked petty cash funds and ledger in a savepoint and reports exact voucher/opening-balance blockers; `/banking` reads `?status=`/`?type=` filters and Cash Position exposes direct **Transfer funds** and inactive-accounts link), `tax/` (GST codes, TDS sections, tax reports), `reports/` (TB, GL with `This month`/`This FY`/`All dates` quick presets and `Show from` link on both Ledger & GL pages, P&L, Balance Sheet, Cash Flow, Ageing, Receivable/Payable Summary), `import/`, `documents/`, `attachments/`, `performance/` |
| **Operations, Sync & AI**            | `sync/` (offline desktop sync queue), `operations/backups.ts` (`/admin/backups`, `/verify`, `/git-branches`, `/restore-git`), `operations/updates.ts` (`/updates/*`, `/admin/desktop-updates`), `operations/remote-access.ts`, `mcp/` (`/api/mcp`, token CRUD, read-only tool catalog)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

---

## 4. Database Schema & Key Migration Milestones (`packages/db/migrations/`)

LedgerWorks uses **100 SQL migrations** (`0000`–`0099`) with PostgreSQL 17 row-level security (`app.company_id`):

| Migration                                                                           | Milestone                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0081_backup_runs.sql`                                                              | Adds `backup_runs` telemetry table powering `/backups`.                                                                                                                                                                                  |
| `0084_two_roles_and_edit_requests.sql`                                              | Consolidates company roles to the streamlined two-role model (**Owner** + **Accountant**) and introduces `edit_requests`.                                                                                                                |
| `0085_petty_cash_imprest_enhancements.sql`                                          | Imprest float enhancements and petty cash controls.                                                                                                                                                                                      |
| `0086_project_period_billing.sql` & `0088_period_statement_details.sql`             | Adds project period billing invoices and detailed period statements.                                                                                                                                                                     |
| `0087_labour_attendance_bill_line_sync.sql` & `0090_labour_attendance_ot_hours.sql` | Syncs labour attendance (including OT hours) directly with contractor bills.                                                                                                                                                             |
| `0089_shared_non_client_parties.sql`                                                | Shares non-client contacts across companies cleanly.                                                                                                                                                                                     |
| `0091_remove_approvals.sql` & `0092_remove_device_approvals.sql`                    | Removes pre-posting approval queues (`draft` → `posted`) and auto-approves desktop device registrations (`D01+` prefixes).                                                                                                               |
| `0093_supplier_payment_advances.sql`                                                | Supports manual additional advance payments and bill adjustments.                                                                                                                                                                        |
| `0094_bill_line_client_optional.sql`                                                | Makes client selection optional on bill lines.                                                                                                                                                                                           |
| `0095_period_bill_edit_lock.sql`                                                    | Locks posted period bills against direct edits unless unlocked by the Owner.                                                                                                                                                             |
| `0096_allow_audited_posted_voucher_mutation.sql`                                    | Enables audited edit/delete of standalone posted vouchers with reversal cleanup.                                                                                                                                                         |
| `0097_equipment_hire_readings.sql`                                                  | Tracks opening/closing meter readings on equipment hire entries.                                                                                                                                                                         |
| `0098_material_direct_amount_and_cash_bank.sql`                                     | Allows direct/lump-sum material purchases (`quantity_milli >= 0`), billable receipts, and direct payment links (`paid_from_ledger_id`, `petty_cash_fund_id`, `petty_cash_entry_id`, `voucher_id`) with client-safe billing descriptions. |
| `0099_supplier_payment_project_billable.sql`                                        | Adds optional `project_id`, `is_billable`, and `billed_invoice_id` to `supplier_payments` (plus `'supplier_payment'` in `invoice_period_items_source_type_valid`) so tagged site/advance payments flow directly into Billable Costs and Project Period Billing. |

---

## 5. Desktop Offline Architecture (`apps/desktop`)

- **Local Storage:** Encrypted SQLite database storing synced company records, offline drafts/vouchers, and queued attachments.
- **Device Identity:** Auto-approved on registration with a unique two-character voucher number prefix (`D01`, `D02`, …) to guarantee zero offline number collisions. Owners retain remote **Revoke / Wipe** control (`403 DEVICE_DEREGISTERED`).
- **Connectivity & Failover:** Prefers Office LAN first and automatically fails over to Tailscale (`LEDGERWORKS_SERVER_TAILSCALE`). Supports ngrok free-tier header (`ngrok-skip-browser-warning`).
- **Auto-Updater (`apps/desktop/src/auto-updater.ts`):** Polls `/updates/latest.yml`, verifies SHA-512 installer digests, and upgrades silently via NSIS (`--updated /S`).

---

## 6. Build, Lint & Testing Commands

> **Windows Host Rule:** Run all `pnpm` and `node --test` commands via **Windows PowerShell (`winps`)**, not Linux `pnpm` in WSL `/mnt/c/`.

```sh
# Workspace quality checks
pnpm typecheck
pnpm test
pnpm lint
pnpm build

# Windows deployment & Git backup/restore helper unit tests
node --test deploy/windows/git-backup-lib.test.mjs deploy/windows/blue-green-lib.test.mjs

# End-to-end Playwright suites (headed runs required before marking ROADMAP items complete)
pnpm e2e:web
pnpm e2e:desktop
pnpm e2e:headed:web <spec>
pnpm e2e:headed:desktop <spec>
pnpm e2e:full-flow
```

---

## 7. Related Documentation

- [Live Windows Deployment & Blue-Green Ops](./windows-live-deployment.md)
- [Backup & Recovery Guide](./backup-and-recovery.md)
- [AI & MCP Integration Guide](./ai-mcp-integration.md)
- [Release Notes & Changelog](./release-notes-and-changelog.md)
- [Deployment Guide (Docker / Linux)](./deployment-guide/README.md)
- [Customer User Manual](./user-manual/README.md)
