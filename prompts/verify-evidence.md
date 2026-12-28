# Verify a signed evidence bundle

**When:** an auditor, customer or reviewer wants proof that a release's evidence came from this repository's CI at a given commit.

Paste into Claude Code at your project root, replacing the run or commit:

```text
Verify the signed evidence for <CI run URL | commit SHA>. Read only.

1. Download the evidence-bundle artifact of that quality-gates run (gh run download) into a new,
   empty temporary folder outside the project.
2. Run gh attestation verify evidence-bundle.zip --repo <this repository's owner/name> and report
   which repository, workflow and commit the attestation names.
3. Unzip it and check that manifest.json, reports/evidence-manifest.json and
   reports/traceability.json all name the same commit and run, and that every file hash in the
   manifest matches.
4. Summarise: verified or not, the commit, the traceability outcome per requirement, and anything
   that does not match. Note that github.actor in the manifest is unverified metadata, not a
   verified identity.
```
