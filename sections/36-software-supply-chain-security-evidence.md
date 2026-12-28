<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 36 — SOFTWARE SUPPLY-CHAIN SECURITY EVIDENCE

Strengthens Section 13 with verifiable evidence.

- **Dependency provenance:** prefer packages from trusted registries; pin versions with lockfiles and integrity hashes; review new dependencies before adoption.
- **Build integrity:** build in CI from version-controlled source on ephemeral runners; no manual builds for releases.
- **Provenance attestations:** generate SLSA build provenance for release artifacts (for example via GitHub artifact attestations or SLSA generators) and state the SLSA level achieved.
- **Signing:** sign release artifacts and container images (for example Sigstore/cosign) and verify signatures before deployment.
- **SBOM:** generate SPDX or CycloneDX SBOMs per release and store them with the release.
- **Reproducible builds:** where feasible, verify that rebuilding the same source produces identical artifacts; record where this is not achieved.
- **CI/CD hardening:** least-privilege tokens, pinned third-party CI actions (by commit SHA), protected secrets, required review for pipeline changes.

Evidence for each release: SBOM, provenance attestation, signature verification log and dependency scan result.

## 36.1 Monitoring SBOMs after release

The SBOM is only useful if it is checked again after release.

- Store each released SBOM with the release and register it in a continuous monitoring tool (for example OWASP Dependency-Track, or scheduled OSV or Grype scans against stored SBOMs).
- Re-scan every supported release at least daily, and on demand when a major vulnerability is announced.
- Newly disclosed vulnerabilities in shipped components follow the remediation SLAs in Section 37.1, starting from the disclosure date.
- Where a vulnerable component is present but not exploitable, publish a VEX statement (for example CycloneDX VEX or OpenVEX) with the justification, instead of silently ignoring the finding.
- Track the end-of-life dates of shipped runtimes and components, and plan upgrades before support ends.
- Keep a list of supported releases, so monitoring covers everything customers still run.

---
