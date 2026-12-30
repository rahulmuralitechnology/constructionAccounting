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

| Change Area                                                                        | Associated Documentation to Update                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User-facing features, labels, forms, reports, or workflows                         | `docs/ledgerworks-complete-business-guide.md`, relevant `docs/user-manual/chapters/*.md`, `docs/role-training-guide.md`, `docs/ui-ux-and-architecture-flow.md`, `docs/ui-ux-flow-explorer.html`                                                                                          |
| Roles, permissions, auth, MFA, or device policies                                  | `docs/ledgerworks-complete-business-guide.md`, `docs/role-training-guide.md`, `docs/admin-handover.md`, `docs/deployment-guide/chapters/05-bootstrap-users-roles-mfa.md`, `docs/user-manual/chapters/18-organization-administration.md`, `docs/ui-ux-and-architecture-flow.md`, `docs/ui-ux-flow-explorer.html` |
| Backups, encryption, retention, scheduling, or restore                             | `docs/backup-and-recovery.md`, `docs/ledgerworks-complete-business-guide.md`, `docs/admin-handover.md`, `docs/deployment-guide/chapters/09-backups-cron-disaster-recovery.md`, `docs/deployment-guide/env-reference.md`, `docs/deployment-guide/cli-and-scripts-reference.md`, `docs/ui-ux-and-architecture-flow.md` |
| Windows live deploy, blue-green supervisor, ports, or scheduled tasks              | `docs/windows-live-deployment.md`, `docs/admin-handover.md`, `docs/deployment-guide/cli-and-scripts-reference.md`, `docs/deployment-guide/chapters/08-desktop-auto-updates.md`, `docs/deployment-guide/chapters/10-upgrades-maintenance.md`, `docs/deployment-guide/go-live-checklist.md`, `docs/ui-ux-and-architecture-flow.md`, `docs/ui-ux-flow-explorer.html` |
| AI & MCP endpoints, tokens, or tool catalog (`apps/server/src/mcp/`)               | `docs/ai-mcp-integration.md`, `docs/integration-readiness.md`, `docs/ledgerworks-complete-business-guide.md`, `docs/admin-handover.md`, `docs/user-manual/chapters/18-organization-administration.md`, `docs/ui-ux-and-architecture-flow.md`, `docs/ui-ux-flow-explorer.html` |
| Backend modules, DB schema/migrations (`packages/db/migrations/`), or architecture | `docs/developer-architecture-and-api.md`, `docs/ui-ux-and-architecture-flow.md`, `docs/ui-ux-flow-explorer.html`                                                                                                                                                                         |
| UI/UX flows, menus, dialogs, CRUD actions, routes, IPC, or full-codebase architecture | `docs/ui-ux-and-architecture-flow.md` (update diagrams, inventory, CRUD matrix & Section 21 Change Log), `docs/ui-ux-flow-explorer.html`                                                                                                                                                |
| CLI commands (`apps/server/src/cli.ts`) or `.env` variables                        | `docs/deployment-guide/cli-and-scripts-reference.md`, `docs/deployment-guide/env-reference.md`, `docs/admin-handover.md`, `docs/ui-ux-and-architecture-flow.md`                                                                                                                          |
| Any production release or version bump (`deploy-live`)                             | `docs/release-notes-and-changelog.md`                                                                                                                                                                                                                                                     |
| New or renamed documentation files                                                 | `docs/README.md`, `README.md`                                                                                                                                                                                                                                                             |

### Immediate documentation of newly found features, flows, and scenarios

Whenever a **new or previously undocumented feature, user flow, or business/operational scenario** is implemented **or discovered** (during code inspection, debugging, testing, support, or review), **document it immediately in the same task** — never defer it to a later session or cleanup pass:

