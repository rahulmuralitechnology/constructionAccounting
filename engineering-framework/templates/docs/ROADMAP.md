# <Product> — Feature Roadmap

<One-paragraph description: what the product is, which targets it ships to (web, desktop, mobile, API) and where it is hosted.>

Source: <requirements document and version>. Requirement IDs (`FR-012`, `NFR-004`) refer to `docs/requirements.yml`. Where `docs/plan.yml` exists it is the source of truth for tasks, and the traceability gate decides VERIFIED; this file is the readable view and must agree with both (framework Section 29.6).

---

## Completion rule

A feature is **Completed** only when all of these are true (framework Section 29.1):

1. It is built as described in its **Build** line.
2. Its own acceptance test exists at the **Test** path.
3. The test covers every item under **Verifies**.
4. The test passed on every listed **target**, in the mode listed (for example headed), against a production-like build.

Acceptance run commands:

```bash
<command to run one acceptance test on target 1>   # e.g. pnpm e2e:headed:web <test-path>
<command to run one acceptance test on target 2>
```

Status values: `Not started` · `In progress` · `Completed — YYYY-MM-DD — <test> passed (<targets>)`

Only change the `Status:` line of the feature being worked on. If the run fails, leave it `In progress` and report the failure. Never mark a feature completed because a related feature passed.

---

## Agreed decisions

| Topic              | Decision                                             | ADR     |
| ------------------ | ---------------------------------------------------- | ------- |
| Stack              | <languages, frameworks, database>                    | ADR-001 |
| UI library         | <one component library and shared theme location>    | ADR-002 |
| Hosting            | <where and how production runs>                      | ADR-003 |
| Money and calendar | <e.g. integer minor units, INR; fiscal year Apr–Mar> | ADR-004 |
| Dev ports          | <ports, and why if non-default>                      | —       |

---

## Progress summary

| Phase            | Features | Completed |
| ---------------- | -------- | --------- |
| 0. <Foundations> | 0        | 0         |
| **Total**        | **0**    | **0**     |

---

## Phase 0 — <Foundations>

### F0.01 <Feature name>

- **Req:** <FR-001, NFR-002>
- **Build:** <what is built, concretely>
- **Verifies:** <each behaviour the acceptance test checks; worked examples with real numbers, e.g. "₹40,000 paid on a ₹90,000 bill leaves ₹50,000 payable">
- **Test:** `<path/to/feature.spec.ts>` — <targets, e.g. Web + Desktop>
- **Status:** Not started
