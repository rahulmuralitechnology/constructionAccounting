# One-prompt setup for Claude Code

Open Claude Code in your project folder, new (empty) or existing, and paste the prompt below. Claude does the whole setup itself; you don't run any commands. It stops and asks before anything that leaves your computer (push, pull request) or changes application code.

What it does is documented in [EXISTING_PROJECT_INTEGRATION.md](EXISTING_PROJECT_INTEGRATION.md) and framework Sections 0 and 45.

---

```text
Connect this project to my Engineering Framework and set it up, doing every
step yourself.

Framework repository: https://github.com/rahulmuralitechnology/engineering-framework
Branch to use: production

1. Detect the situation, and tell me what you found before changing anything:
   - NEW: the current folder is empty, or holds only .git, README, LICENSE, .gitignore or
     .gitattributes (for example a fresh clone of a new GitHub repository).
   - EXISTING: the folder contains application code.
   - ALREADY CONNECTED: .engineering-framework.json or engineering-framework/ exists. If so, do
     not reconnect. Run engineering-framework/scripts/framework_check.py, report the result,
     and skip to step 6 (CLAUDE.md is still filled in or refreshed).
   Also detect the stack (Python, Node.js, Java/Maven or other) from the project files. For a
   NEW project with no files to go on, ask me which stack to use.

2. Prepare safely:
   - If the working tree has uncommitted changes, stop and ask me whether to commit or stash
     them. Never discard my work.
   - EXISTING project: if it is not a Git repository, run `git init -b main`, show me what
     would be committed, and make an initial commit only after I agree. Then create the branch
     chore/connect-engineering-framework.
   - NEW project: nothing to prepare; adopt.sh creates the repository if needed and keeps any
     README, LICENSE or .gitignore that is already there.
   - Check that `git subtree -h` works and that python3 is available. If either is missing,
     tell me what to install and stop.

3. Get the framework: clone the repository with full history (no --depth) at branch
   `production` into a temporary folder outside this project.

4. Connect:
   - NEW project with a supported stack (python, node or java): run
     <framework-clone>/scripts/adopt.sh <stack> <this-folder>.
   - EXISTING project, or a stack with no starter: run
     <framework-clone>/scripts/connect.sh <this-folder> --stack none
     Use --stack none for existing projects even if the stack is supported. The CI gates come
     later, after the assessment.
   - If bash cannot run the scripts (for example Windows without Git Bash), perform the same
     steps by hand, exactly as in Option B of
     <framework-clone>/EXISTING_PROJECT_INTEGRATION.md. Pin to the exact commit SHA, never to
     the branch name.
   Do not modify any existing application file. The only allowed changes are new files, and
   appending the framework section to an existing CLAUDE.md.

5. Verify, and show me the output:
   - python3 engineering-framework/scripts/framework_check.py must print "Framework version OK".
   - git log --oneline -5 shows the connection commits.
   - Every engineering-framework workflow reference in .github/workflows ends
     in the commit recorded in .engineering-framework.json.
   - .claude/skills/ contains the framework skills (feature-delivery, existing-project-audit, greenfield-planning, autonomous-delivery,
     security-review, release-readiness, ai-feature-evaluation, independent-verification, contribute-upstream). If setup printed a WARNING that
     a skill of ours with the same name was kept, show me the difference; do not overwrite it.
   - For a NEW project, also run engineering-framework/scripts/gates/<stack>.sh . (set
     INSTALL=1 for Python) and report each gate result.
   Delete the temporary framework clone when you are done.

6. Fill in CLAUDE.md from the codebase. Every value must come from evidence in this
   repository, never from assumption:
   - Sources: README and docs, package manifests and lockfiles (package.json scripts,
     pyproject.toml, requirements*, pom.xml, build.gradle, go.mod, Cargo.toml, *.csproj),
     Makefile/Taskfile/justfile, Dockerfile and compose files, .github/workflows and other CI
     configs, linter and formatter configs (.editorconfig, ruff/eslint/prettier/checkstyle),
     test folders, and `git log` / `git branch -a` for branch and commit conventions.
   - Project: name, purpose (1–2 sentences), the operating mode and evidence from step 1,
     stack (languages, frameworks, database, hosting), and 3–6 critical user journeys.
     Mark anything inferred rather than stated as "(inferred: please confirm)".
   - Code map: replace <code map> with at most 15 lines, one per top-level source folder or
     key module (`path/` — what lives there), plus the entry point, main config file and test
     folder. Take it from the real directory tree; skip dependencies, build output and generated
     code. For a NEW project, list the starter's folders.
   - Commands: fill in each one from the real scripts. For tests, give both a quiet
     single-file command and a quiet full-suite command (for example `pytest -q -x`). Run every command that is safe to run
     locally (install, unit tests, lint, format check, type check, security scans) and mark it
     `# verified <today>`, or `# FAILS: <short error>`. Do not run commands that deploy, migrate
     or delete data, touch production, need secrets you don't have, or start long-running
     services; mark those `# not run: <reason>`. Use `# none found` if a command does not exist.
     For a NEW project, use engineering-framework/scripts/gates/<stack>.sh and the starter's
     scripts.
   - Conventions: the branch naming and commit message style actually used in git history
     (state "none detectable" if there is no pattern), and the code style from the configs.
   - Where things live: replace the default paths with the real locations in this repository.
     Mark paths that don't exist yet as "(not yet created)".
   - Facts last verified: today's date and the current commit SHA.
   - In the framework section, replace `<stack>` with the real stack where it appears.
   - Anything you cannot determine stays visible as `TODO(confirm): <question>`. Never guess,
     and list every TODO for me at the end.
   - If this project ALREADY HAD its own CLAUDE.md before setup, do not rewrite its content.
     Show me the facts you would add or correct as a diff, and apply them only after I agree.
   - Keep CLAUDE.md under about 200 lines. Finally, check that no template placeholder is left:
     `grep -nE '<[A-Za-z][^>]*>' CLAUDE.md` must find only TODO(confirm) lines or real code.
     If the project formats Markdown (for example with Prettier), format CLAUDE.md and confirm
     the format check passes. Commit as "docs: fill CLAUDE.md from the codebase".

