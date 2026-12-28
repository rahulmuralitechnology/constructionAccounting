<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 41 — CHANGE GOVERNANCE AND PROGRESSIVE DELIVERY

- **Release risk assessment:** classify each release (Section 28) and record its risk, blast radius and rollback approach.
- **Feature flags:** ship risky or incomplete features behind flags; record owner and removal date; remove stale flags.
- **Progressive delivery:** use canary, percentage rollouts or blue-green deployment for C3+ changes where the platform supports it; define automated promotion and abort criteria based on SLIs.
- **Rollback verification:** rehearse rollback (including database migrations, using expand-and-contract patterns) before production for C4 changes; verify after deployment that rollback remains possible.
- **Change freeze and windows:** respect agreed freeze periods except for C5 emergencies.

---
