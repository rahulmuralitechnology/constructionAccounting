# Engineering Metrics Baseline

Measured on **2026-12-28** at commit `2b85da0` (before quality-gate adoption).

| Metric                      | Baseline Value                  | Notes                                                     |
| --------------------------- | ------------------------------- | --------------------------------------------------------- |
| Application LOC             | 323,875 (703 code files)        | Excludes vendored `engineering-framework/`                |
| Unit tests passing          | 707 / 707 (109 files, 7/7 pkgs) | `pnpm test` via Windows PowerShell                        |
| Typecheck status            | PASS (7/7 pkgs)                 | `pnpm typecheck`                                          |
| ESLint errors / warnings    | 38 errors / 49 warnings         | `pnpm lint`                                               |
| Prettier violations         | 477 files                       | `pnpm format:check`                                       |
| Code coverage (line %)      | Unable to verify                | LCOV not yet configured                                   |
| Requirement traceability    | 0% (0 / N linked)               | `docs/requirements.yml` not yet created                   |
| Known vulnerabilities (SCA) | Unable to verify                | `pnpm audit` gate not yet configured                      |
| SAST findings (Semgrep)     | Unable to verify                | Semgrep gate not yet configured                           |
| Secret scan findings        | Unable to verify                | Gitleaks not yet configured                               |
| DORA: Deployment frequency  | Unable to verify                | Live Windows deploys happen locally via `deploy-live.ps1` |
| DORA: Lead time for changes | Unable to verify                | Insufficient PR history (1 historical PR on GitHub)       |
| DORA: Change failure rate   | Unable to verify                | No incident log linked to commits                         |
| DORA: MTTR                  | Unable to verify                | No incident recovery metric recorded                      |
