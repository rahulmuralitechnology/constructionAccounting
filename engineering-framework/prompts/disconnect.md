# Disconnect the framework

**When:** you want to remove the framework from a project.

Paste into Claude Code at your project root:

```text
Prepare a pull request that disconnects this project from the Engineering Framework.

On a new branch, remove engineering-framework/, .engineering-framework.json,
.github/workflows/framework-update.yml, every workflow job that uses the framework's reusable
workflows, and the BEGIN/END engineering-framework block in CLAUDE.md. Keep the project's own tests,
docs/requirements.yml and documentation. List what CI checks the project loses, push, and open the
pull request. Do not merge it.
```
