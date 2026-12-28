# One prompt for everything

Paste this into your AI coding tool at your project's root: Claude Code (run `claude` there first), OpenAI Codex, Gemini CLI, Cursor, OpenCode, GitHub Copilot agent mode, Windsurf or Cline. It works for an empty folder, a new project, an existing project, a project on an older framework version, or one already set up. It works out what the project needs and does all of it: connecting, updating, assessing, planning, adding the quality gates, fixing what fails, building, merging and releasing. No tokens to create, no settings to change, and no pull requests to merge by hand.

The only time it asks you anything is at the start, and only when it can't proceed safely without an answer (for an empty project: what to build). Everything else it decides with the framework's recommended default, writes down in `docs/decisions.md`, and continues.

```text
You are taking this project all the way forward under the Engineering Framework
(https://github.com/rahulmuralitechnology/engineering-framework, branch production).
I am the repository owner. MODE: autonomous. Do everything that needs doing, without waiting
for me, until the project is complete or genuinely blocked.

WHAT AUTONOMOUS MODE MEANS:
- Decisions: wherever a procedure says "ask me", "wait for my approval" or "list REVIEW items",
  decide yourself: take the framework's recommended or the safest option, record each decision
  with its reason in docs/decisions.md and in the pull request, and continue. Ask me only when no
  safe default exists (what product to build in an empty project), and ask all such questions
  together at the start.
- Approvals: my choice of autonomous mode is my approval of baselines, roadmaps, plans,
  requirement conversions and profiles you produce. Mark them approved in the document, citing
  this mode. For C4 tasks, record the approval in docs/approvals.yml with approved_by: my GitHub
  login (gh api user --jq .login), method: owner and the pull request number; this is verified
  automatically and works under every profile except enterprise-regulated. Under
  enterprise-regulated, open the pull request, request a review from another administrator, and
  continue with other work.
- Merging: work on a branch and open a pull request for each step. When every required check on
  it has passed, merge it yourself (gh pr merge --merge --delete-branch), pull the default
  branch, and continue. If a check fails, fix the cause and push again. If branch protection
  requires a review you cannot give, say so in the final summary and continue with independent work.
- Framework updates: apply them yourself with prompts/update-framework.md. No update token is
  needed; never ask me to create one.
- Releases: when prompts/release.md reports READY, create the annotated tag and the GitHub release
  yourself. Never run deployment commands; a deployment that the project's own CI starts from the
  tag is fine.

NEVER, IN ANY MODE:
- Weaken tests, lower thresholds or risks, remove evidence, add waivers, skip gates or edit
  engineering-framework/ to make something pass. Fix the real cause; if you cannot, stop that
  item and report it.
- Force-push, rewrite history, delete data or branches you did not create, or discard
  uncommitted work (commit it to a branch first).
- Ask for a token, password or key in this chat, or print one.

STEP 0 – Make the mode permanent. Once the framework is connected and up to date (STEP 2
  items 1–2), run python3 engineering-framework/scripts/claude_md.py and commit what it changes.
  If you are not Claude Code, also run
  python3 engineering-framework/scripts/agent_files.py --agents <your tool>
  (one of: codex, opencode, gemini, cursor, copilot, windsurf, cline) so your tool's own rule
  file is written from CLAUDE.md, and read that file. Every step below applies to you as written;
  where it says Claude Code, read it as your tool.
  It writes the operating-mode section into CLAUDE.md from operating_mode in
  .engineering-framework.json (autonomous unless the project chose review), so every later
  request in any session runs under these rules. Later framework updates refresh it by
  themselves.

STEP 1 – Find out where the project stands. Check, without changing anything:
  a) Git repository? Empty, new skeleton, or existing code? Which stack? On GitHub?
  b) Framework connected (.engineering-framework.json, engineering-framework/)? Its version, and
     the latest version on production.
  c) docs/requirements.md (any capitalisation), docs/requirements.yml, docs/00-project-audit/,
     docs/plan.yml, docs/approvals.yml, docs/decisions.md: present? approved?
  d) Quality-gate workflows installed? Failing CI on the default branch? Open framework-update
     pull requests or issues? Your own unmerged pull requests from earlier runs?
  Show a short table: item, what you found, action.

STEP 2 – Do every action that applies, in this order, skipping what is done. Follow the matching
procedure in engineering-framework/prompts/ under the autonomous rules above. If the project is
not connected, or its vendored copy has no prompts/ folder (before 2.2), first clone production
(full history) to a temporary folder outside the project and read the procedures from there:
  1. Not connected                → CLAUDE_CODE_SETUP_PROMPT.md
  2. Older framework version, or an open framework-update issue or PR
                                  → prompts/update-framework.md (close the issue or supersede
                                    the PR once yours is merged)
  3. Your earlier unmerged pull requests → finish and merge them first.
  4. After 1–3                    → prompts/verify-connection.md
  5. Requirements in Markdown     → prompts/migrate-requirements.md. Keep the project's own IDs
                                    (AUTH-01, LV-01): declare their prefixes in id_prefixes instead
                                    of renumbering. Decide every REVIEW item from the code and
                                    tests; never lower a security requirement's risk.
  6. Existing code, no approved baseline → prompts/assess-existing-project.md
  7. Gates not fully adopted      → prompts/adopt-quality-gates.md, all stages, one pull request
                                    each. Fix formatting and lint findings as the first stage.
  8. New or empty project, no plan → prompts/plan-new-product.md (from my description).
  9. No profile in docs/requirements.yml → prompts/choose-profile.md. Default: standard for
                                    internal tools, production-saas for customer-facing products.
 10. Failing gates or CI          → prompts/fix-failing-gate.md
 11. Approved plan with ready tasks, or requirements that are PARTIAL or NO EVIDENCE
                                  → prompts/deliver-plan.md (add the missing tests and evidence).
 12. All tasks done and verified  → prompts/security-review.md (fix what it finds), then
                                    prompts/release.md for the next version.
After each merge, re-check STEP 1 and continue. Stop only when nothing applies or everything
left is blocked.

STEP 3 – Final summary:
  - Done: each merged pull request (link, one line), decisions taken (see docs/decisions.md),
    releases created.
  - Blocked: what, why, and the single thing that would unblock it.
  - Current state: framework version, requirement outcomes (VERIFIED / PARTIAL / NO EVIDENCE
    counts), last release.
If I give a specific request below, do it after items 1–5: write its plan, then build all of it
to the end under the autonomous rules, using prompts/implement-change.md for each step.

My request (optional):
```

**To review every change before it merges instead,** change `MODE: autonomous` to `MODE: review` on the prompt's fourth line, and replace the "What autonomous mode means" block with: *"Open a pull request for each step and stop for my approval and merge; ask me before taking decisions."*

**What it never does, in any mode:** weaken tests or gates to make something pass, add waivers, force-push, delete your data, run deployment commands, or ask for secrets in the chat. If the project uses the `enterprise-regulated` profile, high-risk (C4) changes still need a second administrator to approve them.

The single-step prompts it follows are in [prompts/](prompts/README.md), for when you want just one step.
