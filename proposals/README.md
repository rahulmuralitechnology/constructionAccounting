# Rule proposals

Projects that use the framework learn things the framework does not yet say. This folder is
where those rules come back, get reviewed, and, if they generalise, become part of the framework
(framework Section 44.6).

| Folder        | Holds                                                                   |
| ------------- | ----------------------------------------------------------------------- |
| `inbox/`      | Proposals waiting for review, one file per project and date             |
| `accepted/`   | Proposals whose rules were written into the framework, with the release |
| `declined/`   | Proposals not taken, with the reason                                    |
| `state/`      | What has already been collected from each source (digests only)         |
| `sources.yml` | Projects that agreed to weekly collection                               |

## How proposals arrive

1. **From a project, by its owner.** The project's AI tool runs the `contribute-upstream`
   skill: `rules_harvest.py` collects the project's own rules, the owner reviews them, the
   tool rewrites them as general rules, and opens a pull request that adds one file to `inbox/`.
2. **Collected weekly, for projects that opted in.** `collect-proposals` reads `sources.yml`,
   runs the harvest on each listed project, and opens one pull request (or an issue, if this
   repository does not allow Actions to create pull requests) with the new files.

Harvested text has secrets, emails, IP addresses and home-folder paths replaced with
placeholders, and the secret scan runs on every pull request. Nothing in a proposal changes
the framework by itself.

## Review

Run the `review-proposals` skill in this repository. For each proposal it keeps only what
generalises, writes it into the right framework sections, templates and skills, moves the file
to `accepted/` or `declined/` with the outcome, and adds a changelog entry. A maintainer reviews
that pull request; once merged into `production`, every connected project receives it through
the normal update.
