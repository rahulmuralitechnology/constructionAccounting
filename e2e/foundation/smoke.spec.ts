import { expect, test } from '../fixtures';

test.describe('F0.01 Monorepo, tooling and test harness', () => {
  test('app launches and shows the login page', async ({ appPage, target }) => {
    await expect(appPage).toHaveTitle('SAAMS Accountings');
    await expect(
      appPage.getByRole('heading', { name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Email')).toBeVisible();
    await expect(appPage.getByLabel('Password')).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Sign in' })).toBeEnabled();

    if (target === 'desktop') {
      expect(appPage.url()).toMatch(/^file:\/\/.*renderer\/index\.html(#\/)?$/);
    }
  });

  test('login form fields accept input', async ({ appPage }) => {
    await appPage.getByLabel('Email').fill('owner@example.com');
    await appPage.getByLabel('Password').fill('correct horse battery staple');

    await expect(appPage.getByLabel('Email')).toHaveValue('owner@example.com');
    await expect(appPage.getByLabel('Password')).toHaveValue('correct horse battery staple');
  });
});
