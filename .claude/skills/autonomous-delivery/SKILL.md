---
name: autonomous-delivery
description: Use when asked to implement an approved delivery plan, or to keep working through planned tasks autonomously (implement, test, repair) until they are verified.
---

# Autonomous delivery: implement, test and repair within approval limits

Follows framework Sections 27, 28 and 29. Needs an **approved** `docs/plan.yml` (see `greenfield-planning`) or an approved baseline plan (`existing-project-audit`).

## Autonomy levels

| Level             | What                                                                                                | Who                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Autonomous        | Ready C1–C3 tasks: code, tests, docs, local runs, pull requests                                     | Agent                                                                |
| Approval required | C4 and `approval_required` tasks, new paid services, security exceptions, waivers                   | A person approves first (`docs/approvals.yml` names reviewer and PR) |
| Human-only        | Production deployment, destructive data operations, legal or compliance sign-off, formal acceptance | A person does it                                                     |

## Loop

1. **Status.** Run `python3 engineering-framework/scripts/autopilot.py status`, which reads the plan, `reports/traceability.json`, approvals and the attempt log. Take the first `ready` task. If none is ready, report the states and stop: do not start `awaiting-approval`, `human-only` or `escalated` tasks. In autonomous mode (see CLAUDE.md), first record the owner's approval for each `awaiting-approval` task in `docs/approvals.yml` (`approved_by`: the owner's login, `method: owner`), merge that pull request once its checks pass, and continue; this does not apply to waivers or under the enterprise-regulated profile.
2. **Impact.** Branch, then run `scripts/impact.py` after the first change. Use its affected tests, requirements and change class. If the class is higher than the plan says, stop and ask.
3. **Implement** the task, tests first where practical. Tag every test with its requirement ID and evidence type.
4. **Verify.** Run the stack gate script. The task is done only when every requirement of the task is VERIFIED in `reports/traceability.json`. Your own judgement never completes a task.
5. **Repair.** If a gate fails, find the cause in the code or the test setup, fix it and run the gates again. Record each failed attempt: `autopilot.py record --task T-NNN --result failed --reason "…"`. After three failures the task escalates: stop and hand over with what you tried.
6. **Guard.** Before opening the pull request, run `autopilot.py guard --base origin/<default branch>`. It must pass. Never weaken verification to make a gate pass: no deleted, skipped or loosened tests; no lower risk or removed evidence; no waivers; no edits to the framework, gates or CI.
7. **Pull request.** Open it with the `autopilot` label (the guard workflow then runs strictly), the task ID and the traceability rows of its requirements. Record `--result verified`. Merging stays with the project's review rules.
8. Go back to step 1.

## Never

- Start work that the status does not mark `ready`.
- Merge your own C4 changes, deploy to production, or run destructive data operations.
- Mark a requirement or task complete without a VERIFIED traceability result from this commit.
