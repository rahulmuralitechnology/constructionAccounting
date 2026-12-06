import { EMPTY_PARTY } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { startGuideRecording } from './guide-recorder';
import { openGuideRoute, quickSignIn, seedGuideFixtures, seedPostedBill } from './guide-seed';

test.describe('User Guides 13-15: Projects, Site Operations & Project Billing', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 360_000 });

  test('Guide 13: Creating a Project, Setting Budgets & Navigating Workspace Guide', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g13projects');
    await seedPostedBill(fx, {
      ratePaise: 220_000_00,
      projectId: fx.project.id,
      description: 'Reinforcement Steel TMT Bars — Phase 2',
    });

    const guide = await startGuideRecording(playwright, {
      id: 'g13-projects-budgets-sites',
      number: 13,
      title: 'Creating a Construction Project, Budgets & Navigating Workspace Guide',
      category: 'Projects & Sites',
      role: 'Owner & Project Manager',
      companyName: fx.company.legalName,
      routes: ['/c/:id/projects', '/c/:id/projects/:projectId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/projects`);

      await guide.section(
        'Step 1 · Create a Construction Project',
        'Track contract value, material budgets, site labour, and RA billing separately per site by creating each project first.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'New project' }), {
        label: 'New project',
        why: 'Opens the quick project setup modal with contract value and client link.',
        narration: 'Click New project from the Projects list.',
      });

      const dlg = page.getByRole('dialog', { name: 'New project' });
      await guide.explainAndFill(dlg.getByLabel('Project code'), `PRJ-THN-${randomDigits(3)}`, {
        label: 'Project code',
        why: 'Short site identifier shown beside every expense, muster, and bill dropdown.',
        narration: 'Enter a clear short code like PRJ-THN for easy site tagging.',
      });

      await guide.explainAndFill(dlg.getByLabel('Project name'), 'Thane Flyover Approach Pier', {
        label: 'Project name',
        why: 'Official project title printed on Budget vs Actual and Milestone schedules.',
        narration: 'Enter the full project name, Thane Flyover Approach Pier.',
      });

      await guide.explainAndFill(dlg.getByLabel('Contract value (₹)'), '18000000', {
        label: 'Total contract value (₹)',
        why: 'Anchors milestone percentages (for example 40% plinth) and total billing cap.',
        narration: 'Enter the total agreed contract value: one crore eighty lakh rupees.',
      });

      await guide.explainAndClick(dlg.getByRole('button', { name: 'Create project' }), {
        label: 'Create project',
        why: 'Creates the project workspace ready for budgets, sub-sites, and cost postings.',
        narration: 'Click Create project to save.',
      });
      await expect(dlg).toHaveCount(0);

      await guide.section(
        'Step 2 · Tour BKC Tower Workspace Guide',
        'Now open our active BKC Commercial Tower project to see the beginner-friendly Project Workspace Guide and cost tabs.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}`);

      const wsGuide = page.getByRole('region', { name: 'Project workspace guide' });
      await guide.highlightRegion(wsGuide, {
        label: 'Project Workspace Guide',
        why: 'One-click shortcuts take beginners directly to Site Operations, Budgets, or Billing.',
        narration:
          'At the top of every project, the Workspace Guide shows exact next actions—attendance, stock, or billing.',
      });

      await guide.explainAndClick(wsGuide.getByRole('button', { name: 'Log labour attendance' }), {
        label: 'Log labour attendance shortcut',
        why: 'Jumps cleanly to Site Operations tab and remembers tab selection in the URL.',
        narration: 'Click Log labour attendance to jump straight into Site Operations.',
      });
      await expect(page).toHaveURL(/\?tab=operations$/);

      await guide.explainAndClick(page.getByRole('tab', { name: 'Billing & Revenue' }), {
        label: 'Billing & Revenue tab',
        why: 'Opens contract milestones, change-order variations, and project RA billing.',
        narration: 'Click Billing & Revenue to inspect contract billing progress.',
      });
      await expect(page).toHaveURL(/\?tab=billing$/);
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 14: Site Operations — Attendance, Material Stock & Equipment Hire', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g14siteops');
    const cRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'LC-MAH01',
        name: 'Mahalaxmi Labour Contractors',
        type: 'labour_contractor',
        contactName: 'Suresh Jadhav',
        phone: '9821334455',
        stateCode: '27',
        defaultTdsSection: '194C',
      },
    });
    expect(cRes.status()).toBe(201);
    const contractor = (await cRes.json()) as { name: string };

    const guide = await startGuideRecording(playwright, {
      id: 'g14-site-operations',
      number: 14,
      title: 'Daily Site Operations: Labour Attendance, Material Stock & Equipment Hire',
      category: 'Projects & Sites',
      role: 'Site Supervisor & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/projects/:projectId?tab=operations'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}?tab=operations`);

      await guide.section(
        'Step 1 · Record Daily Labour Attendance',
        'Log contractor gang counts and hours every evening so labour actuals stay accurate.',
      );

      await page.getByRole('tab', { name: 'Labour', exact: true }).click();
      const att = page.getByRole('region', { name: 'Labour attendance' });
      await guide.explainAndSelect(
        att.getByRole('combobox', { name: 'Contractor row 1' }),
        page.getByRole('option', { name: new RegExp(contractor.name) }),
        {
          label: 'Labour contractor',
          valueDisplay: contractor.name,
          why: 'Links worker attendance hours cleanly to the labour contractor’s running account.',
          narration: 'Pick Mahalaxmi Labour Contractors for row one.',
        },
      );

      await guide.explainAndFill(att.getByLabel('Activity row 1'), 'Tower A Podium Slab Shuttering', {
        label: 'Site activity',
        why: 'Tracks where workers spent the day for engineering productivity checks.',
        narration: 'Enter the daily construction activity.',
      });

      await guide.explainAndFill(att.getByLabel('Workers row 1'), '14', {
        label: 'Workers count',
        why: 'Total masons and helpers on site for this activity.',
        narration: 'Enter 14 workers.',
      });

      await guide.explainAndFill(att.getByLabel('Hours row 1', { exact: true }), '112', {
        label: 'Total man-hours',
        why: 'Drives labour cost comparison against budget.',
        narration: 'Enter 112 total hours and save attendance.',
      });

      await guide.explainAndClick(att.getByRole('button', { name: 'Save attendance' }), {
        label: 'Save attendance',
        why: 'Appends the muster record to the project Attendance Register.',
        narration: 'Click Save attendance.',
      });
      await expect(att.getByRole('table', { name: 'Attendance register' })).toContainText(
        'Tower A Podium Slab Shuttering',
      );

      await guide.section(
        'Step 2 · Add Material & Record GRN Stock Receipt',
        'Track cement bags arriving at the site gate (GRN) and issuing out to work blocks.',
      );

      await page.getByRole('tab', { name: 'Materials', exact: true }).click();
      const mat = page.getByRole('region', { name: 'Materials' });
      await guide.explainAndClick(mat.getByRole('button', { name: '+ Quick add material' }), {
        label: '+ Quick add material',
        why: 'Adds an inventory SKU with standard measurement unit (bag, MT, cum).',
        narration: 'Click Quick add material to define OPC 53 Grade Cement bags.',
      });

      const mDlg = page.getByRole('dialog', { name: 'New material' });
      await guide.explainAndFill(mDlg.getByLabel(/^Material code/), `CEM-${randomDigits(3)}`, {
        label: 'Material code',
        why: 'Short SKU code preventing duplicate item names across sites.',
        narration: 'Enter a unique material code.',
      });
      await guide.explainAndFill(mDlg.getByLabel(/^Material name/), 'OPC 53 Cement 50kg Bag', {
        label: 'Material name',
        why: 'Clear SKU label used on Goods Receipt Notes and stock ledgers.',
        narration: 'Enter OPC 53 Cement 50kg Bag.',
      });
      await guide.explainAndFill(mDlg.getByLabel(/^Unit/), 'bag', {
        label: 'Unit of measure',
        why: 'Ensures consistent quantity counting across receipts and issues.',
        narration: 'Enter bag as the unit and save.',
      });
      await guide.explainAndClick(mDlg.getByRole('button', { name: 'Save material' }), {
        label: 'Save material',
        why: 'Saves the item into your site material catalog.',
        narration: 'Click Save material.',
      });
      await expect(mDlg).toBeHidden();

      await guide.explainAndSelect(
        mat.getByRole('combobox', { name: 'Material row 1' }),
        page.getByRole('option', { name: /OPC 53 Cement 50kg Bag/ }),
        {
          label: 'Material received',
          valueDisplay: 'OPC 53 Cement 50kg Bag',
          why: 'Selects which item arrived in the delivery truck.',
          narration: 'Pick OPC 53 Cement from the receipt dropdown.',
        },
      );
      await guide.explainAndFill(mat.getByLabel('Receipt qty row 1'), '250', {
        label: 'Receipt quantity',
        why: 'Actual physical bag count verified at site gate.',
        narration: 'Enter 250 bags received.',
      });
      await guide.explainAndFill(mat.getByLabel('Receipt rate row 1'), '410', {
        label: 'Unit rate (₹)',
        why: 'Values inventory cleanly at ₹410 per bag.',
        narration: 'Enter four hundred ten rupees per bag.',
      });
      await guide.explainAndFill(mat.getByLabel('GRN reference row 1'), 'GRN-BKC-089', {
        label: 'GRN slip number',
        why: 'Paper Goods Receipt Note reference matching supplier challans.',
        narration: 'Enter gate GRN number GRN-BKC-089.',
      });
      await guide.explainAndSelect(
        mat.getByRole('combobox', { name: 'Supplier row 1' }),
        page.getByRole('option', { name: new RegExp(fx.supplier.name) }),
        {
          label: 'Supplier',
          valueDisplay: fx.supplier.name,
          why: 'Links stock intake to supplier deliveries.',
          narration: 'Select Ultratech Agencies as the supplier and save receipts.',
        },
      );
      await guide.explainAndClick(mat.getByRole('button', { name: 'Save receipts' }), {
        label: 'Save receipts',
        why: 'Adds 250 bags into live Site Stock balance.',
        narration: 'Click Save receipts. Live site stock now shows 250 bags.',
      });

      await guide.section(
        'Step 3 · Issue Material to Site & Log Equipment Hire',
        'Issue 60 cement bags for column casting and record JCB excavator hours.',
      );

      await guide.explainAndClick(mat.getByRole('tab', { name: 'Issue to site' }), {
        label: 'Issue to site tab',
        why: 'Switches from Receiving to Site Consumption tracking.',
        narration: 'Switch to Issue to site to draw 60 bags from store.',
      });
      await guide.explainAndSelect(
        mat.getByRole('combobox', { name: 'Issue material row 1' }),
        page.getByRole('option', { name: /OPC 53 Cement 50kg Bag/ }),
        {
          label: 'Material to issue',
          valueDisplay: 'OPC 53 Cement 50kg Bag',
          why: 'Verifies sufficient available stock before charging cost.',
          narration: 'Pick OPC 53 Cement.',
        },
      );
      await guide.explainAndFill(mat.getByLabel('Issue qty row 1'), '60', {
        label: 'Issue quantity',
        why: 'Deducts 60 bags leaving 190 bags remaining.',
        narration: 'Enter 60 bags issued.',
      });
      await guide.explainAndFill(
        mat.getByLabel('Issue activity row 1'),
        'Ground Floor Columns C1-C12',
        {
          label: 'Consumption activity',
          why: 'Records exact structural work consuming the cement.',
          narration: 'Enter Ground Floor Columns and click Save issues.',
        },
      );
      await guide.explainAndClick(mat.getByRole('button', { name: 'Save issues' }), {
        label: 'Save issues',
        why: 'Updates stock balance to 190 bags and charges material cost to project.',
        narration: 'Click Save issues.',
      });

      await page.getByRole('tab', { name: 'Equipment', exact: true }).click();
      const eq = page.getByRole('region', { name: 'Equipment hire' });
      await guide.explainAndFill(eq.getByLabel('Equipment row 1'), 'JCB 3DX Backhoe Loader', {
        label: 'Equipment / Machinery',
        why: 'Tracks heavy equipment rentals separately from material costs.',
        narration: 'Under Equipment hire, enter JCB 3DX Backhoe Loader.',
      });
      await guide.explainAndSelect(
        eq.getByRole('combobox', { name: 'Hire supplier row 1' }),
        page.getByRole('option', { name: new RegExp(fx.supplier.name) }),
        {
          label: 'Equipment vendor',
          valueDisplay: fx.supplier.name,
          why: 'Links machinery hours to vendor hire billing.',
          narration: 'Pick the vendor, enter rate four thousand five hundred per day for three days.',
        },
      );
      await guide.explainAndFill(eq.getByLabel('Hire rate row 1'), '4500', {
        label: 'Daily hire rate (₹)',
        why: 'Agreed machine rent per day or shift.',
        narration: 'Enter four thousand five hundred.',
      });
      await guide.explainAndFill(eq.getByLabel('Hire duration row 1'), '3', {
        label: 'Duration (days/shifts)',
        why: 'Total ₹13,500 hire charge posted into Equipment Cost.',
        narration: 'Enter 3 days and click Save hires.',
      });
      await guide.explainAndClick(eq.getByRole('button', { name: 'Save hires' }), {
        label: 'Save hires',
        why: 'Updates Equipment Hire register and project actual cost.',
        narration: 'Click Save hires. Daily site operations are now logged cleanly.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 15: Project Billing — Milestones, Variations & Billable Costs', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g15billing');
    await seedPostedBill(fx, {
      ratePaise: 48_000_00,
      projectId: fx.project.id,
      billableStatus: 'billable',
      clientId: fx.client.id,
      description: 'Special Soil Testing Lab Report (Reimbursable)',
    });

    const guide = await startGuideRecording(playwright, {
      id: 'g15-project-billing',
      number: 15,
      title: 'Project Billing: Milestones, Change-Order Variations & Billable Costs',
      category: 'Projects & Sites',
      role: 'Owner & Billing Engineer',
      companyName: fx.company.legalName,
      routes: ['/c/:id/projects/:projectId?tab=billing', '/c/:id/billable-costs'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}?tab=billing`);

      await guide.section(
        'Step 1 · Schedule a 40% Contract Milestone',
        'Break your project contract into clear billing stages—like Excavation, Plinth, and Terrace—so you never miss a progress invoice.',
      );

      const mSec = page.getByRole('region', { name: 'Milestones & progress claims' });
      await guide.explainAndClick(mSec.getByRole('button', { name: 'Add milestone' }), {
        label: 'Add milestone',
        why: 'Defines a percentage tranche of contract value ready to invoice on completion.',
        narration: 'Click Add milestone under Milestones & progress claims.',
      });

      const mDlg = page.getByRole('dialog', { name: 'Add milestone' });
      await guide.explainAndFill(mDlg.getByLabel(/^Milestone title/), 'Plinth & Podium Slab', {
        label: 'Milestone title',
        why: 'Printed on stage completion trackers and RA bill drafts.',
        narration: 'Enter Plinth & Podium Slab.',
      });
      await guide.explainAndFill(mDlg.getByLabel(/^Percentage/), '40', {
        label: 'Contract percentage (%)',
        why: 'Calculates 40% of contract value (₹1.00 Cr) automatically.',
        narration: 'Enter 40 percent.',
      });
      await guide.explainAndFill(
        mDlg.getByLabel('Description'),
        'Completion of raft foundation and podium parking deck',
        {
          label: 'Scope description',
          why: 'Defines exact work needed before raising this milestone RA bill.',
          narration: 'Describe the milestone deliverables and save.',
        },
      );
      await guide.explainAndClick(mDlg.getByRole('button', { name: 'Add milestone' }), {
        label: 'Save milestone',
        why: 'Schedules the 40% milestone on this project.',
        narration: 'Click Add milestone to save.',
      });
      await expect(mDlg).toBeHidden();

      await guide.section(
        'Step 2 · Record a Client Change-Order Variation',
        'Whenever a client requests extra scope outside the tender—like extra waterproofing—log an official Variation so contract value updates cleanly.',
      );

      const vSec = page.getByRole('region', { name: 'Variations & change orders' });
      await guide.explainAndClick(vSec.getByRole('button', { name: 'Request variation' }), {
        label: 'Request variation',
        why: 'Documents scope additions without overwriting the base tender value.',
        narration: 'Click Request variation.',
      });

      const vDlg = page.getByRole('dialog', { name: 'Request variation' });
      await guide.explainAndFill(
        vDlg.getByLabel(/^Title/),
        'Extra Podium Crystalline Waterproofing',
        {
          label: 'Variation title',
          why: 'Clear extra-work heading for Owner and Client approval.',
          narration: 'Enter the extra work title.',
        },
      );
      await guide.explainAndFill(vDlg.getByLabel(/^Amount \(₹\)/), '250000', {
        label: 'Variation amount (₹)',
        why: 'Adds two lakh fifty thousand rupees to adjusted contract value once approved.',
        narration: 'Enter two lakh fifty thousand rupees.',
      });
      await guide.explainAndFill(
        vDlg.getByLabel('Description'),
        'Client instruction CO-04 for extra waterproofing coat',
        {
          label: 'Client instruction reference',
          why: 'Captures email/instruction reference proving client sign-off.',
          narration: 'Enter the client change-order instruction reference and submit.',
        },
      );
      await guide.explainAndClick(vDlg.getByRole('button', { name: 'Submit variation request' }), {
        label: 'Submit variation request',
        why: 'Logs the change order cleanly in the project Variations register.',
        narration: 'Click Submit variation request.',
      });
      await expect(vDlg).toBeHidden();

      await guide.section(
        'Step 3 · Review Billable Costs Queue',
        'Open Billable Costs to see supplier expenses marked recoverable from Pune Metro Corridor so nothing gets forgotten.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/billable-costs`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Ready-to-Bill Project Expenses',
        why: 'Highlights reimbursable lab reports or third-party costs waiting to be added to client RA bills.',
        narration:
          'On Billable Costs, your Special Soil Testing Lab Report appears ready to invoice directly back to the client.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
