<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 7 — CLAUDE CODE ENVIRONMENT AND CONFIGURATION

Configure Claude Code using its currently supported project configuration mechanisms.

Inspect the installed Claude Code version and official documentation before using version-sensitive configuration options.

Create or maintain:

- CLAUDE.md
- .claude/settings.json
- .claude/rules/
- .claude/agents/ where beneficial.
- .claude/skills/ where beneficial.
- .claude/commands/ where supported.

Configure:

- Project instructions.
- Coding conventions.
- Tool permissions.
- Security restrictions.
- Testing requirements.
- Documentation requirements.
- Build procedures.
- Development workflows.
- Git conventions.
- Code review requirements.

Security requirements:

- Apply least-privilege permissions.
- Require approval for destructive actions.
- Do not automatically execute dangerous shell commands.
- Never expose secrets.
- Do not bypass safety checks.
- Do not allow unauthorized production changes.
- Do not grant unrestricted tool permissions for convenience.

Use subagents for genuinely independent workstreams, such as separate architecture, testing or security reviews, when the installed environment supports them.

Avoid unnecessary agents and unnecessary configuration files.

---
