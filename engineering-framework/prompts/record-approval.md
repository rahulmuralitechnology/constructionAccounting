# Record an approval or request a waiver

**When:** a C4 task needs approval before work starts, or a requirement cannot get its evidence yet and needs a time-limited waiver.

Paste into Claude Code at your project root, choosing one:

```text
Prepare an approval request for <task T-NNN | a waiver for requirement ID>.

For a task: add an entry to docs/approvals.yml (task, approved_by: <reviewer's GitHub login>,
pull_request: the number of the pull request you are about to open).
For a waiver: add enforcement.waiver to the requirement in docs/requirements.yml with justification,
owner, approved_by (the reviewer, not me and not you), expires, review_by and pull_request. Keep the
expiry as short as the plan allows. A waiver can only cover missing evidence, never failing evidence.

Open a pull request containing only that change, request a review from the approver, and explain
what is being approved and the risk. Do not approve or merge it yourself. Tell me that it counts only
after the reviewer approves it on GitHub and it is merged; the gate checks this automatically in CI
(two approvers under the enterprise-regulated profile).
```

**The approver does:** reviews and approves on GitHub. The author can never approve their own request.
