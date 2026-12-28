# Implement a feature or fix a bug

**When:** a single change outside a plan.

Paste into Claude Code at your project root, replacing the description:

```text
<describe the feature or bug>

Follow CLAUDE.md and the feature-delivery skill:
1. Create a branch. Find or add the requirement in docs/requirements.yml (ID, risk, evidence); ask me
   if the requirement or its risk is unclear.
2. Write or update tests first, tagged with the requirement ID and evidence type.
3. Implement the change. Preserve existing behaviour; add regression tests for anything you touch.
4. Run engineering-framework/scripts/impact.py and tell me the change class and why. For C4, stop
   and get my approval before implementing further.
5. Run the stack gate script; the requirement must be VERIFIED. Run autopilot.py guard.
6. Open a pull request with the change class, the checks run and the traceability rows.
```

**You decide:** unclear requirements, C4 approvals, merging.
