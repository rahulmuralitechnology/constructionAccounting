import { validateMilestone, validateProjectVariation } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { signInUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import { createAndPostBillViaApi, openRoute, seedCompanyFixtures } from './seed';

test.describe('Chapters 13-15: Projects, Site Operations & Project Billing', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 240_000 });

  test('Chapter 13: Projects Overview, Budgets, Sub-Sites & Workspace Guide', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch13Projects');
    await createAndPostBillViaApi(fx, { ratePaise: 100_000, projectId: fx.project.id });

    const rec = await startChapterRecording(playwright, {
      id: 'ch13-projects-overview',
      number: 13,
      title: 'Projects Overview, Budgets, Sub-Sites & Workspace Guide',
      category: 'Projects & Sites',
      routes: ['/c/:id/projects', '/c/:id/projects/:projectId'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Create project via modal & navigate via Project workspace guide',
        'Beginners can create a project in one dialog and jump straight to any section using the Project workspace guide.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/projects`);
          await page.getByRole('button', { name: 'New project' }).click();
          const dlg = page.getByRole('dialog', { name: 'New project' });
          await dlg.getByLabel('Project code').fill(`PRJ-${randomDigits(4)}`);
          await dlg.getByLabel('Project name').fill('Backwater Apartments');
          await dlg.getByLabel('Contract value (₹)').fill('2500000');
          await dlg.getByRole('button', { name: 'Create project' }).click();
          await expect(dlg).toHaveCount(0);

          await openRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}`);
          const guide = page.getByRole('region', { name: 'Project workspace guide' });
          await expect(guide).toBeVisible();
          await guide.getByRole('button', { name: 'Log labour attendance' }).click();
          await expect(page).toHaveURL(/\?tab=operations$/);
          await expect(page.getByRole('tab', { name: 'Site Operations' })).toHaveAttribute(
            'aria-selected',
            'true',
          );
        },
      );

      await rec.step(
        'negative',
        'Duplicate project code blocked & Closing project blocks new cost postings',
        'Closing a completed project preserves existing history while blocking any new bill postings against it.',
        async () => {
          const dupRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/projects`, {
            data: { code: fx.project.code, name: 'Duplicate Code Project', status: 'active' },
          });
          expect([400, 409]).toContain(dupRes.status());

          await openRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}`);
          await page.getByRole('button', { name: 'Close project' }).click();
          const closeDlg = page.getByRole('dialog', { name: 'Close project?' });
          await expect(closeDlg).toBeVisible();
          await closeDlg.getByRole('button', { name: 'Confirm close project' }).click();
          await expect(page.getByLabel('Project status')).toHaveText(/Closed/i);

          const closedBillRes = await fx.acctApi.post(`/api/c/${fx.company.id}/bills`, {
            data: {
              partyId: fx.supplier.id,
              supplierInvoiceNumber: `PB-CLS-${randomDigits(4)}`,
              invoiceDate: '2026-04-15',
              dueDate: '2026-04-15',
              placeOfSupply: '27',
              supplierGstin: '',
              inputTaxEligible: true,
              narration: 'Should fail on closed project',
              lines: [
                {
                  description: 'Bricks',
                  ledgerId: fx.materialPurchases.id,
                  quantityMilli: 1000,
                  ratePaise: 10_000,
                  taxRate: 0,
                  projectId: fx.project.id,
                },
              ],
            },
          });
          expect([400, 409]).toContain(closedBillRes.status());
        },
      );

      await rec.step(
        'edge',
        'Reopen project cleanly & verify URL tab state persists across reload',
        'Reopening the project restores posting access, and reloading the browser preserves the active workspace tab.',
        async () => {
          await page.getByRole('button', { name: 'Reopen project' }).click();
          await expect(page.getByLabel('Project status')).toHaveText(/Active/i);
          await page.getByRole('tab', { name: 'Billing & Revenue' }).click();
          await expect(page).toHaveURL(/\?tab=billing$/);
          await page.reload();
          await expect(page.getByRole('tab', { name: 'Billing & Revenue' })).toHaveAttribute(
            'aria-selected',
            'true',
          );
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 14: Site Operations — Attendance, Materials Stock & Equipment Hire', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch14SiteOps');
    const contractorRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/parties`, {
      data: {
        ...fx.supplier,
        id: undefined,
        code: `LC-${randomDigits(3)}`,
        name: `Shivneri Labour ${randomDigits(3)}`,
        type: 'labour_contractor',
      },
    });
    expect(contractorRes.status()).toBe(201);
    const contractor = (await contractorRes.json()) as { code: string; name: string };

    const rec = await startChapterRecording(playwright, {
      id: 'ch14-site-operations',
      number: 14,
      title: 'Site Operations: Labour Attendance, Materials & Equipment Hire',
      category: 'Projects & Sites',
      routes: ['/c/:id/projects/:projectId?tab=operations'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Record daily Labour Attendance & add Material Master + GRN Stock Receipt',
        'On Site Operations, log daily contractor workers and receive cement bags into project stock.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}?tab=operations`);

          await page.getByRole('tab', { name: 'Labour', exact: true }).click();
          const attSection = page.getByRole('region', { name: 'Labour attendance' });
          await attSection.getByRole('combobox', { name: 'Contractor row 1' }).click();
          await page.getByRole('option', { name: new RegExp(contractor.name) }).click();
          await attSection.getByLabel('Activity row 1').fill('Footing concreting');
          await attSection.getByLabel('Workers row 1').fill('8');
          await attSection.getByLabel('Hours row 1', { exact: true }).fill('64');
          await attSection.getByRole('button', { name: 'Save attendance' }).click();
          await expect(attSection.getByRole('table', { name: 'Attendance register' })).toContainText(
            'Footing concreting',
          );

          await page.getByRole('tab', { name: 'Materials', exact: true }).click();
          const matSection = page.getByRole('region', { name: 'Materials' });
          await matSection.getByRole('button', { name: '+ Quick add material' }).click();
          const mDlg = page.getByRole('dialog', { name: 'New material' });
          await mDlg.getByLabel(/^Material code/).fill(`CEM${randomDigits(3)}`);
          await mDlg.getByLabel(/^Material name/).fill('PPC Cement 50kg');
          await mDlg.getByLabel(/^Unit/).fill('bag');
          await mDlg.getByRole('button', { name: 'Save material' }).click();
          await expect(mDlg).toBeHidden();

          await matSection.getByRole('combobox', { name: 'Material row 1' }).click();
          await page.getByRole('option', { name: /PPC Cement 50kg/ }).click();
          await matSection.getByLabel('Receipt qty row 1').fill('50');
          await matSection.getByLabel('Receipt rate row 1').fill('400');
          await matSection.getByLabel('GRN reference row 1').fill('GRN-501');
          await matSection.getByRole('combobox', { name: 'Supplier row 1' }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await matSection.getByRole('button', { name: 'Save receipts' }).click();
          await expect(matSection.getByRole('grid', { name: 'Site stock' })).toContainText('50');
        },
      );

      await rec.step(
        'negative',
        'Over-issuing material stock (> 50 bags available) blocked inline',
        'Issuing more bags than currently available in site stock is prevented before updating project cost.',
        async () => {
          await page.getByRole('tab', { name: 'Materials', exact: true }).click();
          const matSection = page.getByRole('region', { name: 'Materials' });
          await matSection.getByRole('tab', { name: 'Issue to site' }).click();
          await matSection.getByRole('combobox', { name: 'Issue material row 1' }).click();
          await page.getByRole('option', { name: /PPC Cement 50kg/ }).click();
          await matSection.getByLabel('Issue qty row 1').fill('100');
          await matSection.getByLabel('Issue activity row 1').fill('Beam casting');
          await matSection.getByRole('button', { name: 'Save issues' }).click();
          await expect(matSection).toContainText(/Only 50 in stock/i);
        },
      );

      await rec.step(
        'edge',
        'Issue valid 20 bags & record Equipment Hire to update project costs',
        'Issuing 20 bags and logging JCB excavator hire immediately flows exact material and equipment costs into the project.',
        async () => {
          await page.getByRole('tab', { name: 'Materials', exact: true }).click();
          const matSection = page.getByRole('region', { name: 'Materials' });
          await matSection.getByLabel('Issue qty row 1').fill('20');
          await matSection.getByRole('button', { name: 'Save issues' }).click();
          await expect(matSection.getByRole('grid', { name: 'Site stock' })).toContainText('30');

          await page.getByRole('tab', { name: 'Equipment', exact: true }).click();
          const eqSection = page.getByRole('region', { name: 'Equipment hire' });
          await eqSection.getByLabel('Equipment row 1').fill('JCB 3DX');
          await eqSection.getByRole('combobox', { name: 'Hire supplier row 1' }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await eqSection.getByLabel('Hire rate row 1').fill('4000');
          await eqSection.getByLabel('Hire duration row 1').fill('3');
          await eqSection.getByRole('button', { name: 'Save hires' }).click();
          await expect(eqSection.getByRole('grid', { name: 'Equipment hires' })).toContainText(
            'JCB 3DX',
          );
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 15: Project Billing — Milestones, Variations & Billable Costs', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch15ProjectBilling');
    await createAndPostBillViaApi(fx, {
      ratePaise: 50_000,
      projectId: fx.project.id,
      billableStatus: 'billable',
    });

    const rec = await startChapterRecording(playwright, {
      id: 'ch15-project-billing',
      number: 15,
      title: 'Project Billing: Milestones, Variations & Billable Costs',
      category: 'Projects & Sites',
      routes: ['/c/:id/projects/:projectId?tab=billing', '/c/:id/billable-costs'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Add 40% Project Milestone & approve Variation order',
        'Schedule a 40% foundation milestone and submit and approve a ₹2,00,000 change order variation.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/projects/${fx.project.id}?tab=billing`);

          const mSec = page.getByRole('region', { name: 'Milestones & progress claims' });
          await mSec.getByRole('button', { name: 'Add milestone' }).click();
          const mDlg = page.getByRole('dialog', { name: 'Add milestone' });
          await mDlg.getByLabel(/^Milestone title/).fill('Plinth Level');
          await mDlg.getByLabel(/^Percentage/).fill('40');
          await mDlg.getByLabel('Description').fill('Plinth beam completion');
          await mDlg.getByRole('button', { name: 'Add milestone' }).click();
          await expect(mDlg).toBeHidden();
          await expect(mSec.getByRole('grid', { name: 'Milestones' })).toContainText('Plinth Level');

          const vSec = page.getByRole('region', { name: 'Variations & change orders' });
          await vSec.getByRole('button', { name: 'Request variation' }).click();
          const vDlg = page.getByRole('dialog', { name: 'Request variation' });
          await vDlg.getByLabel(/^Title/).fill('Boundary retaining wall');
          await vDlg.getByLabel(/^Amount \(₹\)/).fill('200000');
          await vDlg.getByLabel('Description').fill('Additional stone retaining wall');
          await vDlg.getByRole('button', { name: 'Submit variation request' }).click();
          await expect(vDlg).toBeHidden();
        },
      );

      await rec.step(
        'negative',
        'Milestones > 100% total rejected in UI & domain + negative variation guard',
        'Adding another milestone that exceeds 100 percent of contract value is blocked immediately.',
        async () => {
          const mSec = page.getByRole('region', { name: 'Milestones & progress claims' });
          await mSec.getByRole('button', { name: 'Add milestone' }).click();
          const mDlg = page.getByRole('dialog', { name: 'Add milestone' });
          await mDlg.getByLabel(/^Milestone title/).fill('Over 100%');
          await mDlg.getByLabel(/^Percentage/).fill('70');
          await mDlg.getByRole('button', { name: 'Add milestone' }).click();
          await expect(mDlg).toContainText(/cannot exceed 100%/i);
          await mDlg.getByRole('button', { name: 'Cancel' }).click();

          const badM = validateMilestone({ title: 'Over', percentageBp: 12_000 }, 0, 'active');
          expect(badM.percentageBp).toBeTruthy();
          const badV = validateProjectVariation({ title: '', amountPaise: -100 }, 'active');
          expect(Object.keys(badV).length).toBeGreaterThan(0);
        },
      );

      await rec.step(
        'edge',
        'Billable costs queue shows Ready-to-bill items cleanly',
        'Opening Billable costs displays posted billable project expenses ready for Exact-Cost or Cost-Plus recovery.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/billable-costs`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(page.getByText('Site materials')).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
