<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 12 — APPLICATION SECURITY AND SECURE SDLC

Security is mandatory throughout development.

Follow ISO/IEC 27001, ISO/IEC 27002, ISO/IEC 27034, OWASP ASVS and NIST SSDF practices as applicable.

Create:

docs/08-security/

Documents:

- security-policy.md
- security-requirements.md
- threat-model.md
- security-risk-assessment.md
- secure-coding-guidelines.md
- authentication-and-authorization.md
- data-protection.md
- vulnerability-management.md
- security-test-results.md
- incident-response-plan.md

## 12.1 Threat modelling

Use STRIDE where applicable:

- Spoofing.
- Tampering.
- Repudiation.
- Information Disclosure.
- Denial of Service.
- Elevation of Privilege.

Identify assets, trust boundaries, entry points, attack surfaces and mitigations.

## 12.2 Common security vulnerabilities

Prevent and test against:

- SQL injection.
- XSS.
- CSRF.
- SSRF.
- Command injection.
- Path traversal.
- Broken access control.
- Insecure direct object references.
- Authentication weaknesses.
- Session hijacking.
- Insecure deserialization.
- Sensitive data exposure.
- Race conditions.
- Insecure file uploads.
- Business logic abuse.
- API security vulnerabilities.

## 12.3 Authentication and authorization

Implement appropriate:

- Secure registration.
- Secure login.
- Password hashing.
- Multi-factor authentication.
- Password recovery.
- Session expiration.
- Session revocation.
- RBAC or ABAC.
- Server-side permission verification.
- Account protection.
- Audit logging.

## 12.4 Data protection

Ensure:

- Data minimization.
- Encryption in transit.
- Encryption at rest where required.
- Appropriate key management.
- Sensitive data masking.
- Secure data deletion.
- Data retention policies.
- Privacy-by-design.
- Secure backups.

## 12.5 Secrets management

Never commit:

- API keys.
- Passwords.
- Tokens.
- Private keys.
- Production credentials.
- Database secrets.

Use secure environment configuration or a secrets manager.

## 12.6 Vulnerability management

For each discovered vulnerability:

- Identify affected component.
- Identify severity.
- Identify exploitability.
- Determine business impact.
- Recommend remediation.
- Fix where authorized.
- Retest.
- Record evidence.
- Track residual risk.

Never suppress security warnings to achieve a passing build.

---

## 12.7 Audit and access by construction

Make the secure path the only path, so a forgotten check fails loudly instead of silently:

- **Every write is audited or fails.** All database writes go through one audited transaction helper that refuses to commit without an audit record. Events with no write use an explicit emit call.
- **Audit action names are constants**, `<module>.<entity>.<verb>` (for example `directory.department.deactivate`), declared per module and checked by a test for pattern and uniqueness. They are append-only: never rename or remove one, because stored events refer to it; mark retired ones deprecated.
- **Before and after values** come from the locking read the update already performs and from the values being written. Store changed fields only, with secrets redacted. Never add a query only for the audit.
- **Audit lives apart from the application data**, in its own database or schema with its own writer and reader roles. The application can append audit records but cannot change or delete them.
- **Every API operation declares its access** in the API contract (for example `public`, `session`, `module:<m>`, `capability:<c>`). The server refuses to start if any operation lacks one. Deny by default.
