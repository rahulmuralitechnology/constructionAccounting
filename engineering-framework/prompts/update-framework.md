# Update the framework to the latest version

**When:** your project is connected to an older framework version (for example 1.4) and you want the latest, now. (For automatic weekly update pull requests, use [enable-automatic-updates.md](enable-automatic-updates.md).)

Paste into Claude Code at your project root:

```text
Update this project's Engineering Framework to the latest version. Work on a new
branch; never push to or merge into the default branch yourself.

1. Check: confirm .engineering-framework.json and engineering-framework/ exist and the working tree
   is clean. If not, stop and tell me. Note the current version from .engineering-framework.json.
2. Branch: git checkout -b framework-update
3. Update: run python3 engineering-framework/scripts/framework_update.py. Read
   framework-update-report.md and summarise the changes that affect this project, including every
   "Breaking" item and every new requirement on CI or configuration.
4. CI permissions (needed from 2.0): every job in .github/workflows/ that calls the framework's
   reusable quality-gates workflow must grant pull-requests: read alongside its existing
   permissions. Add it where missing; change nothing else in those files.
5. Requirements: if docs/requirements.md exists, run
   python3 engineering-framework/scripts/migrate_requirements.py. Do not answer its "# REVIEW"
   items yourself: list each one with your recommendation. Validate with
   python3 engineering-framework/scripts/requirements_model.py docs/requirements.yml. Keep
   docs/requirements.md until I confirm the review items.
6. Verify locally: pip install -r engineering-framework/scripts/requirements.txt, then run this
   project's gate script (engineering-framework/scripts/gates/<python|node|java>.sh .). Report each
   gate's result. If traceability shows PARTIAL or NO EVIDENCE, list the requirements and the
   missing evidence. Never weaken tests, lower risks, remove evidence or add waivers to pass.
7. Commit ("Update engineering framework to <new version>"), push the branch and open a pull
   request with the report summary, the REVIEW items and the gate results in the description.
8. Stop and summarise: what changed, what needs my decision, what failed.
```

**You decide:** the migration's REVIEW items, and merging the pull request.