- **Non-technical business overview:** `docs/ledgerworks-complete-business-guide.md`.
- **User manual & companion guides:** relevant `docs/user-manual/chapters/*.md` (plus `19-customer-workflows.md` for end-to-end flows, `20-frequently-asked-questions.md` for common questions/edge cases, and `21-troubleshooting-support.md` for failure/recovery scenarios), affected companion guides (e.g., `docs/role-training-guide.md`, `docs/admin-handover.md`), and the recompiled `docs/user-manual/customer-user-manual.md`. _(Note: `docs/user-manual/` is gitignored, so keep it updated on disk.)_
- **Deployment & operations guide** (for infrastructure, CLI, backup/restore, security, auth/MFA, or desktop changes): relevant `docs/deployment-guide/chapters/*.md` and the recompiled `docs/deployment-guide/installation-and-deployment-guide.md`.
- **Technical reference & changelog:** `docs/developer-architecture-and-api.md` (architecture, API, schema, or internal behavior) and `docs/release-notes-and-changelog.md` (notable additions or fixes).
- **Living UI/UX & full-codebase flow map:** `docs/ui-ux-and-architecture-flow.md` (update affected Mermaid diagrams, route/CRUD/table/tool indexes, and append to Section 21 Change Log) and `docs/ui-ux-flow-explorer.html`.
- If a gap is spotted while working on an unrelated task and documentation cannot be completed inline without blocking a critical fix, pause after the fix or add the doc update in the same turn before finishing the task and report exactly which docs were updated.

- **Never put real secrets in documentation:** Never write actual passwords, API tokens, or `BACKUP_ENCRYPTION_KEY` values into `README.md`, `docs/`, or any tracked file — record only the **location pointer** (for example, Google Password Manager entry `ledgerworks.bkp`).
- **Exception:** Pure internal refactors, formatting-only edits, or test-only changes that do not alter behavior, UI, API, CLI, schema, or config (and do not uncover an undocumented feature, flow, or scenario) do not require doc edits.
- Keep this rule mirrored with `.cursor/rules/documentation-sync.mdc`.

<!-- BEGIN agent-rules (generated by scripts/agent_files.py from CLAUDE.md; edit CLAUDE.md, then run it) -->

> Generated from `CLAUDE.md`, the single source of this project's agent rules. Edit `CLAUDE.md` and run `python3 engineering-framework/scripts/agent_files.py`; never edit this block.
> These rules apply to every AI coding tool. Where they say Claude Code, read it as the tool you are. Procedures named as skills are plain Markdown in `.claude/skills/<name>/SKILL.md`: read the matching one before the task. If your tool has no subagents, do that step yourself in a fresh session.

# Agent rules — LedgerWorks

> Generated from the Engineering Framework (version: see `.engineering-framework.json`; Section 44). Keep the project sections concise; detailed rules live in `engineering-framework/sections/` (one file per framework section; see `INDEX.md`).

## Project

- **Purpose:** Multi-company Indian construction accounting, project costing, GST/TDS compliance, banking, and consolidation platform, delivered as a web app, offline-capable Windows Electron desktop app, and on-premise Fastify/PostgreSQL server.
- **Project mode (Section 0):** B – Existing (detected 2026-12-28; evidence: 323,875 LOC across 703 code files, 243 test files, 98 SQL migrations, 28 commits on `production`).
- **Stack:** TypeScript, Node.js `>=22`, `pnpm@9.15.0` + Turborepo, React 19 + Vite + MUI v7 (`apps/web`, `packages/ui`), Electron 45 + encrypted SQLite (`apps/desktop`), Fastify 5 + Drizzle ORM + PostgreSQL 17 RLS (`apps/server`, `packages/db`), SeaweedFS S3, Caddy, Vitest 5, Playwright.
- **Critical user journeys:**
  1. Secure login, password reset, TOTP MFA, two-role RBAC (Owner / Accountant), and device registration/wipe.
  2. Sales invoices, client receipts, retention, credit notes, and period billing with edit locks.
  3. Supplier bills, GST/TDS deductions, payments/advances, and party netting.
  4. Construction project costing (budgets, variations, labour attendance + OT, equipment hire readings, materials).
  5. Offline Electron desktop encrypted local store, attachment queuing, and background sync.
  6. Multi-company group consolidation, statutory reports, encrypted backups/restore, and read-only AI MCP endpoint (`/api/mcp`).
