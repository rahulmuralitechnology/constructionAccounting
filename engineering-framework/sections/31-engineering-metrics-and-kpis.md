<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 31 — ENGINEERING METRICS AND KPIs

Measure delivery and quality so improvement is based on data, not impressions.

## 31.1 Delivery metrics (DORA)

| Metric | Definition | Initial target (adjust per project) |
|---|---|---|
| Deployment frequency | Production deployments per period | Track baseline, then improve |
| Lead time for changes | Commit to production | Track baseline, then improve |
| Change failure rate | % of deployments causing incident, rollback or hotfix | ≤ 15% |
| Failed deployment recovery time | Time to restore after a failed deployment | < 1 day; < 1 hour for critical services |

## 31.2 Quality and reliability metrics

- Escaped defects per release (found in production).
- Defect density by module.
- Mean time to resolve defects by severity.
- Test suite pass rate and duration.
- Flaky test rate (Section 31.3).
- Requirement verification coverage (% of requirements with passing linked tests).
- Line/branch coverage on changed code.
- Vulnerability count by severity and SLA compliance rate.
- SLO attainment and error-budget consumption (Section 35).
- Cost per transaction or per active user where applicable (Section 40).

## 31.3 Test reliability

- A test that fails and then passes on retry without code change is **flaky**.
- Track flaky tests in `docs/07-testing/flaky-test-register.md` with owner and due date.
- Quarantine flaky tests only with an exception record and a fix deadline; never silently delete or skip them.
- **Quarantine policy:** a quarantined test keeps running in CI as non-blocking and its results are recorded. A quarantine lasts at most 14 days, or 3 days for tests covering critical journeys or security. Do not quarantine more than 2% of the suite at once.
- **Retries:** automatic retries may be used for diagnosis, but a pass on retry counts as flaky, not as a pass, in the metrics.
- **Recovery:** a test leaves quarantine only after its root cause is fixed and it passes 50 consecutive runs, or the number your team agrees. Record the fix in the flaky-test register.
- **Expiry:** when a quarantine expires, either the test is fixed, or it is replaced by an equivalent test before deletion and the deletion is approved through Section 38.
- Target: flaky test rate below 1% of the suite.
- Maintain test-environment parity: document differences between test, staging and production that could invalidate results.

## 31.4 Reporting

Maintain `docs/14-governance/engineering-metrics.md` with current values, trend, target and source of each metric. Never invent metric values; mark unmeasured metrics as **not yet measured**.

---
