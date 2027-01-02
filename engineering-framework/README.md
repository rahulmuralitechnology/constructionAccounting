# Engineering Framework for AI coding tools

**Version 2.11.0** · [Changelog](CHANGELOG.md) · [Standards register](STANDARDS_REGISTER.md) · [Apache-2.0](LICENSE) · [![framework-ci](https://github.com/rahulmuralitechnology/engineering-framework/actions/workflows/framework-ci.yml/badge.svg?branch=production)](https://github.com/rahulmuralitechnology/engineering-framework/actions/workflows/framework-ci.yml)

An engineering framework that makes Claude Code build software the way a disciplined engineering organisation would. It covers requirements, architecture, secure development, testing, CI/CD, releases and operations, for new and existing projects.

It does more than describe good practice. It enforces it:

- **Every requirement needs proof.** A requirement passes only when the evidence it declares (unit, integration or end-to-end tests, coverage, security scans) has actually passed on that commit. A clean scanner can't stand in for an authentication test.
- **Quality gates run in CI** for Python, Node and Java. They cover tests, coverage, static security analysis, dependency scanning, SBOMs, secret scanning and traceability, with signed evidence for every run.
- **Claude Code does the work, within limits.** From one prompt it plans, builds, tests, merges and releases. It classifies every change by risk and can never weaken tests or gates to make them pass.
- **Projects stay current.** Each project pins the framework at one exact version and receives updates only as reviewed pull requests.

---

## Quick start: one prompt

1. Open a terminal in your project folder. It can be empty, a new project, an existing codebase, or one already connected to an older framework version.
2. Start your AI coding tool there: Claude Code (`claude`), OpenAI Codex, Gemini CLI, Cursor, OpenCode, GitHub Copilot agent mode, Windsurf or Cline.
3. Paste the prompt from **[START_HERE_PROMPT.md](START_HERE_PROMPT.md)**. To ask for something specific, add it on the prompt's last line (for example, "add email verification").

That's it. There is no setup: no tokens to create, no settings to change, no pull requests to merge by hand. Claude Code then:

1. **Checks where the project stands:** connected or not, framework version, requirements, assessment, plan, gates, CI status, framework updates. It shows you a table of what it found.
2. **Does everything that applies, in order:** connects or updates the framework, converts your requirements (keeping your own IDs, such as `AUTH-01`), assesses existing code or plans a new product, adds the quality gates, fixes formatting and failing checks, adds missing tests, builds the plan, runs a security review and creates the release.
3. **Merges its own work:** each step is a pull request that it merges once every required check has passed. Decisions it would otherwise ask you about, it takes with the framework's recommended default and records in `docs/decisions.md`.
4. **Keeps going** until the project is complete or genuinely blocked, then gives you one summary: what it merged, what it decided, what's blocked and why.

**It stays that way, for every project.** Setup and every framework update write an *Operating mode* section into the project's `CLAUDE.md`, which Claude Code reads on every request. It starts each session with a quick health check (framework version, its own unfinished pull requests, failing CI), then works out what kind of request you made and follows the matching procedure. So afterwards you can simply type what you want in any session, such as *"build the frontend in React"*, and it plans it, builds all of it, merges each step once its checks pass, and reports at the end.

The only question you may get is at the start, when it can't proceed without an answer (for an empty folder: what to build). Paste the prompt again any time to carry the project forward, for example after a new framework version.

### Limits that always apply

Autonomous mode (the default) means you delegate decisions and merges to Claude Code as the repository owner. It still never:

- weakens tests, lowers thresholds or risks, skips gates or adds waivers to make something pass;
- force-pushes, rewrites history, or deletes your data;
- runs deployment commands (a deployment your CI starts from a release tag is fine);
- asks for passwords, tokens or keys in the chat.

High-risk (C4) changes are approved by you as owner, verified automatically on GitHub. The `enterprise-regulated` profile doesn't allow that: there, a second administrator must approve them.

To review every pull request yourself instead, ask Claude Code to *switch the framework to review mode* (it runs `claude_md.py --mode review`).

---

## Single-step prompts

The one prompt follows these. Use one directly when you want just that step. Full index: [prompts/README.md](prompts/README.md).

| Stage | I want to… | Prompt |
| --- | --- | --- |
| Set up | Connect the framework only | [CLAUDE_CODE_SETUP_PROMPT.md](CLAUDE_CODE_SETUP_PROMPT.md) |
| | Check that the connection is healthy | [verify-connection.md](prompts/verify-connection.md) |
| Stay current | Update to the latest version now | [update-framework.md](prompts/update-framework.md) |
| | Get automatic update pull requests | [enable-automatic-updates.md](prompts/enable-automatic-updates.md) |
| | Handle an update pull request | [handle-update-pr.md](prompts/handle-update-pr.md) |
| Existing project | Assess it (read-only baseline) | [assess-existing-project.md](prompts/assess-existing-project.md) |
| | Add the quality gates in stages | [adopt-quality-gates.md](prompts/adopt-quality-gates.md) |
| | Convert `requirements.md` to `requirements.yml` | [migrate-requirements.md](prompts/migrate-requirements.md) |
| New project | Plan a product from one description | [plan-new-product.md](prompts/plan-new-product.md) |
| Build | Build the approved plan autonomously | [deliver-plan.md](prompts/deliver-plan.md) |
| | Implement a feature or fix a bug | [implement-change.md](prompts/implement-change.md) |
| | Fix a failing gate | [fix-failing-gate.md](prompts/fix-failing-gate.md) |
| Govern | Choose an engineering profile | [choose-profile.md](prompts/choose-profile.md) |
| | Get an approval or a waiver | [record-approval.md](prompts/record-approval.md) |
| | Run a security review | [security-review.md](prompts/security-review.md) |
| | Verify a signed evidence bundle | [verify-evidence.md](prompts/verify-evidence.md) |
| Release | Prepare a release | [release.md](prompts/release.md) |
| Leave | Remove the framework | [disconnect.md](prompts/disconnect.md) |

---

## How it works

### The lifecycle

```
New product ──► plan (brief, requirements, ADRs, architecture, plan.yml) ──► you approve ─┐
                                                                                         ├─► build task by task ──► gates ──► release readiness ──► you tag and deploy
Existing code ──► discover ──► baseline and findings ──► you approve ──► adopt gates ────┘
```

Details: [docs/workflows/end-to-end.md](docs/workflows/end-to-end.md). A worked greenfield example: [docs/examples/greenfield-employee-management/](docs/examples/greenfield-employee-management/).

### Requirements and evidence

Each project keeps `docs/requirements.yml`. IDs use built-in prefixes (`FR-001`, `SEC-001`) or the project's own, declared once in `id_prefixes` (for example `AUTH: security`, so `AUTH-01` works) (schema: [schemas/requirements.schema.json](schemas/requirements.schema.json), example: [docs/requirements.example.yml](docs/requirements.example.yml)). Every requirement has a **risk** (low to critical) and the **evidence types** that verify it. The traceability gate gives each requirement one outcome:

| Outcome | Meaning |
| --- | --- |
| VERIFIED | All required evidence passed on this commit |
| FAILED | Some evidence failed. Always blocks |
| PARTIAL | Some required evidence is missing. Blocks at high risk (and above, depending on the profile) |
| NO EVIDENCE | Nothing verifies it |
| WAIVED | Missing evidence accepted for a limited time, approved by someone other than the author (Claude Code never adds waivers) |

A **CONTROL-FAILED** flag marks a security control whose own test failed. Every report is bound to its commit through an evidence manifest, so stale, altered or borrowed reports fail. Rules: framework Section 27.3.

### Change classes

Claude Code classifies every change from C1 (cosmetic) to C5 (emergency) and runs the checks that class requires (framework Section 28). C4 changes (authentication, payments, personal data, infrastructure) need an approval before work starts: yours as owner in autonomous mode (verified on GitHub), or a second person's under `enterprise-regulated`. `scripts/impact.py` shows what a change affects and suggests its class.

### Engineering profiles

Declare one with `profile:` in `requirements.yml`. The profile decides what blocks the gate.

| Profile | For |
| --- | --- |
| `standard` | Internal tools and early products |
| `production-saas` | Customer-facing services |
| `enterprise-regulated` | Regulated work. Medium-risk PARTIAL blocks, and waivers need two approvers |
| `ai-llm` | Products built on AI models, with evaluation evidence |

`scripts/standards.py coverage --profile <name>` shows which of the 12 registered standards ([standards/registry.yml](standards/registry.yml)) are enforced, partly enforced or reference-only. It never claims conformance.

### Autonomous delivery

`scripts/autopilot.py status` tells Claude Code which plan tasks it may start. A task is done only when its requirements are VERIFIED. C4 tasks wait for approval, production work is human-only, and repeated failures escalate to you. `autopilot.py guard` blocks any change that weakens verification. Approvals are verified on GitHub: a review by someone other than the author, or (for C4 tasks, where the profile allows it) a merge by the repository's administrator recorded with `method: owner`.

### Quality gates per stack

| Stack | Tests and coverage | Security analysis | Dependencies and SBOM |
| --- | --- | --- | --- |
| Python | pytest, coverage | Bandit | pip-audit, CycloneDX |
| Node | Format, lint, typecheck, `npm test` (JUnit and lcov coverage) | Semgrep (pinned local rules) | npm audit, CycloneDX |
| Java | JUnit 5, JaCoCo | SpotBugs with FindSecBugs | Grype, CycloneDX |

All stacks also run a secret scan, the framework-version check and traceability. Evidence bundles are signed with Sigstore attestations. Details: [templates/github/README.md](templates/github/README.md).

### Framework updates

A connected project vendors the framework in `engineering-framework/` at one exact commit, recorded in `.engineering-framework.json`. The `framework-version` gate fails if the folder, the manifest and the CI pins disagree. A daily workflow checks for new versions and opens an issue with the migration report, and the one prompt applies the update. GitHub's built-in token can't change workflow files, so no token is needed for this route. With an optional token, the workflow opens the update pull request itself. Guide: [EXISTING_PROJECT_INTEGRATION.md](EXISTING_PROJECT_INTEGRATION.md).

### Works with any AI coding tool

`CLAUDE.md` is the single source of each project's agent rules. Setup and every update write each tool's own file from it, for the tools the project uses: `AGENTS.md` for every tool, `GEMINI.md`, Cursor and Windsurf rules, Copilot instructions and Cline rules, plus ignore files that keep dependencies and build output out of every tool's context. The tools are detected from their configuration folders and recorded in `.engineering-framework.json`; add one with `python3 engineering-framework/scripts/agent_files.py --agents gemini`. CI fails when a generated file falls out of step with `CLAUDE.md`. Framework Section 44.4.

### Rules flow back from projects

Projects can share the rules they added: the `contribute-upstream` skill collects them, removes secrets and personal details, generalises them, and with the owner's approval opens a pull request that adds one file to [proposals/](proposals/README.md). Projects that agree can instead be listed in `proposals/sources.yml` for weekly collection. The `review-proposals` skill turns what generalises into framework changes, which reach every project through the normal update. Framework Section 44.6.

### Skills

Setup installs these into `.claude/skills/` as plain Markdown, so every AI tool can follow them. Updates never overwrite a skill you have customised.

| Skill | Used for |
| --- | --- |
| `feature-delivery` | Features, fixes and refactoring with evidence |
| `existing-project-audit` | Assessing an existing codebase |
| `greenfield-planning` | Turning one product description into an approved plan |
| `autonomous-delivery` | Working through the approved plan within limits |
| `security-review` | Security-sensitive changes and reviews |
| `release-readiness` | Deciding whether a version can ship |
| `ai-feature-evaluation` | Features that use AI models |
| `independent-verification` | A finished module, tested by a separate verifier agent |
| `contribute-upstream` | Sharing the project's own rules back to the framework, with the owner's approval |

---

## Repository contents

| Path | Purpose |
| --- | --- |
| [START_HERE_PROMPT.md](START_HERE_PROMPT.md) | The one prompt for any project |
| [prompts/](prompts/README.md) | Single-step prompts it follows |
| [CLAUDE_CODE_SETUP_PROMPT.md](CLAUDE_CODE_SETUP_PROMPT.md) | Connect and set up a project |
| [FRAMEWORK.md](FRAMEWORK.md) | The full framework (Sections 0–45), the detailed reference |
| [EXISTING_PROJECT_INTEGRATION.md](EXISTING_PROJECT_INTEGRATION.md) | Connecting existing projects, updates and troubleshooting |
| [EXISTING_SOFTWARE_PROJECT.md](EXISTING_SOFTWARE_PROJECT.md) | Detailed audit procedure for existing projects |
| [STANDARDS_REGISTER.md](STANDARDS_REGISTER.md), `standards/` | Referenced standards with editions, verification dates and enforcement status |
| `profiles/` | The four engineering profiles |
| `schemas/` | JSON schema for `requirements.yml` |
| `scripts/` | Gates (`gates/<stack>.sh`), traceability, requirements validation, evidence manifest and bundles, migration, discovery, baseline, impact, planning, autopilot, approvals, release, standards coverage, framework connect, update and check |
| `.github/workflows/` | Reusable quality-gate, secret-scan and update workflows, and this repository's own CI |
| `templates/` | `CLAUDE.md`, skills, CI caller workflows, Semgrep rules, starter projects and governance templates |
| `examples/` | Python, Node and Java sample services that CI runs as proof the gates work |
| `docs/` | Lifecycle guide, greenfield example, specifications and release records |
| `tests/` | Script tests, negative tests (broken projects must fail the named gate), migration, update and Semgrep rule tests |

## How the framework tests itself

On every push, this repository's CI (14 jobs) runs the gates on the three sample services, scaffolds a fresh project per stack and runs its gates, checks that deliberately broken projects are rejected for the right reason, and tests requirements migration, brownfield discovery, framework updates and every script.

## Version history

| Version | Highlights |
| --- | --- |
| 2.10 | Renamed to Engineering Framework (`rahulmuralitechnology/engineering-framework`, `FRAMEWORK.md`); projects move to the new name on their next update |
| 2.9 | Rules flow back from projects: harvest with redaction, owner-approved `contribute-upstream` pull requests, weekly collection from opted-in projects, `review-proposals` skill |
| 2.8 | Works with any AI coding tool: `AGENTS.md`, `GEMINI.md`, Cursor, Copilot, Windsurf and Cline rule files and ignore files generated from `CLAUDE.md` for the tools each project uses |
| 2.7 | Non-breaking framework updates merge automatically after the project's CI passes, with no token or setting |
| 2.6 | Lower token use (token budget, per-section framework files, Read deny rules, code map); delivery practices (acceptance-test completion, documentation map, production card, design system, audit by construction, API conventions); `independent-verification` skill and verifier agent |
| 2.5 | Mode generated in every project's `CLAUDE.md` by setup and updates; any request routed automatically; session health check |
| 2.4 | Autonomous mode persists in `CLAUDE.md`, so any request in any session is planned and built in full without approval stops |
| 2.3 | Fully autonomous one prompt (owner-approved decisions and merges); project requirement IDs (`AUTH-01`); no update token needed |
| 2.2 | One prompt for every situation ([START_HERE_PROMPT.md](START_HERE_PROMPT.md)) |
| 2.1 | Every process is a copy-paste prompt ([prompts/](prompts/README.md)); no manual setup steps |
| 2.0 | End-to-end lifecycle; approvals verified against GitHub reviews; evidence-based release readiness |
| 1.9 | Autonomous delivery within enforced limits (`autopilot.py`) |
| 1.8 | Greenfield planning from one prompt (`plan.py`) |
| 1.7 | Engineering profiles and a standards registry with honest coverage |
| 1.6 | Brownfield discovery, baseline and change-impact tools |
| 1.5 | Typed evidence contracts, commit-bound provenance, Node SAST, Apache-2.0 |
| 1.4 | Framework Update Manager: pinned versions and reviewed update pull requests |
| 1.3 | Parsed gate reports, signed evidence, Java, adoption and negative tests |
| 1.2 | Executable CI gates and sample services |
| 1.1 | Measurable, enforceable framework: change classes, Definitions of Done, AI/LLM, data governance |

Full details: [CHANGELOG.md](CHANGELOG.md).

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE). Projects that vendor the framework keep `LICENSE` in the vendored folder, and `framework_check.py` checks for it.

## Important

ISO alignment and documented processes do **not** establish ISO certification. Formal conformity requires assessment by an accredited body. Verify standard editions in [STANDARDS_REGISTER.md](STANDARDS_REGISTER.md) before citing them.
