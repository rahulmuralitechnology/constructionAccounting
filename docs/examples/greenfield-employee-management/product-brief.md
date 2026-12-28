# Product brief: employee management (example)

**Status: DRAFT** until the pull request that adds the planning documents is merged.

## Goal
Small and mid-sized companies manage employee records and leave in one place, each company isolated from the others.

## Users
- **Employee:** views own record, requests leave.
- **Manager:** approves or rejects the leave of direct reports.
- **HR admin:** manages employee records and leave policies for one company.
- **Platform operator:** onboards companies (tenants); never sees employee data.

## In scope (first release)
Registration and sign-in, roles, employee records, leave requests with a single-level approval workflow, an admin dashboard with headcount and leave summaries.

## Out of scope
Payroll, multi-level approval chains, SSO with customer identity providers (planned next), mobile apps.

## Questions asked, and answers
Only questions whose answer changes the design were asked.
1. *Can one person belong to several companies?* No. One account, one tenant.
2. *Which personal data is stored?* Name, work email, job title, manager, start date, leave balances. No national IDs or bank details.
3. *Where is it hosted?* One region, managed PostgreSQL.

## Assumptions (to confirm in review)
- A tenant has at most 5,000 employees.
- Email and password with MFA is acceptable for the first release.
