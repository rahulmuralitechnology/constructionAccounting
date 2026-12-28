# Standards Applicability Matrix & Register

Profile selected: **`production-saas`** (see `docs/decisions.md` D-004).  
_Note: Standards mapping tracks engineering controls enforced by the framework profile; it is **not** a claim of formal certification or conformance._

| Standard                              | Profile Status              | LedgerWorks Current Evidence                                              | Gaps                                                                       |
| ------------------------------------- | --------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| ISO/IEC/IEEE 29148 (Requirements)     | Partly enforced             | `ROADMAP.md` (115 features)                                               | Missing `docs/requirements.yml` & test links (`BL-REQ-001`)                |
| IEEE 1012 (Verification & Validation) | Partly enforced             | 109 Vitest files (707 tests pass), Playwright specs                       | No JUnit/LCOV reports (`LW-TEST-001`), no independent verification reports |
| CycloneDX (SBOM)                      | Not yet enforced            | None                                                                      | Add SBOM generation in Stage 3 CI (`LW-SEC-002`)                           |
| CWE (Weakness enumeration)            | Not yet enforced            | Core auth/RLS controls strong; `LW-SEC-001` (CWE-347) identified          | Add Semgrep SAST + fix `LW-SEC-001`                                        |
| NIST SSDF                             | Reference / partly enforced | Branch PR workflow, typecheck, unit tests                                 | Add SAST/SCA/secret-scan/SBOM/attestation (`LW-SEC-002`)                   |
| SLSA (Supply-chain provenance)        | Not yet enforced            | None                                                                      | Add evidence bundle attestation in CI                                      |
| OWASP ASVS                            | Reference / partly enforced | Argon2id, HttpOnly/Secure/SameSite=Strict, lockout, TOTP AES-256-GCM, RLS | Fix `LW-SEC-001`, add CSP (`LW-SEC-003`), run security review              |
| WCAG (Accessibility)                  | Reference / partly enforced | MUI v7 + documented label/aria-label/`h1` rules in `GEMINI.md`            | Not measured in automated CI a11y gate (`Unable to verify`)                |
