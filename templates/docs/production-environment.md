# Production environment card

Framework Section 21.1. Read this before every deployment. If the environment does not match this card, stop and report; do not improvise.

## Where production runs

- **Host:** <machine or cloud account, OS>
- **Install path:** `<path>`
- **Ports and owners:** <e.g. reverse proxy :8080 (admin on 127.0.0.1:2019); app slot blue :3001, green :3002>
- **Deployment style:** <e.g. blue-green with health-checked switch; rolling; single instance>

## Protected state — never overwrite, delete or re-initialize

- `<database data directory>`
- `<file storage directory>`
- `<.env / secrets file>` (values live in <secret store>; never copied into tracked files)
- <update feeds, certificates, keys>

## Forbidden

- <e.g. `docker compose up` on the production host: it takes the production port>
- <e.g. running the toolchain from WSL against Windows-native dependencies; use PowerShell>
- Any deployment step not in the pipeline below.

## The one deployment path

- **Run:** `<single deploy script>` from `<shell>`
- **Skill:** `.claude/skills/<deploy-skill>/SKILL.md`
- **It does:** build → test → deploy to idle slot → health check → switch → smoke check
- **Rollback:** `<command>` (rehearsed on <date>)

## After every successful deployment

- The deployed commit is pushed to `<remote>`, and its SHA or tag is recorded in `docs/15-release/deployment-evidence.md`.
- Release notes updated (`docs/15-release/release-notes.md`).
