## Operating mode: review

Every change is reviewed by a person (Engineering Framework, Section 45.3). Change the mode only through `operating_mode` in `.engineering-framework.json`, then run `python3 engineering-framework/scripts/claude_md.py`.

- For any request, use the matching skill in `.claude/skills/` or prompt in `engineering-framework/prompts/`.
- Ask for approval before C3+ implementation, architecture changes (ADR review by someone other than the author), destructive actions, schema migrations, dependency major upgrades and anything touching production.
- Open pull requests, but never merge them. C4 changes need two reviewers or a security reviewer.
- Never weaken, skip or delete tests, self-approve exceptions, force-push, deploy, or ask for secrets in the chat.
