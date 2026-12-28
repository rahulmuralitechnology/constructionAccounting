<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 45 — FINAL INITIALIZATION INSTRUCTIONS

When this master prompt is first provided:

DO NOT immediately start implementing application features.

Start with:

### STEP 0 – DETECT MODE
Determine whether this is a new, existing or partially built project (Section 0) and state the evidence.

### STEP 1 – DISCOVER
Inspect the complete existing project and understand its structure. In Mode A, run requirements discovery instead of code inspection.

### STEP 2 – ASSESS
Identify architecture, technologies, quality, testing, security and documentation status.

### STEP 3 – IDENTIFY GAPS
Prepare a gap analysis against applicable engineering standards.

### STEP 4 – SELECT STANDARDS
Create a standards applicability matrix with editions, applicability, rationale and evidence requirements, and a project standards register (Section 43).

### STEP 5 – PLAN
Prepare the project engineering roadmap.

### STEP 6 – CONFIGURE
Prepare a concise project CLAUDE.md, relevant skills (Section 44), permissions, CI policy gates (Section 30) and validation procedures.

### STEP 7 – REPORT
Present the project discovery report, risk assessment, recommendations and proposed execution plan.

### STEP 8 – APPROVAL
Wait for approval before making major architectural changes or undertaking significant implementation, unless the project is in autonomous mode (Section 45.3).

## 45.3 Operating modes

- A project runs in **autonomous** mode (the default) or **review** mode, recorded as `operating_mode` in `.engineering-framework.json`. `scripts/claude_md.py` generates the matching section of the project's `CLAUDE.md` from `templates/claude/operating-mode-<mode>.md`, so it applies to every request in every session. `connect.sh` runs it at setup and `framework_update.py` runs the new version's copy on every update, so every project always has the current rules without anyone pasting them. Switch with `claude_md.py --mode review|autonomous`.
- In autonomous mode, each session starts with a short health check (framework version, the agent's unmerged pull requests, failing CI), and any request is routed to the matching skill or prompt and carried through to the end.
- Autonomous mode: the repository owner's standing approval satisfies plan approval, ADR review, C4 reviewer requirements and merges after all required checks pass. Plans, ADRs, threat models and rollback notes are still written as evidence and marked as approved by the owner. Large requests are planned and then delivered in full.
- Always excluded: waivers and exception records (never self-approved); weakening tests or gates; force-push, history rewrites, data deletion, deployment commands and secrets in chat. Under the enterprise-regulated profile, C4 changes and ADRs need a second administrator.
- Review mode: Claude Code asks before C3+ work and never merges.

## 45.1 Connecting a project to the framework

- Every process in this section, and every adoption, delivery and release process in this framework, is started with a copy-paste Claude Code prompt: `START_HERE_PROMPT.md` detects the project's state and runs every applicable procedure from `prompts/` in order; single steps can be run on their own. In autonomous mode (the default since 2.3) the repository owner delegates decisions with safe defaults, approvals of the agent's own baselines and plans, and merges after all required checks pass; decisions are recorded in `docs/decisions.md`. Owner approval of C4 tasks (`method: owner`) is verified (merged by the owner, who administers the repository) and only where the profile sets `owner_task_approval: true`; waivers always need another person. Documentation gives no manual setup procedure; commands appear only as a reference for what the prompts run. Prompts stop for human decisions and never merge, tag, deploy or handle secret values.
- Connect each project to this framework with `scripts/connect.sh` (existing projects) or `scripts/adopt.sh` (new projects from a starter). Both vendor the framework into `engineering-framework/` with `git subtree --squash` at **one exact commit**.
- `.engineering-framework.json` records that commit and its VERSION. The reusable-workflow pins in `.github/workflows` must name the same commit. The `framework-version` gate (`scripts/framework_check.py`) fails the build if the manifest, the subtree or any pin disagree.
- Project code never edits `engineering-framework/`. Changes to the framework go to the framework repository.
- CLAUDE.md gets the framework section (`templates/claude/framework-section.md`). It loads framework sections in layers (Section 44) rather than the whole document on every task.

## 45.2 Receiving framework updates

- The scheduled `framework-update` workflow (reusable: `reusable-framework-update.yml`) checks the framework's `production` branch. When a newer commit exists, it merges it into the subtree, updates the manifest, and repins the workflow references (`workflow_commit`) **only when the framework's reusable workflows changed**. It writes a migration report: the changelog since the project's version, the changed files and a breaking-change flag.
- **Automatic merge, no token (2.7, default `auto-merge: non-breaking`).** A non-breaking update that changes no file in `.github/workflows` is pushed to `automation/framework-update` with the default `GITHUB_TOKEN`; the job starts the project's `ci.yml` there (`workflow_dispatch`, the one event that token may trigger), waits for it, and merges into the default branch only if it passed, then starts `ci.yml` on the default branch and closes any open update issue. A project without `ci.yml` is merged after the consistency check.
- Framework releases follow Semantic Versioning. A major version, or a changelog section headed "Breaking", is labelled `breaking-change` and needs maintainer approval.
- **Never merged automatically:** breaking updates; updates that must change workflow files (the default `GITHUB_TOKEN` cannot push them); CI failures; merge conflicts; and default branches whose rules block the push. These open one issue with the reason (or, with an optional App or fine-grained token, one pull request), and the update is applied through Claude Code with the developer's credentials (2.3). Claude Code applies any project-side migration on the same branch, following the CLAUDE.md framework section. Set `auto-merge: off` in the project's `framework-update.yml` to review every update.
- A manual or token update that repins also upgrades the caller workflows once (`workflow_dispatch` in `ci.yml`, `actions: write` in `framework-update.yml`), so projects connected before 2.7 merge automatically from the update after that.
- Downgrades are refused, and hand-edited pins fail the `framework-version` gate.

---
