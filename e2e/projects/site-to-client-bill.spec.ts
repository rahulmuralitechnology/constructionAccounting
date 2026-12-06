import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  type ClientBill,
  type Company,
  type Ledger,
  type Party,
  type ProjectDetail,
  type WorkStatement,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL } from '../support/deployment';
import { openCompanySection, openWorkspaceTab, signInUi } from '../support/ui';

/**
 * Full site-to-client flow: project with a quick-created client, daily work book (labour with
 * OT, materials, equipment), crediting a contractor, money received for the project, and the
 * month-end client bill with CP at 10% on the period's work only.
 */
test.describe('Site work to client bill', () => {
  test.describe.configure({ timeout: 300_000 });

  test('records site work, credits the contractor and bills the client with CP (web)', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'Verified in the web app.');
    const owner = createUser('flow-owner', { owner: true });
    const api: APIRequestContext = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await api.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(login.ok(), await login.text()).toBe(true);

    const company: Company = await createCompanyViaApi(api, 'Site Flow');
    const party = async (code: string, name: string, type: Party['type']) => {
      const res = await api.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };
    const jason = await party('LB-JSN', 'Jason Masonry', 'labour_contractor');
    const supplier = await party('SUP-CEM', 'Deccan Cement Traders', 'supplier');
    const bankRes = await api.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `HDFC current ${randomDigits(4)}`, nature: 'asset' },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);
    const bank = (await bankRes.json()) as Ledger;

    const browser = await playwright.chromium.launch({ headless });
    const page: Page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    await page.goto('/');
    try {
      await signInUi(page, owner);

      // Step 1 — new project with a client created from the project form.
      await openCompanySection(page, company, 'Projects');
      await page.getByRole('button', { name: 'New project' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'New project' });
      const code = `FLW-${randomDigits(3)}`;
      await dialog.getByLabel('Project code').fill(code);
      await dialog.getByLabel('Project name').fill('Baner Heights');
      await dialog.getByRole('button', { name: 'New client' }).first().click();
      const quick = page.getByRole('dialog').filter({ hasText: 'Contact name' });
      await quick.getByLabel('Contact name').fill('Shree Developers');
      await quick.getByRole('button', { name: 'Add contact' }).click();
      await expect(dialog.getByRole('combobox', { name: 'Client' })).toHaveValue(/Shree Developers/);
      await dialog.getByRole('button', { name: 'Create project' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Baner Heights' })).toBeVisible({
        timeout: 20_000,
      });

      const projects = (await (
        await api.get(`/api/c/${company.id}/projects`)
      ).json()) as ProjectDetail[];
      const project = (await (
        await api.get(`/api/c/${company.id}/projects/${projects.find((p) => p.code === code)!.id}`)
      ).json()) as ProjectDetail;
      expect(project.clientId).toBeTruthy();
      const clientId = project.clientId!;

      // Step 2 — daily work book, labour: 2 masons @ 1200 + 1 person × 2 hrs OT @ 300 = 3,000.
      await openWorkspaceTab(page, 'Site Operations');
      await expect(page.getByRole('region', { name: 'Daily work book' })).toBeVisible();
      const labour = page.getByRole('region', { name: 'Labour attendance' });
      await labour.getByRole('combobox', { name: 'Contractor row 1' }).click();
      await page.getByRole('option', { name: 'LB-JSN · Jason Masonry' }).click();
      await labour.getByLabel('Activity row 1').fill('Mason work');
      await labour.getByLabel('Workers row 1').fill('2');
      await labour.getByLabel('Rate per day row 1').fill('1200');
      await labour.getByLabel('OT people row 1').fill('1');
      await labour.getByLabel('OT hours row 1').fill('2');
      await labour.getByLabel('OT rate per hour row 1').fill('300');
      await expect(labour.getByLabel('Entry total')).toContainText('3,000');
      await labour.getByRole('button', { name: 'Save attendance' }).click();
      await expect(page.getByText('Recorded 1 attendance entry.')).toBeVisible();
      await expect(page.getByLabel('Day labour')).toContainText('3,000');
      await expect(labour.getByRole('table', { name: 'Attendance register' })).toContainText(
        '1 × 2 hrs',
      );

      // Step 3 — materials and equipment through the API (their grids are unchanged), then
      // check the day total adds all three.
      const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
      const matRes = await api.post(`/api/c/${company.id}/materials`, {
        data: { code: `CEM${randomDigits(3)}`, name: 'Cement OPC 53', unit: 'bag' },
      });
      expect(matRes.status(), await matRes.text()).toBe(201);
      const material = (await matRes.json()) as { id: string };
      const grn = await api.post(`/api/c/${company.id}/projects/${project.id}/materials/receipts`, {
        data: {
          siteId: '',
          materialId: material.id,
          movementDate: today,
          quantityMilli: 10_000,
          ratePaise: 38_000,
          supplierId: supplier.id,
          reference: 'GRN-1',
        },
      });
      expect(grn.status(), await grn.text()).toBe(201);
      const hire = await api.post(`/api/c/${company.id}/projects/${project.id}/equipment-hires`, {
        data: {
          siteId: '',
          equipment: 'JCB',
          supplierId: supplier.id,
          startDate: today,
          rateBasis: 'trip',
          ratePaise: 150_000,
          durationMilli: 2_000,
        },
      });
      expect(hire.status(), await hire.text()).toBe(201);
      await page.reload();
      await openWorkspaceTab(page, 'Site Operations');
      // 3,000 labour + 3,800 cement + 3,000 JCB (2 trips) = 9,800.
      await expect(page.getByLabel('Day total')).toContainText('9,800');

      // Step 4 — contractor work statement and site-wise credit.
      await page.goto(`/c/${company.id}/parties/${jason.id}`);
      const statement = page.getByRole('region', { name: 'Work statement' });
      await expect(statement).toContainText('Mason work');
      await expect(statement).toContainText('OT 1 × 2 hrs');
      await statement.getByRole('checkbox', { name: 'Select all work to credit' }).check();
      await statement.getByRole('button', { name: 'Create 1 bill' }).click();
      await expect(statement).toContainText('Created 1 draft bill');
      const ws = (await (
        await api.get(`/api/c/${company.id}/parties/${jason.id}/work-statement`)
      ).json()) as WorkStatement;
      expect(ws.totals).toEqual({ amountPaise: 300_000, creditedPaise: 300_000, pendingPaise: 0 });

      // Step 5 — money received from the client for the project (form preset from the project).
      await page.goto(`/c/${company.id}/receipts/new?partyId=${clientId}&projectId=${project.id}`);
      await expect(page.getByRole('combobox', { name: 'Project' })).toHaveValue(new RegExp(code));
      const receipt = await api.post(`/api/c/${company.id}/receipts`, {
        data: {
          partyId: clientId,
          projectId: project.id,
          receiptDate: today,
          mode: 'bank_transfer',
          reference: 'UTR123',
          receivedIntoLedgerId: bank.id,
          receivableLedgerId: null,
          narration: '',
          amountPaise: 500_000,
          allocations: [],
        },
      });
      // Without a receivable ledger the server asks for one; use Trade Receivables.
      let receiptStatus = receipt.status();
      if (receiptStatus !== 201) {
        const ledgers = (await (await api.get(`/api/c/${company.id}/ledgers`)).json()) as Ledger[];
        const debtors = ledgers.find((l) => l.name === 'Trade Receivables')!;
        const retry = await api.post(`/api/c/${company.id}/receipts`, {
          data: {
            partyId: clientId,
            projectId: project.id,
            receiptDate: today,
            mode: 'bank_transfer',
            reference: 'UTR123',
            receivedIntoLedgerId: bank.id,
            receivableLedgerId: debtors.id,
            narration: '',
            amountPaise: 500_000,
            allocations: [],
          },
        });
        receiptStatus = retry.status();
        expect(receiptStatus, await retry.text()).toBe(201);
      }

      // Step 6 — client bill for the month with CP 10% (on 9,800 of work → 980).
      await page.goto(`/c/${company.id}/projects/${project.id}`);
      await openWorkspaceTab(page, /Billing/);
      const received = page.getByRole('region', { name: 'Received from client' });
      await expect(received).toContainText('5,000');
      const bills = page.getByRole('region', { name: 'Client bills' });
      await bills.getByRole('button', { name: 'Generate bill' }).click();
      const gen = page.getByRole('dialog', { name: 'Generate client bill' });
      await expect(gen.getByRole('table', { name: 'Client bill preview' })).toContainText(
        'CP @ 10% on work done this period',
      );
      // Closing = 9,800 work + 980 CP − 5,000 received = 5,780 Dr.
      await expect(gen.getByLabel('Closing balance')).toContainText('5,780');
      const download = page.waitForEvent('download');
      await gen.getByRole('button', { name: 'Save & download PDF' }).click();
      const pdf = await download;
      expect(pdf.suggestedFilename()).toMatch(/^client-bill-CB-\d{6}-\d{4}\.pdf$/);
      if (process.env.SAVE_CLIENT_BILL_PDF) await pdf.saveAs(process.env.SAVE_CLIENT_BILL_PDF);
      await expect(bills.getByRole('table', { name: 'Saved client bills' })).toContainText('980');

      const saved = (await (
        await api.get(`/api/c/${company.id}/client-bills?projectId=${project.id}`)
      ).json()) as ClientBill[];
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        workPaise: 980_000,
        cpPaise: 98_000,
        receivedPaise: 500_000,
        openingPaise: 0,
        closingPaise: 578_000,
      });

      // A second bill for an overlapping period is refused.
      const again = await api.post(`/api/c/${company.id}/client-bills`, {
        data: { partyId: clientId, projectId: project.id, from: saved[0]!.from, to: saved[0]!.to },
      });
      expect(again.status()).toBe(409);
    } finally {
      await browser.close();
      await api.dispose();
    }
  });
});
