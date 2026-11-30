import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Read-only Auditor demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: { dir: 'demo/roles/auditor/output/.tmp-video', size: { width: 1920, height: 1080 } },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'auditor',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_AUDITOR_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'auditor',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|chart|ledgers(\/[^/]+)?|vouchers(\/[^/]+)?|parties(\/[^/]+)?|bills(\/[^/]+)?|invoices(\/[^/]+)?|banking(\/cheques)?|cash-position|trial-balance|general-ledger|profit-and-loss|balance-sheet|cash-flow|ageing|expense-reports|project-reports|tds|tax-reports|migration|document-templates)$/,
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
        'Bulk import',
      ],
    },
  });

  // scene-01: Intro Title Card
  await recorder.runScene('scene-01', 'Title Card', async () => {
    await recorder.showCard(
      'intro',
      'LedgerWorks – Read-only Auditor',
      'Audit Trails, Financial Statements & Multi-Format Exports',
    );
  });

  // scene-02: Login & Read-Only Role Entry
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_AUDITOR_EMAIL!, env.DEMO_AUDITOR_PASSWORD!);
    const companyBtn = page
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: /Malabar Infra Projects Private Limited/ });
    await recorder.clickSmooth(companyBtn, 500);
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await recorder.highlight(page.getByLabel('Your role'), 450);
  });

  // scene-03: Chart of Accounts & Ledger Statement Drill-Down
  await recorder.runScene('scene-03', '/c/:mipId/chart', async () => {
    await recorder.clickNavLink('Chart of accounts');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Chart of accounts' }),
    ).toBeVisible();
    await recorder.clickNavLink('Ledgers');
    const hdfcRow = page
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row')
      .filter({ hasText: 'HDFC Bank Current A/C' })
      .first();
    await recorder.clickSmooth(hdfcRow, 500);
    await expect(
      page.getByRole('heading', { level: 1, name: 'HDFC Bank Current A/C' }),
    ).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(350, 450);
  });

  // scene-04: Vouchers, Bills, Invoices & Append-Only Audit Trails
  await recorder.runScene('scene-04', '/c/:mipId/vouchers', async () => {
    await recorder.clickNavLink('Vouchers');
    await expect(page.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
    await recorder.clickNavLink('Supplier bills');
    const postedRow = page
      .getByRole('grid', { name: 'Supplier bills' })
      .getByRole('row')
      .filter({ hasText: 'CSC/2026/0988' })
      .first();
    if ((await postedRow.count()) > 0) {
      await recorder.clickSmooth(postedRow, 500);
      await recorder.installVisualAids();
      await recorder.assertRoleIsolation();
      await recorder.smoothScroll(450, 450);
    }
    await recorder.clickNavLink('Client invoices');
    await expect(page.getByRole('heading', { level: 1, name: 'Client invoices' })).toBeVisible();
  });

  // scene-05: Parties, Separate AP/AR Ledger & Document Downloads
  await recorder.runScene('scene-05', '/c/:mipId/parties', async () => {
    await recorder.clickNavLink('Parties');
    const partyRow = page
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row')
      .filter({ hasText: 'Cochin Steel & Cement Traders' })
      .first();
    await recorder.clickSmooth(partyRow, 500);
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(450, 450);
  });

  // scene-06: Financial Statements & Excel / CSV / PDF Exports
  await recorder.runScene('scene-06', '/c/:mipId/trial-balance', async () => {
    await recorder.clickNavLink('Trial balance');
    await recorder.highlight(page.getByRole('button', { name: 'Export Excel' }), 400);
    await recorder.clickNavLink('General ledger');
    await recorder.clickNavLink('Profit and loss');
    await recorder.clickNavLink('Balance sheet');
    await recorder.highlight(page.getByRole('button', { name: 'Export PDF' }), 400);
  });

  // scene-07: Cash Flow, Ageing, Expense & Project Reports
  await recorder.runScene('scene-07', '/c/:mipId/cash-flow', async () => {
    await recorder.clickNavLink('Cash flow');
    await recorder.clickNavLink('Ageing reports');
    await recorder.clickNavLink('Expense reports');
    await recorder.clickNavLink('Project reports');
  });

  // scene-08: Tax Reports, TDS Summaries & Read-Only Migration Reconciliation
  await recorder.runScene('scene-08', '/c/:mipId/tax-reports', async () => {
    await recorder.clickNavLink('Tax reports');
    await recorder.highlight(page.getByRole('button', { name: 'Export CSV' }), 400);
    await recorder.clickNavLink('TDS & summaries');
    await recorder.clickNavLink('Data migration');
    await expect(page.getByRole('heading', { level: 1, name: 'Data migration' })).toBeVisible();
  });

  // scene-09: Sample PDF Templates, Global Search & Auditor Help Guide
  await recorder.runScene('scene-09', '/c/:mipId/document-templates', async () => {
    await recorder.clickNavLink('Document templates');
    await recorder.highlight(page.getByRole('button', { name: 'Download sample PDF' }), 450);
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(450);
      await page.keyboard.press('Escape');
    }
    await recorder.clickNavLink('Help centre');
    await expect(page.getByRole('heading', { level: 1, name: 'Help centre' })).toBeVisible();
  });

  // scene-10: MFA Security, External Auditor Tunnel Overview & Sign Out
  await recorder.runScene('scene-10', '/security', async () => {
    await recorder.clickNavLink('Security settings');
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
