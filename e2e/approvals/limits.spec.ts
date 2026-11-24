import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  type Bill,
  type Company,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
}

async function openSection(page: Page, company: Company, section: string) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

const inboxRow = (page: Page, bill: Bill) =>
  page
    .getByRole('grid', { name: 'Approval inbox' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) });

async function approveFromInbox(page: Page, company: Company, bill: Bill) {
  await openSection(page, company, 'Approvals');
  await inboxRow(page, bill).click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
  ).toBeVisible();
  await page
    .getByRole('region', { name: 'Approval' })
    .getByRole('button', { name: 'Approve' })
    .click();
  await page
    .getByRole('dialog', { name: 'Approve bill' })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(page.getByText('Approved.', { exact: true })).toBeVisible();
}

test.describe('F2.06 Approval limits and routing', () => {
  test.skip(({ target }) => target !== 'web', 'Approval routing is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let owner: TestUser;
  let approver: TestUser;
  let admin: TestUser;
  let supplier: Party;
  let ledger: Ledger;
  let tower: Project;

  /** One line of `quantity` units at ₹5,000 with `taxRate`% GST. */
  const submitBill = async (
    quantity: number,
    taxRate = 18,
    projectId: string | null = null,
    ratePaise = 500_000,
  ) => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `SHT-${randomDigits(6)}`,
        invoiceDate: '2026-10-12',
        dueDate: '2026-10-27',
        narration: '',
        lines: [
          {
            description: 'Shuttering plywood sheets',
            ledgerId: ledger.id,
            quantityMilli: quantity * 1000,
            ratePaise,
            taxRate,
            projectId,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const bill = (await created.json()) as Bill;
    const submitted = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(submitted.status()).toBe(200);
    return (await submitted.json()) as Bill;
  };

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };
    owner = createUser('lim-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Approval limits');
    const accountant = createUser('lim-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('lim-approver');
    grantCompany(approver.email, company.code, 'approver');
    admin = createUser('lim-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    accountantApi = await login(accountant);

    const ledgerResponse = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Shuttering materials ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(ledgerResponse.status()).toBe(201);
    ledger = (await ledgerResponse.json()) as Ledger;
    const projectResponse = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: 'WKD-T2', name: 'Wakad Tower 2' },
    });
    expect(projectResponse.status()).toBe(201);
    tower = (await projectResponse.json()) as Project;
    const party = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUP-SHT', name: 'Deccan Shuttering Co', type: 'supplier' },
    });
    expect(party.status()).toBe(201);
    supplier = (await party.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('a bill below the limit needs one approver; a bill above it routes to a second approver', async ({
    appPage,
  }) => {
    // The owner adds a director step for bills of ₹1,00,000 and more.
    await signIn(appPage, owner);
    await openSection(appPage, company, 'Approval workflows');
    const bills = appPage.getByRole('region', { name: 'Supplier bills' });
    await bills.getByLabel('Step 1 name').fill('Site approval');
    await expect(bills.getByLabel('Step 1 applies from (₹)')).toHaveCount(0);
    await bills.getByRole('button', { name: 'Add step' }).click();
    await bills.getByLabel('Step 2 name').fill('Director approval');
    await bills.getByLabel('Step 2 applies from (₹)').fill('100000');
    await bills.getByRole('button', { name: 'Save workflow' }).click();
    await expect(bills.getByRole('alert')).toHaveText('Supplier bills workflow saved.');
    await appPage.reload();
    await expect(bills.getByLabel('Step 2 applies from (₹)')).toHaveValue('100000');
    await signOut(appPage);

    // ₹59,000 stays below the limit; ₹2,36,000 is above it.
    const small = await submitBill(10);
    const large = await submitBill(40);
    expect(small.totalPaise).toBe(5_900_000);
    expect(large.totalPaise).toBe(23_600_000);

    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, small)).toContainText('Step 1 of 1 · Site approval');
    await expect(inboxRow(appPage, large)).toContainText('Step 1 of 2 · Site approval');

    // One approval is enough for the small bill.
    await approveFromInbox(appPage, company, small);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await expect(appPage.getByRole('region', { name: 'Approval' })).not.toContainText(
      'Director approval',
    );

    // The large bill moves on to the director step.
    await approveFromInbox(appPage, company, large);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(appPage.getByRole('region', { name: 'Approval' })).toContainText(
      'The Director approval step is for the Company Administrator role.',
    );
    await signOut(appPage);

    await signIn(appPage, admin);
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, small)).toHaveCount(0);
    await expect(inboxRow(appPage, large)).toContainText('Step 2 of 2 · Director approval');
    await approveFromInbox(appPage, company, large);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    const trail = appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('list', { name: 'Approval trail' })
      .getByRole('listitem');
    await expect(trail).toHaveCount(3);
    await expect(trail.nth(1)).toContainText(
      `Approved by ${approver.displayName} at Site approval`,
    );
    await expect(trail.nth(2)).toContainText(
      `Approved by ${admin.displayName} at Director approval`,
    );
  });

  test('routing applies the limit inclusively and adds project-specific steps', async () => {
    const save = (steps: unknown[]) =>
      ownerApi.put(`/api/c/${company.id}/approval-workflows/bill`, { data: { steps } });
    const saved = await save([
      { name: 'Site approval', approverRole: 'approver' },
      { name: 'Director approval', approverRole: 'company_admin', minAmountPaise: 10_000_000 },
      { name: 'Tower 2 review', approverRole: 'company_admin', projectId: tower.id },
    ]);
    expect(saved.status()).toBe(200);

    const names = (bill: Bill) => bill.approval!.steps.map((step) => step.name);
    // Exactly ₹1,00,000 reaches the limit; one paisa less does not.
    expect(names(await submitBill(20, 0))).toEqual(['Site approval', 'Director approval']);
    expect(names(await submitBill(1, 0, null, 9_999_999))).toEqual(['Site approval']);
    // A Wakad Tower 2 bill gets the project review whatever its amount.
    expect(names(await submitBill(1, 0, tower.id))).toEqual(['Site approval', 'Tower 2 review']);
    expect(names(await submitBill(40, 18, tower.id))).toEqual([
      'Site approval',
      'Director approval',
      'Tower 2 review',
    ]);

    // The first step always applies, and projects must belong to the company.
    const limitedFirst = await save([
      { name: 'Site approval', approverRole: 'approver', minAmountPaise: 100 },
    ]);
    expect(limitedFirst.status()).toBe(400);
    expect(await limitedFirst.json()).toMatchObject({
      fieldErrors: {
        'steps.0.minAmountPaise':
          'The first step applies to every document, so it cannot have a limit or project.',
      },
    });
    const foreign = await save([
      { name: 'Site approval', approverRole: 'approver' },
      {
        name: 'Other review',
        approverRole: 'company_admin',
        projectId: '00000000-0000-7000-8000-000000000000',
      },
    ]);
    expect(foreign.status()).toBe(400);
    expect(await foreign.json()).toMatchObject({
      fieldErrors: { 'steps.1.projectId': 'Choose a project from this company.' },
    });
  });
});
