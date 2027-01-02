# Changelog

All notable changes to this framework are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.11.0] – 2026-12-31

### Added
- **Merge authority** (Section 29.7). `scripts/merge_authority.py` classifies each pull request as `auto`, `approval` (security, permission, payment, personal-data, CI, policy and operating-mode changes need an approving review from someone other than the author) or `approval+rollback` (migrations, schema files and destructive SQL also need `Backup:` and `Rollback:` lines in the description). Documentation-only changes stay `auto`; the vendored framework is exempt; `docs/merge-policy.yml` adds or exempts paths and raises the approver count.
- New `merge-authority` workflow (reusable, plus a caller template installed by `connect.sh` and by the next repinning update) runs on every pull request, review and description edit, and stays red until the level's needs are met. Agents never merge while it is red or pending, in any mode, and never use an administrator override (autonomous mode and rule 9 of the generated `CLAUDE.md` section).
- The framework repository applies the check to its own governance paths (`docs/merge-policy.yml`).
- **Independent verification gate** (Section 11.9). New `independent-verification` gate in every stack, after traceability (`scripts/verification_gate.py`): requirements marked VERIFIED at an enforced risk need a `verification/1` report that passed with no open defects, is bound to the current commit (or an ancestor with no change since in the paths it covers), names a verifier other than the builder, has the verifier's own tests, and whose files were changed only in commits with a `Verifier-Run:` trailer. `independent_verification` in the manifest: `critical` (default; high is warned), `high`, `warn` or `off`. The verifier agent template and `independent-verification` skill now produce and respect this format.
- **Agent permissions** (Section 44.7). One policy, `docs/agent-policy.yml` (default from `templates/governance/agent-policy.yml`): commands never run, commands that need a yes, files never read, files never changed, and plain rules. `scripts/agent_policy.py sync` (setup, updates, `claude_md.py`) turns it into Claude Code's own permission rules in `.claude/settings.json` (removing rules it added before, keeping the project's own) and an **Agent permissions** block in `CLAUDE.md`, copied into every other tool's file. A new `agent-policy` job in the merge-authority workflow fails a pull request that changes a never-change file. Rule 10 of the generated `CLAUDE.md` section.
- **Governance tests** (Section 30.4). `tests/scripts/test_governance_enforcement.py` runs the real commands against real Git history and a local stand-in for the GitHub API, and proves that a high-impact change cannot merge without a non-author approval, that self-approval and withdrawn approvals block, that schema changes need real backup and rollback evidence, that verification cannot be skipped, self-issued, stale or edited by the builder, that never-change files are refused, and that a hand-deleted Claude Code deny rule is restored. Two new negative cases run the full Python gate pipeline: `py-verification-bypass` and `py-verification-self-verified`, both rejected at `independent-verification`.
- `approvals.py` honours `GITHUB_API_URL` (set by GitHub Actions; needed for GitHub Enterprise Server), accepting only https or a local test address. `merge_authority.py check` fails closed with a clear message when it cannot reach the API.

### Security
- Node starter and `examples/node-service`: `minimatch` updated from 11.0.13 to 11.0.31 in the lock files (development dependency of ESLint), which fixes GHSA-p9q2-3w37-w9wr.

## [2.10.1] – 2026-12-27

### Fixed
- `FRAMEWORK.md` header named version 1.4.3, the old title "Universal Software Engineering Master Prompt" and Claude Code as the only execution environment. It now states the current version and release date, the Engineering Framework name and every supported AI tool, and the long version-history paragraph is replaced by a pointer to this changelog.
- A test now fails when the header's version or release date disagrees with `VERSION` and this changelog, so the two cannot drift again.

## [2.10.0] – 2026-12-27

### Changed
- **Renamed to Engineering Framework.** The repository is now `rahulmuralitechnology/engineering-framework`, matching the `engineering-framework/` folder, the `.engineering-framework.json` manifest and the commands projects already use. The framework file is now `FRAMEWORK.md`; `MASTER_SOFTWARE_ENGINEERING_FRAMEWORK.md` remains as a pointer so older links work.
- **Projects move to the new name on their next update.** `framework_update.py` rewrites the manifest's `repository` and `workflow_repository` and every `uses:` reference in `.github/workflows` from the old name, then repins. GitHub Actions does not follow repository renames, so until a project updates, its CI and update workflow fail; apply the update once with `START_HERE_PROMPT.md` (Claude Code fetches through GitHub's redirect for Git).

## [2.9.0] – 2026-12-27

