import type { Page } from '@playwright/test';
import { SESSION_COOKIE } from '@ledgerworks/core';
import { expect, test } from '../fixtures';
import { createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

const GENERIC_FAILURE = 'Incorrect email or password.';
const EXPIRED_NOTICE = 'Your session has expired. Please sign in again.';

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function expectSignedIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
  ).toBeVisible();
  await expect(page.getByText(`Signed in as ${user.email}`)).toBeVisible();
}

async function expectOnSignInPage(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
}

function activeSessionFilter(email: string) {
  return `user_id = (select id from users where email = '${email}') and revoked_at is null`;
}

// Tests share the login_attempts table, so they run one at a time.
test.describe.configure({ mode: 'serial' });

test.describe('F0.03 Secure login and session controls', () => {
  test.beforeAll(() => {
    // Keeps repeated local runs from tripping the per-network failure limit.
    sql(`delete from login_attempts where email like 'e2e-%'`);
  });

  test('valid login succeeds', async ({ appPage }) => {
    const user = createUser('valid');
    await expectOnSignInPage(appPage);

    await signIn(appPage, user.email, user.password);

    await expectSignedIn(appPage, user);
    expect(
      Number(sql(`select count(*) from sessions where ${activeSessionFilter(user.email)}`)),
    ).toBe(1);
  });

  test('wrong password and unknown email fail with the same generic message', async ({
    appPage,
  }) => {
    const user = createUser('generic');

    await signIn(appPage, user.email, 'Not-the-right-password-1');
    await expect(appPage.getByRole('alert')).toHaveText(GENERIC_FAILURE);

    await signIn(appPage, `nobody-${user.email}`, user.password);
    await expect(appPage.getByRole('alert')).toHaveText(GENERIC_FAILURE);

    await expectOnSignInPage(appPage);
  });

  test('account is locked after 5 failed attempts, even with the right password', async ({
    appPage,
  }) => {
    const user = createUser('lockout');

    for (let attempt = 1; attempt <= 5; attempt++) {
      await signIn(appPage, user.email, `Wrong-password-attempt-${attempt}`);
      await expect(appPage.getByRole('alert')).toHaveText(GENERIC_FAILURE);
    }

    await signIn(appPage, user.email, user.password);
    await expect(appPage.getByRole('alert')).toHaveText(
      'Too many failed sign-in attempts. Try again in 15 minutes.',
    );
    await expectOnSignInPage(appPage);
  });

  test('session expires after 30 idle minutes', async ({ appPage }) => {
    const user = createUser('idle');
    await signIn(appPage, user.email, user.password);
    await expectSignedIn(appPage, user);

    sql(
      `update sessions set last_seen_at = now() - interval '31 minutes' where ${activeSessionFilter(user.email)}`,
    );
    await appPage.reload();

    await expectOnSignInPage(appPage);
    await expect(appPage.getByRole('alert')).toHaveText(EXPIRED_NOTICE);
    expect(
      sql(
        `select revoked_reason from sessions where user_id = (select id from users where email = '${user.email}')`,
      ),
    ).toBe('idle-timeout');
  });

  test('session expires at the absolute limit even when active', async ({ appPage }) => {
    const user = createUser('absolute');
    await signIn(appPage, user.email, user.password);
    await expectSignedIn(appPage, user);

    sql(
      `update sessions set expires_at = now() - interval '1 second' where ${activeSessionFilter(user.email)}`,
    );
    await appPage.reload();

    await expectOnSignInPage(appPage);
    await expect(appPage.getByRole('alert')).toHaveText(EXPIRED_NOTICE);
  });

  test('logout ends the session', async ({ appPage, openRoute }) => {
    const user = createUser('logout');
    await signIn(appPage, user.email, user.password);
    await expectSignedIn(appPage, user);

    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expectOnSignInPage(appPage);

    await openRoute('/home');
    await expectOnSignInPage(appPage);
    expect(
      sql(
        `select revoked_reason from sessions where user_id = (select id from users where email = '${user.email}')`,
      ),
    ).toBe('logout');
  });

  test('sign out of all devices ends every session', async ({ appPage, playwright }) => {
    const user = createUser('everywhere');
    const otherDevice = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const otherLogin = await otherDevice.post('/api/auth/login', {
      data: { email: user.email, password: user.password },
    });
    expect(otherLogin.status()).toBe(200);

    await signIn(appPage, user.email, user.password);
    await expectSignedIn(appPage, user);
    await appPage.getByRole('button', { name: 'Sign out of all devices' }).click();

    await expectOnSignInPage(appPage);
    await expect(appPage.getByRole('alert')).toHaveText('You have been signed out on all devices.');
    expect((await otherDevice.get('/api/auth/session')).status()).toBe(401);
    await otherDevice.dispose();
  });

  test('session token is never readable by page scripts', async ({ appPage, target }) => {
    const user = createUser('cookie');
    await signIn(appPage, user.email, user.password);
    await expectSignedIn(appPage, user);

    expect(await appPage.evaluate(() => document.cookie)).not.toContain(SESSION_COOKIE);

    if (target === 'web') {
      const cookie = (await appPage.context().cookies()).find((c) => c.name === SESSION_COOKIE);
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    } else {
      // The desktop main process holds the cookie; the window only gets the request bridge
      // and the server address settings.
      const bridgeKeys = await appPage.evaluate(() => {
        const bridge = (window as { ledgerworks?: { server?: object } }).ledgerworks ?? {};
        return { bridge: Object.keys(bridge), server: Object.keys(bridge.server ?? {}) };
      });
      // `app` is about/update actions; none of the bridge exposes the session.
      expect(bridgeKeys).toEqual({
        bridge: ['request', 'server', 'app'],
        server: ['connection', 'reconnect', 'addresses', 'saveAddresses', 'onConnectionChange'],
      });
      expect((await appPage.context().cookies()).some((c) => c.name === SESSION_COOKIE)).toBe(
        false,
      );
    }
  });
});
