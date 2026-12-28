# Assess an existing project (baseline)

**When:** the framework is connected to a project that already has code, and you want to know where it stands before changing anything.

Paste into Claude Code at your project root:

```text
Assess this existing project against the Engineering Framework
(engineering-framework/), using the existing-project-audit skill. Read only: do not modify
application code in this task.

1. Discover: run
   python3 engineering-framework/scripts/discover.py . --out-json "$TMPDIR/discovery.json" --out-md "$TMPDIR/discovery.md"
   (outputs stay outside the project; it refuses to write inside and fails if anything changes).
   Tell me the detected mode (A, B or C) and the evidence.
2. Baseline: run the existing build, tests and scans where possible, and the framework gate script
   for this stack if the gates are installed, to get reports/traceability.json. Record real results,
   failures included. Then run
   python3 engineering-framework/scripts/baseline.py --discovery "$TMPDIR/discovery.json" [--traceability reports/traceability.json] --out-dir "$TMPDIR/baseline"
3. Read the code for what the tools cannot see (architecture, data, APIs, authentication) and add
   those findings. Anything not measured stays "Unable to verify".
4. Put the baseline, findings register (IDs, risk, P0–P4, evidence) and the staged improvement plan
   in docs/00-project-audit/ on a new branch, marked DRAFT, and open a pull request.
5. Stop. Summarise the P0/P1 findings and the plan. Nothing else changes until I approve.
```

**You decide:** approving the baseline by merging its pull request (not as its author).
