<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 13 — THIRD-PARTY DEPENDENCIES AND SOFTWARE SUPPLY CHAIN

Create:

docs/09-supply-chain/

Documents:

- dependency-inventory.md
- dependency-policy.md
- software-bill-of-materials.md
- license-compliance.md
- supply-chain-risk-assessment.md

Requirements:

- Inspect third-party dependencies.
- Identify vulnerable packages.
- Review maintenance status.
- Check package licensing.
- Avoid unnecessary dependencies.
- Lock dependency versions appropriately.
- Verify package provenance where practical.
- Protect build pipelines.
- Protect CI/CD credentials.
- Generate SBOM where appropriate.
- Use SPDX or CycloneDX.
- Apply SLSA-aligned provenance practices where feasible.
- Sign artifacts where appropriate.

Do not automatically upgrade major dependencies without compatibility assessment.

---
