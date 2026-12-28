# Worked example: one prompt to an approved plan

Input prompt:

> Build a multi-tenant employee management application with user registration, role-based access, employee records, leave management, approval workflows and an admin dashboard. Use React, Python FastAPI and PostgreSQL. Make it production-ready and secure.

What the `greenfield-planning` skill produced, before any code:

| File | Content |
| --- | --- |
| `product-brief.md` | Goals, users, scope, assumptions, the questions that were asked and their answers |
| `requirements.yml` | 14 requirements with risk and evidence contracts, profile `production-saas` |
| `adr/0001-*.md` … | Architecture decisions with alternatives and consequences |
| `architecture.md` | Components, data model, trust boundaries |
| `plan.yml` | 12 tasks in dependency waves, each tied to requirements and acceptance criteria |

CI checks it: `scripts/requirements_model.py requirements.yml` and `scripts/plan.py validate --plan plan.yml --requirements requirements.yml`.
