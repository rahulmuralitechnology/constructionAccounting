<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 15 — CI/CD, DEVOPS AND INFRASTRUCTURE

Create:

docs/10-devops/

Documents:

- ci-cd-architecture.md
- pipeline-documentation.md
- environment-management.md
- infrastructure-as-code.md
- deployment-plan.md
- rollback-plan.md
- release-management.md
- monitoring-and-alerting.md

Establish appropriate automated pipelines.

Pipeline stages:

1. Source checkout.
2. Dependency installation.
3. Dependency integrity verification.
4. Formatting.
5. Linting.
6. Type checking.
7. Static code analysis.
8. Unit testing.
9. Integration testing.
10. API and contract testing.
11. Security scanning.
12. Build.
13. Artifact verification.
14. Deployment approval.
15. Staging deployment.
16. Smoke and acceptance testing.
17. Production deployment.
18. Post-deployment verification.

Implement:

- Environment separation.
- Infrastructure as Code.
- Secure deployment.
- Versioned artifacts.
- Deployment approvals.
- Rollback mechanisms.
- Database migration controls.
- Release traceability.

Enforce these stages as automated policy gates (Section 30) and use progressive delivery for higher-risk changes (Section 41).

Never deploy to production without the required authorization.

---
