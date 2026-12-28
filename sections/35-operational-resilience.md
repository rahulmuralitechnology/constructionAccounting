<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 35 — OPERATIONAL RESILIENCE

Strengthens Section 16 with measurable, exercised targets.

## 35.1 SLOs and error budgets

- Define SLIs for critical user journeys (availability, latency, correctness).
- Set SLOs per journey (for example 99.9% of checkout requests succeed over 28 days).
- Derive an error budget; when it is exhausted, prioritize reliability work over new features until it recovers, as agreed in an error-budget policy.
- Alert on burn rate, not only on thresholds.

## 35.2 RTO/RPO validation

- Define RTO and RPO per service and data store based on business impact.
- Validate them through restore tests; a backup that has never been restored is not considered verified.
- Record actual recovery time and data loss in each test.

## 35.3 Disaster recovery exercises

- Run DR exercises at a defined frequency (at least annually for critical systems; more often where required).
- Scenarios: region/zone loss, database corruption, credential compromise, dependency outage, ransomware recovery.
- Record findings and corrective actions in `docs/11-operations/dr-exercise-reports/`.

## 35.4 Capacity planning

- Forecast load from growth and seasonality.
- Load test to the forecast plus headroom.
- Define scaling limits and the action plan when they are approached.

## 35.5 Incident learning

- Blameless post-incident reviews for every SEV1/SEV2 incident.
- Track corrective actions to completion.

---
