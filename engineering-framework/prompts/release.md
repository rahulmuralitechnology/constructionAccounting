# Prepare a release

**When:** you want to know whether a version can be released, and get the readiness record.

Paste into Claude Code at your project root, replacing the version:

```text
Prepare release <X.Y.Z> using the release-readiness skill.

1. Confirm CHANGELOG.md has an entry for <X.Y.Z> and VERSION (if the project has one) matches;
   if not, draft them on a branch for my review.
2. Find the latest CI run of the quality gates on the release commit and download its evidence
   (reports/traceability.json and reports/evidence-manifest.json from the run's artifacts).
3. Run python3 engineering-framework/scripts/release.py check --version <X.Y.Z> --plan docs/plan.yml
   --out docs/releases/<X.Y.Z>-readiness.md (omit --plan if there is none).
4. If NOT READY, list each blocking reason and what would resolve it. Do not work around any of them.
5. If READY, open a pull request with the readiness record and the remaining manual checklist items.
Never create tags, publish releases or deploy: those are mine.
```

**You do:** review the record, then create the signed tag and deploy.
