# LedgerWorks Documentation Suite

This directory contains all operational, architectural, deployment, user, and go-live documentation for **LedgerWorks** (supporting the deliverables in [ROADMAP.md](../ROADMAP.md#non-software-deliverables)).

> **Start Here (Plain-English, Non-Technical):** [Complete Business Guide (Covers the Entire App)](./ledgerworks-complete-business-guide.md) — one easy-to-read handbook for business owners, accountants, site teams, and auditors.

## Operations, Architecture & Engineering Guides

| Document                                                                         | Purpose                                                                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [Live Windows Production & Blue-Green Deployment](./windows-live-deployment.md)  | Live native Windows host (`slots\blue` / `green`), `deploy-live`, instant rollback, scheduled tasks, and supervisor API              |
| [Backup & Recovery Guide](./backup-and-recovery.md)                              | Daily encrypted Git branch backups (7-day retention, 15-min internet catch-up), `restic`, one-click restore, and bare-metal recovery |
| [AI & MCP Integration Guide](./ai-mcp-integration.md)                            | Read-only `/api/mcp` server, `/mcp` token management, full tool catalog, and ChatGPT OAuth 2.1 bridge                                |
| [Developer Architecture & API Map](./developer-architecture-and-api.md)          | Monorepo layout, MUI rules, backend modules, key DB migrations (`0000`–`0097`), desktop offline architecture, and test commands      |
| [UI, UX & Full-Codebase Flow Map](./ui-ux-and-architecture-flow.md)              | Complete UI/UX, CRUD, API, MCP, CLI, Desktop IPC/offline, DB schema (85 tables), and blue-green deployment flow diagrams (living doc updated with every change) |
| [Interactive UI/UX & System Flow Explorer](./ui-ux-flow-explorer.html)           | Standalone interactive browser explorer with 13 SVG flow maps, role/platform/Simple Sidebar lenses, and searchable 75-row System & CRUD Matrix |
| [Release Notes & Changelog](./release-notes-and-changelog.md)                    | Production release history (`v1.0.6` through `v1.0.26`)                                                                              |
| [Installation & Deployment Guide (Docker / Linux)](./deployment-guide/README.md) | 12-chapter container deployment handbook, env/CLI appendices, and go-live checklist                                                  |
| [Customer User Manual](./user-manual/README.md)                                  | 21-chapter end-user manual, navigation guide, FAQ, and troubleshooting                                                               |

## Go-Live Documentation Packs

| Document                                                              | Roadmap Deliverable                                                                                       | Req  | Human Sign-off Status                 |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------- |
| [User Acceptance Test (UAT) Pack](./uat-pack.md)                      | User acceptance test pack (features mapped to E2E specs)                                                  | 14.5 | Pending stakeholder UAT execution     |
| [Role-Based Training Guide](./role-training-guide.md)                 | Role-based training curriculum & sign-off sheet                                                           | 14.6 | Pending training delivery             |
| [Administrator Handover Guide](./admin-handover.md)                   | Administrator handover documentation (Windows live + Docker, backups, devices, users, remote access, MCP) | 14.6 | Pending operations handover           |
| [Integration Readiness Assessment](./integration-readiness.md)        | Integration readiness assessment (bank feeds, payroll, e-invoicing, document storage, AI & MCP)           | 14.7 | Pending architecture sign-off         |
| [CA Tax Configuration Review Checklist](./ca-tax-review-checklist.md) | Chartered accountant review of tax configuration                                                          | 11.5 | Pending CA inspection & ICAI sign-off |
| [Backup & Recovery Guide](./backup-and-recovery.md)                   | Live Windows daily encrypted Git backups (7-day retention), restic, & one-click restore                   | —    | Active operational guide              |
