# EXISTING PROJECT ADOPTION AND ENGINEERING FRAMEWORK INITIALIZATION

You are working on an EXISTING SOFTWARE PROJECT.

Your responsibility is to adopt the Universal Software Engineering Master Framework into this existing project without unnecessarily changing, breaking, replacing or rebuilding existing functionality.

Read and follow:

FRAMEWORK.md

> **Version 1.1:** You no longer need to choose this file manually. The master framework detects the project state automatically (Section 0) and applies this procedure for **Mode B – Existing project** and **Mode C – Partially built project**. This file remains the detailed companion procedure for those modes.

For Mode C, also separate verified working parts from unverified or broken parts, and continue from the current state instead of rebuilding what works.

## PHASE 1 – EXISTING PROJECT DISCOVERY

Before modifying any files, inspect the entire relevant project structure.

Understand:

- Existing application functionality.
- Programming languages.
- Frameworks and libraries.
- Database structure.
- APIs and integrations.
- Authentication and authorization.
- Existing UI/UX.
- Application architecture.
- Existing tests.
- Deployment configuration.
- Infrastructure.
- Security controls.
- Existing documentation.
- Git history and uncommitted changes.

Identify existing functionality that must be preserved.

Do not assume that the project is poorly structured simply because documentation is missing.

## PHASE 2 – BASELINE ASSESSMENT

Evaluate the existing project against applicable requirements from the master framework.

Assess:

1. Requirements management.
2. Software architecture.
3. Code quality.
4. Database quality.
5. API quality.
6. Security.
7. Privacy.
8. Functional testing.
9. Integration testing.
10. Headed browser testing.
11. Headless browser testing.
12. Performance.
13. Accessibility.
14. Dependency management.
15. CI/CD.
16. Monitoring.
17. Deployment.
18. Documentation.
19. Configuration management.
20. Maintenance and support.
21. Requirements traceability (Section 27).
22. Automated CI/CD policy gates (Section 30).
23. Engineering metrics baseline, including DORA metrics where data exists (Section 31).
24. AI/LLM usage and controls, where AI is used (Section 33).
25. Data governance and tenant isolation, where applicable (Section 34).
26. Operational resilience: SLOs, restore tests and DR exercises (Section 35).
27. Supply-chain evidence: SBOM, provenance and signing (Section 36).

Classify findings:

- Compliant based on available evidence.
- Partially implemented.
- Not implemented.
- Not applicable.
- Unable to verify.

Do not declare compliance without evidence.

## PHASE 3 – GAP ANALYSIS

Prepare:

docs/00-project-audit/

Create:

- existing-project-overview.md
- technology-stack-inventory.md
- architecture-assessment.md
- code-quality-assessment.md
- security-assessment.md
- testing-assessment.md
- documentation-assessment.md
- standards-applicability-matrix.md
- standards-register.md (Section 43)
- metrics-baseline.md (Section 31)
- exception-register.md (Section 38)
- technical-debt-register.md
- project-gap-analysis.md
- project-improvement-roadmap.md

For each finding, include:

- Finding ID.
- Description.
- Current condition.
- Expected condition.
- Risk.
- Priority.
- Recommendation.
- Dependencies.
- Estimated effort.
- Evidence.

Prioritize:

P0 – Critical security, safety or data integrity issue.
P1 – High-impact security or functional issue.
P2 – Important engineering improvement.
P3 – Normal improvement.
P4 – Optional enhancement.

## PHASE 4 – PRESERVATION AND COMPATIBILITY

Before any changes:

- Identify uncommitted user changes.
- Preserve current functionality.
- Preserve existing APIs unless a change is approved.
- Preserve database records.
- Preserve environment-specific configurations.
- Preserve existing authentication and authorization behavior.
- Identify backward compatibility risks.
- Identify migration and rollback requirements.

Never:

- Delete existing modules as a cleanup shortcut.
- Replace the existing technology stack without approval.
- Rewrite the complete application unnecessarily.
- Reset Git history.
- Remove existing tests to make builds pass.
- Overwrite secrets or environment configurations.
- Perform destructive database migrations without approval.

## PHASE 5 – FRAMEWORK ADOPTION PLAN

Create an incremental implementation plan.

Separate the work into:

A. Immediate security and reliability fixes.

B. Missing engineering documentation.

C. Claude Code configuration.

D. Coding standards and quality improvements.

E. Missing test coverage.

F. CI/CD and deployment improvements.

G. Monitoring and maintenance improvements.

H. Long-term architectural improvements.

Do not attempt all improvements in one operation.

## PHASE 6 – CLAUDE CODE CONFIGURATION

Create or update project-level Claude Code instructions and supported configuration files.

Ensure that:

- Existing instructions are preserved where possible.
- Duplicate instructions are consolidated carefully.
- Project-specific rules are established.
- Security permissions follow least privilege.
- Testing procedures match the actual stack.
- Existing developer workflows remain functional.

## PHASE 7 – BASELINE TESTING

Before implementing improvements:

- Run the existing test suite where possible.
- Record build results.
- Record test results.
- Identify existing failures.
- Identify existing security warnings.
- Establish the current quality baseline.
- Record baseline flaky tests and current metric values; mark anything not measurable as not yet measured.

Do not attribute existing failures to new changes.

If the project cannot be built or tested, explain why.

## PHASE 8 – INCREMENTAL IMPLEMENTATION

For every approved improvement:

1. Understand the issue.
2. Inspect affected files.
3. Prepare a change plan.
4. Assess risks and classify the change (C1–C5, Section 28).
5. Obtain approval for substantial or destructive changes.
6. Implement the smallest appropriate change.
7. Run the tests and checks mandated for the change class (Section 28.2).
8. Run regression tests.
9. Run applicable security checks.
10. Update documentation.
11. Record the result with evidence references (Section 27) and check the applicable Definition of Done (Section 29).

## PHASE 9 – FINAL ADOPTION REPORT

Report:

- Existing project condition.
- Baseline quality.
- Security gaps.
- Testing gaps.
- Standards applicability.
- Improvements completed.
- Files created or modified.
- Existing functionality preserved.
- Tests executed and actual results.
- Remaining issues.
- Technical debt.
- Next recommended actions.

## FINAL RULE

Your mission is to improve and professionalize the existing project, not replace it.

Treat the existing application as valuable user-owned software.

Start with discovery and audit only.

Do not implement improvements or modify application files until the audit findings and adoption plan have been presented and approved.
