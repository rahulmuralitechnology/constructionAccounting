# Choose an engineering profile and see standards coverage

**When:** setting up requirements, or when the project's risk level changes.

Paste into Claude Code at your project root:

```text
Help me choose the engineering profile for this project.

1. Read engineering-framework/profiles/*.yml and, from the code and docs/product-brief.md if present,
   tell me which profile fits (standard, production-saas, enterprise-regulated, ai-llm) and why.
2. Show what it would enforce: which risks make PARTIAL and CONTROL-FAILED fail the gate, minimum
   risk per category, approvers required for waivers.
3. Run python3 engineering-framework/scripts/standards.py coverage --profile <name> and explain which
   standards are enforced, partly enforced or reference-only. Do not describe any of it as
   conformance or certification.
4. After I choose, set profile: in docs/requirements.yml on a branch, validate it, run the gates,
   and open a pull request listing requirements that now fail the profile's rules.
```

**You decide:** the profile.
