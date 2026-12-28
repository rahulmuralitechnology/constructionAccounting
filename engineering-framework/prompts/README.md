# Claude Code prompts

> **Most of the time you need only one prompt: [START_HERE_PROMPT.md](../START_HERE_PROMPT.md).** It works out which of the steps below the project needs and runs them in order. Use a prompt from this list only when you want just that one step.

Every process in this framework is one copy-paste prompt. Open Claude Code at your project's root (run `claude`), paste the prompt and answer its questions. You don't run commands or edit configuration yourself. Each prompt does the work, stops before anything only you should decide, and never merges, tags, deploys or handles secrets for you.

| I want to… | Prompt |
| --- | --- |
| Set up a new project, or connect an existing one | [../CLAUDE_CODE_SETUP_PROMPT.md](../CLAUDE_CODE_SETUP_PROMPT.md) |
| Check that the connection is healthy | [verify-connection.md](verify-connection.md) |
| Update the framework to the latest version now | [update-framework.md](update-framework.md) |
| Get automatic update pull requests | [enable-automatic-updates.md](enable-automatic-updates.md) |
| Handle an update pull request | [handle-update-pr.md](handle-update-pr.md) |
| Assess an existing project (baseline) | [assess-existing-project.md](assess-existing-project.md) |
| Add the quality gates to an existing project | [adopt-quality-gates.md](adopt-quality-gates.md) |
| Convert `requirements.md` to `requirements.yml` | [migrate-requirements.md](migrate-requirements.md) |
| Choose an engineering profile | [choose-profile.md](choose-profile.md) |
| Plan a new product from one description | [plan-new-product.md](plan-new-product.md) |
| Build an approved plan autonomously | [deliver-plan.md](deliver-plan.md) |
| Implement a feature or fix a bug | [implement-change.md](implement-change.md) |
| Fix a failing gate | [fix-failing-gate.md](fix-failing-gate.md) |
| Get an approval or a waiver | [record-approval.md](record-approval.md) |
| Run a security review | [security-review.md](security-review.md) |
| Verify a signed evidence bundle | [verify-evidence.md](verify-evidence.md) |
| Prepare a release | [release.md](release.md) |
| Remove the framework | [disconnect.md](disconnect.md) |

## What stays with you

- **Approvals and merges:** plans, baselines, C4 tasks, waivers and every pull request. The author of a change can never approve it.
- **Secrets:** tokens are pasted into a terminal prompt, never into the chat.
- **Releases:** signed tags and production deployment.