### Added
- **Rules flow back from projects, by review** (Section 44.6).
  - `scripts/rules_harvest.py` collects what a project added on top of the framework (its own `CLAUDE.md` text, new or changed skills, other tools' own rule files, sub-folder `CLAUDE.md` files), redacts secrets, emails, IP addresses and home-folder paths, and proposes only what was not proposed before.
  - New `contribute-upstream` skill: generalises the harvest, shows the owner exactly what will be shared, and with their yes opens one pull request adding a file under `proposals/inbox/`.
  - New `collect-proposals` workflow and `scripts/collect_proposals.py`: weekly collection from projects listed in `proposals/sources.yml` with recorded consent; public repositories need nothing, private ones `FRAMEWORK_COLLECT_TOKEN`.
  - New `review-proposals` skill in this repository: turns what generalises into framework text, templates and skills, and records each outcome in `proposals/accepted/` or `proposals/declined/`.
  - `proposals/` is in the Read deny list, so no project's AI tool reads it.

## [2.8.0] – 2026-12-27

### Added
- **Works with any AI coding tool.** `scripts/agent_files.py` writes each tool's own rule file from `CLAUDE.md`, the single source, inside a marked block it owns: `AGENTS.md` for every tool (Codex, OpenCode, Jules, Amp, Zed, Cursor and Copilot agents and others), `GEMINI.md` and `.geminiignore` (Gemini), `.cursor/rules/engineering-framework.mdc` and `.cursorignore` (Cursor), `.github/copilot-instructions.md` (Copilot), `.windsurf/rules/engineering-framework.md` (Windsurf) and `.clinerules/engineering-framework.md` (Cline). Text outside the block is never touched.
- **It adapts by itself:** tools come from the new `agents` list in `.engineering-framework.json`, from tool configuration already in the repository (`.cursor/`, `.gemini/`, …), from the environment it runs in, and from `--agents`. Ignore files come from the `.claude/settings.json` deny list, so every tool keeps dependencies, build output, logs and lock files out of its context. Skills stay plain Markdown that every tool is told to follow.
- Setup and every framework update generate and stage the files (`claude_md.py` runs the generator); the `framework-version` gate fails when a generated block no longer matches `CLAUDE.md`. Framework Section 44.4, rule 8 of the generated `CLAUDE.md` section, `START_HERE_PROMPT.md` and the README now cover every tool.

## [2.7.0] – 2026-12-27

### Added
- **Automatic framework updates with no token or setting.** The update workflow (`auto-merge: non-breaking`, the default) pushes a non-breaking update that changes no workflow file to `automation/framework-update` with the default `GITHUB_TOKEN`, starts the project's `ci.yml` there with `workflow_dispatch`, waits for it, and merges into the default branch only if it passed. It then starts `ci.yml` on the default branch and closes any open update issue. Breaking updates, updates that change workflow files, CI failures, merge conflicts and blocked pushes open one issue with the reason (or a pull request with the optional token). `auto-merge: off` restores review of every update.
- `.engineering-framework.json` gains `workflow_commit`: the commit the workflow pins name. `framework_update.py` repins only when the framework's reusable workflows changed (`--repin-always` forces it), and reports `workflows_changed`. `framework_check.py` checks the pins against `workflow_commit` (default: `commit`).
- When an update repins, it also upgrades the caller workflows once: `workflow_dispatch` in `ci.yml` and `actions: write` in `framework-update.yml`. New projects get both from the templates.

### Changed
- Projects connected before 2.7 apply the update to 2.7 once by hand (it changes workflow files); later non-breaking updates merge automatically.

## [2.6.0] – 2026-12-27

### Added
- **Delivery practices** (from a production project's agent rules):
  - Section 29.1: a feature is done only when its own acceptance test passed on every target it ships to, in the required mode, against a production-like build. Unit tests, another mode or a related feature's test never count.
  - Section 29.6 and `templates/docs/ROADMAP.md`: an optional readable roadmap with strict status lines, a progress summary and an agreed-decisions table linked to ADRs. `docs/plan.yml` and the traceability gate stay the source of truth.
  - Sections 18.1–18.3 and `templates/docs/documentation-map.md`: a change-area → documents map updated in the same commit, document-what-you-discover, and no secrets in documentation.
  - Section 21.1 and `templates/docs/production-environment.md`: the production environment card (hosts and ports, protected state, forbidden commands, the one deployment path, push the deployed commit).
  - Sections 10.1–10.3: one design system with theme tokens, accessible-by-construction markup that tests locate by role and name, and a plain-language terminology standard that keeps statutory terms.
  - Section 9: money in integer minor units with one shared formatter; UTC times with the business time zone and fiscal calendar.
  - Section 44.4: one source of agent rules when several AI coding tools are used (`AGENTS.md`, `GEMINI.md`, `.cursor/rules/`).
  - Section 44.5: rules scoped to where they apply (folder `CLAUDE.md` files, Cursor `globs`), so UI or migration rules cost no context elsewhere.
  - Sections 10.1 and 18.1 additions: one theme provider, the library's data grid and locale-aware date pickers; compiled manuals rebuilt from their chapters in the same change, and synced documentation kept in version control.
  - **Independent verification** (Section 11.9): new `independent-verification` skill and `templates/agents/verifier.md`. A separate verifier agent tests a finished module from a description of what was built, in its own sandbox, writes API and end-to-end suites, and never edits app code. Changes re-run the module and every cross-module flow that lists it.
  - Section 12.7: audit and access by construction: writes fail without an audit record, append-only audit action constants, before/after from the existing locking read, and every API operation declares its access or the server refuses to start.
  - Sections 8.1 and 9.3: generated code never edited by hand (CI regenerates and diffs), errors as values, no debug logging, no ghost code; least-privilege database roles, never edit a merged migration, a table document per table updated with every migration.
  - Section 10.4: interaction patterns: read the full design reference and name omissions, view state in the URL, unsaved-changes guard, never a blank screen, one danger style, shared date and time pickers, motion and touch rules, dated exceptions.
  - Section 17.1: generated per-push build journal with rollback target and result; daily checkpoint that a new session reads first.
  - Section 18.4: one home per fact, stable fact IDs, document frontmatter with a closed set of edges, folder indexes.
  - Section 9.4: contract-first API and one conventions document (response shape, RFC 9457 Problem Details with field errors, status codes, naming, pagination, optimistic concurrency with 409/412). Section 12.7: audit kept in its own database or schema, append-only for the application.
  - Section 18.5: the README as the front door (related repositories and their roles, layout, documentation index, fresh-clone setup, status pointing to the latest checkpoint).
  - Section 30.2: one way into the production branch, enforced by CI and a versioned pre-push hook where hosted protection is unavailable.
  - The generated `CLAUDE.md` framework section gains short "Delivery rules"; `feature-delivery` and `release-readiness` skills apply them.
- **Token budget for Claude Code.** The generated framework section of `CLAUDE.md` gains a "Token budget" block: start from the Code map, search narrowly, read large files in parts, run quiet single-file tests and the full suite only before commit, cap long output, never re-read unchanged files, read the framework by section, delegate wide searches to a subagent, and keep replies short. It reaches connected projects on their next framework update.
- **Code map** section in the `CLAUDE.md` template (`<code map>`), filled by step 6 of `CLAUDE_CODE_SETUP_PROMPT.md`, so Claude opens the right files instead of exploring. The Commands section now asks for quiet single-file and full-suite test commands.
- **Framework split into sections.** `scripts/split_framework.py` writes `sections/NN-slug.md` for each framework section plus `sections/INDEX.md` (with approximate token counts), generated from `MASTER_SOFTWARE_ENGINEERING_FRAMEWORK.md`, which stays the source of truth. A test fails when `sections/` is out of date. `CLAUDE.md` now points Claude at the section files, so a rule lookup costs about 0.2–2k tokens instead of about 25k for the whole framework.
- `templates/claude/settings-deny.json`: Read deny rules for dependencies, virtualenvs, build output, coverage, logs, minified files, lock files and the vendored framework's tests, examples, starters and changelog. `scripts/claude_md.py` merges them into `.claude/settings.json` (rules are only added, never removed; invalid JSON is left alone and reported), and `framework_update.py` commits the file.

## [2.5.0] – 2026-12-16

### Added
- **Extra JUnit reports for traceability (Python):** the reusable Python workflow takes `extra-tests` (a command run after the unit tests, such as browser tests) and `extra-junit` (the reports it writes). `python.sh` runs the command as the `extra-tests` gate and records each report in the evidence manifest; the traceability gate reads them with `reports/junit.xml`, so `e2e_test` evidence can verify requirements. A listed report that is missing fails the gate. New `timeout-minutes` input (default 20) for slower suites. Configured through the `EXTRA_TESTS` and `EXTRA_JUNIT` environment variables for local runs.
- `scripts/claude_md.py`: generates and refreshes the framework and operating-mode sections of a project's `CLAUDE.md`, from `operating_mode` in `.engineering-framework.json` (`autonomous` by default, or `review`). Project text outside the marked blocks is never changed. Older unmarked mode sections are adopted with their mode. `--mode` switches the mode.
- It runs automatically: `connect.sh` at setup (and so `adopt.sh` for new projects), `framework_update.py` on every update (running the NEW version's copy, so new rules reach projects without anyone pasting them; reported in the migration report), and STEP 0 of `START_HERE_PROMPT.md` for projects updating from 2.4 or earlier.
- The autonomous section now routes any request to the matching skill or prompt (features, new apps or frontends, audits, security, releases, AI features, framework tasks) and starts each session with a short health check: framework version, the agent's own unmerged pull requests, failing CI.
- `templates/claude/operating-mode-review.md` for review mode.

### Changed
- The `CLAUDE.md` template no longer embeds the mode section; it is generated. The framework section no longer forbids merging breaking updates in autonomous mode.

## [2.4.0] – 2026-12-16

### Fixed
- **Autonomous mode only applied inside the START_HERE prompt.** A request typed later, such as "build the frontend in React", fell back to the framework's review rules: it asked questions, asked before every commit and pull request, and stopped for an ADR reviewer and C4 reviewers the owner had already delegated.

### Added
- `templates/claude/operating-mode-autonomous.md`: an *Operating mode* section for `CLAUDE.md`. `START_HERE_PROMPT.md` (new STEP 0) installs or refreshes it, so every request in every session runs autonomously: large requests are planned and built in full, plan, ADR and C4 approvals are given as owner (still written as evidence), and pull requests are merged once their checks pass. Framework Section 45.3 defines both modes.

### Changed
- Sections 28.2 (C4 review), 32.3 (ADR review), Phase E and 45 Step 8, the `feature-delivery`, `greenfield-planning` and `autonomous-delivery` skills, the `CLAUDE.md` template (rule 7, C4 row) and the setup prompt defer to the operating mode. Review mode keeps the old behaviour. Waivers, exceptions, enterprise-regulated C4 changes, deployments, force-push and secrets are unchanged.
- The template's Section 0 mode bullet is renamed "Project mode" to avoid confusion with the operating mode.

## [2.3.0] – 2026-12-15

### Added
- **Autonomous mode** (default) in `START_HERE_PROMPT.md`: the owner delegates decisions with safe defaults (recorded in `docs/decisions.md`), approval of the agent's own baselines, plans and conversions, merges after every required check passes, framework updates and release tags. It never weakens gates, adds waivers, force-pushes, deletes data, deploys or asks for secrets. `MODE: review` keeps the old behaviour.
- **Project requirement ID prefixes:** `id_prefixes` in `requirements.yml` (for example `AUTH: security`) makes IDs such as `AUTH-01` valid everywhere (validator, schema, traceability, autopilot guard, discovery, impact). Declared prefixes need two or more digits; built-in ones cannot be redefined. `migrate_requirements.py` keeps project IDs and writes `id_prefixes` with a guessed category.
- **Owner task approval:** `docs/approvals.yml` entries with `method: owner` are verified as merged by `approved_by`, who must administer the repository. Allowed where the profile sets `owner_task_approval: true` (standard, production-saas, ai-llm); not under enterprise-regulated. Waivers never accept it.

### Changed
- **No update token needed.** Without `FRAMEWORK_UPDATE_TOKEN` the update workflow opens one `framework-update` issue with the migration report instead of a pull request, because `GITHUB_TOKEN` cannot push workflow changes. The token remains optional for update pull requests.

## [2.2.0] – 2026-12-15

### Added
- `START_HERE_PROMPT.md`: one prompt for any project (empty, new, existing, outdated or set up). It checks the project's state, runs every applicable procedure from `prompts/` in a fixed order, opens pull requests, stops only for the user's decisions, and resumes from the new state when pasted again. Projects on older versions (no vendored `prompts/`) read the procedures from a temporary clone of production. Tests check that every procedure it routes to exists.

### Changed
- README, `prompts/README.md`, `EXISTING_PROJECT_INTEGRATION.md` and Section 45.1 lead with the single prompt.

## [2.1.0] – 2026-12-15

### Added
- `prompts/`: one copy-paste Claude Code prompt for every process (verify connection, verify evidence, update, automatic updates, update PRs, assess, adopt gates, migrate requirements, choose profile, plan, deliver, implement, fix a failing gate, approvals and waivers, security review, release, disconnect), with an index. Tests check every prompt is indexed, is a single copy-paste block, names only scripts that exist, and never merges, tags, force-pushes or takes secrets in chat.
- Section 45.1: processes are started by prompts; docs give no manual setup procedure.

### Changed
- README, `EXISTING_PROJECT_INTEGRATION.md` and `templates/github/README.md` replace manual setup steps with the prompts. Commands remain only in a "what the prompts run" reference.

## [2.0.1] – 2026-12-15

### Changed
- The gate states whether approval verification is on or off, and `traceability.json` records `approval_verification`, so the evidence shows how waivers were judged.

## [2.0.0] – 2026-12-15

Integration: from one prompt or an existing codebase, through autonomous delivery, to a release decided by evidence, with approvals verified on GitHub. End-to-end guide: `docs/workflows/end-to-end.md`.

### Added
- **Verified approvals** (`scripts/approvals.py`): an approval counts only if its pull request is merged, the approver's latest review is APPROVED, the approver is not the author, the pull request changed the file that records the approval, and the profile's number of approvers is met (`approvers_required`; `enterprise-regulated` requires 2).
  - `traceability.py --verify-approvals` (on automatically in CI when `GITHUB_TOKEN` is set) accepts a waiver only when this holds. Waivers name their `pull_request`.
  - `autopilot.py status --verify-approvals` does the same for C4 task approvals.
- **Release readiness from evidence** (`scripts/release.py check`): READY only when the evidence comes from CI at the release commit, every requirement is VERIFIED or has a verified waiver, every plan task is done, and the changelog has the version. It writes the readiness record and never tags, publishes or deploys.
- End-to-end tests of the tool chain on the worked example (plan → autopilot → release decision).

### Changed
- Reusable quality-gate workflows and the workflow templates request `pull-requests: read` and pass `GITHUB_TOKEN` to the gates, so approvals can be verified. **Adopters must grant `pull-requests: read` to the `quality-gates` job** (the templates already do).
- Waivers without verification still fail closed; `--accept-unverified-waivers` remains for local runs only.

### Deprecation schedule
- `docs/requirements.md` compatibility mode and `SECURITY_REQ` remain supported in 2.0, so adopters are not broken. They will be removed no earlier than 3.0; the exact schedule is an open decision (spec open decision 4). This replaces the earlier "removed in 2.0" notice.

 – 2026-12-15

Autonomous implementation, testing and repair, inside enforced limits.

### Added
- `scripts/autopilot.py`:
  - `status` derives every task's state from the approved plan and the latest traceability report: done only when all its requirements are VERIFIED; `awaiting-approval` for C4 tasks until `docs/approvals.yml` names a reviewer and pull request; `human-only` for production, destructive and sign-off work; `escalated` after three failed attempts.
  - `record` keeps the attempt log.
  - `guard` fails a change that weakens verification: deleted, skipped or assertion-stripped tests, removed requirement IDs or evidence tags, lowered risk, removed evidence, new waivers, or edits to the framework, gates or CI.
- Skill **`autonomous-delivery`**: the status → impact → implement → verify → repair → guard → pull request loop, with three autonomy levels.
- Workflow template `templates/github/workflows/autopilot-guard.yml`: strict on pull requests labelled `autopilot`, warnings otherwise.

### Known limits
- Approvals in `docs/approvals.yml` are checked for form only; verifying them against GitHub reviews comes in 2.0.

 – 2026-12-15

Greenfield: one prompt to an approved plan, before any code.

### Added
- Skill **`greenfield-planning`**: from a natural-language product request, Claude Code asks only the questions that change the design, then writes a product brief, `requirements.yml` (profile, risks, evidence contracts), ADRs, an architecture note and `docs/plan.yml`, opens one pull request and stops for approval.
- `scripts/plan.py` (`validate`, `order`, `render`): plan schema v1. Every requirement must be delivered by a task; dependencies must form an order; every task needs acceptance criteria; C4 tasks must require approval; C5 is never planned; unknown requirement IDs are rejected.
- Worked example `docs/examples/greenfield-employee-management/` (14 requirements, 12 tasks, 2 ADRs), validated in CI.

 – 2026-12-15

Engineering profiles and a focused, verified standards registry.

### Added
- **Profiles** (`profiles/`): `standard`, `production-saas`, `enterprise-regulated`, `ai-llm`. A `requirements.yml` names one with `profile:`; its policy is enforced: which risks make PARTIAL and CONTROL-FAILED fail the gate (enterprise-regulated also blocks at medium) and minimum risk per category (for example security ≥ high). No profile can relax the high/critical defaults.
- **Standards registry** (`standards/registry.yml`): 12 standards, each implemented, partial or reference-only, with the framework file that implements every control and the evidence it produces. Editions come from `STANDARDS_REGISTER.md`.
- `scripts/standards.py validate` keeps registry, register and profiles consistent (unverified editions, missing files, unknown evidence types and over-claimed status all fail); `standards.py coverage --profile NAME` reports what a profile's standards are actually backed by and never claims conformance.
- IEEE 1012-2024 added to the standards register (verified 2026-12-15).

### Changed
- Samples and starters declare `profile: standard`; the JSON Schema lists the profiles.

 – 2026-12-15

Brownfield: understand an existing project before changing it.

### Added
- `scripts/discover.py`: read-only inventory of an existing repository (languages, manifests and dependencies, frameworks, tests with requirement IDs and evidence tags, CI, infrastructure, API specs, migrations, docs, security files, licence, framework adoption, git activity and hotspots, debt markers) and framework Mode A/B/C. Refuses to write inside the project and fails if the project changed during the run. Contributor e-mail addresses are counted, never stored.
- `scripts/baseline.py`: assessed baseline from the discovery (and optionally a gate run's traceability report): area ratings, findings register (ID, condition, expected, risk, P0–P4, recommendation, effort, evidence), prioritised plan. DRAFT until approved by a pull request merged by someone other than its author; never claims more than the evidence ("Unable to verify").
- `scripts/impact.py`: change-impact analysis for a branch: changed files and modules, reverse import graph (Python, JS/TS, Java) to dependents and affected tests, requirements and their risk, suggested change class C1–C5 with reasons and the Section 28.2 checks. The class is never a downgrade.
- CI job `brownfield-test`; 19 unit tests.

### Changed
- `existing-project-audit` skill uses the three tools and requires impact analysis for every later change.
- 1.5.0 readiness record filled in (production run 44).

 – 2026-12-15

Trustworthy evidence: a requirement passes only when the evidence it declares has passed, at the commit being released. Release gates: `docs/releases/1.5.0-readiness.md`.

### Added
- Apache-2.0 `LICENSE` and `NOTICE`; SPDX identifiers on every script; README license section (v1.5 spec, PR 1).
- `framework_check.py` fails when a vendored framework of 1.5 or later has no `LICENSE`.
- Structured requirements: `docs/requirements.yml` (schema_version 1), `schemas/requirements.schema.json`, validated loader `scripts/requirements_model.py`; pinned PyYAML in `scripts/requirements.txt`.
- **Typed-evidence traceability (v1.5 core).** With `requirements.yml`, a requirement is VERIFIED only when every evidence type it declares as mandatory passes. New outcomes PARTIAL and WAIVED; CONTROL-FAILED flag for failed supporting evidence; risk-based enforcement (PARTIAL fails at high/critical, warns at low/medium).
- Scanner and coverage reports can never verify a test-type requirement: `--evidence ID=KIND@TYPE:...` accepts only technical or governance types, and SARIF reports must declare one.
- pytest marker `@pytest.mark.evidence("integration_test")` in the starter and sample `conftest.py`.
- `AUTO` report binding: coverage, SAST and dependency reports link only to requirements that list their evidence type. Unlinked reports are shown and still fail the gate if they fail. New variables `SAST_REQ`, `DEPENDENCY_REQ` (spec AC-6).
- **Commit-bound evidence provenance (spec AC-7).** `scripts/evidence_manifest.py`: every gate records each report it writes (SHA-256, tool and version, execution state) in `reports/evidence-manifest.json`, bound to the commit. `traceability.py --manifest` fails reports that are unlisted, modified, written before the run, or from a tool that was skipped or errored, and fails the gate if the manifest is missing, belongs to another commit, or tracked files changed in CI. Local runs are labelled LOCAL. The Java `ALLOW_SKIP_SCA=1` path is now recorded as skipped and can no longer pass as a clean scan. The manifest is included in the signed evidence bundle.
- **Migration tool** `scripts/migrate_requirements.py`: converts a v1.4.x `requirements.md` to `requirements.yml`, keeps scanner-verified SEC rows only when their text is about scanning, moves other SEC rows to test evidence, and flags every decision it cannot make. CI job `migration-test` proves a v1.4.3 project passes unchanged, migrates and passes again (spec AC-9).
- Framework Section 27.3 documents requirement contracts, outcomes and provenance; `templates/CLAUDE.md` tells Claude Code to declare evidence types and never mark a requirement done before it is VERIFIED.
- **Node SAST with Semgrep.** The Node gate has a `sast` step: pinned Semgrep (`scripts/requirements-sast.txt`) with framework-maintained local rules (`templates/semgrep/javascript-security.yml`: eval, `new Function`, vm, shell injection, DOM HTML injection, weak hashes, disabled TLS verification, hard-coded JWT secrets). The rules' SHA-256 is checked before scanning, nothing is downloaded, and the rule version and hash are recorded in the evidence manifest. Each rule has vulnerable and clean fixtures, tested in CI (`tests/semgrep/run.sh`). Node samples and starters gain SEC-002 (sast).
- Evidence type from the test name, `[evidence:integration_test]`, for node:test, JUnit 5 display names and any runner. Node and Java sample and starter tests declare `unit_test`. Conflicting types on one test are an error.
- **Negative-test parity.** New cases `node-low-coverage`, `node-sast-finding`, `node-vulnerable-dependency` and a Java suite (`all-java`: failing test, low coverage, SAST finding, vulnerable dependency, untraced requirement, scanner-only authentication) in the CI matrix. Cases can require the expected reason, so a rejection for the wrong reason fails.
- Cross-stack parity test (spec AC-8): the same results written by pytest, node:test and Maven Surefire give identical outcomes.
- Negative tests `py-scanner-only-auth` and `node-scanner-only-auth`: a clean scan must not verify an authentication requirement (spec AC-5).

### Changed
- **No implicit `SEC-001`.** Gate scripts no longer bind scanner reports to `SEC-001` by default; `SECURITY_REQ` is deprecated (removed in 2.0).
- Sample projects and starters use `docs/requirements.yml`; the former single SEC-001 is split into SEC-001 (dependency_scan) and SEC-002 (sast). Python sample and starter tests declare `unit_test`.
- Gate scripts and reusable workflows use `docs/requirements.yml` when present, else `docs/requirements.md`. Workflow templates name `docs/requirements.yml`.
- Reusable quality-gate workflows install the framework's pinned script dependencies.
- Waivers fail closed until approval verification against GitHub reviews is implemented (`--accept-unverified-waivers` for local use).

### Deprecated (removed in 2.0)
- `docs/requirements.md` tables (compatibility mode).
- `SECURITY_REQ` (use `SAST_REQ` and `DEPENDENCY_REQ`).

### Compatibility
- Projects with `docs/requirements.md` keep the v1.4.3 outcomes and labels unchanged, with a deprecation warning, and do not need PyYAML.

## [1.4.3] – 2026-12-14

### Added
- **Setup prompt step 6: fill in CLAUDE.md from the codebase.** Claude Code replaces every template placeholder (project, purpose, operating mode, stack, critical journeys, commands, conventions, paths, `<stack>`) with facts from the repository:
  - Sources are README, manifests, build files, CI, linter configs and git history.
  - Safe commands are run and marked `# verified YYYY-MM-DD`, `# FAILS: …`, `# not run: …` or `# none found`. Deploy, migration, production and secret-dependent commands are never run.
  - Inferred facts are marked "(inferred: please confirm)", and unknowns stay as `TODO(confirm): …` questions. Nothing is guessed.
  - A project's own pre-existing CLAUDE.md is changed only through a diff the user approves.
  - The step ends with a placeholder check and the project's Markdown formatter.
- The template has a **"Facts last verified: date at commit SHA"** line, so stale facts are visible.
- `tests/scripts/test_claude_md_template.py` fails CI if the template's placeholders and the setup prompt's fill step drift apart.

### Changed
- The template header points to `.engineering-framework.json` for the version, instead of a hard-coded version that went stale.
- The command legend no longer uses angle brackets, so the placeholder check has no false positives.
- Already-connected projects that run the setup prompt also get CLAUDE.md filled or refreshed.
- The integration guide explains how to request the fill for projects connected by hand.

## [1.4.2] – 2026-12-14

### Fixed
- **Claude Code skills were never installed.** The `CLAUDE.md` written at setup referred to `.claude/skills/`, but `connect.sh` and `adopt.sh` did not install anything there. Setup now installs all five framework skills.

### Added
- **`scripts/install_skills.py`**, an idempotent installer. Each skill is reported as installed, unchanged, updated (only when the project's copy equals the previous framework version's) or customized (kept, with a warning). Customized skills are never overwritten.
- `framework_update.py` runs the installer from the **newly merged** framework version, with the previous version's skills as reference. New skills arrive with updates, unmodified skills are refreshed, and the migration report lists every skill outcome.
- Tests:
  - 7 unit tests for the installer.
  - The upgrade test now checks skills in new and existing projects: all installed; same-name and extra project skills kept; a warning shown; reruns change nothing; and, after an update, a new skill installed, an unmodified skill refreshed, a customized skill kept and the outcomes reported.
  - The CI adoption job asserts that every framework skill is present.

### Changed
- Skill files are Prettier-formatted, so Node projects pass their format gate with the skills installed.
- The setup prompt, integration guide, CLAUDE.md framework section and Section 44.2 describe the installed skills.

### Migration (projects connected with 1.4.0 or 1.4.1)
- Their vendored updater predates the installer, so the update PR to 1.4.2 does not install skills by itself. On that update PR, run `python3 engineering-framework/scripts/install_skills.py --source engineering-framework/templates/skills` and commit the result. Later updates handle skills automatically.

## [1.4.1] – 2026-12-14

### Added
- **`CLAUDE_CODE_SETUP_PROMPT.md`**, linked first in the README. It is one prompt to paste into Claude Code in any folder. Claude:
  - detects NEW, EXISTING or ALREADY CONNECTED and the stack;
  - prepares Git safely;
  - connects the framework with `adopt.sh` or `connect.sh` (or the manual steps where bash is unavailable);
  - verifies the result and reports;
  - then runs the assessment or discovery and waits for approval.

  It never pushes, merges or changes application code without asking.

### Changed
- `scripts/adopt.sh` also accepts a fresh repository that holds only `.git`, README, LICENSE, `.gitignore` or `.gitattributes`, such as an empty clone of a new GitHub repository. Existing files are kept and the starter's `.gitignore` lines are appended. Folders with other content are refused, with a pointer to `connect.sh`.

## [1.4.0] – 2026-12-14

Version 1.4 adds the **Framework Update Manager**. Projects connect to the framework once, then receive new versions as reviewed, CI-tested pull requests. The master framework gets Section 45.1–45.2 only.

### Added
- **`VERSION`** file. Framework releases follow Semantic Versioning, and CI checks that VERSION matches the newest CHANGELOG entry.
- **`scripts/connect.sh`** connects an existing project. In one commit it:
  - vendors the framework with `git subtree add --squash` at one exact commit into `engineering-framework/`;
  - writes `.engineering-framework.json`;
  - installs `ci.yml` (optional, per stack) and `framework-update.yml`, both pinned to that commit;
  - adds the CLAUDE.md framework section.
- **`scripts/adopt.sh`** now creates new projects the same way (starter, `git init`, then `connect.sh`) instead of copying scripts.
- **`scripts/framework_check.py`** (`framework-version` gate, run first by every gate script in connected projects). It fails unless the manifest, the vendored `VERSION`, the last subtree sync commit and every reusable-workflow pin name the same version and commit.
- **`scripts/framework_update.py`** does the following:
  - fetches the track branch;
  - merges the new commit into the subtree (`git subtree merge --squash`);
  - repins the manifest and workflows in one commit;
  - writes a migration report (changelog since the project's version, changed files, breaking flag);
  - refuses downgrades, and never pushes or merges.
- **`reusable-framework-update.yml`** and the caller `templates/github/workflows/framework-update.yml`. They run daily, push one update branch, open or update one PR, and label it `framework-update` and, when breaking, `breaking-change`. They support an `update-token` (GitHub App or fine-grained PAT), so CI runs on the PR; without one, they warn in the PR body.
- **`EXISTING_PROJECT_INTEGRATION.md`**, a step-by-step guide for existing projects, linked from the top of the README. It covers prerequisites, one-command and plain-Git connection (tested), the CLAUDE.md setup, update-token setup, an assessment prompt, staged gate adoption, update handling, manual updates, verification, troubleshooting and disconnecting.
- **`templates/claude/framework-section.md`**: CLAUDE.md instructions for layered framework loading, the no-edit rule for vendored files, and how Claude Code handles update PRs.
- **Tests:**
  - `tests/update/run.sh` checks the update path end to end with 23 checks: a breaking update, a non-breaking update, a no-op second run, three kinds of drift, shallow and full clones, and a refused downgrade.
  - The negative case `py-framework-drift` checks that a hand-edited pin is rejected at the `framework-version` gate.
  - Unit tests for the manifest helpers bring the script tests to 31.

### Fixed
- The reusable gate workflows now check out full Git history. With the default shallow checkout, the `framework-version` gate could not see the subtree sync commit and would have failed in every connected project. `framework_check.py` now names the cause (`fetch-depth: 0`), and `tests/update/run.sh` covers shallow and full clones.
- Templates installed by `connect.sh` are Prettier-formatted, so Node projects pass their format gate on the first run.

### Changed
- Starters exclude `engineering-framework/` from ruff, Prettier and ESLint, because the vendored framework is checked in its own repository.
- Caller CI templates point `framework-scripts-dir` at `engineering-framework/scripts` when installed by `connect.sh`.
- The CI adoption, negative-test and update-test jobs use full Git history, because subtree needs it.

### Notes
- Pull requests opened with the default `GITHUB_TOKEN` do not trigger CI. Configure `FRAMEWORK_UPDATE_TOKEN` in each project.
- Changing `.github/workflows` files from automation requires a token with the `workflows` permission.

## [1.3.0] – 2026-12-14

Version 1.3 strengthens the evidence and tests adoption. The master framework gets short cross-references only (Sections 27.3, 27.4 and 30.4).

### Added
- **Traceability v2** (`scripts/traceability.py`):
  - It parses gate reports instead of checking that they exist: `cobertura`, `lcov` and `jacoco` coverage against a threshold; `bandit`, `pip-audit` and `npm-audit` findings against a level; `sarif` results against a level. `file` evidence is existence-only.
  - It gives each requirement one of four outcomes: GATE-VERIFIED, EVIDENCE LINKED, FAILED or NO EVIDENCE. A failed test or gate always yields FAILED. Missing or malformed reports fail.
  - `--require-gate` also rejects EVIDENCE LINKED.
  - Its documentation states that GATE-VERIFIED is evidence, not proof of correctness.
- **Evidence bundle v2** (`scripts/evidence_bundle.py`): writes a manifest with file hashes, tool versions and run metadata (repository, workflow ref, run ID and attempt, commit, ref, event) plus a deterministic `evidence-bundle.zip`. `github.actor` and `triggering_actor` are stored under `unverified_metadata`, with a note that they are not verified human identities.
- **Signed evidence:** each reusable workflow attests the zip with `actions/attest` v4.2.2 (pinned SHA; Sigstore-signed SLSA provenance), verifies it with `gh attestation verify` in the same job, and saves the verification result.
- **Gate scripts** `scripts/gates/{python,node,java}.sh`: the reusable workflows call them, so CI and local runs are identical. Each failure names its gate (`GATE FAILED: <name>`).
- **Java:** `reusable-java-quality-gates.yml` and `examples/java-service`, using Spotless/google-java-format, JUnit 5 with display-name IDs, JaCoCo, SpotBugs + FindSecBugs (SARIF), CycloneDX and Grype (SARIF).
- **Starters and adoption:** `templates/starters/{python,node,java}` and `scripts/adopt.sh`, which scaffolds a fresh Git repository with the starter, the framework scripts and a caller workflow. The CI adoption job runs that project's gates for all three stacks.
- **Negative tests** (`tests/negative/run.sh`): six deliberately broken projects (Python: failing test, low coverage, SAST finding with lint suppressed, untraced requirement; Node: failing test, untraced requirement). Each must be rejected at the named gate.
- **Unit tests** for both scripts (`tests/scripts/`, 27 tests).
- `templates/github/workflows/java-ci.yml`. Caller templates now grant the attestation permissions and expose `min-coverage` and `attest`.

### Changed
- In the Python gates, SAST now runs before tests, so static findings are reported first. Coverage is a separate gate.
- **Standards register:** the ten remaining industry frameworks are verified, with a dated note of what each source stated. Found OWASP Top 10 for LLM Applications 2026, CWE 5.0 (Schema 8.0), NIST draft AI RMF 2.0 (2026-12-09; 1.0 remains final), and SAMM listed as 2.2.0 on the OWASP project page. Also recorded MASVS 2.1.0, API Security Top 10 2023, SPDX 3.0, CVSS 4.0, DORA's five metrics and SemVer 2.0.0.
- `templates/github/README.md` was rewritten to cover the gate order, evidence kinds, signing and conventions.

### Known limitations
- Attestations prove which repository, workflow and commit produced a bundle, not who the person was.
- Private repositories need a GitHub plan that supports attestations; otherwise set `attest: false`.
- Starters and CI templates cover Python, Node and Java only.

## [1.2.0] – 2026-12-14

Version 1.2 makes the framework **executable and verifiable**. No new top-level sections were added; new rules are subsections of existing sections.

### Added
- **Reusable CI workflows** in `.github/workflows/`: `reusable-python-quality-gates.yml`, `reusable-node-quality-gates.yml` and `reusable-secret-scan.yml`. Every third-party action is pinned to a full commit SHA, with the release tag in a comment.
- **`framework-ci.yml`**: runs on pushes and pull requests to `production`. It checks the framework scripts (lint, strict types, Bandit, and a test that the traceability gate fails when it should), runs Gitleaks over the full history, and runs the reusable gates on both sample services.
- **`examples/python-service`** (pytest, 100% branch coverage, ruff, strict mypy, Bandit, pip-audit, CycloneDX) and **`examples/node-service`** (node:test, ESLint, Prettier, TypeScript checkJs, npm audit, CycloneDX). Both have requirements traced to tests.
- **`scripts/traceability.py`**: builds a requirements traceability matrix from JUnit XML with only the standard library. With `--strict` it fails on unverified, failed or unknown requirements.
- **`scripts/evidence_bundle.py`**: writes an evidence manifest containing the commit, CI run URL, tool versions and SHA-256 hashes.
- `templates/github/README.md` describes the conventions, and `templates/github/workflows/{python,node}-ci.yml` are the caller workflows.
- Framework subsections:
  - 9.1 API compatibility governance.
  - 9.2 Data migration rehearsal and rollback evidence.
  - 11.7.1 Accessibility conformance evidence (testing with real assistive technology, WCAG-EM, ACR/VPAT).
  - 27.3 and 27.4 reference implementations.
  - 30.4 Executable reference implementation.
  - 30.5 Licence policy enforcement.
  - 31.3 Flaky-test quarantine and recovery policy.
  - 33.4.1 AI release thresholds.
  - 33.9 Human oversight controls.
  - 36.1 SBOM monitoring after release and VEX.
- Section 2 now lists editions for the 29119 parts, 27017:2026, 27018:2025 and 20246, and adds EN 301 549 and ISO/IEC 40500.

### Changed
- **The standards register is fully re-verified.** All 38 ISO, IEC, IEEE and W3C entries were checked against their official pages, with direct links. The check found new editions (27017:2026, 27018:2025) and revisions in progress (29148, 42020, 42030, 24765, 22301, 31000). Five industry frameworks are verified (OWASP Top 10 2025, ASVS 5.0.0, SSDF 1.1 final with 1.2 in draft, SLSA 1.2, CycloneDX 1.7); ten remain "To verify".
- The placeholder workflow `templates/github/workflows/quality-gates.yml` was replaced by the executable workflows above. CI now triggers on `production`.
- The release-readiness, security-review and AI-evaluation skills reference the new subsections.

### Known limitations
- The CI templates cover Python and Node. Other stacks get documented guidance only (`templates/github/README.md`).
- actionlint was not run on the workflows, so their validity is shown by the GitHub Actions run itself.

## [1.1.0] – 2026-12-14

Version 1.1 makes the framework **measurable, enforceable, project-aware and safe to operate**. The Version 1.0 structure is preserved: Sections 1–26 keep their numbers, and new material is added as Sections 0 and 27–44.

### Added
- **Section 0 – Project state detection.** Detects new, existing and partially built repositories and picks the operating mode automatically, so one prompt covers all cases.
- **Section 27 – Evidence-based engineering and traceability.** Requirement IDs, automated requirement → code → test → release links, and an evidence store.
- **Section 28 – Risk-based execution.** Change classes C1–C5 with a mandatory-checks matrix and risk-based test selection.
- **Section 29 – Definitions of Done** for features, bug fixes, security fixes, releases and production deployments.
- **Section 30 – Automated enforcement.** CI/CD policy gates, branch protection and policy as code.
- **Section 31 – Engineering metrics.** DORA metrics, quality KPIs and test reliability (flaky-test tracking).
- **Section 32 – Architecture governance.** Architecture rules and automated fitness functions.
- **Section 33 – AI/ML and LLM engineering lifecycle.** Covers model selection, data provenance, versioning, regression evaluation, output validation, RAG evaluation, AI security, drift, human oversight, and cost and latency.
- **Section 34 – Data governance and multi-tenant SaaS.** Covers data classification, lineage, tenant isolation and cross-tenant security testing.
- **Section 35 – Operational resilience.** SLOs, error budgets, RTO/RPO validation, DR exercises and capacity planning.
- **Section 36 – Supply-chain security evidence.** Provenance attestations, signing, SBOMs and reproducible builds.
- **Section 37 – Security assurance.** Vulnerability remediation SLAs and penetration-test scope.
- **Section 38 – Engineering exception management.**
- **Section 39 – Internationalization and localization.**
- **Section 40 – Cost management and FinOps.**
- **Section 41 – Change governance and progressive delivery.**
- **Section 42 – Platform engineering and developer experience.**
- **Section 43 – Standards version register**, plus `STANDARDS_REGISTER.md`.
- **Section 44 – Claude Code instruction layering.** Keeps CLAUDE.md concise and moves specialized workflows into skills.
- `templates/` folder with a concise `CLAUDE.md`, five starter skills, a CI quality-gates workflow, a pull request template and an exception record.

### Changed
- The final initialization section moved from Section 27 to **Section 45** and now starts with mode detection (Step 0).
- Sections 2, 3, 4, 11, 14, 15, 16, 20, 21, 23, 24, 25 and 26 now cross-reference the new sections. The feature workflow (Section 23) now includes change classification, evidence and DoD in its completion report.
- Section 2 gained an AI standards subsection (2.8) and standards-governance rule 11.
- Universal engineering rules extended from 25 to 30.
- `EXISTING_SOFTWARE_PROJECT.md` is now the companion procedure for Modes B and C and is applied automatically. Its baseline assessment covers traceability, CI gates, metrics, AI, data governance, resilience and supply chain.
- README updated for the single-prompt workflow.

### Notes
- Standards marked "To verify" in `STANDARDS_REGISTER.md` have not been re-checked yet.
- ISO alignment and documented processes do not establish ISO certification.

## [1.0.0]
- Initial master framework, existing-project adoption prompt and README.
