import { expect, test } from '../fixtures';
import { startGuideRecording } from './guide-recorder';
import {
  createGuideCompany,
  openGuideRoute,
  quickSignIn,
  seedGuideFixtures,
  seedPostedBill,
  seedPostedInvoice,
} from './guide-seed';

test.describe('User Guides 20-26: Tax, Period Close, Import, Reports, Group, Ops & Desktop', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 420_000 });

  test('Guide 20: GST Tax Codes, TDS Summaries, Tax Reports & CA Sign-Off', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g20tax');
    await seedPostedBill(fx, {
      ratePaise: 150_000_00,
      taxRate: 18,
      tdsSection: '194C',
      projectId: fx.project.id,
    });
    await seedPostedInvoice(fx, { ratePaise: 320_000_00, taxRate: 18, projectId: fx.project.id });

    const guide = await startGuideRecording(playwright, {
      id: 'g20-gst-tds-ca-signoff',
      number: 20,
      title: 'GST Tax Codes, TDS Summaries, Tax Reports & CA Sign-Off',
      category: 'Tax & Compliance',
      role: 'Owner & Chartered Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/tax-codes', '/c/:id/tds', '/c/:id/tax-reports'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Review GST Slabs & TDS Section Summaries',
        'SAAMS comes pre-configured with standard GST slabs (0% to 28%) and statutory TDS sections like 194C and 194J.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/tax-codes`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'GST Tax Slabs',
        why: 'Shows active CGST, SGST, and IGST rates applied across bills and client RA invoices.',
        narration: 'Verify all standard Indian GST slabs on the Tax Codes screen.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/tds`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'TDS Section Deductions',
        why: 'Summarizes party-wise Section 194C and 194J deductions ready for challan deposit.',
        narration:
          'On TDS & Summaries, review total Section 194C deductions payable before the 7th of next month.',
      });

      await guide.section(
        'Step 2 · Check Tax Reports & Record CA Sign-Off',
        'Review consolidated GST Input vs Output liability on Tax Reports and capture your Chartered Accountant’s sign-off.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/tax-reports`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'GST Input vs Output Summary',
        why: 'Shows Net GST Payable and downloadable GSTR CSV/Excel workbooks.',
        narration:
          'Tax Reports compares Output GST collected against claimable Input GST from vendor bills.',
      });

      await guide.explainAndClick(
        page.getByRole('button', { name: 'Record CA sign-off' }).first(),
        {
          label: 'Record CA sign-off',
          why: 'Documents your Chartered Accountant review and clears pending tax warnings.',
          narration: 'Click Record CA sign-off after your CA confirms GST and TDS settings.',
        },
      );

      const dlg = page.getByRole('dialog', { name: 'Record CA tax configuration sign-off' });
      await guide.explainAndFill(dlg.getByLabel(/^Chartered accountant name/), 'CA Meera Gokhale', {
        label: 'CA name',
        why: 'Recorded permanently in the Statutory Tax Sign-off audit log.',
        narration: 'Enter your Chartered Accountant’s full name.',
      });
      await guide.explainAndFill(dlg.getByLabel(/^ICAI membership number/), '142857', {
        label: 'ICAI membership number',
        why: 'Identifies the certifying ICAI practitioner cleanly.',
        narration: 'Enter the six-digit ICAI membership number and record sign-off.',
      });
      await guide.explainAndClick(dlg.getByRole('button', { name: 'Record sign-off' }), {
        label: 'Record sign-off',
        why: 'Updates tax status badge immediately to Signed off.',
        narration: 'Click Record sign-off. The compliance status turns Signed off.',
      });
      await expect(dlg).toHaveCount(0);
      await expect(page.getByText('Signed off').first()).toBeVisible();
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 21: Financial Years, Period Close, Numbering, Opening Balances & Templates', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g21periods');
    const guide = await startGuideRecording(playwright, {
      id: 'g21-period-close-setup-templates',
      number: 21,
      title: 'Financial Years, Month-End Period Close, Numbering & Document Templates',
      category: 'Tax & Compliance',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: [
        '/c/:id/financial-years',
        '/c/:id/period-close',
        '/c/:id/voucher-numbering',
        '/c/:id/opening-balances',
        '/c/:id/document-templates',
      ],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Financial Years & Month-End Period Close',
        'SAAMS follows the Indian April-to-March financial year and guides you through a safe month-end closing checklist.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/financial-years`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Indian Financial Year (Apr–Mar)',
        why: 'Displays open months and fiscal year boundaries cleanly.',
        narration: 'Review your active April-to-March Financial Year schedule.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/period-close`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Month-End Close Checklist',
        why: 'Ensures draft vouchers and bank reconciliation are complete before locking a month.',
        narration:
          'Period Close ensures drafts are cleared and bank statements reconciled before locking a closed month.',
      });

      await guide.section(
        'Step 2 · Voucher Numbering, Opening Balances & Invoice Templates',
        'Inspect automatic voucher series, balanced opening balances, and printable company letterheads.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/voucher-numbering`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Automatic Voucher Series',
        why: 'Keeps sequential numbering across JV, PV, RV, and RA invoices.',
        narration: 'Voucher Numbering guarantees gap-free fiscal sequence numbers.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/opening-balances`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Opening Balances Entry',
        why: 'Lets you carry forward closing balances from an earlier accounting system.',
        narration: 'Use Opening Balances whenever bringing forward Trial Balance figures.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/document-templates`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Company Logo & PDF Templates',
        why: 'Customize company logo and legal footer shown on printed tax invoices.',
        narration:
          'Under Document Templates, upload your company logo and letterhead details for client PDFs.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 22: Bulk CSV/Excel Import & Tally / Legacy Data Migration', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g22import');
    const guide = await startGuideRecording(playwright, {
      id: 'g22-import-migration',
      number: 22,
      title: 'Bulk CSV/Excel Import & Tally / Legacy Data Migration',
      category: 'Operations & Setup',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/import', '/c/:id/migration'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/import`);

      await guide.section(
        'Step 1 · Download Templates & Switch Bulk Import Tabs',
        'Onboard hundreds of suppliers, ledgers, projects, or opening balances in minutes with built-in dry-run validation.',
      );

      await guide.highlightRegion(page.getByRole('button', { name: 'Download CSV template' }), {
        label: 'Download CSV / Excel Template',
        why: 'Gives exact column headings expected so zero rows fail formatting checks.',
        narration:
          'Always start by clicking Download CSV template so column headings match accurately.',
      });

      await guide.explainAndClick(
        page.getByRole('tablist', { name: 'Import type' }).getByRole('tab', { name: 'Ledgers' }),
        {
          label: 'Ledgers import tab',
          why: 'Switches bulk upload validation to Chart of Accounts ledgers.',
          narration: 'Switch tabs between Parties, Ledgers, Opening Balances, and Projects.',
        },
      );

      await guide.explainAndClick(
        page.getByRole('tablist', { name: 'Import type' }).getByRole('tab', { name: 'Projects' }),
        {
          label: 'Projects import tab',
          why: 'Lets you import multiple construction sites and contract budgets at once.',
          narration:
            'Switch to Projects to upload site codes, client mappings, and budgets in bulk.',
        },
      );

      await guide.section(
        'Step 2 · Tally & Legacy Accounting Data Migration',
        'If moving from Tally Prime or another spreadsheet, use Legacy Data Migration for guided mapping.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/migration`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await guide.highlightRegion(
        page
          .getByRole('main')
          .or(page.getByRole('heading', { level: 1 }))
          .first(),
        {
          label: 'Tally / Legacy Migration Wizard',
          why: 'Safely previews and maps legacy ledger names into Kaveri InfraBuild without double posting.',
          narration:
            'The Data Migration screen guides you through importing Tally masters and historic vouchers step by step.',
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 23: Reading Core Financial & Operational Reports', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g23reports');
    await seedPostedBill(fx, { ratePaise: 180_000_00, taxRate: 18, projectId: fx.project.id });
    await seedPostedInvoice(fx, { ratePaise: 420_000_00, taxRate: 18, projectId: fx.project.id });

    const guide = await startGuideRecording(playwright, {
      id: 'g23-financial-reports',
      number: 23,
      title: 'Reading Core Financial & Operational Reports',
      category: 'Reports & Analytics',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: [
        '/c/:id/trial-balance',
        '/c/:id/profit-and-loss',
        '/c/:id/balance-sheet',
        '/c/:id/cash-flow',
        '/c/:id/ageing',
        '/c/:id/project-reports',
      ],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      const tours: Array<{ slug: string; title: string; why: string; say: string }> = [
        {
          slug: 'trial-balance',
          title: 'Trial Balance',
          why: 'Confirms Total Debits equal Total Credits across every single ledger in real time.',
          say: 'First, Trial Balance proves Debits match Credits across all company ledgers.',
        },
        {
          slug: 'profit-and-loss',
          title: 'Profit & Loss Statement',
          why: 'Shows contract revenue minus direct materials, site labour, and office overheads.',
          say: 'Profit and Loss summarizes RA billing turnover versus materials and overheads.',
        },
        {
          slug: 'balance-sheet',
          title: 'Balance Sheet',
          why: 'Lists bank balances, receivables, retention assets, and supplier or tax liabilities.',
          say: 'Balance Sheet tracks assets, cash, retention held back, and supplier payables.',
        },
        {
          slug: 'cash-flow',
          title: 'Cash Flow Statement',
          why: 'Reconciles real bank and cash movement separate from accrual billing.',
          say: 'Cash Flow tracks real cash inflows from clients and payouts to vendors.',
        },
        {
          slug: 'ageing',
          title: 'Party Ageing (AR / AP)',
          why: 'Highlights overdue client invoices and upcoming supplier bills in 0–30–60–90 day buckets.',
          say: 'Party Ageing highlights overdue receivables and supplier payment priorities.',
        },
        {
          slug: 'project-reports',
          title: 'Project Budget vs Actual Report',
          why: 'Shows BKC Commercial Tower live spend compared against budget per cost head.',
          say: 'Project Reports tracks BKC Commercial Tower spend against your tender budget.',
        },
      ];

      await guide.section(
        'Step 1 · Walk Through Core Financial Statements',
        'Every posted bill, RA invoice, and voucher flows automatically into statutory statements—zero manual Excel totals needed.',
      );

      for (const item of tours) {
        await openGuideRoute(page, `/c/${fx.company.id}/${item.slug}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await guide.highlightRegion(
          page
            .getByRole('main')
            .or(page.getByRole('heading', { level: 1 }))
            .first(),
          {
            label: item.title,
            why: item.why,
            narration: item.say,
          },
        );
      }
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 24: Multi-Company Owner Group, Inter-Company & Consolidation', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g24group');
    await createGuideCompany(fx.ownerApi, {
      codePrefix: 'SCC',
      legalName: 'Sahyadri Civilcon Pvt. Ltd.',
      city: 'Pune',
      pincode: '411001',
    });

    const guide = await startGuideRecording(playwright, {
      id: 'g24-multi-company-group',
      number: 24,
      title: 'Multi-Company Owner Dashboard, Inter-Company & Consolidated Reports',
      category: 'Owner Group',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: [
        '/owner-dashboard',
        '/group/account-mapping',
        '/inter-company',
        '/group/consolidation',
        '/group/cash-flow',
      ],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Group Command Screens for Multi-Company Owners',
        'When managing Kaveri InfraBuild alongside sister SPVs like Sahyadri Civilcon, Owner Group screens unify cash and consolidated books.',
      );

      const groupTours = [
        {
          path: '/owner-dashboard',
          label: 'Owner Group Dashboard',
          why: 'Side-by-side KPIs across every company owned by Rajesh Kulkarni.',
          narration:
            'Owner Dashboard shows live receivables, payables, and cash for both companies together.',
        },
        {
          path: '/group/account-mapping',
          label: 'Group Account Mapping',
          why: 'Aligns ledger names across group companies before consolidated reporting.',
          narration: 'Group Account Mapping standardizes accounts cleanly across entities.',
        },
        {
          path: '/inter-company',
          label: 'Inter-Company Register',
          why: 'Records equipment sharing or working-capital transfers cleanly between sister companies.',
          narration:
            'Use Inter-Company whenever funds or materials move between Kaveri and Sahyadri.',
        },
        {
          path: '/group/consolidation',
          label: 'Consolidated Financial Reports',
          why: 'Combines Trial Balance and P&L across the entire construction group.',
          narration:
            'Consolidated Reports merges company statements cleanly with zero manual spreadsheets.',
        },
        {
          path: '/group/cash-flow',
          label: 'Consolidated Group Cash Flow',
          why: 'Shows total cash inflows and outflows across all group bank accounts.',
          narration: 'Consolidated Cash Flow shows combined group bank liquidity in one screen.',
        },
      ];

      for (const t of groupTours) {
        await openGuideRoute(page, t.path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await guide.highlightRegion(page.getByRole('main'), {
          label: t.label,
          why: t.why,
          narration: t.narration,
        });
      }
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 25: Operations — Backups, Global Search, Notifications & AI (MCP)', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g25ops');
    const bill = await seedPostedBill(fx, {
      ratePaise: 92_000_00,
      supplierInvoiceNumber: 'INV/ULT/SEARCH-904',
    });

    const guide = await startGuideRecording(playwright, {
      id: 'g25-operations-search-mcp',
      number: 25,
      title: 'Backups & Recovery, Global Search, Notifications & AI (MCP) Connections',
      category: 'Operations & Setup',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: ['/backups', '/search', '/c/:id/notifications', '/mcp'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Backups Status & Global Search',
        'Owners check database backups from Backups & Recovery and locate any invoice number across companies using Global Search.',
      );

      await openGuideRoute(page, '/backups');
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Backups & Disaster Recovery',
        why: 'Displays live PostgreSQL PITR, S3, and encrypted restic backup health.',
        narration:
          'Check Backups & recovery anytime to verify encrypted offsite backups are green.',
      });

      await openGuideRoute(page, '/search');
      await guide.explainAndFill(
        page.getByRole('main').getByRole('textbox').first(),
        bill.supplierInvoiceNumber,
        {
          label: 'Global search query',
          why: 'Finds any invoice number, voucher, supplier, or project across all your companies instantly.',
          narration:
            'Type any invoice number like INV/ULT/SEARCH-904 into Global Search to jump right to it.',
        },
      );
      await expect(page.getByRole('main')).toContainText(bill.supplierInvoiceNumber);

      await openGuideRoute(page, `/c/${fx.company.id}/notifications`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Notifications & Alerts',
        why: 'Surfaces overdue client bills, low petty cash, and recurring reminders.',
        narration: 'Notifications gathers all overdue alerts and recurring reminders in one inbox.',
      });

      await guide.section(
        'Step 2 · Create Read-Only AI Assistant (MCP) Connection',
        'Connect Claude or Cursor safely with a read-only MCP token so AI can answer ledger questions without ever altering your books.',
      );

      await openGuideRoute(page, '/mcp');
      await guide.explainAndClick(page.getByRole('button', { name: 'Create MCP connection' }), {
        label: 'Create MCP connection',
        why: 'Generates a scoped read-only bearer token for AI assistants.',
        narration: 'Open AI & MCP and click Create MCP connection.',
      });

      const dlg = page.getByRole('dialog', { name: 'Create MCP connection' });
      await guide.explainAndFill(
        dlg.getByLabel(/^Connection name/),
        'Cursor Construction Analyst',
        {
          label: 'Connection name',
          why: 'Identifies which AI assistant holds this token if you ever revoke it later.',
          narration: 'Name your AI connection Cursor Construction Analyst.',
        },
      );
      await guide.explainAndClick(dlg.getByRole('button', { name: 'Create token' }), {
        label: 'Create read-only token',
        why: 'Issues a one-time secret prefix lwmcp_ with read-only permissions.',
        narration: 'Click Create token to generate your read-only MCP key.',
      });

      const readyDlg = page.getByRole('dialog', { name: /MCP connection ready/ });
      await guide.highlightRegion(readyDlg, {
        label: 'One-Time Setup Instructions',
        why: 'Gives ready-to-paste Claude and Cursor configuration snippets.',
        narration: 'Copy your read-only token and setup command, then close the setup box.',
      });
      await guide.explainAndClick(readyDlg.getByRole('button', { name: 'I have saved my token' }), {
        label: 'Finish MCP setup',
        why: 'Activates the AI connection in your Connections list.',
        narration: 'Click I have saved my token.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 26: Desktop Server Connection, Sync Issues & Offline Guide', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g26desktop');
    const guide = await startGuideRecording(playwright, {
      id: 'g26-desktop-sync-offline',
      number: 26,
      title: 'Desktop Server Connection, Sync Issues & Working Offline at Remote Sites',
      category: 'Desktop & Sync',
      role: 'Site User & Owner',
      companyName: fx.company.legalName,
      routes: ['/server', '/sync-issues', '/register-device'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Server Connection Setup for Site Laptops',
        'When working on the Desktop app at remote highway or concrete batching sites, verify your server URL on Server Connection.',
      );

      await openGuideRoute(page, '/server');
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Server Connection Configuration',
        why: 'Points your local Desktop app cleanly to Kaveri’s main office or cloud server URL.',
        narration:
          'On Server Connection, verify the host server address so background sync pushes offline vouchers cleanly.',
      });

      await guide.section(
        'Step 2 · Sync Issues Queue & Offline Safeguards',
        'If two accountants edit the same record while offline, Sync Issues surfaces conflicts clearly without losing work.',
      );

      await openGuideRoute(page, '/sync-issues');
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Sync Issues Resolution Queue',
        why: 'Lists any conflicted offline voucher awaiting simple click-to-resolve review.',
        narration:
          'Any sync conflict shows up clearly in Sync Issues so nothing entered offline is ever silently lost.',
      });

      await openGuideRoute(page, '/register-device');
      await guide.highlightRegion(page.locator('main'), {
        label: 'Device Registration Status',
        why: 'Confirms this workstation is registered under Owner-approved desktop sync policy.',
        narration:
          'Device Registration verifies your laptop is approved for synced work—completing all 26 guides.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
