# Adopt the framework's quality gates (existing project)

**When:** the baseline is approved and you want the CI gates added step by step.

Paste into Claude Code at your project root:

```text
Adopt the framework's quality gates in this project in stages, following the approved baseline in
docs/00-project-audit/ and engineering-framework/templates/github/README.md. One pull request per
stage; wait for my approval between stages.

Stage 1 – checks that need no restructuring: the framework-version gate and the secret scan
(reusable-secret-scan.yml), pinned to the commit in .engineering-framework.json.
Stage 2 – requirements: create docs/requirements.yml from what the project already does (README,
routes, existing tests), with a profile, risks and the evidence each requirement needs. Never make a
scanner the required evidence for authentication, authorization, sessions, crypto or audit logging.
Tag existing tests with requirement IDs and evidence types. Ask me to confirm the requirements
before relying on them.
Stage 3 – stack gates: copy the jobs from engineering-framework/templates/github/workflows/<stack>-ci.yml,
pinned to the manifest commit, with framework-scripts-dir: engineering-framework/scripts and the
quality-gates job granting contents: read and pull-requests: read.
Stage 4 – close gaps one gate at a time, running engineering-framework/scripts/gates/<stack>.sh .
locally. If a threshold cannot be met yet, propose an exception (framework Section 38) with owner and
expiry for my approval. Never lower a threshold or weaken a test silently.

For each stage report what was added, the gate results, and what remains.
```

**You decide:** each stage's pull request, the requirements, and any exception.
