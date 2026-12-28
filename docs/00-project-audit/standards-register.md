# Standards Register

Aligned with `engineering-framework/STANDARDS_REGISTER.md` and profile **`production-saas`**.  
Generated from `python3 engineering-framework/scripts/standards.py coverage --profile production-saas` (2026-12-28).

> _Implemented_ means enforced by automated controls in this framework. It is **not** conformance or certification, which require assessment outside the framework.

| Standard               | Edition | Profile Status | Automated Controls                     | Manual Controls        | LedgerWorks Notes                                                               |
| ---------------------- | ------- | -------------- | -------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| ISO/IEC/IEEE 29148     | 2018    | partial        | Requirement-attributes, Traceability   | Elicitation-validation | `docs/requirements.yml` added in Stage 2                                        |
| IEEE 1012              | 2024    | partial        | Verification-evidence, Gate-validation | Independent-VV         | Tests tagged in Stage 2; JUnit/LCOV gate wired in Stage 3                       |
| CycloneDX              | 1.7     | implemented    | SBOM                                   | –                      | CycloneDX SBOM generation wired in Stage 3 CI                                   |
| CWE                    | 5.0     | partial        | Rule-mapping                           | –                      | Pinned Semgrep rules wired in Stage 3; `LW-SEC-001` (CWE-347) queued in Stage 4 |
| NIST SSDF (SP 800-218) | 1.1     | partial        | PW.7, PW.8, PS.3, RV.1                 | PO.1-PO.5              | Secret scan added in Stage 1; SAST/SCA/SBOM in Stage 3                          |
| SLSA                   | 1.2     | partial        | Build-provenance, Pinned-dependencies  | –                      | Evidence bundle attestation planned in Stage 3                                  |
| OWASP ASVS             | 5.0.0   | reference-only | –                                      | –                      | Verified via `SEC-*` unit/security tests (never scanners alone)                 |
| WCAG                   | 2.2     | reference-only | –                                      | –                      | MUI v7 + label/`aria-label`/`h1` rules; automated a11y gate not yet added       |

## Enforced Profile Policy (`production-saas`)

- `PARTIAL` fails the gate at risk: `high`, `critical`
- `CONTROL-FAILED` fails the gate at risk: `high`, `critical`
- Minimum risk by category: `security >= high`
- Approvers required for waivers: `1` (never self-approved)
- Owner task approval for C4 tasks: `true`
