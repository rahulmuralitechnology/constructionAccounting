---
name: security-review
description: Use for C4 changes, authentication/authorization/payment/personal-data/infrastructure changes, security fixes, or when asked for a security review or threat model.
---

# Security review

Follows framework Sections 12, 13, 34.3, 36, 37 and 38.

## Steps

1. **Scope.** List the assets, trust boundaries, entry points and data classifications that the change touches.
2. **Threat model.** Apply STRIDE to the changed surface and update `docs/08-security/threat-model.md`.
3. **Code review.** Check the OWASP Top 10 and API Top 10 classes that apply: injection, broken access control, IDOR, SSRF, XSS/CSRF, deserialization, file upload, business-logic abuse and race conditions. For AI features, also check prompt injection and tool misuse.
4. **Tenancy.** If the system is multi-tenant, verify that tenant scoping happens in the data layer and run the cross-tenant tests.
5. **Automated scans.** Run SAST, secrets, SCA, IaC and container scans, and the licence policy check. Record the tool, version and result. For vulnerabilities in shipped releases, check the SBOM monitoring results and any VEX statements (Section 36.1).
6. **Secrets and config.** Confirm there are no secrets in code, logs or history, and that least-privilege credentials are used.
7. **Findings.** For each finding, record severity, exploitability, impact, remediation and the SLA from Section 37.1.
8. **Verify fixes.** Retest each fix, add a security regression test and record the evidence.
9. **Residual risk.** Any accepted risk needs an exception record approved by the security owner. Never self-approve.

## Report

Include the scope, threat model delta, scan results with evidence, findings table, fixes verified, open items with SLA dates, and exceptions.
