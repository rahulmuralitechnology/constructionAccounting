import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Cashier demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: { dir: 'demo/roles/cashier/output/.tmp-video', size: { width: 1920, height: 1080 } },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'cashier',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_CASHIER_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'cashier',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|ledgers|petty-cash(\/[^/]+)?|cash-position|banking(\/cheques)?|payments|receipts|expenses(\/new)?|claims(\/new)?|vouchers(\/new)?|parties|import)$/,
      ],
      forbiddenNavLabels: [
        'Owner dashboard',
        'Companies',
        'Group cash position',
        'Group account mapping',
        'Consolidated reports',
        'Consolidated cash flow',
        'Backups & recovery',
        'Users',
        'Devices',
        'Approvals',
      ],
    },
  });

  // scene-01: Intro Title Card
  await recorder.runScene('scene-01', 'Title Card', async () => {
    await recorder.showCard(
      'intro',
      'LedgerWorks – Cashier',
      'Petty Cash Management, Cash Counts & Daily Receipts Tracking',
    );
  });

  // scene-02: Login & Company Entry
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_CASHIER_EMAIL!, env.DEMO_CASHIER_PASSWORD!);
    const companyBtn = page
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: /Malabar Infra Projects Private Limited/ });
    await recorder.clickSmooth(companyBtn, 500);
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
  });

  // scene-03: Petty Cash Funds Overview
  await recorder.runScene('scene-03', '/c/:mipId/petty-cash', async () => {
    await recorder.clickNavLink('Petty cash');
    await expect(page.getByRole('heading', { level: 1, name: 'Petty cash' })).toBeVisible();
    await recorder.highlight(page.getByLabel('Total expected cash'), 500);
  });

  // scene-04: Fund Workspace & Imprest Float / Replenishment
  await recorder.runScene('scene-04', '/c/:mipId/petty-cash/:fundId', async () => {
    const fundRow = page
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row')
      .filter({ hasText: 'Kochi Site Petty Cash' })
      .first();
    await recorder.clickSmooth(fundRow, 500);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Kochi Site Petty Cash' }),
    ).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.highlight(page.getByLabel('Expected cash balance'), 450);

    await recorder.clickSmooth(page.getByRole('button', { name: 'Issue float / Replenish' }), 450);
    const dialog = page.getByRole('dialog', { name: 'Issue float / Replenish' });
    await expect(dialog).toBeVisible();
    await recorder.highlight(dialog, 500);
    await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
  });

  // scene-05: Petty Cash Voucher & Receipt Attachment Preview
  await recorder.runScene('scene-05', '/c/:mipId/petty-cash/:fundId', async () => {
    await recorder.clickSmooth(page.getByRole('button', { name: 'New petty cash voucher' }), 450);
    const dialog = page.getByRole('dialog', { name: 'New petty cash voucher' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/^Payee/).fill('Ernakulam Hardware Mart');
    await dialog.getByLabel(/^Amount/).fill('1250');
    await dialog.getByLabel(/^Description/).fill('Site nails and binding wire');
    await recorder.highlight(dialog, 550);
    await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
  });

  // scene-06: Cash-Count Denomination Reconciliation Preview
  await recorder.runScene('scene-06', '/c/:mipId/petty-cash/:fundId', async () => {
    await recorder.clickSmooth(page.getByRole('button', { name: 'Reconcile cash count' }), 450);
    const dialog = page.getByRole('dialog', { name: 'Reconcile cash count' });
    await expect(dialog).toBeVisible();
    await recorder.highlight(dialog, 600);
    await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
  });

  // scene-07: Creating Draft Expenses & Claims
  await recorder.runScene('scene-07', '/c/:mipId/expenses', async () => {
    await recorder.clickNavLink('Office expenses');
    await expect(page.getByRole('heading', { level: 1, name: 'Office expenses' })).toBeVisible();
    await recorder.clickSmooth(page.getByRole('button', { name: 'New office expense' }), 450);
    await expect(
      page.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(260, 450);
    await recorder.clickNavLink('TA/DA claims');
    await expect(page.getByRole('heading', { level: 1, name: 'TA/DA claims' })).toBeVisible();
  });

  // scene-08: View-Only Cash Position, Bank, Cheque Register, Payments & Receipts
  await recorder.runScene('scene-08', '/c/:mipId/cash-position', async () => {
    await recorder.clickNavLink('Cash position');
    await expect(page.getByRole('heading', { level: 1, name: 'Cash position' })).toBeVisible();
    await recorder.clickNavLink('Cheque register');
    await expect(page.getByRole('heading', { level: 1, name: 'Cheque register' })).toBeVisible();
    await recorder.clickNavLink('Supplier payments');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Supplier payments' }),
    ).toBeVisible();
    await recorder.clickNavLink('Customer receipts');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Customer receipts' }),
    ).toBeVisible();
  });

  // scene-09: Global Search, Notifications & Cashier Help Guides
  await recorder.runScene('scene-09', '/c/:mipId/receipts', async () => {
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(450);
      await page.keyboard.press('Escape');
    }
    await recorder.clickNavLink('Notifications');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();
    await recorder.clickNavLink('Help centre');
    await expect(page.getByRole('heading', { level: 1, name: 'Help centre' })).toBeVisible();
  });

  // scene-10: MFA Security & Sign Out
  await recorder.runScene('scene-10', '/security', async () => {
    await recorder.clickNavLink('Security settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Sign out', exact: true }), 450);
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  // scene-11: Outro Card
  await recorder.runScene('scene-11', 'Outro Card', async () => {
    await recorder.showCard(
      'outro',
      'Thank you for using LedgerWorks',
      'Multi-Company Construction Accounting & Operations',
    );
  });

  await recorder.finalize();
});
