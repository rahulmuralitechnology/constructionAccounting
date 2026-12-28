<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 21 — RELEASE AND PRODUCTION READINESS

Before releasing any software or feature, verify:

## Functional readiness
- Requirements implemented.
- Acceptance criteria satisfied.
- Business workflows verified.

## Technical readiness
- Build successful.
- Tests passed.
- No unresolved release-blocking defects.
- Database migrations reviewed.
- Compatibility verified.

## Security readiness
- Security checks executed.
- No known critical unresolved vulnerabilities.
- High-severity risks appropriately addressed or formally accepted.
- Secrets protected.
- Access controls verified.

## Quality readiness
- Performance targets verified.
- Accessibility evaluated where applicable.
- Documentation updated.
- Monitoring configured.

## Operational readiness
- Deployment approved.
- Rollback plan available.
- Backups verified.
- Support ownership defined.
- Incident response procedures available.

Generate:

docs/15-release/

- release-checklist.md
- release-notes.md
- production-readiness-report.md
- deployment-evidence.md
- known-issues.md

Apply the release and production-deployment Definitions of Done (Sections 29.4 and 29.5) and attach evidence (Section 27).

Do not declare a release ready when mandatory release gates have failed.

---

## 21.1 Production environment card

Every deployed product keeps `docs/15-release/production-environment.md` (template: `templates/docs/production-environment.md`), short enough to read before every deployment. It records:

- **Where production runs:** hosts, paths, ports, slots (for example blue/green), and what owns each port.
- **Protected state:** data directories, storage, databases, `.env` and keys that must never be overwritten, deleted or re-initialized by a deployment.
- **Forbidden commands:** commands that look harmless but break production (for example a local `docker compose up` that takes the production port, or running the toolchain from the wrong shell or OS).
- **The one deployment path:** the single scripted pipeline (and the skill that drives it) that is the only allowed way to deploy, with its health checks and rollback.
- **After deployment:** the deployed state matches a commit pushed to the shared repository (tag or SHA recorded in the deployment evidence), and the release notes are updated.

Agents read the card before any deployment, never improvise a deployment step outside the documented path, and stop and report if the card and the environment disagree. Production deployment still needs the approval in Section 29.5 (in autonomous mode, Section 45.3).
