# Database Migration Rehearsal & Rollback Procedure

Addresses baseline finding **`BL-DATA-001`** (framework Section 9.2).  
Migrations live under `packages/db/migrations/` (`0000`–`0098` on `production`).

## Rehearsal Checklist (Required Before Any Production Schema Change)

1. **Take / confirm latest encrypted backup:** Verify the latest automated daily backup in `backup_runs` (`/backups`) or Git `backup/*` branch via `deploy/windows/restore-from-git.mjs --list`.
2. **Restore into an isolated test/staging database:**
   - Never run rehearsals against live `pgdata\`.
   - Use `deploy/windows/restore-from-git.mjs` (test-restore mode) or `pnpm backup:restore-staging` (Docker staging).
3. **Apply pending migrations & record:**
   - Record migration filename(s), start/finish wall-clock duration, row counts of affected tables before and after, and confirmation that RLS policies (`app.company_id`, runtime role `ledgerworks_app`) remain enforced.
4. **Verify rollback / recovery path:**
   - Document forward-fix SQL or full restore command from the pre-migration backup snapshot.
   - Verify affected API tests and smoke checks pass against the migrated staging database.
5. **Pull request governance (`merge-authority`):**
   - Every PR touching `packages/db/migrations/` or `packages/db/src/schema.ts` is classified **`approval+rollback`** by `.github/workflows/merge-authority.yml` and MUST include filled `Backup:` and `Rollback:` lines plus non-author approval.

## Rehearsal Log

| Date       | Migration(s)             | Environment | Duration         | RLS Check                       | Rollback Verified                      | Notes                                                                                                                        |
| ---------- | ------------------------ | ----------- | ---------------- | ------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-28 | Baseline (`0000`–`0098`) | Audit only  | Unable to verify | Code verified (`withCompany()`) | Script exists (`restore-from-git.mjs`) | No new migration added by Stages 0–4 (`0098` landed in `v1.0.27` `d5bb0a5`); next schema PR must log rehearsal results here. |
