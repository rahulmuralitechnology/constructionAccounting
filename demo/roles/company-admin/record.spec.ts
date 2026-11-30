import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Company Administrator demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: {
      dir: 'demo/roles/company-admin/output/.tmp-video',
      size: { width: 1920, height: 1080 },
    },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'company-admin',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_COMPANY_ADMIN_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'company_admin',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/users(\/[^/]+)?$/,
        /^\/devices$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|ledgers|chart|dimensions|voucher-numbering|approval-workflows|document-templates|tax-codes|tds|tax-reports|period-close|financial-years|projects(\/[^/]+)?|import|migration|trial-balance|profit-and-loss|balance-sheet|project-reports|approvals|vouchers|bills|invoices)$/,
      ],
      forbiddenNavLabels: [
        'Owner dashboard',
        'Companies',
        'Group cash position',
        'Group account mapping',
        'Consolidated reports',
        'Consolidated cash flow',
        'Backups & recovery',
      ],
    },
  });

  // scene-01: Intro Title Card
  await recorder.runScene('scene-01', 'Title Card', async () => {
    await recorder.showCard(
      'intro',
      'LedgerWorks – Company Administrator',
      'Users, Devices, Workflows, Tax Sign-Off & Period Close',
    );
  });

  // scene-02: Login & Company Isolation Overview
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_COMPANY_ADMIN_EMAIL!, env.DEMO_COMPANY_ADMIN_PASSWORD!);
    await recorder.clickSmooth(
      page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: /Malabar Infra Projects Private Limited/ }),
      500,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
  });

  // scene-03: Company-Scoped User Management
  await recorder.runScene('scene-03', '/users', async () => {
    await recorder.clickNavLink('Users');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Invite user' }), 450);
    const dialog = page.getByRole('dialog');
    if ((await dialog.count()) > 0) {
      await recorder.highlight(dialog, 450);
      await recorder.clickSmooth(dialog.getByRole('button', { name: 'Cancel' }), 350);
    }
  });

  // scene-04: Workstation Device Management
  await recorder.runScene('scene-04', '/devices', async () => {
    await recorder.clickNavLink('Devices');
    await recorder.smoothScroll(350, 450);
  });

  // scene-05: Chart of Accounts & Cost Dimensions
  await recorder.runScene('scene-05', '/c/:mipId/chart', async () => {
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(
      page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: /Malabar Infra Projects Private Limited/ }),
      450,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await recorder.clickNavLink('Chart of accounts');
    await recorder.clickNavLink('Cost dimensions');
  });

  // scene-06: Voucher Numbering & Approval Workflows
  await recorder.runScene('scene-06', '/c/:mipId/voucher-numbering', async () => {
    await recorder.clickNavLink('Voucher numbering');
    await recorder.clickNavLink('Approval workflows');
  });

  // scene-07: Document Templates, Tax Codes, TDS & CA Sign-Off
  await recorder.runScene('scene-07', '/c/:mipId/document-templates', async () => {
    await recorder.clickNavLink('Document templates');
    await recorder.clickNavLink('Tax codes');
    await recorder.clickNavLink('TDS & summaries');
    await recorder.highlight(page.getByRole('button', { name: 'Record CA sign-off' }).first(), 450);
  });

  // scene-08: Operational Oversight & Approvals
  await recorder.runScene('scene-08', '/c/:mipId/approvals', async () => {
    await recorder.clickNavLink('Approvals');
    await recorder.clickNavLink('Vouchers');
    await recorder.clickNavLink('Supplier bills');
  });

  // scene-09: Monthly Period Soft Close & Financial Years
  await recorder.runScene('scene-09', '/c/:mipId/period-close', async () => {
    await recorder.clickNavLink('Period close');
    await recorder.clickNavLink('Financial years');
  });

  // scene-10: Projects Setup & Team Assignment
  await recorder.runScene('scene-10', '/c/:mipId/projects', async () => {
    await recorder.clickNavLink('Projects');
    const row = page
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row')
      .filter({ hasText: 'NH-66 Kochi Bypass Flyover' })
      .first();
    await recorder.clickSmooth(row, 500);
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(700, 450);
  });

  // scene-11: Bulk Import & Legacy Data Migration
  await recorder.runScene('scene-11', '/c/:mipId/import', async () => {
    await recorder.clickNavLink('Bulk import');
    await recorder.clickNavLink('Data migration');
  });

  // scene-12: Company Financial, Project & Tax Reports
  await recorder.runScene('scene-12', '/c/:mipId/trial-balance', async () => {
    await recorder.clickNavLink('Trial balance');
    await recorder.clickNavLink('Project reports');
    await recorder.clickNavLink('Tax reports');
  });

  // scene-13: Notifications, Help Centre, MFA Security & Sign Out
  await recorder.runScene('scene-13', '/c/:mipId/notifications', async () => {
    await recorder.clickNavLink('Notifications');
    await recorder.clickNavLink('Help centre');
    await recorder.clickNavLink('Security settings');
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Sign out', exact: true }), 450);
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  // scene-14: Outro Card
  await recorder.runScene('scene-14', 'Outro Card', async () => {
    await recorder.showCard(
      'outro',
      'Thank you for using LedgerWorks',
      'Multi-Company Construction Accounting & Operations',
    );
  });

  await recorder.finalize();
});
