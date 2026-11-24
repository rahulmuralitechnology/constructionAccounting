import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import type { BackupStatusResponse, Company, Ledger } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const repoRoot = path.resolve(process.cwd());
const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
    timeout: 15_000,
  });
}

function runScript(scriptRelPath: string, args: string[]): string {
  return execFileSync('node', [path.join(repoRoot, scriptRelPath), ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 150_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test.describe('F8.02 Backup and recovery', () => {
  test.skip(({ target }) => target !== 'web', 'Backup and recovery is verified on the server/web stack.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let canaryCompany: Company;
  let canaryNarration: string;
  let postBackupNarration: string;
  let expectedLabel: string;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const res = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(res.ok()).toBe(true);
      return api;
    };

    owner = createUser('bkp-owner', { owner: true });
    ownerApi = await login(owner);

    canaryCompany = await createCompanyViaApi(ownerApi, 'Backup Canary');
    accountant = createUser('bkp-acct');
    grantCompany(accountant.email, canaryCompany.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${canaryCompany.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const cash = await createLedger('Canary Cash', 'asset');
    const capital = await createLedger('Canary Capital', 'equity');

    canaryNarration = `Canary pre-backup voucher ${Date.now()}`;
    const createVoucherRes = await ownerApi.post(`/api/c/${canaryCompany.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: '2026-11-20',
        narration: canaryNarration,
        lines: [
          { ledgerId: cash.id, debitPaise: 125_000, creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: 125_000 },
        ],
      },
    });
    expect(createVoucherRes.status(), await createVoucherRes.text()).toBe(201);
    const created = (await createVoucherRes.json()) as { id: string };
    const postRes = await ownerApi.post(
      `/api/c/${canaryCompany.id}/vouchers/${created.id}/post`,
    );
    expect(postRes.ok(), await postRes.text()).toBe(true);

    // Run real pgBackRest + S3 copy + restic encrypted offsite backup.
    const backupOut = runScript('deploy/scripts/backup-run.mjs', ['--type', 'full']);
    const parsedBackup = JSON.parse(backupOut) as {
      ok: boolean;
      run: {
        pgbackrestLabel: string;
        s3Synced: boolean;
        resticSynced: boolean;
        resticSnapshotId: string;
      };
    };
    expect(parsedBackup.ok).toBe(true);
    expect(parsedBackup.run.pgbackrestLabel).toBeTruthy();
    expect(parsedBackup.run.s3Synced).toBe(true);
    expect(parsedBackup.run.resticSynced).toBe(true);
    expect(parsedBackup.run.resticSnapshotId).toBeTruthy();
    expectedLabel = parsedBackup.run.pgbackrestLabel;

    // Create an additional record AFTER backup so PITR/staging restore leaves prod untouched.
    postBackupNarration = `Post-backup live voucher ${Date.now()}`;
    const postBackupVoucherRes = await ownerApi.post(`/api/c/${canaryCompany.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: '2026-11-20',
        narration: postBackupNarration,
        lines: [
          { ledgerId: cash.id, debitPaise: 50_000, creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: 50_000 },
        ],
      },
    });
    expect(postBackupVoucherRes.status()).toBe(201);
  });

  test.afterAll(async () => {
    await ownerApi?.dispose();
    await accountantApi?.dispose();
  });

  test('non-owner cannot view or verify backup status', async ({ appPage, openRoute }) => {
    const statusRes = await accountantApi.get('/api/admin/backups');
    expect(statusRes.status()).toBe(403);
    const verifyRes = await accountantApi.post('/api/admin/backups/verify');
    expect(verifyRes.status()).toBe(403);

    await signIn(appPage, accountant);
    await expect(sideNav(appPage).getByRole('link', { name: 'Backups & recovery' })).toHaveCount(0);
    await openRoute('/backups');
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
  });

  test('backup status page shows last successful backup and scripted staging restore finds known record', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);

    await sideNav(appPage).getByRole('link', { name: 'Backups & recovery', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Backups & recovery' }),
    ).toBeVisible();

    await expect(appPage.getByText('All backup tiers are current and verified.')).toBeVisible();
    await expect(appPage.getByText(expectedLabel).first()).toBeVisible();
    await expect(appPage.getByText('pgBackRest PITR & WAL archive')).toBeVisible();
    await expect(appPage.getByText('Nightly S3 / MinIO-compatible copy')).toBeVisible();
    await expect(appPage.getByText('Encrypted offsite copy (restic)')).toBeVisible();

    await appPage.getByRole('button', { name: 'Verify storage & archiver' }).click();
    await expect(appPage.getByText('Health verify').first()).toBeVisible({ timeout: 10_000 });

    // Execute real scripted PITR + restic restore to an isolated staging PostgreSQL container
    // and confirm the pre-backup canary voucher narration is present in restored staging DB.
    const safeNarration = canaryNarration.replaceAll("'", "''");
    const restoreOut = runScript('deploy/scripts/restore-staging.mjs', [
      '--verify-sql',
      `SELECT narration || '|' || status::text FROM vouchers WHERE narration = '${safeNarration}';`,
    ]);
    const parsedRestore = JSON.parse(restoreOut) as {
      ok: boolean;
      pgbackrestLabel: string;
      resticSnapshotId: string;
      queryOutput: string;
    };
    expect(parsedRestore.ok).toBe(true);
    expect(parsedRestore.queryOutput).toBe(`${canaryNarration}|posted`);

    // Refresh status page and verify staging restore record appears cleanly in UI & API.
    await appPage.getByRole('button', { name: 'Refresh status' }).click();
    await expect(appPage.getByText('Staging restore').first()).toBeVisible({ timeout: 10_000 });
    await expect(appPage.getByText(`${canaryNarration}|posted`).first()).toBeVisible();

    const apiStatus = await (await ownerApi.get('/api/admin/backups')).json() as BackupStatusResponse;
    expect(apiStatus.overallStatus).toBe('healthy');
    expect(apiStatus.lastSuccessfulBackup?.pgbackrestLabel).toBe(expectedLabel);
    expect(apiStatus.lastStagingRestore?.stagingRestored).toBe(true);
    expect(apiStatus.lastStagingRestore?.verifiedRecordCheck).toBe(`${canaryNarration}|posted`);

    // Confirm production DB still retains the post-backup voucher untouched by staging restore.
    const liveSearchRes = await ownerApi.get(
      `/api/search?q=${encodeURIComponent(postBackupNarration)}&companyId=${canaryCompany.id}`,
    );
    expect(liveSearchRes.ok()).toBe(true);
    const liveSearch = (await liveSearchRes.json()) as { results: Array<{ title: string }> };
    expect(liveSearch.results.length).toBeGreaterThanOrEqual(1);
  });
});
