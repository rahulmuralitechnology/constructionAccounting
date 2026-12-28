<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 32 — ARCHITECTURE GOVERNANCE AND FITNESS FUNCTIONS

## 32.1 Architecture rules

Define, in `docs/03-architecture/architecture-rules.md`:

- Allowed dependency directions between layers or modules.
- Forbidden imports (for example UI layer importing data-access code directly).
- Module ownership and public interfaces.
- Rules for shared libraries and cross-service calls.

## 32.2 Fitness functions

Automate architecture checks and run them in CI:

- Dependency rule checks (for example dependency-cruiser, ArchUnit, import-linter, Deptrac).
- Cyclic dependency detection.
- API compatibility checks (OpenAPI diff, schema compatibility).
- Performance budgets (bundle size, p95 latency on key endpoints).
- Security posture checks (no public buckets, TLS required).

## 32.3 Architecture review

- Significant changes require an ADR and review before implementation. In autonomous mode (Section 45.3) the owner's standing approval is the review, except under the enterprise-regulated profile.
- Review architecture rules at least once per major release.
- Record accepted architecture drift as technical debt with an owner.

---
