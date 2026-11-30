import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Approver demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: { dir: 'demo/roles/approver/output/.tmp-video', size: { width: 1920, height: 1080 } },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'approver',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_APPROVER_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'approver',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|ledgers|approvals|bills(\/[^/]+)?|invoices|expenses|claims|netting|approval-workflows|expense-policies|projects(\/[^/]+)?|parties(\/[^/]+)?|trial-balance|profit-and-loss|balance-sheet|ageing|tax-reports)$/,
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
        'Bulk import',
      ],
    },
  });

  let companyId = '';

  // scene-01: Intro Title Card
  await recorder.runScene('scene-01', 'Title Card', async () => {
    await recorder.showCard(
      'intro',
      'LedgerWorks – Approver',
      'Approval Inbox, Policy Controls & Financial Oversight',
    );
  });

  // scene-02: Login & Company Entry
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_APPROVER_EMAIL!, env.DEMO_APPROVER_PASSWORD!);
    const companyBtn = page
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: /Malabar Infra Projects Private Limited/ });
    await recorder.clickSmooth(companyBtn, 500);
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    companyId = new URL(page.url()).pathname.split('/')[2]!;
    await recorder.highlight(page.getByLabel('Your role'), 450);
  });

  // scene-03: Approval Inbox Overview
  await recorder.runScene('scene-03', '/c/:mipId/approvals', async () => {
    await recorder.clickNavLink('Approvals');
    await expect(page.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
    const pendingRow = page
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row')
      .filter({ hasText: 'CSC/2026/1042' })
      .first();
    await expect(pendingRow).toBeVisible();
    await recorder.highlight(pendingRow, 600);
  });

  // scene-04: Inspecting Bill Details, Audit Trail & Decision Dialogs (safe cancel)
  await recorder.runScene('scene-04', '/c/:mipId/bills/:pendingBillId', async () => {
    const pendingRow = page
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row')
      .filter({ hasText: 'CSC/2026/1042' })
      .first();
    await recorder.clickSmooth(pendingRow, 500);
    await expect(page.getByRole('heading', { level: 1, name: /Bill CSC\/2026\/1042/ })).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();

    const totals = page.getByRole('region', { name: 'Bill totals' });
    await recorder.highlight(totals, 500);
    await recorder.smoothScroll(350, 450);

    const approvalPanel = page.getByRole('region', { name: 'Approval' });
    await recorder.highlight(approvalPanel, 450);

    const returnBtn = approvalPanel.getByRole('button', { name: 'Return for correction' });
    await recorder.clickSmooth(returnBtn, 450);
    const dialog = page.getByRole('dialog', { name: /Return bill for correction/i });
    await expect(dialog).toBeVisible();
    await recorder.highlight(dialog.getByLabel('Comment'), 600);
    await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
  });

  // scene-05: Approval Workflows & Expense Policy Rules Review
  await recorder.runScene('scene-05', '/c/:mipId/approval-workflows', async () => {
    await recorder.clickNavLink('Approval workflows');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Approval workflows' }),
    ).toBeVisible();
    await recorder.smoothScroll(280, 450);

    await recorder.clickNavLink('Expense policies');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Expense policies' }),
    ).toBeVisible();
  });

  // scene-06: Project Milestone, Variation & Contractor Approvals
  await recorder.runScene('scene-06', '/c/:mipId/projects', async () => {
    await recorder.clickNavLink('Projects');
    await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    const projRow = page
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row')
      .filter({ hasText: 'NH-66 Kochi Bypass Flyover' })
      .first();
    await recorder.clickSmooth(projRow, 500);
    await expect(
      page.getByRole('heading', { level: 1, name: 'NH-66 Kochi Bypass Flyover' }),
    ).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(500, 500);
    await recorder.smoothScroll(500, 500);
  });

  // scene-07: Parties & Supporting Documents Inspection
  await recorder.runScene('scene-07', '/c/:mipId/parties', async () => {
    await recorder.clickNavLink('Parties');
    await expect(page.getByRole('heading', { level: 1, name: 'Parties' })).toBeVisible();
    const partyRow = page
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row')
      .filter({ hasText: 'Cochin Steel & Cement Traders' })
      .first();
    await recorder.clickSmooth(partyRow, 500);
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(450, 500);
  });

  // scene-08: Financial, Ageing & Tax Reports with Exports
  await recorder.runScene('scene-08', '/c/:mipId/trial-balance', async () => {
    await recorder.clickNavLink('Trial balance');
    await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
    await recorder.highlight(page.getByRole('button', { name: 'Export Excel' }), 450);

    await recorder.clickNavLink('Profit and loss');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Profit and loss' }),
    ).toBeVisible();

    await recorder.clickNavLink('Ageing reports');
    await expect(page.getByRole('heading', { level: 1, name: 'Ageing reports' })).toBeVisible();

    await recorder.clickNavLink('Tax reports');
    await expect(page.getByRole('heading', { level: 1, name: 'Tax reports' })).toBeVisible();
    await recorder.highlight(page.getByRole('button', { name: 'Export CSV' }), 450);
  });

  // scene-09: Notification Centre & Role Help Guides
  await recorder.runScene('scene-09', '/c/:mipId/notifications', async () => {
    await recorder.clickNavLink('Notifications');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();
    await recorder.highlight(page.getByRole('tab', { name: 'Alert settings' }), 400);

    await recorder.clickNavLink('Help centre');
    await expect(page.getByRole('heading', { level: 1, name: 'Help centre' })).toBeVisible();
    await recorder.smoothScroll(260, 450);
  });

  // scene-10: Global Search, Security MFA & Sign Out
  await recorder.runScene('scene-10', '/security', async () => {
    await recorder.clickNavLink('Security settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await recorder.highlight(page.getByRole('button', { name: /two-step verification/i }), 450);

    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(450);
      await page.keyboard.press('Escape');
    }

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

  void companyId;
  await recorder.finalize();
});
