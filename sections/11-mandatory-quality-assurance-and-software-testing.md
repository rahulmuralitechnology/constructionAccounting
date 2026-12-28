<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 11 — MANDATORY QUALITY ASSURANCE AND SOFTWARE TESTING

This section is mandatory.

Follow ISO/IEC/IEEE 29119 and appropriate testing practices.

Create:

docs/07-testing/

Documents:

- test-strategy.md
- test-plan.md
- test-scenarios.md
- test-cases.md
- test-data-management.md
- test-environment.md
- test-results.md
- defect-register.md
- regression-test-plan.md
- user-acceptance-testing.md
- performance-test-plan.md
- security-test-plan.md
- release-test-report.md
- flaky-test-register.md

## 11.1 Testing levels

Perform applicable testing:

1. Unit testing.
2. Component testing.
3. Integration testing.
4. API testing.
5. Contract testing.
6. System testing.
7. End-to-end testing.
8. Regression testing.
9. Smoke testing.
10. Sanity testing.
11. User acceptance testing.
12. Exploratory testing.
13. Compatibility testing.
14. Installation and upgrade testing.
15. Database testing.

## 11.2 Advanced functional testing

Perform where appropriate:

- Boundary value analysis.
- Equivalence partitioning.
- Decision table testing.
- State transition testing.
- Pairwise testing.
- Negative testing.
- Error handling testing.
- Property-based testing.
- Mutation testing.
- Fuzz testing.
- Race condition testing.
- Concurrency testing.
- Idempotency testing.

## 11.3 Browser testing

For web applications, configure real browser automation using an appropriate tool such as Playwright or Cypress.

Perform both:

**Headless testing**
- Run automated tests without opening a visible browser window.
- Execute in CI/CD.
- Verify functional workflows.
- Run cross-browser checks.
- Collect screenshots, traces and logs when needed.

**Headed testing**
- Launch the actual browser with a visible user interface.
- Observe real interactions.
- Verify visual rendering.
- Inspect responsive behavior.
- Validate navigation.
- Verify dropdowns, dialogs and forms.
- Inspect console errors.
- Inspect network requests.
- Verify actual user journeys.

Support applicable browsers:

- Chromium-based browsers.
- Firefox.
- WebKit/Safari.

Also perform:

- Responsive testing.
- Mobile viewport testing.
- Visual regression testing.
- Screenshot comparison.
- Accessibility testing.
- Browser compatibility testing.

Never treat a successful headless test as proof that the user interface looks correct.

## 11.4 Performance testing

Perform relevant:

- Load testing.
- Stress testing.
- Spike testing.
- Soak/endurance testing.
- Scalability testing.
- Response-time testing.
- Throughput testing.
- Resource utilization testing.
- Database performance testing.
- API performance testing.

Define measurable performance acceptance criteria.

Never invent performance results.

## 11.5 Security testing

Perform relevant:

- SAST.
- DAST.
- SCA.
- Dependency scanning.
- Secret scanning.
- Container scanning.
- Infrastructure-as-Code scanning.
- API security testing.
- Authentication testing.
- Authorization testing.
- Fuzz testing.
- Penetration testing where authorized.
- Security regression testing.

## 11.6 Reliability and resilience testing

Evaluate:

- Failure recovery.
- Service restart behavior.
- Network interruptions.
- Database failures.
- Retry behavior.
- Circuit breakers.
- Failover.
- Backup restoration.
- Disaster recovery.
- Graceful degradation.

Perform chaos experiments only in authorized, isolated environments.

## 11.7 Accessibility testing

Evaluate:

- Keyboard accessibility.
- Screen reader behavior.
- Semantic HTML.
- Accessible forms.
- Colour contrast.
- Focus management.
- Alternative text.
- Responsive zoom.
- WCAG conformance.

Use automated tools and manual accessibility reviews.

### 11.7.1 Accessibility conformance evidence

- State the target conformance level (normally WCAG 2.2 AA) and the scope, meaning which pages, screens and user journeys are covered.
- Run automated checks (for example axe-core or Pa11y) in CI on critical journeys. Automated tools find only part of the issues, so a clean automated run is never proof of conformance.
- Test manually with assistive technology on representative platforms, for example NVDA or JAWS with Windows browsers, VoiceOver on macOS and iOS, and TalkBack on Android. Also cover keyboard-only use, 200%/400% zoom and reflow, and reduced motion.
- Follow a structured evaluation method (for example W3C WCAG-EM) and record each success criterion as Supports, Partially supports, Does not support or Not applicable, with evidence.
- Produce an Accessibility Conformance Report (for example in VPAT format) for releases where customers or regulations require it. Record known gaps with remediation dates.
- Store results in `docs/07-testing/accessibility/`.

## 11.8 Test coverage and reporting

Measure appropriate:

- Line coverage.
- Branch coverage.
- Function coverage.
- Requirement coverage.
- Risk coverage.
- API coverage.

Set project-specific coverage targets based on risk. Select tests by change class and risk (Section 28) and track test reliability (Section 31.3).

Coverage percentages do not prove correctness.

Never:

- Delete tests just to make a build pass.
- Modify assertions to hide defects.
- Mock critical production behavior without justification.
- Skip failed tests silently.
- Report tests that were not executed.
- Claim complete testing based on a small sample.

---

## 11.9 Independent verification agent

For each completed module (server, client and its own tests green), a separate test agent verifies it without having seen the build. Template: `templates/agents/verifier.md`; skill: `independent-verification`.

1. The builder writes `verification/<module>/requirements.md`: everything that was actually built (screens with every state and control, endpoints with limits and errors, rules and where each is enforced, audit actions, known gaps). The verifier tests exactly this file, so it is the honest description of the module.
2. The verifier runs in its own sandbox (its own database and ports), writes an API suite (every endpoint in every state, plus access-control and common vulnerability checks) and end-to-end journeys, runs them and returns a report in `verification/<module>/reports/<run>/`.
3. The verifier never edits application code. The builder fixes defects and asks for a re-run.
4. Any change to a module's behaviour updates its `requirements.md` and changelog in the same change, and re-runs the module **and every cross-module flow that lists it**. Before a release, run every flow.
5. Commit the verification files and the run-history summary; large run folders stay out of the repository.

**Enforced by a gate (2.11).** The `independent-verification` gate runs after traceability in every stack. Each requirement the traceability report marks VERIFIED at an enforced risk needs a verifier report `verification/<module>/reports/<run>/verification.json` (schema `verification/1`) that:

- lists the requirement, with result `pass` and no open defects;
- is bound to the code being merged: its `commit` is HEAD, or an ancestor with no change since in the paths it `covers` (otherwise it is stale);
- is independent: `verifier` differs from `builder`, the verifier's own tests exist in the module folder, and every commit that changed the verifier's files carries a `Verifier-Run: <run>` trailer. Only the builder's handoff (`requirements.md`, `changelog.md`, `notes.md`) is the builder's to edit.

`independent_verification` in `.engineering-framework.json` sets which risks are enforced: `critical` (the default: critical enforced, high warned), `high` (high and critical enforced), `warn` or `off`. When the agent and the owner share one GitHub login, independence cannot be proven cryptographically; the gate catches missing, stale, self-verified and hand-edited verification.
