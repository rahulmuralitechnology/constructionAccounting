import type { Page } from '@playwright/test';
import os from 'node:os';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { createUser, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

const thisDevice = (page: Page) => page.getByRole('region', { name: 'This device' });

function deviceRow(admin: Page, deviceId: string) {
  return admin
    .getByRole('grid', { name: 'Devices' })
    .getByRole('row')
    .filter({ hasText: deviceId.slice(0, 8) });
}

/**
 * The whole registration journey: a new desktop installation asks to be registered, the owner
 * approves it with a number prefix in the browser, and the desktop app picks up the approval.
 */
async function registrationJourney(
  launch: (profileDir: string) => Promise<{ page: Page; close: () => Promise<void> }>,
  admin: Page,
) {
  const owner = createUser('device-owner', { owner: true });
  const member = createUser('device-member');
  const prefix = `T${randomDigits(4)}`;
  const profileDir = newProfileDir();

  // 1. A fresh installation registers itself when someone signs in.
  let desktop = await launch(profileDir);
  await signIn(desktop.page, member);
  const card = () => thisDevice(desktop.page);
  await expect(card()).toContainText('Waiting for approval');
  await expect(card()).toContainText(os.hostname());
  const deviceId = (await card().getByLabel('Device ID').textContent())!.trim();
  expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(card().getByLabel('Number prefix')).toHaveCount(0);

  // 2. The owner sees the request and approves it with a prefix.
  await admin.goto('/');
  await signIn(admin, owner);
  await admin.getByRole('button', { name: 'Devices', exact: true }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();
  const row = deviceRow(admin, deviceId);
  await expect(row).toContainText('Waiting for approval');
  await expect(row).toContainText(member.displayName);
  await row.getByRole('button', { name: /^Approve/ }).click();
  const dialog = admin.getByRole('dialog', { name: /^Approve/ });
  await dialog.getByLabel(/^Number prefix/).fill(prefix);
  await dialog.getByRole('button', { name: 'Approve device' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Approved');
  await expect(row).toContainText(prefix);

  // 3. The desktop app shows the approval and its prefix.
  await desktop.page.getByRole('button', { name: 'Check again' }).click();
  await expect(card()).toContainText('Approved');
  await expect(card().getByLabel('Number prefix')).toHaveText(prefix);

  // 4. The identity survives a restart: same device, still approved, no new request.
  await desktop.close();
  desktop = await launch(profileDir);
  await signIn(desktop.page, member);
  await expect(card().getByLabel('Device ID')).toHaveText(deviceId);
  await expect(card().getByLabel('Number prefix')).toHaveText(prefix);
  await admin.reload();
  await expect(deviceRow(admin, deviceId)).toHaveCount(1);

  // 5. Revoking is reflected on the desktop.
  await deviceRow(admin, deviceId)
    .getByRole('button', { name: /^Revoke/ })
    .click();
  await expect(deviceRow(admin, deviceId)).toContainText('Revoked');
  await desktop.page.reload();
  await expect(card()).toContainText('Revoked');
  await expect(card()).toContainText('no longer allowed to work offline');
  await desktop.close();
}

test.describe('F0.11 Device registration and per-device number series (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led journey.');

  test('a new installation requests registration and is approved', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const admin = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await registrationJourney((profileDir) => launchDesktop(playwright, { profileDir }), admin);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F0.11 Device registration and per-device number series (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led journey.');

  test('the owner approves a desktop installation from the device list', async ({
    appPage,
    playwright,
  }) => {
    await registrationJourney((profileDir) => launchDesktop(playwright, { profileDir }), appPage);
  });

  test('only the owner can list devices', async ({ appPage, openRoute }) => {
    const member = createUser('device-viewer');
    await signIn(appPage, member);
    await expect(appPage.getByRole('button', { name: 'Devices', exact: true })).toHaveCount(0);
    await openRoute('/devices');
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
    const response = await appPage.request.get('/api/devices');
    expect(response.status()).toBe(403);
  });
});