7. Report:
   - The mode you detected, the framework version and commit, every file added (including the
     installed skills), the verification results, the CLAUDE.md facts with their sources, and
     every TODO(confirm) question.
   - Next steps for me:
     (a) push the branch and open a pull request. In review mode ask me first; in autonomous
         mode (START_HERE_PROMPT.md) do it and merge once the checks pass.
     (b) nothing else is needed for updates: the daily check opens an issue when a new framework
         version is available, and START_HERE_PROMPT.md applies it. (An optional
         FRAMEWORK_UPDATE_TOKEN secret makes the check open the update pull request itself.)
     (c) if the project is not on GitHub, updates are manual with
         engineering-framework/scripts/framework_update.py.

8. Then follow CLAUDE.md and the framework:
   - EXISTING project: run the existing-project assessment (framework Section 0, Mode B or C;
     procedure in engineering-framework/EXISTING_SOFTWARE_PROJECT.md). Write the findings to
     docs/00-project-audit/ and propose a staged adoption plan.
   - NEW project: run Project Discovery for Mode A (framework Section 45, Steps 0–7).
   In both cases, present the report and plan. In review mode, WAIT for my approval before
   implementing anything; in autonomous mode, follow the Operating mode section of CLAUDE.md.

Rules throughout: never rewrite the application, remove functionality, change public APIs or
database schemas, edit files under engineering-framework/, change the framework version by
hand, weaken a gate, force-push, or push or merge without asking me. If any step fails, stop,
show me the error and propose a fix. Do not work around it.
```

---

**After this prompt:** framework updates arrive as pull requests from the `framework-update` workflow. To handle one, tell Claude Code: *"Handle framework update PR #<n> following CLAUDE.md."*
