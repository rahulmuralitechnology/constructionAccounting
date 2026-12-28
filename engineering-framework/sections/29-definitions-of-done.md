<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 29 — DEFINITIONS OF DONE

A work item is done only when every applicable item is satisfied **and evidenced**.

## 29.1 Feature

- Acceptance criteria met and linked to passing tests.
- Unit, integration and applicable E2E tests added or updated.
- Applicable checks from Section 28 passed.
- Security and privacy impact considered; threat model updated where the attack surface changed.
- Accessibility checked for UI changes.
- Feature flag configured where progressive delivery applies (Section 41).
- Documentation and traceability updated, including every document in the documentation map for the change area (Section 18.1).
- Reviewed and approved.
- **Done is proven by the feature's own acceptance test.** The test named for the feature exists, covers every acceptance criterion, and passed on every target the feature ships to (for example web and desktop) in the mode the criteria require (for example headed for visual checks), against a production-like build. Unit tests, a different mode, or a related feature's passing test never count.

## 29.2 Bug fix

- Root cause identified and recorded.
- Regression test that fails before the fix and passes after.
- Related areas checked for the same defect pattern.
- Defect register updated with cause, fix and evidence.

## 29.3 Security fix

- Vulnerability reproduced or confirmed (in an authorized environment).
- Fix verified by retest; security regression test added.
- Remediation completed within the SLA in Section 37.
- Similar code paths reviewed for variants.
- Advisory/disclosure handled according to SECURITY.md.
- Residual risk recorded.

## 29.4 Release

- All items in Section 21 satisfied.
- Release traceability report produced (Section 27.3).
- Release notes and known issues published.
- No open exceptions past their expiry date.
- Artifacts signed and SBOM generated where applicable (Section 36).

## 29.5 Production deployment

- Deployment authorized.
- Rollback procedure verified for this release (not only documented).
- Post-deployment smoke checks passed.
- SLO dashboards and alerts observed through the defined bake period.
- Deployment evidence recorded.

---

## 29.6 Feature status in the roadmap

Projects that track features in a human-readable roadmap (`docs/ROADMAP.md`, template: `templates/docs/ROADMAP.md`) follow these rules. Where `docs/plan.yml` exists it stays the source of truth for tasks and the traceability gate stays the source of truth for VERIFIED; the roadmap is the readable view and must agree with them.

- Each feature entry lists: requirement IDs, what to build, what the acceptance test verifies (with worked examples and real numbers where the domain has them), the test path, the targets and one `Status:` line.
- Status values only: `Not started`, `In progress`, `Completed — YYYY-MM-DD — <test> passed (<targets>)`.
- Set `In progress` when work starts. Set `Completed` only when Section 29.1 is met; if the acceptance run fails, leave `In progress` and report the failure.
- Change only the status line of the feature being worked on, then update the progress-summary counts. Never mark a feature completed because a related feature passed.
- Record agreed cross-cutting decisions (stack, UI library, hosting, ports, offline rules, money and calendar rules) in the roadmap's decision table, each linked to its ADR.

## 29.7 Merge authority

Autonomy decides how much work an agent does on its own, not how much authority it has to impose consequential changes. Passing CI shows that a change works; it never by itself authorises merging a change that is high-impact or hard to undo. `scripts/merge_authority.py` classifies every pull request by what it touches and whether it can be undone:

| Level | Applies to | Before it may merge |
| --- | --- | --- |
| `auto` | Documentation, tests and ordinary code, including documentation about sensitive areas | Required CI passes |
| `approval` | Authentication, sessions, cryptography, secrets, permissions and roles, payments and billing, personal data; CI workflows; the agent and merge policies; the operating mode | An approving review from someone other than the pull request's author, and no open "changes requested" |
| `approval+rollback` | Database migrations and schema files, destructive SQL (`DROP`, `TRUNCATE`, `DELETE` without `WHERE`) | As `approval`, plus `Backup:` (where the pre-change backup is) and `Rollback:` (how to undo it) lines in the description |

- The `merge-authority` workflow runs on every pull request and again on every review and description edit, and stays red until the level's needs are met. A project can add or exempt paths and raise the number of approvers in `docs/merge-policy.yml`. The vendored framework folder is exempt: those changes were reviewed in the framework repository.
- **Agents never merge while `merge-authority` is red or pending, in any mode, and never use an administrator override.** In autonomous mode the agent still plans, builds, tests and prepares the pull request, then leaves it for a person and continues with other work.
- When the agent pushes with the owner's login, the owner is the pull request's author on GitHub and cannot approve it. A second person approves, or a sole owner approves by merging it themselves after reading it.
- The framework repository applies the same check to its own governance (scripts, templates, skills, workflows and framework text), listed in its `docs/merge-policy.yml`.
