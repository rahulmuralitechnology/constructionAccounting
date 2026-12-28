# Security review

**When:** before a release, after a C4 change, or on request.

Paste into Claude Code at your project root:

```text
Run a security review of <the whole project | branch X | pull request #n> using the security-review
skill and framework Sections 5 and 6. Read only unless I approve fixes.

1. Check authentication, authorization, tenancy, input handling, secrets, crypto, dependencies,
   logging and the threat model, with evidence (file and line) for each finding.
2. Run the stack gate script and report the SAST, dependency and secret-scan results.
3. For every SEC requirement in docs/requirements.yml, say whether its evidence really tests the
   control (not just a scanner).
4. Write findings with severity and recommended fixes. Propose new SEC requirements or tests where
   controls are untested.
Do not change code until I approve the fixes.
```
