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
