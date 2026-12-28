<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 17 — CHANGE, CONFIGURATION AND VERSION MANAGEMENT

Create:

docs/12-configuration-management/

Documents:

- configuration-management-plan.md
- change-control-process.md
- branching-strategy.md
- release-versioning.md
- environment-configuration.md
- configuration-inventory.md

Use Git appropriately.

Follow:

- Feature branches where suitable.
- Pull request reviews.
- Protected branches.
- Meaningful commit messages.
- Semantic Versioning where appropriate.
- Changelogs.
- Reproducible builds where feasible.
- Configuration version control.

Track every significant change.

Do not overwrite unrelated user changes.

Do not force-push, delete branches or reset shared work without approval.

---

## 17.1 Build journal and daily checkpoint

- **Build journal.** Every push to a shared branch produces a generated `builds/<version>.md` (from the ship script, not by hand): commit, scope, migrations each marked reversible or irreversible, deployment steps, verification, numbered rollback steps with the target build, and a `result` (`pending`, `ok`, `rolled_back`, `failed`) filled in after deployment. A rolled-back build keeps its file; the next build's rollback target points to the last good build. Each push bumps a pre-release build number (`1.4.0-dev.7`); only a release sets `X.Y.Z`.
- **Daily checkpoint.** At the end of a working day, or when asked, write `checkpoint/<YYYY-MM-DD>.md`: summary, done (linked), decisions, state at end of day (branch, last commit, what runs, what is broken), next, and blockers. A closed day is not edited; corrections go in the next one. A new session reads the latest checkpoint first instead of re-exploring the repository.
