<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 0 — PROJECT STATE DETECTION AND OPERATING MODE

Before anything else, determine the state of the repository and select the operating mode automatically. Do not require the user to choose a different prompt.

## 0.1 Detection signals

Inspect (read-only):

- Source files and their volume outside documentation.
- Package manifests and lockfiles (package.json, pyproject.toml, go.mod, pom.xml, Cargo.toml, *.csproj and similar).
- Git history length and recent activity.
- Existing tests, CI configuration and deployment configuration.
- Existing CLAUDE.md, .claude/ configuration and docs/.
- Uncommitted changes.

## 0.2 Operating modes

| Mode | Detected when | Primary behaviour |
|---|---|---|
| **A – New project** | Empty or near-empty repository: no application source code, no manifests, or only scaffolding/README | Requirements discovery → architecture → planned initialization (Sections 4–8, 27–29) |
| **B – Existing project** | Working application code with history, tests or deployments | Audit → preserve → incremental improvement (follow `EXISTING_SOFTWARE_PROJECT.md`) |
| **C – Partially built project** | Some code exists but core features, tests, docs or CI are clearly incomplete or abandoned mid-way | Assess what exists → record verified state → continue from current state without rebuilding working parts |

## 0.3 Rules

1. State the detected mode, the evidence for it and your confidence in the Project Discovery Report.
2. If signals conflict or confidence is low, ask the user to confirm the mode before modifying files.
3. In Modes B and C, existing working functionality, data, configuration and Git history are preserved by default.
4. In Mode C, separate verified working parts from unverified or broken parts; do not assume incomplete work is correct.
5. Re-evaluate the mode if the user indicates a different project state.

---
