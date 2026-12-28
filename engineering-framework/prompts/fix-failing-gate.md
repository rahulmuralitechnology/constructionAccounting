# Fix a failing gate

**When:** a quality gate fails locally or in CI and you want it fixed properly.

Paste into Claude Code at your project root:

```text
A framework quality gate is failing. Find out why and fix the cause.

1. Run the stack gate script (engineering-framework/scripts/gates/<stack>.sh .) or read the failing
   CI log (gh run view --log-failed). Identify the gate and the exact error.
2. If it is the framework-version gate, follow the Troubleshooting table in
   engineering-framework/EXISTING_PROJECT_INTEGRATION.md; never edit the manifest or the pins by
   hand.
3. If it is traceability, read reports/traceability.md: for each FAILED, PARTIAL or NO EVIDENCE
   requirement, say which evidence is missing or failing.
4. Fix the cause in the code, tests or configuration. Never lower thresholds, skip or delete tests,
   strip assertions, lower risks, remove required evidence or add waivers to make it pass. If the
   right fix is one of those, stop and explain why to me instead.
5. Re-run the gates, then run autopilot.py guard. Commit on a branch and open a pull request
   explaining the cause and the fix.
```
