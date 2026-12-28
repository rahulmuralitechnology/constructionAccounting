---
name: contribute-upstream
description: Use when the owner wants to share this project's own rules, skills or tool rule files back to the engineering framework, or asks to "contribute rules", "propose to the framework" or "send our rules upstream". Collects them, has the owner approve exactly what is shared, generalises them and opens one pull request to the framework repository.
---

# Contribute rules upstream

Follows framework Section 44.6. Sharing sends project text to another repository, so the owner
approves exactly what is sent, even in autonomous mode.

## Steps

1. **Collect.** Run
   `python3 engineering-framework/scripts/rules_harvest.py --out /tmp/framework-proposal.md`.
   It gathers `CLAUDE.md` text outside the generated blocks, skills that are new or changed,
   other tools' own rule files and sub-folder `CLAUDE.md` files, and replaces secrets, emails,
   IP addresses and home-folder paths with placeholders. "Nothing new to propose" ends the task.
2. **Generalise.** Rewrite each item as a rule any project could follow: remove product, client,
   company and people names, internal hosts, ports and paths, and anything only this project
   needs. Drop items that do not generalise, and say which and why. Keep one line per item on
   where it came from (`CLAUDE.md`, a skill name), never its business content.
3. **Ask the owner.** Show the final file and ask: "Share these rules with the framework
   repository, as a public pull request?" Send nothing without a clear yes. If they want
   changes, edit and ask again.
4. **Open the pull request** with the owner's own `gh` login, against the framework's
   `repository` and `track` in `.engineering-framework.json`:
   - if they cannot push to it, `gh repo fork <owner/repo> --clone=false` and push to the fork;
   - branch `proposal/<project>-<YYYY-MM-DD>`, adding only
     `proposals/inbox/<project>-<YYYY-MM-DD>.md`;
   - title `proposal: rules from <project>`, label `proposal` if allowed, body: one line per
     item and "Generated with the contribute-upstream skill".
5. **Record it.** Run the harvest again with `--mark-sent` so these items are not proposed
   again, and commit the manifest change in this project.
6. **Report** the pull request link and the items left out.

## Never

- Send anything the owner has not seen and approved, or send it as anyone but the owner.
- Include secrets, credentials, personal data, client data or source code.
- Change any framework file other than the one proposal file.
