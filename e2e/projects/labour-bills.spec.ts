import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  type Bill,
  type Company,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(user.email);
  await passwordInput.fill(user.password);
  if ((await emailInput.inputValue()) !== user.email) await emailInput.fill(user.email);
  await expect(emailInput).toHaveValue(user.email);
  await expect(passwordInput).toHaveValue(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

async function openProject(page: Page, company: Company, project: ProjectDetail) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: new RegExp(company.legalName) })
    .click();
  await sideNav(page).getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page
    .getByRole('grid', { name: 'Projects' })
    .getByRole('row', { name: new RegExp(project.code) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
}

const partyLabel = (party: Party) => `${party.code} · ${party.name}`;

test.describe('F5.04 — Labour contractor bills', () => {
  test.describe.configure({ timeout: 300_000 });

  test('Ex 12: bills 80 approved man-days × ₹1,500 = ₹1,20,000 and locks the attendance', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'Labour contractor bills are verified in the web app.');
    const owner = createUser('labbill-owner', { owner: true });
    const api = await loginApi(playwright, owner);
    const browser = await playwright.chromium.launch({ headless });
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    await page.goto('/');
    try {
      // Seed: company, labour contractor, project with one site, and attendance.
      const company = await createCompanyViaApi(api, 'Labour Bills');
      const partyRes = await api.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'LC-SHV',
          name: 'Shivneri Labour Contractors',
          type: 'labour_contractor',
          paymentTermsDays: 15,
        },
      });
      expect(partyRes.status(), await partyRes.text()).toBe(201);
      const gang = (await partyRes.json()) as Party;
      const ledgerRes = await api.post(`/api/c/${company.id}/ledgers`, {
        data: { name: 'Labour Charges', nature: 'expense', costCategory: 'labour' },
      });
      expect(ledgerRes.status(), await ledgerRes.text()).toBe(201);
      const projectRes = await api.post(`/api/c/${company.id}/projects`, {
        data: {
          code: `LBB-${randomDigits(3)}`,
          name: `Wakad Heights ${randomDigits(3)}`,
          location: 'Wakad, Pune',
          status: 'active',
          sites: [
            { code: `TA${randomDigits(3)}`, name: 'Tower A', location: 'Plot 4', status: 'active' },
          ],
        },
      });
      expect(projectRes.status(), await projectRes.text()).toBe(201);
      const project = (await projectRes.json()) as ProjectDetail;
      const siteId = project.sites[0]!.id;
      const record = async (workDate: string, activity: string, workers: number) => {
        const res = await api.post(`/api/c/${company.id}/projects/${project.id}/attendance`, {
          data: {
            siteId,
            contractorId: gang.id,
            workDate,
            activity,
            workers,
            hoursCenti: workers * 800,
          },
        });
        expect(res.status(), await res.text()).toBe(201);
      };
      // 30 + 50 = 80 man-days will be approved; the 20 man-days of plastering stay unapproved.
      await record('2026-11-02', 'Shuttering', 30);
      await record('2026-11-03', 'Bar bending', 50);
      await record('2026-11-04', 'Plastering', 20);

      await signIn(page, owner);
      await openProject(page, company, project);
      const section = page.getByRole('region', { name: 'Labour attendance' });
      const register = section.getByRole('table', { name: 'Attendance register' });
      await expect(register.getByRole('row')).toHaveCount(4);
      await expect(register.getByText('Pending approval')).toHaveCount(3);

      // Approve two entries (80 man-days); approval is audited on the project.
      for (const activity of ['Shuttering', 'Bar bending']) {
        await register
          .getByRole('button', { name: new RegExp(`^Approve attendance .*${activity}$`) })
          .click();
        await expect(page.getByText('Attendance approved.', { exact: true })).toBeVisible();
        await expect(
          register.getByRole('row', { name: new RegExp(activity) }).getByText('Approved'),
        ).toBeVisible();
      }
      await expect(register.getByText('Pending approval')).toHaveCount(1);
      const history = await api.get(`/api/c/${company.id}/projects/${project.id}/history`);
      expect(await history.text()).toContain('Approved attendance on 2026-11-02');

      // Create the bill from approved attendance: only the approved 80 man-days are pulled.
      await section.getByRole('button', { name: 'Create bill from attendance' }).click();
      const dialog = page.getByRole('dialog', { name: 'Create bill from attendance' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('combobox', { name: /^Contractor/ }).click();
      await page.getByRole('option', { name: partyLabel(gang), exact: true }).click();
      const toBill = dialog.getByRole('table', { name: 'Approved attendance to bill' });
      await expect(toBill).toContainText('Shuttering');
      await expect(toBill).toContainText('Bar bending');
      await expect(toBill).not.toContainText('Plastering');
      await expect(dialog.getByLabel('Total man-days')).toHaveText('80');
      await dialog.getByLabel(/^Agreed rate per man-day/).fill('1500');
      await expect(dialog.getByLabel('Gross amount')).toHaveText('₹1,20,000.00');
      await dialog.getByLabel(/^Contractor bill number/).fill('SHV/LB/011');
      await dialog.getByRole('button', { name: 'Create bill' }).click();

      // It becomes a normal bill for the labour contractor.
      await expect(page).toHaveURL(/\/bills\/[0-9a-f-]{36}/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('SHV/LB/011').first()).toBeVisible();
      await expect(page.getByText(/₹1,20,000/).first()).toBeVisible();
      const billId = page.url().split('/bills/')[1]!.split(/[?#]/)[0]!;
      const billRes = await api.get(`/api/c/${company.id}/bills/${billId}`);
      expect(billRes.ok(), await billRes.text()).toBe(true);
      const bill = (await billRes.json()) as Bill;
      expect(bill.partyId).toBe(gang.id);
      expect(bill.status).toBe('draft');
      expect(bill.subtotalPaise).toBe(12_000_000);
      expect(bill.totalPaise).toBe(12_000_000);
      expect(bill.lines.reduce((sum, line) => sum + line.quantityMilli, 0)).toBe(80_000);
      for (const line of bill.lines) {
        expect(line.ratePaise).toBe(150_000);
        expect(line.projectId).toBe(project.id);
        expect(line.siteId).toBe(siteId);
        expect(line.costCategory).toBe('labour');
      }

      // The billed attendance is locked and no longer offered for billing.
      await openProject(page, company, project);
      await expect(register.getByText('Billed', { exact: true })).toHaveCount(2);
      await expect(register.getByText('Pending approval')).toHaveCount(1);
      await section.getByRole('button', { name: 'Create bill from attendance' }).click();
      await expect(dialog).toContainText('No approved attendance is waiting to be billed.');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();

      const detail = (await (
        await api.get(`/api/c/${company.id}/projects/${project.id}`)
      ).json()) as ProjectDetail;
      const billed = detail.attendance.filter((a) => a.billedBillId === billId);
      expect(billed.map((a) => a.activity).sort()).toEqual(['Bar bending', 'Shuttering']);
      const again = await api.post(`/api/c/${company.id}/projects/${project.id}/labour-bills`, {
        data: {
          contractorId: gang.id,
          attendanceIds: billed.map((a) => a.id),
          ratePaise: 150_000,
          supplierInvoiceNumber: 'SHV/LB/012',
          invoiceDate: '2026-11-15',
          dueDate: '2026-11-30',
        },
      });
      expect(again.status()).toBe(400);
      expect(await again.text()).toContain('already billed');
      const pending = detail.attendance.find((a) => a.activity === 'Plastering')!;
      const unapproved = await api.post(
        `/api/c/${company.id}/projects/${project.id}/labour-bills`,
        {
          data: {
            contractorId: gang.id,
            attendanceIds: [pending.id],
            ratePaise: 150_000,
            supplierInvoiceNumber: 'SHV/LB/013',
            invoiceDate: '2026-11-15',
            dueDate: '2026-11-30',
          },
        },
      );
      expect(unapproved.status()).toBe(400);
    } finally {
      await browser.close();
      await api.dispose();
    }
  });
});