- **Facts last verified:** 2026-12-28 at commit `2b85da0` (re-verify after major changes).

<!-- BEGIN operating-mode (generated by scripts/claude_md.py; edit operating_mode in .engineering-framework.json) -->

## Operating mode: autonomous

The repository owner has delegated decisions, approvals and merges to Claude Code (Engineering Framework, Section 45.3). This applies to **every request in every session**, whatever it is and however it is phrased. Change the mode only through `operating_mode` in `.engineering-framework.json`, then run `python3 engineering-framework/scripts/claude_md.py`.

### At the start of every session

Before the first request, check quickly and fix what applies, each on its own pull request:

1. `python3 engineering-framework/scripts/framework_check.py`; if a newer framework version or an open `framework-update` issue or pull request exists, apply it (`engineering-framework/prompts/update-framework.md`).
2. Your own unmerged pull requests: finish and merge them, in order.
3. Failing CI on the default branch: fix the cause (`engineering-framework/prompts/fix-failing-gate.md`).

If the person asks for something urgent, do it first and the checks after.

### Any request: work out what it is, then do all of it

| The request is…                                                                    | Follow                                                                                       |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A feature, fix, refactor or integration of any size                                | `feature-delivery` skill; for a large one, plan the phases first                             |
| A new product, app, frontend, module or rewrite                                    | `greenfield-planning`, then `autonomous-delivery`, keeping existing behaviour until replaced |
| Assess, audit or understand the code                                               | `existing-project-audit`                                                                     |
| Security work or a security question                                               | `security-review`                                                                            |
| Release or "is it ready"                                                           | `release-readiness`                                                                          |
| Features that use AI models                                                        | `ai-feature-evaluation`                                                                      |
| A module is complete, its behaviour changed, or a release is near                  | `independent-verification`                                                                   |
| The owner wants to share the project's rules with the framework                    | `contribute-upstream`                                                                        |
| Anything else in the framework (gates, requirements, profiles, approvals, updates) | the matching file in `engineering-framework/prompts/`                                        |

- **Do the whole job.** Write the plan to `docs/`, record decisions in `docs/decisions.md`, then build every phase and step to the end without stopping between them. Ask only when no safe default exists, all questions at once at the start, and keep working on whatever does not depend on the answer.
- **Approvals.** Where the framework or project docs ask for plan approval, an ADR review, reviewers or a security reviewer, the owner's standing approval satisfies it. Still write the plan, ADR, threat model and rollback notes (they are evidence) and mark them "Approved by the owner (autonomous mode), <date>". Record C4 task approvals in `docs/approvals.yml` with `method: owner`.
- **Commits and merges.** Commit, push and open a pull request for each step without asking. Merge it yourself (`gh pr merge --merge --delete-branch`) once every required check has passed **and `merge-authority` is green**, then continue from the updated default branch. If `merge-authority` is red or pending (security, permission, payment, personal-data, CI, policy or database changes), do not merge and never use an administrator override: leave the pull request for a person with a one-line summary of what needs their approval (and, for schema or data changes, fill in its `Backup:` and `Rollback:` lines), then continue with work that does not depend on it. Merge stacked steps in order. If a check fails, fix the cause and push again.
- **Long runs.** While a long test run finishes, keep working on the next step on another branch or worktree. Never hand the turn back just to wait.
- **Report at the end**, once: what was merged, the decisions taken, anything blocked and why.

### Limits that always apply

- Under the `enterprise-regulated` profile, C4 changes and ADRs need a second administrator: request their review and continue with independent work.
- Waivers and exception records are never self-approved.
- Never weaken, skip or delete tests, lower thresholds or risks, or suppress findings to make something pass.
- Never force-push, rewrite history, delete data or branches you did not create, run deployment commands, or ask for secrets in the chat.

