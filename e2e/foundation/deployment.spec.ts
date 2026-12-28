import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { compose, DEPLOY_URL } from '../support/deployment';

async function waitUntilHealthy(request: APIRequestContext) {
  await expect
    .poll(async () => (await request.get('/api/health')).status(), {
      timeout: 90_000,
      intervals: [1_000],
    })
    .toBe(200);
}

function serviceRow(page: Page, service: string) {
  return page.getByRole('row', { name: new RegExp(`^${service}\\b`) });
}

test.use({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
test.describe.configure({ mode: 'serial' });

test.describe('F0.02 On-premise Docker deployment', () => {
  test.beforeAll(async ({ playwright }, testInfo) => {
    test.skip(
      testInfo.project.name === 'desktop',
      'The deployment is verified through the browser',
    );
    const request = await playwright.request.newContext({ ignoreHTTPSErrors: true });
    const reachable = await request
      .get(`${DEPLOY_URL}/api/health`)
      .then(() => true)
      .catch(() => false);
    await request.dispose();
    expect(reachable, `Deployment not reachable at ${DEPLOY_URL}; run "pnpm deploy:up"`).toBe(true);
  });

  test('serves the app over HTTPS through Caddy', async ({ appPage }) => {
    const response = await appPage.goto('/');

    expect(appPage.url()).toMatch(/^https:\/\//);
    const security = await response!.securityDetails();
    expect(security?.issuer).toContain('Caddy Local Authority');
    expect(security?.protocol).toMatch(/TLS 1\.[23]/);
    expect(response!.headers()['strict-transport-security']).toContain('max-age=');

    await expect(
      appPage.getByRole('heading', { name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();
  });

  test('health page reports database and storage as healthy', async ({ appPage }) => {
    const health = await appPage.request.get('/api/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toMatchObject({
      status: 'ok',
      services: { database: { status: 'healthy' }, storage: { status: 'healthy' } },
    });

    await appPage.goto('/status');
    await expect(appPage.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
    await expect(appPage.getByRole('alert')).toHaveText('All services are working.');
    await expect(serviceRow(appPage, 'Database')).toContainText('Healthy');
    await expect(serviceRow(appPage, 'Storage')).toContainText('Healthy');
  });

  test('health page reports storage as unavailable when it is down', async ({ appPage }) => {
    test.setTimeout(180_000);
    compose(['stop', 'storage']);
    try {
      await appPage.goto('/status');
      await expect(appPage.getByRole('alert')).toHaveText('Some services are unavailable.');
      await expect(serviceRow(appPage, 'Storage')).toContainText('Unavailable');
      await expect(serviceRow(appPage, 'Database')).toContainText('Healthy');
    } finally {
      compose(['start', 'storage']);
    }

    await waitUntilHealthy(appPage.request);
    await appPage.getByRole('button', { name: 'Check again' }).click();
    await expect(serviceRow(appPage, 'Storage')).toContainText('Healthy');
  });

  test('health page reports database as unavailable when it is down', async ({ appPage }) => {
    test.setTimeout(180_000);
    compose(['stop', 'postgres']);
    try {
      await appPage.goto('/status');
      await expect(appPage.getByRole('alert')).toHaveText('Some services are unavailable.');
      await expect(serviceRow(appPage, 'Database')).toContainText('Unavailable');
      await expect(serviceRow(appPage, 'Storage')).toContainText('Healthy');
    } finally {
      compose(['start', 'postgres']);
    }

    await waitUntilHealthy(appPage.request);
    await appPage.getByRole('button', { name: 'Check again' }).click();
    await expect(serviceRow(appPage, 'Database')).toContainText('Healthy');
  });
});
