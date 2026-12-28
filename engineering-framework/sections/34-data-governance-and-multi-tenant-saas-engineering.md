<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 34 — DATA GOVERNANCE AND MULTI-TENANT SAAS ENGINEERING

## 34.1 Data governance

Create `docs/05-data-and-integration/data-governance.md` covering:

- **Classification:** Public, Internal, Confidential, Restricted (or the organization's scheme) for every data store and field containing personal or sensitive data.
- **Ownership:** a named owner for each dataset.
- **Lineage:** where data comes from, how it is transformed and where it flows, including third parties.
- **Quality rules:** validity, completeness, uniqueness and timeliness rules with automated checks where practical (aligned with ISO/IEC 25012).
- **Retention and deletion:** per classification, with verified deletion.
- **Privacy impact assessment:** for new processing of personal data, including DPDP Act obligations for India-facing systems and GDPR where applicable.

## 34.2 Multi-tenant SaaS

Apply when one deployment serves multiple customers.

- Choose and document the isolation model (database per tenant, schema per tenant, or shared schema with tenant key) in an ADR, with its security trade-offs.
- Enforce tenant scoping in the data-access layer (for example row-level security or mandatory tenant filters), not only in controllers or UI.
- Include tenant context in authorization decisions; every object lookup must check tenant ownership.
- Isolate caches, queues, search indexes, file storage paths and logs by tenant.
- Apply per-tenant resource quotas and rate limits to prevent noisy-neighbour effects.
- Support per-tenant encryption keys, data export and deletion where contracts require it.

## 34.3 Cross-tenant security testing

- Automated tests that attempt to read, modify and delete another tenant's data through every API.
- IDOR testing with valid sessions from two tenants.
- Tests for cache, search and file-storage leakage.
- Include cross-tenant cases in the security regression suite for every C3+ change.

---