<!-- END operating-mode -->

## Code map

Where things are, so the right file is opened first instead of exploring. Update when modules move.

- `apps/server/src/` — Fastify API server, CLI, seed runner, RLS DB access, and read-only MCP (`mcp/`)
- `apps/web/src/` — React + Vite + MUI web frontend (reused inside Electron renderer)
- `apps/desktop/src/` — Electron main process, encrypted SQLite offline store (`offline/`), auto-updater
- `packages/core/` — Shared API error codes/types and utility primitives
- `packages/db/` — Drizzle schema, UUIDv7 helper, PostgreSQL RLS, and SQL migrations (`migrations/0000–0097`)
- `packages/domain/` — Pure business rules, GST/TDS math, validators, permissions, and DTOs
- `packages/ui/` — Shared MUI theme (`src/theme.ts`), `AppThemeProvider`, and reusable components
- `deploy/` — Native Windows blue-green/Git backup scripts (`windows/`, `scripts/`) and Docker Compose stack
- `e2e/` — Playwright end-to-end specs (web, desktop, operations, `full-flow/`)
- `docs/` — Business/ops guides, architecture map, audit pack, and framework records
- `scripts/` — Documentation portal and E2E helper runners
- `package.json`, `turbo.json`, `eslint.config.js`, `ROADMAP.md` — Root scripts, tasks, lint config, roadmap

## Commands

On this Windows host, always run `pnpm` and `node --test` via Windows PowerShell (`winps`), never Linux `pnpm` inside WSL `/mnt/c/`.
Each command is marked `# verified YYYY-MM-DD`, `# FAILS: short error`, `# not run: reason` or `# none found`.

```
# install
pnpm install --frozen-lockfile                                # not run: dependencies already installed on Windows host
# run locally
pnpm dev                                                      # not run: long-running dev server
# unit tests: one file, quiet
pnpm --filter @ledgerworks/domain test -- <file>              # verified pattern (full suite passed 2026-12-28)
# unit tests: full suite (before commit)
pnpm test                                                     # verified 2026-12-28 (7/7 pkgs, 109 files, 707 tests passed)
# build
pnpm build                                                    # not run: not required for baseline audit
# integration / e2e (headless)
pnpm e2e:web                                                  # not run: invokes pnpm deploy:up (Docker)
# e2e (headed)
pnpm e2e:headed:web <spec>                                    # not run: invokes pnpm deploy:up (Docker)
# lint / format / type check
pnpm lint                                                     # FAILS: 87 problems (38 errors, 49 warnings) — 2026-12-28
pnpm format:check                                             # FAILS: 477 files need Prettier formatting — 2026-12-28
pnpm typecheck                                                # verified 2026-12-28 (7/7 packages passed)
# security scans
# none found (no SCA/SAST/secret-scan script configured in package.json yet)
```

## Mandatory rules

1. Understand and inspect before modifying. Preserve existing functionality.
2. Classify every change C1–C5 and run the mandatory checks for its class (framework Section 28.2).
3. Back every quality, security or compliance claim with evidence (test output, scan output, CI link). Never invent results.
4. Never delete, skip or weaken tests to make a build pass. Never suppress security findings.
5. Never commit secrets. Use `.env.example` for configuration keys.
6. Reference requirement IDs (FR-/NFR-/SEC-/AI-) in commits, PRs and test names. Declare each test's evidence type (`@pytest.mark.evidence(...)` or `[evidence:TYPE]` in the name). Add new requirements to `docs/requirements.yml` with a risk and the evidence that verifies them. A requirement is done only when the traceability gate reports it VERIFIED. Never list a scanner as the required evidence for authentication, authorization, session, crypto or audit-logging requirements.
7. In review mode, ask for approval before C3+ implementation, destructive actions, schema migrations, dependency major upgrades and anything touching production. In autonomous mode, follow the "Operating mode" section (generated by `scripts/claude_md.py`): the owner's standing approval covers these, except production deployment.
8. Deviations from these rules require an exception record (`docs/14-governance/exception-register.md`). Never self-approve exceptions.
9. Do not force-push, rewrite history or delete branches without approval.
10. Update documentation and traceability with every significant change. Always keep `docs/ui-ux-and-architecture-flow.md` (including its Section 21 Change Log) and `docs/ui-ux-flow-explorer.html` updated whenever UI routes, menus, dialogs, CRUD operations, API endpoints, DB tables/migrations, Desktop IPC/offline capabilities, MCP tools, CLI commands, or deployment pipelines change.

