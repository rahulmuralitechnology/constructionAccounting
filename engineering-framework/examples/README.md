# Executable examples

Two small services that the framework's own CI (`.github/workflows/framework-ci.yml`) runs on every push to `production`. They exist to prove that the CI templates, traceability gate and evidence bundle actually work. They are not meant to be useful applications.

| Example | Stack | Gates exercised |
|---|---|---|
| `python-service/` | Python 3.13, pytest, ruff, mypy, Bandit, pip-audit, CycloneDX | Format, lint, strict types, tests + 90% branch coverage, SAST, dependency scan, SBOM, traceability, evidence |
| `java-service/` | Java 21, Maven, JUnit 5, Spotless, JaCoCo, SpotBugs + FindSecBugs, CycloneDX, Grype | Format, build and tests, 90% line coverage, SAST, SBOM, dependency scan, traceability |
| `node-service/` | Node 22, node:test, ESLint, Prettier, TypeScript `checkJs`, npm audit, CycloneDX | Format, lint, types, tests + 90% line coverage, dependency scan, SBOM, traceability, evidence |

Run locally, with the same scripts CI uses:

```bash
INSTALL=1 scripts/gates/python.sh examples/python-service
scripts/gates/node.sh examples/node-service
GRYPE=/path/to/grype scripts/gates/java.sh examples/java-service   # needs JDK 21 and Maven
```

Each run writes `reports/`, including `traceability.md`. The examples are deliberately different from `templates/starters/`, so the adoption tests exercise code the examples do not.
