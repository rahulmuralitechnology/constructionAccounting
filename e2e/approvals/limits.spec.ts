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
import {
  openApprovalDocumentFromInbox,
  openCompanySection,
  signInUi,
  signOutUi,
} from '../support/ui';

const inboxRow = (page: Page, bill: Bill) =>
  page
    .getByRole('grid', { name: 'Approval inbox' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) });

async function approveFromInbox(page: Page, company: Company, bill: Bill) {
  await openCompanySection(page, company, 'Approvals');
  await openApprovalDocumentFromInbox(
    page,
    new RegExp(bill.supplierInvoiceNumber),
    bill.supplierInvoiceNumber,
  );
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

  test('a bill below the limit needs one Owner step; a bill above it routes through two steps', async ({
    appPage,
  }) => {
    await signInUi(appPage, owner);
    await openCompanySection(appPage, company, 'Approval workflows');
    const bills = appPage.getByRole('region', { name: 'Supplier bills' });
    await bills.getByLabel('Step 1 name').fill('Initial check');
    await expect(bills.getByLabel('Step 1 applies from (₹)')).toHaveCount(0);
    await bills.getByRole('button', { name: 'Add step' }).click();
    await bills.getByLabel('Step 2 name').fill('High-value check');
    await bills.getByLabel('Step 2 applies from (₹)').fill('100000');
    await bills.getByRole('button', { name: 'Save workflow' }).click();
    await expect(bills.getByRole('alert')).toHaveText('Supplier bills workflow saved.');
    await appPage.reload();
    await expect(bills.getByLabel('Step 2 applies from (₹)')).toHaveValue('100000');

    // ₹59,000 stays below the limit; ₹2,36,000 is above it.
    const small = await submitBill(10);
    const large = await submitBill(40);
    expect(small.totalPaise).toBe(5_900_000);
    expect(large.totalPaise).toBe(23_600_000);

    await openCompanySection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, small)).toContainText('Step 1 of 1 · Initial check');
    await expect(inboxRow(appPage, large)).toContainText('Step 1 of 2 · Initial check');

    // One approval is enough for the small bill.
    await approveFromInbox(appPage, company, small);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await expect(appPage.getByRole('region', { name: 'Approval' })).not.toContainText(
      'High-value check',
    );

    // The large bill moves on to the second step.
    await approveFromInbox(appPage, company, large);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await openCompanySection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, small)).toHaveCount(0);
    await expect(inboxRow(appPage, large)).toContainText('Step 2 of 2 · High-value check');
    await approveFromInbox(appPage, company, large);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await signOutUi(appPage);
  });

  test('routing applies the limit inclusively and adds project-specific steps', async () => {
    const save = (steps: unknown[]) =>
      ownerApi.put(`/api/c/${company.id}/approval-workflows/bill`, { data: { steps } });
    const saved = await save([
      { name: 'Initial check', approverRole: 'owner' },
      { name: 'High-value check', approverRole: 'owner', minAmountPaise: 10_000_000 },
      { name: 'Tower 2 review', approverRole: 'owner', projectId: tower.id },
    ]);
    expect(saved.status()).toBe(200);

    const names = (bill: Bill) => bill.approval!.steps.map((step) => step.name);
    // Exactly ₹1,00,000 reaches the limit; one paisa less does not.
    expect(names(await submitBill(20, 0))).toEqual(['Initial check', 'High-value check']);
    expect(names(await submitBill(1, 0, null, 9_999_999))).toEqual(['Initial check']);
    // A Wakad Tower 2 bill gets the project review whatever its amount.
    expect(names(await submitBill(1, 0, tower.id))).toEqual(['Initial check', 'Tower 2 review']);
    expect(names(await submitBill(40, 18, tower.id))).toEqual([
      'Initial check',
      'High-value check',
      'Tower 2 review',
    ]);

    // The first step always applies, and projects must belong to the company.
    const limitedFirst = await save([
      { name: 'Initial check', approverRole: 'owner', minAmountPaise: 100 },
    ]);
    expect(limitedFirst.status()).toBe(400);
    expect(await limitedFirst.json()).toMatchObject({
      fieldErrors: {
        'steps.0.minAmountPaise':
          'The first step applies to every document, so it cannot have a limit or project.',
      },
    });
    const foreign = await save([
      { name: 'Initial check', approverRole: 'owner' },
      {
        name: 'Other review',
        approverRole: 'owner',
        projectId: '00000000-0000-7000-8000-000000000000',
      },
    ]);
    expect(foreign.status()).toBe(400);
    expect(await foreign.json()).toMatchObject({
      fieldErrors: { 'steps.1.projectId': 'Choose a project from this company.' },
    });
  });
});
