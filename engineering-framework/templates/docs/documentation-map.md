# Documentation map

Framework Section 18.1. A change in an area updates **every** document in its row, in the same change and commit as the code. Pure refactors, formatting and test-only changes that alter no behaviour, interface, schema or configuration need no update.

Undocumented features, flows or scenarios found while working are documented in the same task (Section 18.2). Never put secrets in documentation; record only where they are kept (Section 18.3).

| Change area                                             | Documents to update                                                    |
| ------------------------------------------------------- | ---------------------------------------------------------------------- |
| User-facing features, labels, forms, reports, workflows | <user manual chapters, business guide, training guide>                 |
| Roles, permissions, authentication, MFA, device policy  | <admin guide, roles and permissions doc, training guide>               |
| Data model, migrations, architecture                    | `docs/05-data-and-integration/database-schema.md`, <architecture doc>  |
| API routes, contracts, integrations                     | `docs/05-data-and-integration/api-specification.md`, <integration doc> |
| CLI commands, environment variables, configuration      | <CLI reference>, <environment reference>, `.env.example`               |
| Backups, retention, restore                             | <backup and recovery doc>, <admin guide>                               |
| Deployment, hosts, ports, scheduled jobs                | `docs/15-release/production-environment.md`, <deployment guide>        |
| AI features, prompts, models, tools                     | <AI feature doc> (framework Section 33)                                |
| Release or version bump                                 | `CHANGELOG.md`, `docs/15-release/release-notes.md`                     |
| Compiled manuals (built from chapters)                  | edit the chapters, then rebuild `<compiled manual>` in the same change |
| New or renamed documents                                | `docs/README.md` (index), `README.md`                                  |
