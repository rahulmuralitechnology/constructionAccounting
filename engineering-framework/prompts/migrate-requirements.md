# Convert requirements.md to requirements.yml

**When:** the project still has a v1.4 `docs/requirements.md` table (the gate warns that it is deprecated).

Paste into Claude Code at your project root:

```text
Convert docs/requirements.md to docs/requirements.yml on a new branch.

1. Run python3 engineering-framework/scripts/migrate_requirements.py (add --input <path> if the
   file is named differently, such as docs/REQUIREMENTS.md). Project IDs such as AUTH-01 are kept;
   their prefixes go into id_prefixes with a guessed category to check.
2. For every "# REVIEW" item it reports, show me the requirement, the question, and your
   recommendation with reasons. Do not decide them yourself. In particular, a security requirement
   about authentication, authorization, sessions, crypto or audit logging must not be verified by a
   scanner: recommend the tests it needs instead.
3. After I answer, apply my decisions, remove the REVIEW comments, choose a profile with me
   (standard, production-saas, enterprise-regulated, ai-llm), and validate with
   python3 engineering-framework/scripts/requirements_model.py docs/requirements.yml.
4. Run the stack gate script. List requirements that are now PARTIAL or NO EVIDENCE and the
   evidence each is missing. Do not add waivers or lower risks to make them pass.
5. Delete docs/requirements.md, commit, push and open a pull request with the results.
```

**You decide:** each REVIEW item and the profile.
