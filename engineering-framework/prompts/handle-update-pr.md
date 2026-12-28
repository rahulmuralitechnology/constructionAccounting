# Handle a framework update pull request

**When:** the framework-update workflow opened a pull request (labelled `framework-update`, and `breaking-change` for major versions).

Paste into Claude Code at your project root, replacing `<n>`:

```text
Handle framework update pull request #<n>.

1. Check out its branch (gh pr checkout <n>). Read the migration report in the pull request body.
2. List the changes that apply to this project: breaking items, new CI or configuration needs
   (for example pull-requests: read for the quality-gates job), new skills, deprecations.
3. Apply the safe project-side changes on this branch. Never edit engineering-framework/ (it is
   vendored) and never change the pinned commit by hand.
4. If docs/requirements.md still exists, run engineering-framework/scripts/migrate_requirements.py
   and list its REVIEW items for me instead of deciding them.
5. Run python3 engineering-framework/scripts/framework_check.py and the stack gate script. Report
   each gate's result.
6. Push your changes to the same branch and comment a summary on the pull request: what changed,
   what was verified, what remains open.
7. Do not merge. Tell me whether it is ready for my review.
```

**You decide:** merging. Breaking updates need a maintainer's approval.
