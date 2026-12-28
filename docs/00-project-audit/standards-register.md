# Standards Register

Aligned with `engineering-framework/STANDARDS_REGISTER.md` and profile `production-saas`.  
_No conformance or certification is claimed; each entry tracks engineering applicability only._

| ID     | Standard           | Applicability | Status           | Notes                                                                        |
| ------ | ------------------ | ------------- | ---------------- | ---------------------------------------------------------------------------- |
| STD-01 | ISO/IEC/IEEE 29148 | Applicable    | Partial          | Adopt `docs/requirements.yml` with `production-saas` profile                 |
| STD-02 | IEEE 1012          | Applicable    | Partial          | Add Vitest JUnit/LCOV and independent verification for critical requirements |
| STD-03 | CycloneDX          | Applicable    | Not implemented  | Add CycloneDX SBOM generation in Stage 3 CI                                  |
| STD-04 | CWE                | Applicable    | Partial          | Enable pinned Semgrep rules; fix `LW-SEC-001` (CWE-347)                      |
| STD-05 | NIST SSDF          | Applicable    | Partial          | Add secret scan, SAST, SCA, SBOM, and signed evidence bundle                 |
| STD-06 | SLSA               | Applicable    | Not implemented  | Enable GitHub artifact attestation in CI (public repo)                       |
| STD-07 | OWASP ASVS         | Applicable    | Partial          | Strong core auth/MFA/RLS; fix `LW-SEC-001` & add CSP (`LW-SEC-003`)          |
| STD-08 | WCAG               | Applicable    | Unable to verify | MUI v7 conventions followed; automated a11y scan not yet run                 |