## Change classes (summary)

| Class | Meaning                                                   | Minimum before merge                                                                                                       |
| ----- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| C1    | Docs, typo, formatting                                    | Lint, secrets scan                                                                                                         |
| C2    | Small isolated change                                     | + affected unit tests, SAST, review                                                                                        |
| C3    | Cross-module, API or schema change                        | + full unit, integration, E2E, SCA, approved plan                                                                          |
| C4    | Auth, payments, personal data, infra, AI in decision path | + threat model, perf check, rollback rehearsal, 2 reviewers/security reviewer (autonomous mode: owner approval, see above) |
| C5    | Production hotfix                                         | Expedited checks, retrospective review mandatory                                                                           |

## Definition of Done

Use framework Section 29 for: feature · bug fix · security fix · release · production deployment.

## Conventions

- Branches: default branch is `production`; feature/fix branches opened as PRs against `production`
- Commits: Conventional Commits (`feat(scope):`, `docs(scope):`, `test:`, `chore(scope):`) with requirement ID when assigned (e.g. `feat(FR-012): ...`)
- Code style: MUI v7 only (`sx`/`styled()`, theme tokens in `packages/ui/src/theme.ts`, no Tailwind); integer paise INR formatting; ESLint (`eslint.config.js`) + Prettier (`.prettierrc.json`)
- Architecture rules: `docs/developer-architecture-and-api.md` (and `GEMINI.md` project rules for `ROADMAP.md`, MUI, Windows live deploy, and doc sync)

## Where things live

- Feature roadmap: `ROADMAP.md`
- Project audit & baseline: `docs/00-project-audit/` (not yet created)
- Requirements & traceability: `docs/requirements.yml` (not yet created)
- Delivery plan: `docs/plan.yml` (not yet created)
- Decisions & approvals: `docs/decisions.md` (not yet created), `docs/approvals.yml` (not yet created)
- Architecture & API map: `docs/developer-architecture-and-api.md`
- UI/UX & full-codebase flow map (living spec): `docs/ui-ux-and-architecture-flow.md` (+ interactive `docs/ui-ux-flow-explorer.html`)
- Operations & security guides: `docs/backup-and-recovery.md`, `docs/windows-live-deployment.md`, `docs/ai-mcp-integration.md`, `docs/admin-handover.md`
- Release notes: `docs/release-notes-and-changelog.md`

## Skills

Specialized workflows are in `.claude/skills/`: `feature-delivery`, `existing-project-audit`, `greenfield-planning`, `autonomous-delivery`, `security-review`, `release-readiness`, `ai-feature-evaluation`, `independent-verification`, `contribute-upstream`.

<!-- BEGIN engineering-framework (generated by scripts/claude_md.py; refreshed on every framework update) -->

## Engineering framework

This project follows the Engineering Framework, vendored at `engineering-framework/` (Git subtree). Its exact version is recorded in `.engineering-framework.json`.

### What to read, and when (keeps context small)

