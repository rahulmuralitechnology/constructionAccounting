import type { Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import { expect, test } from '../fixtures';
import { compose, createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

const WRONG_CODE = 'That code is not correct. Try again.';

/**
 * Authenticator code `stepOffset` 30-second steps from now. The server accepts one step of
 * drift but never reuses a step, so a sign-in right after enrolment uses the next step.
 */
function totpCode(secret: string, stepOffset = 0): string {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + stepOffset * 30_000,
  });
}

/** A code that is certainly not valid for `secret` right now. */
function wrongCode(secret: string): string {
  const valid = new Set([-1, 0, 1].map((offset) => totpCode(secret, offset)));
  for (let candidate = 0; ; candidate++) {
    const code = String(candidate).padStart(6, '0');
    if (!valid.has(code)) return code;
  }
}

async function enterPassword(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function expectCodePrompt(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Two-step verification' }),
  ).toBeVisible();
}

async function enterCode(page: Page, code: string) {
  await page.getByLabel(/^(Authentication code|Recovery code)/).fill(code);
  await page.getByRole('button', { name: 'Verify' }).click();
}

async function expectSignedIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
  ).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
}

/** Completes enrolment on the Security page; returns the key and recovery codes. */
async function completeEnrolment(page: Page) {
  await page.getByRole('button', { name: 'Set up two-step verification' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.getByLabel('Setup key').textContent())!.trim();

  await page.getByLabel(/^6-digit code/).fill(totpCode(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();

  const codes = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  const recoveryCodes = (await codes.allTextContents()).map((code) => code.trim());
  return { secret, recoveryCodes };
}

/** Signs in, turns on MFA from the Security page and signs out again. */
async function enrol(page: Page, user: TestUser) {
  await enterPassword(page, user);
  await expectSignedIn(page, user);
  await page.getByRole('button', { name: 'Security settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();

  const enrolment = await completeEnrolment(page);
  await page.getByRole('button', { name: 'I have saved my recovery codes' }).click();
  await expect(page.getByText('On', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Back to home' }).click();
  await signOut(page);
  return enrolment;
}

test.describe.configure({ mode: 'serial' });

test.describe('F0.05 Multi-factor authentication (TOTP)', () => {
  test.skip(({ target }) => target !== 'web', 'MFA enrolment is verified in the web app.');

  test.beforeAll(() => {
    sql(`delete from login_attempts where email like 'e2e-%'`);
  });

  test('user enrols with an authenticator app and gets recovery codes', async ({ appPage }) => {
    const user = createUser('mfa-enrol');
    const { secret, recoveryCodes } = await enrol(appPage, user);

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect(
      sql(
        `select mfa_enabled_at is not null, mfa_secret not like '%${secret}%' from users where email = '${user.email}'`,
      ),
    ).toBe('t|t');
  });

  test('sign-in asks for a code and accepts the authenticator code', async ({ appPage }) => {
    const user = createUser('mfa-login');
    const { secret } = await enrol(appPage, user);

    await enterPassword(appPage, user);
    await expectCodePrompt(appPage);
    await enterCode(appPage, totpCode(secret, 1));

    await expectSignedIn(appPage, user);
  });

  test('a wrong code is rejected and a used code cannot be replayed', async ({
    appPage,
    playwright,
  }) => {
    const user = createUser('mfa-wrong');
    const { secret } = await enrol(appPage, user);

    await enterPassword(appPage, user);
    await expectCodePrompt(appPage);
    await enterCode(appPage, wrongCode(secret));
    await expect(appPage.getByRole('alert')).toHaveText(WRONG_CODE);
    await expectCodePrompt(appPage);

    const code = totpCode(secret, 1);
    await enterCode(appPage, code);
    await expectSignedIn(appPage, user);

    // Someone who saw the code cannot reuse it, even with the password.
    const attacker = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await attacker.post('/api/auth/login', {
      data: { email: user.email, password: user.password },
    });
    const { challengeToken } = (await login.json()) as { challengeToken: string };
    const replay = await attacker.post('/api/auth/mfa/verify', {
      data: { challengeToken, code },
    });
    expect(replay.status()).toBe(401);
    await attacker.dispose();
  });

  test('a recovery code works once', async ({ appPage }) => {
    const user = createUser('mfa-recovery');
    const { recoveryCodes } = await enrol(appPage, user);
    const recoveryCode = recoveryCodes[0]!;

    await enterPassword(appPage, user);
    await expectCodePrompt(appPage);
    await appPage.getByRole('button', { name: 'Use a recovery code instead' }).click();
    await enterCode(appPage, recoveryCode.toUpperCase());
    await expectSignedIn(appPage, user);
    await signOut(appPage);

    await enterPassword(appPage, user);
    await appPage.getByRole('button', { name: 'Use a recovery code instead' }).click();
    await enterCode(appPage, recoveryCode);
    await expect(appPage.getByRole('alert')).toHaveText(WRONG_CODE);

    await enterCode(appPage, recoveryCodes[1]!);
    await expectSignedIn(appPage, user);
  });

  test('repeated wrong codes end the sign-in attempt', async ({ appPage }) => {
    const user = createUser('mfa-attempts');
    const { secret } = await enrol(appPage, user);

    await enterPassword(appPage, user);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await enterCode(appPage, wrongCode(secret));
      await expect(appPage.getByRole('alert')).toHaveText(WRONG_CODE);
    }
    await enterCode(appPage, totpCode(secret, 1));

    await expect(appPage.getByRole('alert')).toHaveText(
      'Your sign-in attempt has expired. Please sign in again.',
    );
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();
  });

  test('turning MFA off needs the current password', async ({ appPage }) => {
    const user = createUser('mfa-disable');
    const { secret } = await enrol(appPage, user);
    await enterPassword(appPage, user);
    await enterCode(appPage, totpCode(secret, 1));
    await expectSignedIn(appPage, user);
    await appPage.getByRole('button', { name: 'Security settings' }).click();

    await appPage.getByRole('button', { name: 'Turn off two-step verification' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Turn off two-step verification?' });
    await dialog.getByLabel('Current password').fill('Not-my-password-123');
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Incorrect password.');

    await dialog.getByLabel('Current password').fill(user.password);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(dialog).toBeHidden();
    await expect(
      appPage.getByRole('button', { name: 'Set up two-step verification' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await signOut(appPage);
    await enterPassword(appPage, user);
    await expectSignedIn(appPage, user);
  });

  test('administrator can require MFA before the app can be used', async ({
    appPage,
    openRoute,
  }) => {
    const user = createUser('mfa-required');
    compose(['exec', '-T', 'api', 'node', 'dist/cli.js', 'require-mfa', '--email', user.email]);

    await enterPassword(appPage, user);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await expect(appPage.getByRole('alert')).toHaveText(
      'Your administrator requires two-step verification. Set it up to continue.',
    );
    await openRoute('/home');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();

    await completeEnrolment(appPage);
    await appPage.getByRole('button', { name: 'I have saved my recovery codes' }).click();
    await expectSignedIn(appPage, user);

    await appPage.getByRole('button', { name: 'Security settings' }).click();
    await appPage.getByRole('button', { name: 'Turn off two-step verification' }).click();
    const dialog = appPage.getByRole('dialog');
    await dialog.getByLabel('Current password').fill(user.password);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'Your administrator requires two-step verification, so it cannot be turned off.',
    );
  });
});
