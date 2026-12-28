# Build the approved plan autonomously

**When:** `docs/plan.yml` is approved (merged with `status: approved`) and you want Claude Code to work through it.

Paste into Claude Code at your project root:

```text
Use the autonomous-delivery skill to work through docs/plan.yml.

Loop until no task is ready:
1. Run python3 engineering-framework/scripts/autopilot.py status and take the first "ready" task.
   Never start awaiting-approval, human-only or escalated tasks.
2. Create a branch for the task. Implement it with tests tagged with requirement IDs and evidence
   types. Run engineering-framework/scripts/impact.py and the checks its change class requires.
3. Run the stack gate script. The task is done only when every requirement of the task is VERIFIED
   in reports/traceability.json. If a gate fails, fix the cause and re-run; record each failed
   attempt with autopilot.py record. After three failures, stop that task and hand it to me.
4. Run autopilot.py guard --base origin/<default branch>; it must pass. Never weaken tests, lower
   risks, remove evidence, add waivers or edit engineering-framework/, the gates or CI.
5. Open a pull request labelled "autopilot" with the task ID and its traceability rows, record the
   result, and continue with the next ready task.

When you stop, list every task's state and what each waiting task needs from me (approvals,
human-only steps, escalations).
```

**You do:** approve C4 tasks (see [record-approval.md](record-approval.md)), merge pull requests, and do the human-only steps.
