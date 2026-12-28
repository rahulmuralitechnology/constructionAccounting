# Enable automatic framework update pull requests (optional)

**When:** you want a pull request instead of an issue for the updates that cannot be merged automatically (breaking updates, updates that change workflow files, CI failures). Not needed for automatic updates: from 2.7 non-breaking updates are merged after CI passes with no token, and [START_HERE_PROMPT.md](../START_HERE_PROMPT.md) applies the rest.

Paste into Claude Code at your project root:

```text
Set up automatic framework updates for this GitHub repository.

1. Confirm .github/workflows/framework-update.yml exists (from the framework setup). If it does
   not, copy it from engineering-framework/templates/github/workflows/, pinned to the commit in
   .engineering-framework.json, on a new branch, and open a pull request for it.
2. Check whether the repository secret FRAMEWORK_UPDATE_TOKEN exists (gh secret list). If it does,
   skip to step 4.
3. The update pull requests need a token so CI runs on them. Tell me exactly how to create a
   fine-grained personal access token for this repository only, with a short expiry and these
   permissions: Contents read/write, Pull requests read/write, Workflows read/write, Issues
   read/write. Give me the direct GitHub settings URL. Then run
   gh secret set FRAMEWORK_UPDATE_TOKEN
   in the terminal so that I paste the token at its prompt myself. Never ask me to paste the token
   into this chat, never print it, and never write it to a file.
4. Run the workflow once: gh workflow run framework-update.yml. Watch it with gh run watch and
   report the result: either "already up to date" or the link to the update pull request, and
   whether CI started on that pull request.
5. If anything failed, explain the cause using the Troubleshooting table in
   engineering-framework/EXISTING_PROJECT_INTEGRATION.md and what I need to do.
```

**You do:** create the token in GitHub and paste it into the terminal prompt (Claude never sees it).
