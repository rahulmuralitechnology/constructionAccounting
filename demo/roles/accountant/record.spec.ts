import { test, expect } from '@playwright/test';
import { DemoRecorder, loadDemoEnv } from '../../scripts/recorder-helpers';

test('Record LedgerWorks – Accountant demo', async ({ browser }) => {
  const env = loadDemoEnv();
  const baseURL = env.DEMO_APP_URL!;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: {
      dir: 'demo/roles/accountant/output/.tmp-video',
      size: { width: 1920, height: 1080 },
    },
  });
  const recordingStartMs = Date.now();
  const page = await context.newPage();

  const recorder = new DemoRecorder({
    roleSlug: 'accountant',
    page,
    context,
    baseURL,
    recordingStartMs,
    isolation: {
      expectedEmail: env.DEMO_ACCOUNTANT_EMAIL!,
      expectedIsOwner: false,
      expectedRole: 'accountant',
      companyCode: env.DEMO_PRIMARY_COMPANY_CODE || 'MIP',
      allowedRoutePatterns: [
        /^\/$/,
        /^\/home$/,
        /^\/inter-company$/,
        /^\/search$/,
        /^\/notifications$/,
        /^\/help$/,
        /^\/about$/,
        /^\/security$/,
        /^\/c\/[^/]+\/(notifications|chart|ledgers(\/[^/]+)?|banking(\/cheques|\/[^/]+(\/reconcile)?)?|cash-position|vouchers(\/new)?|opening-balances|parties(\/new|\/[^/]+)?|bills(\/new|\/[^/]+)?|recurring-bills|payments(\/new)?|payables|retention-payable|invoices(\/new|\/[^/]+)?|receipts(\/new)?|netting(\/new)?|expenses(\/new)?|expense-categories|expense-policies|claims(\/new)?|tada-grades|employee-advances|reimbursements|petty-cash(\/[^/]+)?|billable-costs|trial-balance|general-ledger|profit-and-loss|balance-sheet|cash-flow|ageing|expense-reports|project-reports|tax-codes|tds|tax-reports|document-templates|projects|import|migration)$/,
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
      'LedgerWorks – Accountant',
      'Double-Entry Vouchers, GST/TDS, Bank Reconciliation & Statements',
    );
  });

  // scene-02: Login & Multi-Company Switcher
  await recorder.runScene('scene-02', '/', async () => {
    await recorder.signIn(env.DEMO_ACCOUNTANT_EMAIL!, env.DEMO_ACCOUNTANT_PASSWORD!);
    await recorder.clickSmooth(
      page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: /Malabar Infra Projects Private Limited/ }),
      500,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await recorder.highlight(page.getByRole('combobox', { name: 'Current company' }), 500);
  });

  // scene-03: Chart of Accounts, Ledgers & Opening Balances
  await recorder.runScene('scene-03', '/c/:mipId/chart', async () => {
    await recorder.clickNavLink('Chart of accounts');
    await recorder.clickNavLink('Ledgers');
    const hdfcRow = page
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row')
      .filter({ hasText: 'HDFC Bank Current A/C' })
      .first();
    await recorder.clickSmooth(hdfcRow, 450);
    await recorder.clickNavLink('Opening balances');
  });

  // scene-04: Double-Entry Vouchers & Live Balance Check
  await recorder.runScene('scene-04', '/c/:mipId/vouchers', async () => {
    await recorder.clickNavLink('Vouchers');
    await recorder.clickSmooth(page.getByRole('button', { name: 'New voucher' }), 450);
    await recorder.installVisualAids();
    await recorder.assertRoleIsolation();
    await page.getByLabel('Narration').fill('Demo preview - site tools purchase');
    await recorder.smoothScroll(280, 450);
    await recorder.clickNavLink('Vouchers');
  });

  // scene-05: Parties Master, Documents & Separate AP/AR Ledger
  await recorder.runScene('scene-05', '/c/:mipId/parties', async () => {
    await recorder.clickNavLink('Parties');
    const row = page
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row')
      .filter({ hasText: 'Cochin Steel & Cement Traders' })
      .first();
    await recorder.clickSmooth(row, 450);
    await recorder.smoothScroll(450, 450);
  });

  // scene-06: Supplier Bills, Payables, Recurring Bills & Payments
  await recorder.runScene('scene-06', '/c/:mipId/bills', async () => {
    await recorder.clickNavLink('Supplier bills');
    await recorder.clickNavLink('Recurring bills');
    await recorder.clickNavLink('Payables');
    await recorder.clickNavLink('Retention payable');
    await recorder.clickNavLink('Supplier payments');
  });

  // scene-07: Client Invoices, Billable Costs, Receipts & Party Netting
  await recorder.runScene('scene-07', '/c/:mipId/invoices', async () => {
    await recorder.clickNavLink('Client invoices');
    await recorder.clickNavLink('Billable costs');
    await recorder.clickNavLink('Customer receipts');
    await recorder.clickNavLink('Party netting');
  });

  // scene-08: Office Expenses, TA/DA Claims, Advances & Reimbursements
  await recorder.runScene('scene-08', '/c/:mipId/expenses', async () => {
    await recorder.clickNavLink('Office expenses');
    await recorder.clickNavLink('TA/DA claims');
    await recorder.clickNavLink('Employee advances');
    await recorder.clickNavLink('Employee reimbursements');
  });

  // scene-09: Petty Cash Fund Management
  await recorder.runScene('scene-09', '/c/:mipId/petty-cash', async () => {
    await recorder.clickNavLink('Petty cash');
    const row = page
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row')
      .filter({ hasText: 'Kochi Site Petty Cash' })
      .first();
    await recorder.clickSmooth(row, 450);
  });

  // scene-10: Cash & Bank Accounts, Transfers, Cheques & Reconciliation
  await recorder.runScene('scene-10', '/c/:mipId/banking', async () => {
    await recorder.clickNavLink('Cash & bank');
    await recorder.clickNavLink('Cheque register');
    await recorder.clickNavLink('Cash & bank');
    await recorder.clickSmooth(page.getByRole('button', { name: 'Reconcile statement' }).first(), 450);
  });

  // scene-11: Tax Codes, TDS Summaries & Tax Reports
  await recorder.runScene('scene-11', '/c/:mipId/tax-codes', async () => {
    await recorder.clickNavLink('Tax codes');
    await recorder.clickNavLink('TDS & summaries');
    await recorder.clickNavLink('Tax reports');
  });

  // scene-12: Financial Statements, Ageing & Project/Expense Reports
  await recorder.runScene('scene-12', '/c/:mipId/trial-balance', async () => {
    await recorder.clickNavLink('Trial balance');
    await recorder.clickNavLink('Profit and loss');
    await recorder.clickNavLink('Balance sheet');
    await recorder.clickNavLink('Cash flow');
    await recorder.clickNavLink('Ageing reports');
  });

  // scene-13: Inter-Company Drafting, Bulk Import, Migration & Templates
  await recorder.runScene('scene-13', '/inter-company', async () => {
    await recorder.clickNavLink('Inter-company');
    await recorder.clickNavLink('Home');
    await recorder.clickSmooth(
      page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: /Malabar Infra Projects Private Limited/ }),
      450,
    );
    await recorder.clickNavLink('Bulk import');
    await recorder.clickNavLink('Data migration');
    await recorder.clickNavLink('Document templates');
  });

  // scene-14: Search, Help Centre, Security & Sign Out
  await recorder.runScene('scene-14', '/c/:mipId/document-templates', async () => {
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog');
    if ((await searchDialog.count()) > 0) {
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
    }
    await recorder.clickNavLink('Help centre');
    await recorder.clickNavLink('Security settings');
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
