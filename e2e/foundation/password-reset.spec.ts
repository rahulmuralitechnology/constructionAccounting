import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import {
  createUser,
  DEPLOY_URL,
  forcePasswordReset,
  sql,
  type TestUser,
} from '../support/deployment';
import { countEmails, extractResetLink, waitForEmail } from '../support/mail';

const NEW_PASSWORD = 'Brand-new-ledger-passphrase-7';
const GENERIC_FAILURE = 'Incorrect email or password.';
const INVALID_LINK = 'This reset link is invalid or has expired. Request a new one.';
const CHANGED_NOTICE = 'Your password has been changed. Sign in with your new password.';

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function expectSignedIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
  ).toBeVisible();
}

/** Uses the "Forgot password?" flow and returns the link from the email. */
async function requestResetLink(page: Page, email: string): Promise<string> {
  const before = await countEmails(email);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('alert')).toContainText(`If an account exists for ${email}`);

  const message = await waitForEmail(email, before);
  expect(message.Subject).toBe('Reset your LedgerWorks password');
  return extractResetLink(message);
}

async function setNewPassword(page: Page, link: string, password: string) {
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Choose a new password' }),
  ).toBeVisible();
  await page.getByLabel(/^New password/).fill(password);
  await page.getByLabel('Confirm new password').fill(password);
  await page.getByRole('button', { name: 'Set new password' }).click();
}

test.describe.configure({ mode: 'serial' });

test.describe('F0.04 Password reset', () => {
  test.skip(({ target }) => target !== 'web', 'Password reset links open in the web browser.');

  test.beforeAll(() => {
    sql(`delete from login_attempts where email like 'e2e-%'`);
  });

  test('user resets a forgotten password from the emailed link', async ({ appPage }) => {
    const user = createUser('reset');

    const link = await requestResetLink(appPage, user.email);
    await setNewPassword(appPage, link, NEW_PASSWORD);

    await expect(appPage.getByRole('alert')).toHaveText(CHANGED_NOTICE);
    await signIn(appPage, user.email, user.password);
    await expect(appPage.getByRole('alert')).toHaveText(GENERIC_FAILURE);

    await signIn(appPage, user.email, NEW_PASSWORD);
    await expectSignedIn(appPage, user);
  });

  test('a reset link works only once', async ({ appPage }) => {
    const user = createUser('reuse');
    const link = await requestResetLink(appPage, user.email);
    await setNewPassword(appPage, link, NEW_PASSWORD);
    await expect(appPage.getByRole('alert')).toHaveText(CHANGED_NOTICE);

    await setNewPassword(appPage, link, 'Another-attempt-password-9');

    await expect(appPage.getByRole('alert')).toHaveText(INVALID_LINK);
    await expect(appPage.getByRole('button', { name: 'Request a new reset link' })).toBeVisible();
    await appPage.goto('/');
    await signIn(appPage, user.email, NEW_PASSWORD);
    await expectSignedIn(appPage, user);
  });

  test('an expired reset link is rejected', async ({ appPage }) => {
    const user = createUser('expired');
    const link = await requestResetLink(appPage, user.email);
    sql(
      `update password_reset_tokens set expires_at = now() - interval '1 second'
       where user_id = (select id from users where email = '${user.email}')`,
    );

    await setNewPassword(appPage, link, NEW_PASSWORD);

    await expect(appPage.getByRole('alert')).toHaveText(INVALID_LINK);
  });

  test('an unknown email gets the same confirmation and no email is sent', async ({ appPage }) => {
    const email = `e2e-nobody-${Date.now()}@example.com`;
    await appPage.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Reset your password' }),
    ).toBeVisible();
    await appPage.getByLabel('Email').fill(email);
    await appPage.getByRole('button', { name: 'Send reset link' }).click();

    await expect(appPage.getByRole('alert')).toContainText(`If an account exists for ${email}`);
    await appPage.waitForTimeout(2_000);
    expect(await countEmails(email)).toBe(0);
  });

  test('mismatched passwords are caught before submitting', async ({ appPage }) => {
    const user = createUser('mismatch');
    const link = await requestResetLink(appPage, user.email);
    await appPage.goto(link);

    await appPage.getByLabel(/^New password/).fill(NEW_PASSWORD);
    await appPage.getByLabel('Confirm new password').fill(`${NEW_PASSWORD}-typo`);
    await appPage.getByRole('button', { name: 'Set new password' }).click();

    await expect(appPage.getByText('The passwords do not match.')).toBeVisible();
    expect(
      sql(
        `select count(*) from password_reset_tokens
         where used_at is null and user_id = (select id from users where email = '${user.email}')`,
      ),
    ).toBe('1');
  });

  test('resetting the password signs out every other session', async ({ appPage, playwright }) => {
    const user = createUser('revoke');
    const otherDevice = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await otherDevice.post('/api/auth/login', {
      data: { email: user.email, password: user.password },
    });
    expect(login.status()).toBe(200);

    const link = await requestResetLink(appPage, user.email);
    await setNewPassword(appPage, link, NEW_PASSWORD);
    await expect(appPage.getByRole('alert')).toHaveText(CHANGED_NOTICE);

    expect((await otherDevice.get('/api/auth/session')).status()).toBe(401);
    await otherDevice.dispose();
  });

  test('administrator-forced reset blocks sign-in until a new password is set', async ({
    appPage,
  }) => {
    const user = createUser('forced');
    const before = await countEmails(user.email);

    forcePasswordReset(user.email);

    await signIn(appPage, user.email, user.password);
    await expect(appPage.getByRole('alert')).toContainText(
      'Your administrator has asked you to set a new password.',
    );

    const message = await waitForEmail(user.email, before);
    expect(message.Subject).toBe('Set a new LedgerWorks password');
    await setNewPassword(appPage, extractResetLink(message), NEW_PASSWORD);
    await expect(appPage.getByRole('alert')).toHaveText(CHANGED_NOTICE);

    await signIn(appPage, user.email, NEW_PASSWORD);
    await expectSignedIn(appPage, user);
  });
});