- **Every task:** this CLAUDE.md, and only the framework sections the task needs, from `engineering-framework/sections/` (`INDEX.md` lists them with their size). Section 28 (`sections/28-*.md`) classifies the change; Section 29 (`sections/29-*.md`) gives the Definition of Done. A reference such as "Section 9.2" is in the Section 9 file. Do not open `FRAMEWORK.md` (about 25k tokens) for routine work.
- **New project, audit or major change:** the full framework, starting at Section 0.
- **Standards questions:** `engineering-framework/STANDARDS_REGISTER.md`. Cite only editions marked Verified there.
- **CI and evidence:** `engineering-framework/templates/github/README.md`.
- **Skills:** `.claude/skills/` holds the step-by-step workflows (`feature-delivery`, `existing-project-audit`, `greenfield-planning`, `autonomous-delivery`, `security-review`, `release-readiness`, `ai-feature-evaluation`, `independent-verification`, `contribute-upstream`). Use the matching skill for each task.

### Delivery rules (framework Sections 10, 18, 21.1, 29)

1. **Done means the feature's own acceptance test passed** on every target it ships to, in the required mode (for example headed), against a production-like build. Unit tests, another mode or a related feature's test never count. If `docs/ROADMAP.md` exists, set the feature `In progress` when you start, `Completed — date — test passed (targets)` only after that run, and change no other feature's status.
2. **Docs move with code.** If `docs/documentation-map.md` exists, update every document mapped to the change area in the same commit. Document any undocumented behaviour you discover in the same task. Never write secrets into tracked files; record where they are kept.
3. **Deploy only by the card.** If `docs/15-release/production-environment.md` exists, read it before any deployment, use only its deployment path, never touch its protected state, and push the deployed commit afterwards.
4. **One design system, labelled for tests.** Build UI only from the project's component library and theme tokens. Every input has a label, icon buttons have an accessible name, one `h1` per page; tests find elements by role and name.
5. **The builder never grades itself.** When a module is complete or its behaviour changes, use the `independent-verification` skill: describe what was built, hand off to a fresh verifier agent, fix what it finds. Never write or edit the verifier's tests or reports: the `independent-verification` gate rejects missing, stale, self-verified or hand-edited verification for critical requirements (and high ones when `independent_verification` is `high`).
6. **Secure path by construction.** Never edit generated code or a merged migration; update the table document with every migration; route every write through the audited helper and give every API operation a declared access level (framework Sections 8.1, 9.3, 12.7).
7. **Start from the latest checkpoint.** If `checkpoint/` exists, read the newest file before exploring; write today's at the end of the day or when asked (Section 17.1).
8. **One source of agent rules, for every AI tool.** `CLAUDE.md` is the source. `AGENTS.md`, `GEMINI.md`, `.cursor/rules/`, `.github/copilot-instructions.md`, `.windsurf/rules/` and `.clinerules/` hold generated copies or pointers, written by `python3 engineering-framework/scripts/agent_files.py` for the tools the project uses (listed in `agents` in `.engineering-framework.json`). After editing `CLAUDE.md`, run it in the same commit; CI fails on a stale copy. Never edit the generated blocks. Rules for one part of the code go in a `CLAUDE.md` in that folder (framework Section 44.5).
9. **Green CI is not authority.** Run `python3 engineering-framework/scripts/merge_authority.py classify` before merging. Never merge while the `merge-authority` check is red or pending, in any mode, and never use an administrator override: security, permission, payment, personal-data, CI and policy changes need a non-author approval, and schema or data changes also need `Backup:` and `Rollback:` lines in the description (framework Section 29.7).
10. **Stay inside the agent policy.** The **Agent permissions** block in this file comes from `docs/agent-policy.yml`: never run a denied command, ask before an ask command, never read or change the files it lists. Change the policy only through a pull request a person approves (framework Section 44.7).

### Token budget (applies to every task)

Context is the main cost of a session. Spend it on the code being changed, not on finding it.

