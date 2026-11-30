import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Group Owner demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: { dir: 'demo/roles/owner/output/.tmp-video', size: { width: 1920, height: 1080 } },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'owner',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_OWNER_EMAIL!,
      expectedIsOwner: true,
      expectedRole: null,
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/owner-dashboard$/,
        /^\/companies(\/(new|[^/]+))?$/,
        /^\/cash-position$/,
        /^\/inter-company$/,
        /^\/group\/(account-mapping|consolidation|cash-flow)$/,
        /^\/backups$/,
        /^\/users(\/[^/]+)?$/,
        /^\/devices$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/.+$/,
      ],
      forbiddenNavLabels: [],
    },
  });

  // scene-01: Intro Title Card
  await recorder.runScene('scene-01', 'Title Card', async () => {
    await recorder.showCard(
      'intro',
      'LedgerWorks – Group Owner',
      'Multi-Company Governance, Consolidation & Executive Oversight',
    );
  });

  // scene-02: Login & Group Home
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_OWNER_EMAIL!, env.DEMO_OWNER_PASSWORD!);
    await recorder.highlight(page.getByRole('navigation', { name: 'Main menu' }), 450);
    await recorder.smoothScroll(250, 450);
  });

  // scene-03: Owner Dashboard
  await recorder.runScene('scene-03', '/owner-dashboard', async () => {
    await recorder.clickNavLink('Owner dashboard');
    await expect(page.getByRole('heading', { level: 1, name: 'Owner dashboard' })).toBeVisible();
    await recorder.highlight(page.getByRole('button', { name: 'Apply filters' }), 450);
    await recorder.smoothScroll(400, 500);
  });

  // scene-04: Companies Management
  await recorder.runScene('scene-04', '/companies', async () => {
    await recorder.clickNavLink('Companies');
    await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
    await recorder.clickSmooth(page.getByRole('button', { name: 'New company' }), 450);
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(280, 450);
    await recorder.clickNavLink('Companies');
  });

  // scene-05: Group Cash Position & Inter-Company Transactions
  await recorder.runScene('scene-05', '/cash-position', async () => {
    await recorder.clickNavLink('Group cash position');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Consolidated cash position' }),
    ).toBeVisible();
    await recorder.clickNavLink('Inter-company');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inter-company transactions' }),
    ).toBeVisible();
    await recorder.clickSmooth(
      page.getByRole('button', { name: 'New inter-company transaction' }),
      450,
    );
    const dialog = page.getByRole('dialog');
    if ((await dialog.count()) > 0) {
      await recorder.highlight(dialog, 450);
      await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
    }
  });

  // scene-06: Group Account Mapping, Consolidated Reports & Cash Flow
  await recorder.runScene('scene-06', '/group/account-mapping', async () => {
    await recorder.clickNavLink('Group account mapping');
    await recorder.clickNavLink('Consolidated reports');
    await recorder.clickNavLink('Consolidated cash flow');
  });

  // scene-07: Company Switcher & Operational Oversight
  await recorder.runScene('scene-07', '/c/:mipId/ledgers', async () => {
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(
      page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: /Malabar Infra Projects Private Limited/ }),
      500,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await recorder.highlight(page.getByRole('combobox', { name: 'Current company' }), 450);
    await recorder.clickNavLink('Vouchers');
    await recorder.clickNavLink('Supplier bills');
    await recorder.clickNavLink('Client invoices');
    await recorder.clickNavLink('Projects');
  });

  // scene-08: Approvals & Monthly Period Soft Close
  await recorder.runScene('scene-08', '/c/:mipId/approvals', async () => {
    await recorder.clickNavLink('Approvals');
    await recorder.clickNavLink('Period close');
    await recorder.smoothScroll(350, 450);
  });

  // scene-09: Financial Statements, Exports & Owner Year-End Hard Close
  await recorder.runScene('scene-09', '/c/:mipId/trial-balance', async () => {
    await recorder.clickNavLink('Trial balance');
    await recorder.highlight(page.getByRole('button', { name: 'Export Excel' }), 400);
    await recorder.clickNavLink('Profit and loss');
    await recorder.clickNavLink('Balance sheet');
    await recorder.clickNavLink('Financial years');
    await recorder.highlight(page.getByRole('button', { name: 'Close year' }), 450);
  });

  // scene-10: User & Role Management
  await recorder.runScene('scene-10', '/users', async () => {
    await recorder.clickNavLink('Users');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Invite user' }), 450);
    const dialog = page.getByRole('dialog');
    if ((await dialog.count()) > 0) {
      await recorder.highlight(dialog, 450);
      await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
    }
  });

  // scene-11: Device Registration & Offline Time Limits
  await recorder.runScene('scene-11', '/devices', async () => {
    await recorder.clickNavLink('Devices');
    await recorder.smoothScroll(400, 450);
    await recorder.highlight(page.getByRole('button', { name: 'Save offline limits' }), 450);
  });

  // scene-12: Backups & Recovery Verification
  await recorder.runScene('scene-12', '/backups', async () => {
    await recorder.clickNavLink('Backups & recovery');
    await recorder.highlight(
      page.getByRole('button', { name: 'Verify storage & archiver' }),
      450,
    );
  });

  // scene-13: Security Settings, MFA & Remote Access Configuration
  await recorder.runScene('scene-13', '/security', async () => {
    await recorder.clickNavLink('Security settings');
    await recorder.smoothScroll(450, 450);
  });

  // scene-14: Search, Notifications, Help Centre & Sign Out
  await recorder.runScene('scene-14', '/security', async () => {
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
    }
    await recorder.clickNavLink('Notifications');
    await recorder.clickNavLink('Help centre');
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Sign out', exact: true }), 450);
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  // scene-15: Outro Card
  await recorder.runScene('scene-15', 'Outro Card', async () => {
    await recorder.showCard(
      'outro',
      'Thank you for using LedgerWorks',
      'Multi-Company Construction Accounting & Operations',
    );
  });

  await recorder.finalize();
});
