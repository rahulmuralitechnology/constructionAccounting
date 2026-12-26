# LedgerWorks — agent rules

These rules are always active for this repository. They mirror `.cursor/rules/*.mdc`; keep both in sync.

## 1. Roadmap completion rule

`ROADMAP.md` is the single source of truth for feature progress.

- Before starting a feature, set its `Status:` line to `In progress`.
- Mark a feature `Completed — YYYY-MM-DD — headed run passed (<targets>)` only after:
  1. the feature is built as described in its "Build" steps,
  2. the Playwright spec at the listed path exists and covers every "Playwright verifies" item,
  3. the spec was run in **headed** mode (`pnpm e2e:headed:web <spec>` and/or `pnpm e2e:headed:desktop <spec>`) and passed on every listed target.
- Never mark a feature completed based on unit tests, a headless run, or a related feature's spec.
- Only edit the `Status:` line of the feature being completed, then update the counts in the "Progress summary" table.
- If a headed run fails, leave the status as `In progress` and report the failure.

## 2. UI component library: MUI (applies to all `**/*.tsx`)

All UI in LedgerWorks (web app and Electron desktop app) is built with **MUI** (`@mui/material`, `@mui/icons-material`, and `@mui/x-data-grid` / `@mui/x-date-pickers` where needed).

- Build screens from MUI components (`Box`, `Stack`, `Grid`, `Paper`, `Card`, `TextField`, `Button`, `Select`, `Autocomplete`, `Dialog`, `Table`, `DataGrid`, `AppBar`, `Drawer`, `Tabs`, `Snackbar`, `Alert`, etc.). Do not hand-roll inputs, buttons, dialogs, tables or menus with raw HTML elements.
- Style with the MUI theme, the `sx` prop, or `styled()`. Do not use Tailwind utility classes or ad-hoc CSS files for component styling.
- Colours, typography, spacing and shape come from the shared theme in `packages/ui/src/theme.ts`. Use theme tokens (`primary.main`, `text.secondary`, `theme.spacing`) instead of hard-coded values; add new tokens to the theme rather than inlining them.
- Shared and reusable components live in `packages/ui` and are exported from `packages/ui/src/index.ts`. Apps render inside `AppThemeProvider` (which includes `CssBaseline`).
- Tabular ledgers, registers and reports use `@mui/x-data-grid`; date inputs use `@mui/x-date-pickers` with `AdapterDayjs` and the `en-IN` locale.
- Money is displayed in INR from integer paise via a shared formatter; keep amounts right-aligned in tables.
- Keep components accessible so Playwright can find them by role and label: every `TextField` has a `label`, icon-only buttons have an `aria-label`, and pages have a single `h1` (`Typography variant="h4" component="h1"` or similar).

## 3. Live production deployment rule (Web, Desktop, Server)