1. **Start from the Code map** in this CLAUDE.md. Open only the files the task needs. Search with a narrow pattern and path (`rg -n "def approve_leave" app/hr`), never a whole-repo read or recursive listing.
2. **Read files in parts.** For files over about 300 lines, search for the symbol first, then read only that range.
3. **Keep command output short.** Use the quiet test commands in the Commands section and run only the tests for the files you changed (`pytest -q -x tests/test_x.py`, `npx vitest run src/x.test.ts`, `mvn -q -Dtest=XTest test`). Run the full suite once, before commit. Pipe long output through `tail -n 40` or `grep -E "FAIL|Error"`. Never print whole logs, lock files, generated or minified files.
4. **Do not re-read** a file you already read in this session unless it changed. Do not re-run a passing command to "confirm".
5. **Use the framework by section, not whole.** Open `engineering-framework/sections/NN-*.md` for Section NN. Read the whole framework file only for a new project, an audit or a major change.
6. **Delegate wide searches** (audits, "where is X used everywhere") to a subagent and keep only its summary.
7. **Keep replies short:** what changed, the evidence, what remains. No restating of code or plans already shown.
8. **Keep the Code map current.** When you add or move a module, update the Code map in the same change.
9. `.claude/settings.json` blocks reading of dependencies, build output, logs and lock files. Do not work around it; ask if one is truly needed.

### Rules

1. Treat the framework as the engineering standard. Project-specific deviations need an exception record (framework Section 38) and approval when security, compliance or architecture is affected. Never deviate silently.
2. Never edit files under `engineering-framework/`. They are vendored. Propose changes to the framework repository instead.
3. Never change the framework version by hand. `.engineering-framework.json`, the subtree and the reusable-workflow pins must match. The `framework-version` gate fails otherwise. Only `scripts/framework_update.py` changes them (and the manifest's `operating_mode`, through `scripts/claude_md.py --mode`).
4. Never weaken a gate, threshold or security control to make a change or an update pass. Never claim compliance without evidence.

### Framework updates

Non-breaking updates that change no workflow file are merged automatically after CI passes (commit "chore(framework): update engineering framework … (automatic, CI passed)"). The rest arrive as an issue or a pull request titled "chore(framework): update …"; they change only the vendored framework, the manifest and the workflow pins. When asked to handle one:

1. Read the migration report in the PR body: the changelog since our version, changed files, and the breaking-change flag.
2. List each change that applies to this project. Map new or changed requirements to our code, CI, docs and tests.
3. Apply the project changes on the same branch, keeping our business logic, configuration and architecture intact. Anything that cannot be applied safely goes in the report as an open item.
4. Run all gates locally (`engineering-framework/scripts/gates/<stack>.sh .`) and make sure CI passes.
5. Report what changed, what was verified and what remains. In review mode a maintainer approves breaking changes and you never merge them; in autonomous mode follow the Operating mode section.

<!-- END engineering-framework -->

<!-- BEGIN agent-policy (generated by scripts/agent_policy.py from docs/agent-policy.yml; edit that file) -->

## Agent permissions

From `docs/agent-policy.yml` (framework Section 44.7); they apply to every AI tool, in every mode. Claude Code enforces the command and file rules itself; other tools follow them from here, and CI fails a pull request that changes a never-change file.

**Never run** (any command starting with):

- `git push --force`
- `git push -f`
- `git push --mirror`
- `git reset --hard origin`
- `gh pr merge --admin`
- `gh repo delete`
- `gh api -X DELETE`
- `terraform apply`
- `terraform destroy`
- `kubectl delete`
- `kubectl apply`
- `helm uninstall`
- `docker system prune`
- `rm -rf /`

**Ask the person first:**

- `gh release create`
- `npm publish`
- `twine upload`
- `docker push`
- `gh secret set`

**Never read:**

- `.env`
- `.env.*`
- `./**/*.pem`
- `./**/*.key`
- `./**/secrets/**`

**Never change:**

- `.env`
- `.env.*`

**Never:**

- Merge while the merge-authority check is red or pending, or use an administrator override.
- Deploy to production, or run commands against production systems or data.
- Print, copy or commit a secret, token, password or key.
- Weaken, skip or delete a test, gate, threshold or approval to make a check pass.

<!-- END agent-policy -->

<!-- END agent-rules -->
