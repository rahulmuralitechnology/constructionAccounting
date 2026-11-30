import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Project Manager demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: {
      dir: 'demo/roles/project-manager/output/.tmp-video',
      size: { width: 1920, height: 1080 },
    },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'project-manager',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_PROJECT_MANAGER_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'project_manager',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|ledgers|projects(\/[^/]+)?|project-reports|bills|invoices|expenses|claims|billable-costs|parties)$/,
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
      'LedgerWorks – Project Manager',
      'Assigned Site Operations, Budgets, Materials, Labour & Project Reports',
    );
  });

  // scene-02: Login & Assigned Project Scope
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_PROJECT_MANAGER_EMAIL!, env.DEMO_PROJECT_MANAGER_PASSWORD!);
    const companyBtn = page
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: /Malabar Infra Projects Private Limited/ });
    await recorder.clickSmooth(companyBtn, 500);
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await recorder.clickNavLink('Projects');
    const assignedRow = page
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row')
      .filter({ hasText: 'NH-66 Kochi Bypass Flyover' })
      .first();
    await expect(assignedRow).toBeVisible();
    await expect(
      page
        .getByRole('grid', { name: 'Projects' })
        .getByRole('row')
        .filter({ hasText: 'Infopark Phase III Commercial Block' }),
    ).toHaveCount(0);
    await recorder.highlight(assignedRow, 550);
  });

  // scene-03: Project Overview, Sites & Category Budgets
  await recorder.runScene('scene-03', '/c/:mipId/projects/:proj1Id', async () => {
    const assignedRow = page
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row')
      .filter({ hasText: 'NH-66 Kochi Bypass Flyover' })
      .first();
    await recorder.clickSmooth(assignedRow, 500);
    await expect(
      page.getByRole('heading', { level: 1, name: 'NH-66 Kochi Bypass Flyover' }),
    ).toBeVisible();
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await recorder.smoothScroll(350, 500);
  });

  // scene-04: Materials Catalog, Site Receipts (GRN) & Site Issues
  await recorder.runScene('scene-04', '/c/:mipId/projects/:proj1Id', async () => {
    await recorder.smoothScroll(450, 500);
  });

  // scene-05: Labour Attendance & Contractor Work Logs
  await recorder.runScene('scene-05', '/c/:mipId/projects/:proj1Id', async () => {
    await recorder.smoothScroll(450, 500);
  });

  // scene-06: Equipment Hire, Variations & Milestones Drafting
  await recorder.runScene('scene-06', '/c/:mipId/projects/:proj1Id', async () => {
    await recorder.smoothScroll(450, 500);
  });

  // scene-07: Project Cost Breakdown & Profitability
  await recorder.runScene('scene-07', '/c/:mipId/projects/:proj1Id', async () => {
    await recorder.smoothScroll(-900, 500);
  });

  // scene-08: 5-Tab Project Reports Pack & Variance Views
  await recorder.runScene('scene-08', '/c/:mipId/project-reports', async () => {
    await recorder.clickNavLink('Project reports');
    await expect(page.getByRole('heading', { level: 1, name: 'Project reports' })).toBeVisible();
    for (const tabName of [
      'Budget variance',
      'Client billing',
      'Contractor costs',
      'Profitability',
      'Project & site costs',
    ]) {
      const tab = page.getByRole('tab', { name: tabName, exact: true });
      if ((await tab.count()) > 0) {
        await recorder.clickSmooth(tab.first(), 300);
      }
    }
    await recorder.highlight(page.getByRole('region', { name: 'Net margin' }), 400);
    await recorder.highlight(page.getByRole('grid', { name: 'Project cost entries' }), 400);
  });

  // scene-09: Scoped View-Only Financial Context
  await recorder.runScene('scene-09', '/c/:mipId/bills', async () => {
    await recorder.clickNavLink('Supplier bills');
    await recorder.clickNavLink('Office expenses');
    await recorder.clickNavLink('Billable costs');
  });

  // scene-10: Scoped Search, Alerts, Help Centre, Security & Sign Out
  await recorder.runScene('scene-10', '/c/:mipId/billable-costs', async () => {
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(450);
      await page.keyboard.press('Escape');
    }
    await recorder.clickNavLink('Notifications');
    await recorder.clickNavLink('Help centre');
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
