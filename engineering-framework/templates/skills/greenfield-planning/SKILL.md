---
name: greenfield-planning
description: Use when asked to build a new product or application from a natural-language description, or to turn a product idea into requirements, architecture and a delivery plan before writing code.
---

# Greenfield planning: one prompt to an approved plan

Follows framework Sections 0 (Mode A), 3, 4, 27 and 28. Worked example:
`engineering-framework/docs/examples/greenfield-employee-management/`.

No application code is written in this skill. It ends with a pull request that a person approves.

## Steps

1. **Understand the prompt.** List the features, users, constraints, business rules and the quality level asked for ("production-ready", "secure"). Mark what the prompt states and what you infer.
2. **Ask only essential questions.** Ask a question only if its answer changes the design, the data held or the risk: tenancy, personal or payment data, hosting, compliance, scale. Ask them together, once. Record each question with its answer, and list every remaining assumption as "to confirm in review".
3. **Write `docs/product-brief.md`.** Cover the goal, users and roles, what is in and out of scope, the questions and answers, and the assumptions.
4. **Write `docs/requirements.yml`.**
   - Choose the profile (`standard`, `production-saas`, `enterprise-regulated`, `ai-llm`) and give the reason in the brief.
   - Give every requirement a risk. Authentication, authorization, tenancy, payments, personal data and AI in a decision path are high or critical.
   - Declare the evidence that verifies each requirement. Security controls need `integration_test` or `security_test`; a scanner is the required evidence only for requirements that are about scanning.
   - Every NFR needs measurable evidence (for example `performance_test` with a number in the title).
   - Validate: `python3 engineering-framework/scripts/requirements_model.py docs/requirements.yml`.
5. **Decide the architecture.** Write one ADR per significant decision (`docs/adr/NNNN-title.md`: context, decision, alternatives, consequences), and `docs/architecture.md` with components, responsibilities, the data model and trust boundaries. Prefer stacks the framework gates (Python, Node, Java) and say so when you choose another.
6. **Plan the work in `docs/plan.yml`.**
   - Every requirement must be delivered by at least one task.
   - Give each task acceptance criteria, its dependencies and a change class C1–C4 (framework Section 28.1).
   - C4 tasks (auth, tenancy, payments, personal data, infrastructure, production data) set `approval_required: true`.
   - The first task connects the framework and its gates, so every later task is verified from the start.
   - Validate: `python3 engineering-framework/scripts/plan.py validate --plan docs/plan.yml --requirements docs/requirements.yml`, then render with `plan.py render`.
7. **Open one pull request** with the brief, requirements, ADRs, architecture and plan, all marked DRAFT. Summarise the assumptions and the C4 tasks for the reviewer.
8. **Stop (review mode).** Implementation starts only after a person other than the author merges the plan. In autonomous mode (see CLAUDE.md), the owner's standing approval covers it: merge the plan once its checks pass and continue with `autonomous-delivery`. Then each task goes through `feature-delivery`, and a task is done only when its requirements are VERIFIED by the traceability gate.

## Never

- Start coding before the plan is approved, or mark a requirement complete because the code looks right.
- Invent answers to the essential questions; record them as assumptions instead.
- Lower a risk or a change class to avoid an approval.
- Plan a C5 task: emergencies are not planned.
