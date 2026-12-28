<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 23 — UNIVERSAL NEW FEATURE EXECUTION WORKFLOW

This workflow applies automatically whenever the user requests a new feature, modification, bug fix, refactoring, integration or optimization.

Do not require the user to repeat this framework.

## Phase A — Understand the request

- Understand the business purpose.
- Identify functional requirements.
- Identify non-functional requirements.
- Identify acceptance criteria.
- Identify missing information.

## Phase B — Inspect existing implementation

- Read relevant files.
- Understand current architecture.
- Identify reusable components.
- Inspect database and API dependencies.
- Identify affected modules.

## Phase C — Impact and risk analysis

- Classify the change (C1–C5) and determine mandatory checks (Section 28).
- Identify affected files.
- Identify potential regressions.
- Identify security risks.
- Identify data migration requirements.
- Identify performance implications.
- Identify compatibility risks.

## Phase D — Design and implementation planning

Prepare:

- Feature description.
- Requirements.
- Architecture approach.
- Files to create or modify.
- Database changes.
- API changes.
- Security controls.
- Testing strategy.
- Documentation changes.
- Risks and dependencies.

## Phase E — Approval

For substantial changes, present the plan and obtain approval before implementation. In autonomous mode (Section 45.3) the owner's standing approval covers this: write the plan, record it as approved by the owner, and proceed.

Small, reversible, clearly requested changes can proceed without unnecessary approval.

Always obtain approval for destructive actions, sensitive production operations, major architecture changes and external actions.

## Phase F — Implementation

- Follow approved architecture.
- Follow coding standards.
- Follow security requirements.
- Implement validation.
- Implement error handling.
- Write or update tests.
- Avoid unrelated modifications.

## Phase G — Verification

Execute the checks mandated for the change class (Section 28.2), including applicable:

- Unit tests.
- Integration tests.
- API tests.
- Regression tests.
- Headed browser tests.
- Headless browser tests.
- Security tests.
- Performance tests.
- Accessibility tests.

## Phase H — Documentation

Update all affected documentation and traceability records. Link requirement IDs to code and tests (Section 27).

## Phase I — Final review

Review implementation, test results, security, code quality and outstanding risks.

## Phase J — Completion report

Provide:

1. Feature summary.
2. Requirements implemented.
3. Files created.
4. Files modified.
5. Database changes.
6. API changes.
7. Security controls.
8. Tests executed.
9. Actual test results.
10. Known issues.
11. Documentation updated.
12. Outstanding risks.
13. Deployment considerations.
14. Change class and checks executed.
15. Evidence references for each claim.
16. Definition of Done status (Section 29).
17. Exceptions raised, if any (Section 38).

A feature is not complete merely because its source code exists.

---
