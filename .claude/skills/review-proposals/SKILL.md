---
name: review-proposals
description: Use in the framework repository when proposals/inbox/ has files, a pull request is labelled proposal, or the maintainer asks to review rule proposals. Turns the rules that generalise into framework text, templates and skills, and records the outcome for each proposal.
---

# Review rule proposals

Framework Section 44.6. Work on a branch; the maintainer reviews the pull request.

## Steps

1. **Read** every file in `proposals/inbox/` (or the proposal pull request), and the framework
   sections they touch (`sections/INDEX.md`, then the section files).
2. **Judge each item.** Keep it only if all hold:
   - it generalises to most projects, or to a clear class of them (a stack, a platform);
   - the framework does not already say it, or it says it better or more precisely;
   - it does not conflict with a framework rule (if it does, the framework rule wins unless the
     proposal shows it is wrong, then record that as a decision);
   - it contains no secrets, personal data or product detail after generalising.
3. **Write it in** where it belongs: a numbered subsection inside the right framework section of
   `FRAMEWORK.md`, a template under `templates/`, a skill change, or
   a short rule in `templates/claude/framework-section.md` (only for rules every task needs;
   that file is read in every session). Keep the existing section numbers.
4. **Regenerate and check:** `python3 scripts/split_framework.py`, `pytest -q tests/scripts`,
   and Prettier on any Markdown that is installed into projects.
5. **Record the outcome.** Move each proposal to `proposals/accepted/` or
   `proposals/declined/`, adding at the top, per item: taken (with the section or file) or not
   (with the reason). Add a changelog entry that names the source projects only if they agreed.
6. **Open one pull request** with the framework changes and the moved proposal files. If the
   proposals came in a contributor's pull request, comment there with the outcome and close it.

## Never

- Merge a proposal file into the framework text as is.
- Accept an item that would let a project weaken a gate, an approval or a security rule.
