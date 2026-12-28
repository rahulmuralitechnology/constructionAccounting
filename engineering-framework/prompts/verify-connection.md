# Verify the framework connection

**When:** after setup or an update, or when the framework-version gate fails.

Paste into Claude Code at your project root:

```text
Verify this project's connection to the Engineering Framework. Read only.

1. Show the version and commit in .engineering-framework.json.
2. Run python3 engineering-framework/scripts/framework_check.py and report the result.
3. Check that every framework workflow reference in .github/workflows/ ends in the manifest commit,
   and that quality-gates jobs grant pull-requests: read.
4. Check that .claude/skills/ has the framework skills, and list any customized ones.
5. If anything is wrong, explain the cause and the fix from the Troubleshooting table in
   engineering-framework/EXISTING_PROJECT_INTEGRATION.md, and offer to fix it on a branch.
```
