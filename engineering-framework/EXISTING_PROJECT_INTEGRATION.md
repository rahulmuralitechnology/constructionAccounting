# Existing Project Integration Guide

How to connect an **existing** project to the Engineering Framework without rewriting it, and keep it current. Framework reference: Sections 0, 44 and 45.1–45.2 of `FRAMEWORK.md`; detailed audit procedure: `EXISTING_SOFTWARE_PROJECT.md`.

**Shortcut: paste [START_HERE_PROMPT.md](START_HERE_PROMPT.md) and it runs every step below that applies, in order.** Every step is also its own copy-paste Claude Code prompt. Open Claude Code at your project's root (`claude`) and paste the prompt named in each step. You don't run the commands yourself. The [reference](#reference-what-the-prompts-run) at the end shows what the prompts run, for review and troubleshooting. All prompts: [prompts/README.md](prompts/README.md). New projects use the same setup prompt.

---

## What you get

| Piece | Where | Responsibility |
|---|---|---|
| Framework repository | GitHub, `production` branch | Central engineering standard |
| Vendored framework | `engineering-framework/` (Git subtree) | Local copy at **one exact commit**. Never edited in the project. |
| Version manifest | `.engineering-framework.json` | Records the framework version and commit the project uses |
| `framework-version` gate | `engineering-framework/scripts/framework_check.py` | Fails if the manifest, subtree and CI pins disagree |
| Claude Code instructions | `CLAUDE.md` (framework section appended) | Layered framework loading, no-edit rule, update handling |
| Other AI tools' rules | `AGENTS.md`, plus `GEMINI.md`, `.cursor/rules/`, `.github/copilot-instructions.md`, `.windsurf/rules/`, `.clinerules/` and ignore files for the tools the project uses | Generated from `CLAUDE.md` by `scripts/agent_files.py`; never edit the generated block |
| Claude Code skills | `.claude/skills/` | Step-by-step workflows: `feature-delivery`, `existing-project-audit`, `greenfield-planning`, `autonomous-delivery`, `security-review`, `release-readiness`, `ai-feature-evaluation`, `independent-verification`, `contribute-upstream` |
| Update workflow | `.github/workflows/framework-update.yml` | Applies non-breaking framework updates automatically after CI passes; otherwise opens one issue or pull request |
| Project CI | Your workflows plus the reusable gates | Regression, quality and security checks, with signed evidence |

Your existing source code, configuration and history stay as they are. The connection adds files; it does not change application code.

---

## Prerequisites

- Git 2.x with `git subtree` available (`git subtree -h` prints usage; it ships with Git for Windows and most Linux and macOS installs).
- Python 3.10 or newer (used by the framework scripts).
- The project is a Git repository with a **clean working tree**.
- **For automatic updates:** the project is hosted on GitHub with Actions enabled. Projects that exist only on your computer get everything except the scheduled update PRs; update them with [prompts/update-framework.md](prompts/update-framework.md).

The setup prompt checks these for you and tells you what is missing.

---

## Step 1 — Connect the framework

Paste **[CLAUDE_CODE_SETUP_PROMPT.md](CLAUDE_CODE_SETUP_PROMPT.md)**. It checks the working tree (it never discards your work), creates a branch, vendors the framework at one exact commit, writes `.engineering-framework.json`, installs the update workflow, the `CLAUDE.md` section and the skills, runs the `framework-version` check, and asks before pushing or opening a pull request. Existing projects start without the stack CI gates; they come in Step 4, after the assessment.

---

## What the setup configures for Claude Code

The appended section (from `templates/claude/framework-section.md`) tells Claude Code:

- **What to read, and when.** On every task it reads `CLAUDE.md` plus only the framework sections the task needs (classification is Section 28 and Definition of Done is Section 29), not the whole 80 KB framework. It reads the full framework for new projects, audits and major changes.
- **The rules.** The framework is the standard. Deviations need a recorded exception (Section 38). Files in `engineering-framework/` are never edited, and the framework version is never changed by hand. Gates and security controls are never weakened to make something pass.
- **How to handle framework update pull requests** (see [Step 6](#step-6--keep-the-framework-up-to-date)).

The skills in `.claude/skills/` hold the step-by-step workflows that Claude Code loads when a task matches:

| Skill | Used for |
|---|---|
| `feature-delivery` | Features, changes, bug fixes, refactoring. Change class, checks, evidence, Definition of Done. |
| `existing-project-audit` | Assessments, gap analysis, baselines. |
| `autonomous-delivery` | Works through an approved plan: implement, verify, repair, within approval limits and the autopilot guard. |
| `greenfield-planning` | A new product from one prompt: brief, requirements, ADRs, architecture and a validated plan, approved before any code. |
| `security-review` | Authentication, payments, personal data, infrastructure, and security fixes. |
| `release-readiness` | Preparing a release or deployment. |
| `ai-feature-evaluation` | Features that use AI or LLM models. |
| `independent-verification` | A finished module, tested by a separate verifier agent in its own sandbox. |
| `contribute-upstream` | Sharing the project's own rules back to the framework, with the owner's approval. |

Edit them freely for your project. Updates never overwrite a skill you have changed; they report it in the update PR instead.

Keep your project-specific instructions (build commands, conventions, architecture notes) above that section. If `connect.sh` created `CLAUDE.md` from the template, its placeholders (project, commands, conventions, paths) need real values. The [setup prompt](CLAUDE_CODE_SETUP_PROMPT.md) makes Claude Code fill them from the codebase: it runs safe commands to mark each one verified or failing, records the commit the facts were checked at, and leaves `TODO(confirm)` questions instead of guessing.

---

## Step 2 — Assess the project

Paste **[prompts/assess-existing-project.md](prompts/assess-existing-project.md)**. It runs read-only discovery and the baseline, records real test results, writes the findings and a staged plan to `docs/00-project-audit/`, and opens a DRAFT pull request. Nothing else changes until you approve it.

---

## Step 3 — Framework updates (no setup needed)

Nothing needs setting up. The daily `framework-update` workflow checks for a new version. From 2.7 a non-breaking update that changes no workflow file is **merged automatically** after your `ci.yml` passes on the update branch, using GitHub's built-in token. Breaking updates, updates that must change workflow files, and CI failures open one issue (label `framework-update`) with the reason and the migration report; [START_HERE_PROMPT.md](START_HERE_PROMPT.md) applies those with your own `gh` login. A project connected before 2.7 needs this once, for the update to 2.7 itself.

**Optional:** to have the workflow open a pull request (instead of an issue) for the updates it cannot merge automatically, add a `FRAMEWORK_UPDATE_TOKEN` secret with [prompts/enable-automatic-updates.md](prompts/enable-automatic-updates.md). With a token, those updates go as follows:

`.github/workflows/framework-update.yml` runs daily and on demand (**Actions → framework-update → Run workflow**). When the framework's `production` branch moves, it:

1. merges the new framework commit into `engineering-framework/`;
2. updates `.engineering-framework.json` and, when the framework's reusable workflows changed, repins every framework workflow reference to that same commit, in one commit. In the same commit it installs new framework skills and updates skills you never changed; skills you customized are kept and listed in the report;
3. pushes the branch `automation/framework-update` and opens or updates **one** pull request with a migration report (changelog since your version, changed files, breaking-change flag);
4. labels the PR `framework-update`, and `breaking-change` for a new major version or a "Breaking" changelog section.

**It never merges these.** Only non-breaking updates that change no workflow file and pass CI are merged automatically (above).

---

## Step 4 — Add the framework's quality gates, in stages

Paste **[prompts/adopt-quality-gates.md](prompts/adopt-quality-gates.md)** once the baseline is approved. It adds the gates in four stages, each its own pull request: the checks that need no restructuring; `docs/requirements.yml` and tagged tests (you confirm the requirements); the stack gates pinned to the manifest commit; then closing gaps one gate at a time. Any exception goes to you for approval (Section 38); a threshold is never lowered silently.

If the project still has a v1.4 `docs/requirements.md`, paste **[prompts/migrate-requirements.md](prompts/migrate-requirements.md)**. To pick or change the profile, paste **[prompts/choose-profile.md](prompts/choose-profile.md)**.

---

## Step 5 — Work on the project

Paste **[prompts/implement-change.md](prompts/implement-change.md)** for a feature or fix, **[prompts/fix-failing-gate.md](prompts/fix-failing-gate.md)** when a gate fails, **[prompts/record-approval.md](prompts/record-approval.md)** for approvals and waivers, **[prompts/security-review.md](prompts/security-review.md)** and **[prompts/release.md](prompts/release.md)** before releases.

---

## Step 6 — Keep the framework up to date

- **An update pull request arrived:** paste **[prompts/handle-update-pr.md](prompts/handle-update-pr.md)**. Breaking updates (labelled `breaking-change`) need a maintainer's approval to merge.
- **Update now, or no GitHub automation:** paste **[prompts/update-framework.md](prompts/update-framework.md)**. It updates to the latest version on a branch, adds new CI permissions, migrates requirements with you, runs the gates and opens a pull request.

---

## Verify the connection

Paste **[prompts/verify-connection.md](prompts/verify-connection.md)** after setup or an update, or when the `framework-version` gate fails.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `framework-version` gate: *this is a shallow clone* | CI checked out with `fetch-depth: 1` | Use `fetch-depth: 0` in `actions/checkout` (the framework's reusable workflows already do) |
| `framework-version` gate: *pins X, manifest says Y* | A workflow pin was edited by hand, or a new workflow was added unpinned | Re-run the update workflow, or set the pin to the manifest commit. Never edit the manifest to match a pin. |
| `framework-version` gate: *VERSION is X but the manifest says Y* | Files under `engineering-framework/` were edited, or a bare `git subtree pull` was used | Revert changes under `engineering-framework/`, then run the updater |
| An issue says a new version is available | The update is breaking, changes workflow files, failed CI, or could not be pushed (the issue says which) | Paste START_HERE_PROMPT.md; it applies the update |
| Update workflow fails pushing `.github/workflows` | The token lacks the *Workflows* permission | Add *Workflows: read and write* to the App or token |
| `connect.sh`: *Working tree is not clean* | Uncommitted changes | Commit or stash, then re-run |
| `connect.sh`: *engineering-framework/ already exists* | Already connected | Use the update workflow or `framework_update.py` instead |
| `git subtree: command not found` | Minimal Git install | Install the full Git package (on Debian/Ubuntu it is included in `git`; on some systems it is `git-subtree`) |
| Format or lint gates complain about `engineering-framework/` | Your tool configs don't exclude it | Exclude `engineering-framework/` in ruff, Prettier, ESLint and similar tools (the starters show how) |
| Updater: *refusing to downgrade* | The tracked branch points to an older version than the manifest | Check `track` in the manifest and the framework's `production` branch |
| Setup or update says *WARNING customized .claude/skills/…* | Your project has its own version of that skill | Nothing is lost: compare it with `engineering-framework/templates/skills/<name>` and merge by hand if you want the framework's changes |
| A skill is missing from `.claude/skills/` | Connected before v1.4.2, or deleted | Run `python3 engineering-framework/scripts/install_skills.py --source engineering-framework/templates/skills` and commit |
| Merge conflicts in `engineering-framework/` during an update | Local edits to vendored files | Drop local edits to vendored files (take the framework's version), then propose the change upstream |

For any failing gate, paste **[prompts/fix-failing-gate.md](prompts/fix-failing-gate.md)**: it applies this table.

---

## Disconnecting

Paste **[prompts/disconnect.md](prompts/disconnect.md)**. It removes the framework in one pull request and never merges it.

---

## Reference: what the prompts run

You don't need to run these yourself. They are here for review, audits and troubleshooting.

### Connecting (the setup prompt)

#### Preparing

```bash
cd path/to/your-existing-project
git status                      # must be clean: commit or stash first
git remote -v                   # confirm origin
git switch -c chore/connect-engineering-framework
```

Working on a branch means the connection arrives as a pull request you can review.

#### Connecting

##### With connect.sh

```bash
git clone https://github.com/rahulmuralitechnology/engineering-framework.git ~/engineering-framework-source
git -C ~/engineering-framework-source switch production
git -C ~/engineering-framework-source pull --ff-only

~/engineering-framework-source/scripts/connect.sh path/to/your-existing-project --stack none
```

In one commit, `connect.sh`:

1. vendors the framework at the current `production` commit into `engineering-framework/` (`git subtree add --squash`);
2. writes `.engineering-framework.json`;
3. installs `.github/workflows/framework-update.yml`, pinned to the same commit;
4. appends the framework section to `CLAUDE.md`, or creates `CLAUDE.md` from the template if none exists. An existing `CLAUDE.md` is kept, and the section is added below it;
5. installs the framework's Claude Code skills into `.claude/skills/`. A skill the project already has under the same name is **kept**, never overwritten, and a warning names it. Re-running the installer changes nothing.

It then runs the `framework-version` check.

**Use `--stack none` for existing projects at first.** The stack CI gates (`--stack python|node|java`) expect the framework's project conventions (see `templates/github/README.md`), and most existing projects won't meet them on day one. Add them in Step 4, once the assessment shows what needs to change. If a `.github/workflows/ci.yml` already exists, `connect.sh` never replaces it.

##### With plain Git commands

```bash
git remote add framework https://github.com/rahulmuralitechnology/engineering-framework.git
git fetch framework production

# Pin to ONE exact commit, never to the moving branch
FRAMEWORK_SHA=$(git rev-parse FETCH_HEAD)
git subtree add --prefix=engineering-framework "$FRAMEWORK_SHA" --squash
FRAMEWORK_VERSION=$(cat engineering-framework/VERSION)

cat > .engineering-framework.json <<EOF
{
  "repository": "https://github.com/rahulmuralitechnology/engineering-framework.git",
  "workflow_repository": "rahulmuralitechnology/engineering-framework",
  "track": "production",
  "prefix": "engineering-framework",
  "version": "$FRAMEWORK_VERSION",
  "commit": "$FRAMEWORK_SHA",
  "update_policy": "pull-request"
}
EOF

mkdir -p .github/workflows
sed "s#<FRAMEWORK_COMMIT_SHA>#$FRAMEWORK_SHA#g" \
  engineering-framework/templates/github/workflows/framework-update.yml \
  > .github/workflows/framework-update.yml

{ echo; cat engineering-framework/templates/claude/framework-section.md; } >> CLAUDE.md
python3 engineering-framework/scripts/install_skills.py --source engineering-framework/templates/skills

git add -A
git commit -m "chore(framework): connect engineering framework $FRAMEWORK_VERSION"
python3 engineering-framework/scripts/framework_check.py
```

These commands produce the same result as Option A. Do **not** use `git subtree add … framework production` directly. That vendors whatever `production` points to at that moment, but records no exact commit, so CI pins and the vendored files can drift apart.

### The optional update token (enable-automatic-updates)

Only needed if you want the workflow itself to open update pull requests (otherwise it opens an issue).

Pull requests created with the default `GITHUB_TOKEN` do **not** trigger other workflows, so CI would silently not run on update PRs. Create **one** of the following, scoped to this repository only:

- **A GitHub App** (best for organisations), installed on the repository with:
  - Contents: read and write.
  - Pull requests: read and write.
  - Workflows: read and write.
  - Issues: read and write (for the labels).

  Mint an installation token in a step before the update job, or use the App token action your organisation already approves.
- **A fine-grained personal access token** for this repository with the same permissions and a short expiry. Rotate it when it expires.

Save it as the repository secret **`FRAMEWORK_UPDATE_TOKEN`** (**Settings → Secrets and variables → Actions**). The *Workflows* permission is needed because each update repins files in `.github/workflows`.

Without the secret, update PRs are still opened, with a warning in the body that CI must be started manually.

### Updating by hand (update-framework)

```bash
git switch -c chore/framework-update
python3 engineering-framework/scripts/framework_update.py --report framework-update-report.md
# Review framework-update-report.md, apply project changes, run the gates, then merge.
```

The updater merges the subtree and repins in one go. Avoid a bare `git subtree pull … production`: it moves the vendored files without updating the manifest or the CI pins, and the `framework-version` gate will (correctly) fail.

### Verifying (verify-connection)

```bash
git log --oneline -3                                   # connection commits
cat .engineering-framework.json                        # version and exact commit
python3 engineering-framework/scripts/framework_check.py
grep -rn "engineering-framework/.github/workflows" .github/workflows
```

Every reference must end in the commit from the manifest.

Every reference must end in the commit from the manifest.
