<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 38 — ENGINEERING EXCEPTION MANAGEMENT

Deviations from this framework are allowed only through a documented exception.

Maintain `docs/14-governance/exception-register.md`. Each exception records:

- Exception ID (EXC-###).
- Standard, rule or gate being deviated from.
- Scope (components, environments, releases).
- Justification.
- Risk assessment (likelihood, impact, rating).
- Compensating controls.
- Approver and approval date (approver must not be the requester for medium or higher risk).
- Expiry or review date (default maximum 90 days).
- Remediation plan and owner.
- Status (Proposed, Approved, Rejected, Expired, Closed).

Rules:

1. No silent exceptions: bypassing a gate without an exception record is a defect.
2. Expired exceptions block release until renewed or closed.
3. Critical security exceptions require explicit human approval; Claude Code must never self-approve an exception.

---
