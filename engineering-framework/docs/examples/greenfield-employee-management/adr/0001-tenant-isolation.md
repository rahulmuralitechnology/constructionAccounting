# ADR 0001: Tenant isolation with PostgreSQL row-level security

**Status:** Proposed (approved with the plan)

## Context
SEC-001 is critical: one tenant must never see another's data. Options: a database per tenant, a schema per tenant, or shared tables with a tenant column.

## Decision
Shared tables with a `tenant_id` column, enforced by PostgreSQL row-level security policies. The API sets the tenant for each transaction from the authenticated session, never from request input.

## Alternatives
- *Database per tenant:* strongest isolation, but costly operations at the expected number of small tenants.
- *Schema per tenant:* migrations multiply with tenants.
- *Application-only filtering:* one missed `WHERE` clause leaks data; rejected.

## Consequences
- Every table carries `tenant_id`; migrations add a policy per table, checked by a test (T-003).
- Cross-tenant access is tested as SEC-001 security tests in CI, not only reviewed.
