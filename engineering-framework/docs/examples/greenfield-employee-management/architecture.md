# Architecture (example)

| Component | Responsibility | Trust boundary |
| --- | --- | --- |
| Web app (React) | UI; no authorisation decisions | Untrusted client |
| API (FastAPI) | Authentication, RBAC, business rules | Trusted; validates every input |
| PostgreSQL | Data; row-level security per tenant (ADR 0001) | Trusted; enforces isolation even if the API errs |
| Background worker | Monthly leave accrual | Trusted; runs per tenant |

Data model: `tenant`, `user` (role, tenant), `employee` (manager_id), `leave_policy`, `leave_request` (status, approver), `audit_event`. Every table has `tenant_id`.
