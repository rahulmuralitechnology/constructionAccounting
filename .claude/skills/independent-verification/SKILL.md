---
name: independent-verification
description: Use when a module is complete (server, client and its own tests green), when a completed module's behaviour changes, or before a release. Hands the module to a separate verifier agent that tests what was built, in its own sandbox, without editing app code.
---

# Independent verification

Follows framework Section 11.9. The builder never grades its own work.

## Steps

1. **Describe what was built** in `verification/<module>/requirements.md` (create the folder if needed):
   - screens and every state, control, filter, search and piece of copy;
   - endpoints with their limits, errors and access rules;
   - each business rule and where it is enforced (database, server, client);
   - audit actions, existing data the module must handle, and known gaps.
     The verifier tests exactly this file. Do not describe what was planned but not built.
2. Add a `handoff` entry to `verification/<module>/changelog.md`, put module-specific testing directions in `verification/<module>/notes.md`, and add the module's row to `verification/README.md`. If other modules depend on it, list them under "Used by flows".
3. **Hand off to a fresh agent.** If `.claude/agents/verifier.md` exists, use that agent; otherwise start a new subagent with the contents of `engineering-framework/templates/agents/verifier.md` as its instructions. Give it only the module name. Do not pass your own reasoning, test results or opinions.
4. **Read the report** in `verification/<module>/reports/<run>/`. Fix each defect in the application. The verifier never edits app code.
5. **Re-run** after fixes, and whenever the module's behaviour changes: update `requirements.md` and `changelog.md` in the same change, then re-run the module and every flow that lists it. Before a release, run every flow.
6. **Commit only your own files** (`requirements.md`, `changelog.md`, `notes.md` and the fixes). The verifier commits its tests, `report.md` and `verification.json` itself, with a `Verifier-Run: <run>` trailer. Never edit those files yourself: the `independent-verification` gate rejects the change (Section 11.9). Large run folders stay out of git.
7. **Record yourself as the builder.** The `handoff` entry in `changelog.md` names who built the module (your session or tool name); the verifier copies it into `verification.json`, and the gate rejects a report whose verifier and builder are the same.

## Never

- Let the verifier change application code, or change tests the verifier wrote to make them pass.
- Run the verifier against a shared or production database.
- Report a module verified when the latest run has open defects.
