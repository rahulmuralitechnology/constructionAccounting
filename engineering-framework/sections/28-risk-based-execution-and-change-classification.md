<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 28 — RISK-BASED EXECUTION AND CHANGE CLASSIFICATION

Scale process to risk. Do not run every possible check for every small change, and never skip mandatory checks for high-risk changes.

## 28.1 Change classification

Classify every change before implementation:

| Class | Examples | Risk tier |
|---|---|---|
| C1 – Trivial | Typo, comment, docs-only, formatting | Low |
| C2 – Standard | Small feature, isolated bug fix, UI tweak | Low–Medium |
| C3 – Significant | New feature across modules, API change, schema change, dependency major upgrade | Medium–High |
| C4 – Critical | Authentication/authorization, payments, personal data, cryptography, infrastructure, production data migration, AI model change in a decision path | High |
| C5 – Emergency | Production incident hotfix | High (expedited, retrospective review mandatory) |

## 28.2 Mandatory checks by class

| Check | C1 | C2 | C3 | C4 | C5 |
|---|---|---|---|---|---|
| Format / lint / type check | ✓ | ✓ | ✓ | ✓ | ✓ |
| Unit tests (affected) | – | ✓ | ✓ | ✓ | ✓ |
| Full unit suite | – | – | ✓ | ✓ | ✓ |
| Integration / contract tests | – | if touched | ✓ | ✓ | affected |
| E2E headless (critical journeys) | – | if UI | ✓ | ✓ | affected |
| Headed browser verification | – | if UI visual | ✓ if UI | ✓ if UI | if UI |
| SAST + secrets scan | ✓ (secrets) | ✓ | ✓ | ✓ | ✓ |
| SCA / dependency scan | – | if deps | ✓ | ✓ | ✓ |
| Threat model update | – | – | if new surface | ✓ | after |
| Performance check | – | – | if hot path | ✓ | – |
| Migration + rollback rehearsal | – | – | if schema | ✓ | if schema |
| Human code review | optional | ✓ | ✓ | ✓ (2 reviewers or security reviewer; autonomous mode: owner approval, Section 45.3) | ✓ (retrospective allowed) |
| Plan approval before coding | – | – | ✓ | ✓ | after |

## 28.3 Risk-based test selection

- Map tests to modules and requirements so affected tests can be selected from the change set.
- Always run the smoke suite and the tests for critical user journeys, regardless of change size, before release.
- Record which tests were selected and why; never present a selective run as a full run.

---
