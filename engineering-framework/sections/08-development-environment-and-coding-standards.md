<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 8 — DEVELOPMENT ENVIRONMENT AND CODING STANDARDS

Create:

docs/04-development/

Documents:

- coding-standards.md
- repository-structure.md
- branching-strategy.md
- commit-conventions.md
- code-review-policy.md
- dependency-management.md
- technical-debt-register.md
- development-environment.md

Enforce:

- SOLID principles where appropriate.
- DRY.
- KISS.
- Separation of concerns.
- Modular design.
- Reusable components.
- Consistent naming conventions.
- Appropriate abstraction.
- Type safety.
- Error handling.
- Input validation.
- Code formatting.
- Linting.
- Static analysis.
- Documentation.

Use the existing project's conventions unless they are unsafe or materially deficient.

Avoid unnecessary refactoring and overengineering.

---

## 8.1 Generated code, errors and simplicity

- **Generated code is never edited by hand.** Folders generated from a contract (API clients and servers from OpenAPI, typed queries from SQL, schema types) are marked as generated. After changing the contract, run the generator and commit the contract and the output together. CI regenerates and fails if the result differs.
- **Errors are values, not control flow.** Return typed application errors; anything else becomes a logged 500 with no internal detail to the user. Never use panics or exceptions for expected outcomes. Start background work only through one wrapper that recovers and logs failures.
- **No debug logging in source.** Lint forbids `console.log`-style debug output; only warnings and errors remain, and production builds strip debug output. Logs go to stdout plus a rotated file with a stated retention.
- **No ghost code.** Add folders, apps, services and configuration only when a requirement needs them; scaffold an area from its checklist when its trigger is reached. Add no layer, store or abstraction until a second real use needs it.
