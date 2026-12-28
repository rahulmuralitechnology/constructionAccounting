import { createHash } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function loginApi(
  requestFactory: {
    newContext: (options?: {
      baseURL?: string;
      ignoreHTTPSErrors?: boolean;
    }) => Promise<APIRequestContext>;
  },
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await requestFactory.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok()).toBe(true);
  return api;
}

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

test.describe('F8.05 Windows installer and auto-update', () => {
  test.skip(({ target }) => target !== 'desktop', 'Auto-update is verified in the desktop app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let regularApi: APIRequestContext;
  let owner: TestUser;
  let regularUser: TestUser;
  const targetVersion = '1.1.0';
  const installerFileName = `LedgerWorks-Setup-${targetVersion}.exe`;
  const installerBinary = Buffer.from(
    `MZ-LEDGERWORKS-NSIS-INSTALLER-${targetVersion}-${Date.now()}`,
    'utf8',
  );
  const expectedSha512 = createHash('sha512').update(installerBinary).digest('base64');

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('upd-owner', { owner: true });
    regularUser = createUser('upd-user');
    ownerApi = await loginApi(playwright.request, owner);
    regularApi = await loginApi(playwright.request, regularUser);

    const forbiddenRes = await regularApi.post('/api/admin/desktop-updates', {
      data: {
        version: targetVersion,
        fileName: installerFileName,
        contentBase64: installerBinary.toString('base64'),
      },
    });
    expect(forbiddenRes.status()).toBe(403);

    const publishRes = await ownerApi.post('/api/admin/desktop-updates', {
      data: {
        version: targetVersion,
        fileName: installerFileName,
        contentBase64: installerBinary.toString('base64'),
        releaseNotes: 'Signed NSIS release 1.1.0 with Phase 8 readiness improvements.',
      },
    });
    expect(publishRes.status()).toBe(201);

    const manifestRes = await ownerApi.get('/updates/latest.yml');
    expect(manifestRes.ok()).toBe(true);
    const yamlText = await manifestRes.text();
    expect(yamlText).toContain(`version: ${targetVersion}`);
    expect(yamlText).toContain(`sha512: ${expectedSha512}`);
  });

  test.afterAll(async () => {
    await ownerApi?.dispose();
    await regularApi?.dispose();
  });

  test('detects a newer version on the update server, updates, and relaunches with the new version shown in About', async ({
    playwright,
  }) => {
    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, {
      profileDir,
      appVersion: '1.0.0',
      noDetachedRelaunch: true,
    });

    try {
      await signIn(desktop.page, owner);
      await sideNav(desktop.page).getByRole('link', { name: 'About', exact: true }).click();
      await expect(desktop.page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible();
      await expect(desktop.page.getByText('v1.0.0')).toBeVisible();
      await expect(desktop.page.getByText(`${DEPLOY_URL}/updates`)).toBeVisible();

      await desktop.page.getByRole('button', { name: 'Check for updates' }).click();
      await expect(desktop.page.getByText(`Update available: v${targetVersion}`)).toBeVisible();
      await expect(desktop.page.getByText(/Signed NSIS release 1\.1\.0/)).toBeVisible();

      await desktop.page.getByRole('button', { name: 'Download update' }).click();
      await expect(
        desktop.page.getByText(
          `Update v${targetVersion} verified and ready to install (SHA-512 verified).`,
        ),
      ).toBeVisible();

      const closePromise = desktop.page.waitForEvent('close');
      await desktop.page.getByRole('button', { name: 'Install update & relaunch' }).click();
      await closePromise;
    } finally {
      await desktop.close().catch(() => {});
    }

    // Relaunch on the updated installation profile and verify About reports v1.1.0.
    desktop = await launchDesktop(playwright, {
      profileDir,
      appVersion: '1.0.0',
      noDetachedRelaunch: true,
    });
    try {
      await signIn(desktop.page, owner);
      await sideNav(desktop.page).getByRole('link', { name: 'About', exact: true }).click();
      await expect(desktop.page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible();
      await expect(desktop.page.getByText(`v${targetVersion}`, { exact: true })).toBeVisible();
      await expect(desktop.page.getByText('Updated from v1.0.0')).toBeVisible();

      await desktop.page.getByRole('button', { name: 'Check for updates' }).click();
      await expect(
        desktop.page.getByText(`SAAMS Accountings Desktop v${targetVersion} is up to date.`),
      ).toBeVisible();
    } finally {
      await desktop.close();
    }
  });
});