- Live production on the Windows host runs **natively** out of `C:\Users\User\AppData\Local\LedgerWorks\server\` with zero-downtime blue-green slots (Caddy on `:8080` with loopback admin on `127.0.0.1:2019`, `blue` API on `:3001`, `green` API on `:3002`, supervisor control plane on `127.0.0.1:48081`, live Postgres in `pgdata\`, storage in `storage\`, Desktop updates in `updates\`).
- **Always** run `pnpm` builds/tests/deploys via **Windows PowerShell** (`winps`), NEVER Linux `pnpm` inside WSL `/mnt/c/` (`node_modules` is Windows-native and runs 5x-15x faster natively on Windows).
- **Never** run `pnpm deploy:up` (Docker Compose) to deploy to live production (port `:8080` is owned by live Caddy), and **never** overwrite or delete `pgdata\`, `storage\`, or `.env`.
- Whenever asked to test and deploy to web, desktop, and/or server, follow `.agents/skills/deploy-live-windows/SKILL.md`, run the single fast pipeline `deploy/scripts/deploy-live.ps1` via Windows PowerShell (`deploy-live`), and **always commit and push the deployed changes to GitHub (`git@github.com:rahulmuralitechnology/constructionAccounting.git`, current branch) after every successful deploy**.

## 4. Documentation synchronization rule

Whenever a change affects application behavior, UI workflows, roles/permissions, database migrations, API routes, CLI commands, environment variables, MCP tools, backups/restore, or deployment scripts, **update all associated documentation in the same task** and commit those doc updates alongside the code change:

| Change Area | Associated Documentation to Update |
| --- | --- |
| User-facing features, labels, forms, reports, or workflows | `docs/ledgerworks-complete-business-guide.md`, relevant `docs/user-manual/chapters/*.md`, `docs/role-training-guide.md` |
| Roles, permissions, auth, MFA, or device policies | `docs/ledgerworks-complete-business-guide.md`, `docs/role-training-guide.md`, `docs/admin-handover.md`, `docs/deployment-guide/chapters/05-bootstrap-users-roles-mfa.md`, `docs/user-manual/chapters/18-organization-administration.md` |
| Backups, encryption, retention, scheduling, or restore | `docs/backup-and-recovery.md`, `docs/ledgerworks-complete-business-guide.md`, `docs/admin-handover.md`, `docs/deployment-guide/chapters/09-backups-cron-disaster-recovery.md`, `docs/deployment-guide/env-reference.md`, `docs/deployment-guide/cli-and-scripts-reference.md` |
| Windows live deploy, blue-green supervisor, ports, or scheduled tasks | `docs/windows-live-deployment.md`, `docs/admin-handover.md`, `docs/deployment-guide/cli-and-scripts-reference.md`, `docs/deployment-guide/chapters/08-desktop-auto-updates.md`, `docs/deployment-guide/chapters/10-upgrades-maintenance.md`, `docs/deployment-guide/go-live-checklist.md` |
| AI & MCP endpoints, tokens, or tool catalog (`apps/server/src/mcp/`) | `docs/ai-mcp-integration.md`, `docs/integration-readiness.md`, `docs/ledgerworks-complete-business-guide.md`, `docs/admin-handover.md`, `docs/user-manual/chapters/18-organization-administration.md` |
| Backend modules, DB schema/migrations (`packages/db/migrations/`), or architecture | `docs/developer-architecture-and-api.md` |
| CLI commands (`apps/server/src/cli.ts`) or `.env` variables | `docs/deployment-guide/cli-and-scripts-reference.md`, `docs/deployment-guide/env-reference.md`, `docs/admin-handover.md` |
| Any production release or version bump (`deploy-live`) | `docs/release-notes-and-changelog.md` |
| New or renamed documentation files | `docs/README.md`, `README.md` |

### Immediate documentation of newly found features, flows, and scenarios

Whenever a **new or previously undocumented feature, user flow, or business/operational scenario** is implemented **or discovered** (during code inspection, debugging, testing, support, or review), **document it immediately in the same task** — never defer it to a later session or cleanup pass:

- **Non-technical business overview:** `docs/ledgerworks-complete-business-guide.md`.
- **User manual & companion guides:** relevant `docs/user-manual/chapters/*.md` (plus `19-customer-workflows.md` for end-to-end flows, `20-frequently-asked-questions.md` for common questions/edge cases, and `21-troubleshooting-support.md` for failure/recovery scenarios), affected companion guides (e.g., `docs/role-training-guide.md`, `docs/admin-handover.md`), and the recompiled `docs/user-manual/customer-user-manual.md`. *(Note: `docs/user-manual/` is gitignored, so keep it updated on disk.)*
- **Deployment & operations guide** (for infrastructure, CLI, backup/restore, security, auth/MFA, or desktop changes): relevant `docs/deployment-guide/chapters/*.md` and the recompiled `docs/deployment-guide/installation-and-deployment-guide.md`.
- **Technical reference & changelog:** `docs/developer-architecture-and-api.md` (architecture, API, schema, or internal behavior) and `docs/release-notes-and-changelog.md` (notable additions or fixes).
- If a gap is spotted while working on an unrelated task and documentation cannot be completed inline without blocking a critical fix, pause after the fix or add the doc update in the same turn before finishing the task and report exactly which docs were updated.

- **Never put real secrets in documentation:** Never write actual passwords, API tokens, or `BACKUP_ENCRYPTION_KEY` values into `README.md`, `docs/`, or any tracked file — record only the **location pointer** (for example, Google Password Manager entry `ledgerworks.bkp`).
- **Exception:** Pure internal refactors, formatting-only edits, or test-only changes that do not alter behavior, UI, API, CLI, schema, or config (and do not uncover an undocumented feature, flow, or scenario) do not require doc edits.
- Keep this rule mirrored with `.cursor/rules/documentation-sync.mdc`.
