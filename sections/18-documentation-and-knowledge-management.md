<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 18 — DOCUMENTATION AND KNOWLEDGE MANAGEMENT

Documentation is part of the implementation, not an optional activity.

Maintain:

- README.md
- CLAUDE.md
- CONTRIBUTING.md
- SECURITY.md
- CHANGELOG.md
- API documentation.
- Architecture documentation.
- Database documentation.
- Installation instructions.
- Development instructions.
- Testing instructions.
- Deployment instructions.
- Troubleshooting guides.
- User documentation.
- Maintenance documentation.

Every significant implementation must update relevant documentation.

Ensure documentation matches the actual code.

Remove outdated instructions only after verifying that they are no longer required.

---

## 18.1 Documentation map

Keep `docs/documentation-map.md` (template: `templates/docs/documentation-map.md`). It maps each change area (user workflows, roles and permissions, data and migrations, API, CLI and environment variables, backups, deployment, integrations, releases) to the exact documents that must change with it.

- A change in an area updates every mapped document in the same change, committed with the code. Review and CI treat a missing update as an incomplete change.
- Pure refactors, formatting and test-only changes that alter no behaviour, interface, schema or configuration need no documentation update.
- Add a row when a new kind of change or a new document appears, and update the docs index when documents are added or renamed.
- Where a manual is compiled from chapter files, the chapters are the source: edit them and rebuild the compiled manual in the same change. Keep source documentation in version control; do not gitignore documents the map requires to stay in sync, or they cannot be reviewed, restored or checked.

## 18.2 Document what you discover

When work reveals a feature, flow or operational scenario that exists but is undocumented, document it in the same task, even if the task was about something else. If documenting it would block a critical fix, finish the fix first and add the documentation before closing the task. Report which documents were updated.

## 18.3 No secrets in documentation

Never write passwords, tokens, keys or recovery codes into any tracked file, documentation included. Record only where the secret is kept (for example "password manager entry `app-backup-key`").

## 18.4 One home per fact

- **Every fact has exactly one home; everywhere else cites it by ID and links to it.** Requirements live in the requirements set and are cited, never restated. A column is defined in its table document, not in the architecture document. Decisions live in ADRs.
- **Stable fact IDs** inside documents: `<PREFIX>-<TYPE><n>` (`R` rule, `D` decision, `E` effect, `M` migration, `C` change, `S` rollback step). IDs are never reused; a retired fact keeps its ID, marked retired.
- **Documents carry frontmatter** (`id`, `kind`, `title`, `status`, `part_of`) and may declare a closed set of edges (`depends_on`, `affects`, `triggers`, `consumes`), pointing outward only, so tooling can build the document graph and find what a change touches.
- **Every documentation folder has an index**, one row per file, newest first where dated. Create a document only when there is something real to record.
- **Writing style:** plain English, sentence case, IDs, code, paths and values in code format, tables for structured facts, no marketing tone.

## 18.5 README as the front door

The repository README is short and is the index a person or agent reads first:

- what the system is, in two or three lines, and the main user journeys;
- **related repositories and their roles**, for example the requirements and mock-screen repository as the functional source of truth, a proof-of-concept repository as prior art only (never copied without review), and this repository as the live application;
- the stack at a glance, with a link to the architecture document;
- the repository layout, one line per top-level folder;
- a documentation index: one row per document family, with its index file and what it holds;
- how to set up a fresh clone (hooks, environment) and how to push;
- current status in one line, pointing to the latest checkpoint (Section 17.1) rather than repeating it.
