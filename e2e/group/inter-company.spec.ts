import type { APIRequestContext, Page } from '@playwright/test';
import {
  formatPaise,
  todayInIndia,
  type Company,
  type IntercompanyTransaction,
  type Ledger,
  type Voucher,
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
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
}

async function openCompanySection(
  page: Page,
  company: Company,
  section: 'Ledgers' | 'Balance sheet' | 'Vouchers',
) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
  await expect(page.getByLabel('Current company')).toContainText(company.legalName);
}

async function selectMuiOption(page: Page, label: string, optionText: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: optionText, exact: true }).click();
}

test.describe('F7.01 Inter-company transactions', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Inter-company transactions are verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let singleCompanyApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let singleUser: TestUser;

  let companyA: Company;
  let companyB: Company;

  let bankA: Ledger;
  let electricityA: Ledger;
  let dueFromB: Ledger;
  let bankB: Ledger;
  let electricityB: Ledger;
  let dueToA: Ledger;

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

    owner = createUser('ic-owner', { owner: true });
    ownerApi = await login(owner);

    companyA = await createCompanyViaApi(ownerApi, 'IC Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'IC Beta');

    accountant = createUser('ic-accountant');
    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    accountantApi = await login(accountant);

    approver = createUser('ic-approver');
    grantCompany(approver.email, companyA.code, 'approver');
    grantCompany(approver.email, companyB.code, 'approver');
    approverApi = await login(approver);

    singleUser = createUser('ic-single');
    grantCompany(singleUser.email, companyA.code, 'accountant');
    singleCompanyApi = await login(singleUser);

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    bankA = await createLedger(companyA.id, 'Bank Account A', 'asset');
    electricityA = await createLedger(companyA.id, 'Electricity Expense A', 'expense');
    dueFromB = await createLedger(companyA.id, 'Due from Company B', 'asset');

    bankB = await createLedger(companyB.id, 'Bank Account B', 'asset');
    electricityB = await createLedger(companyB.id, 'Electricity Expense B', 'expense');
    dueToA = await createLedger(companyB.id, 'Due to Company A', 'liability');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
    await singleCompanyApi.dispose();
  });

  test('Ex 16 — ₹12,000 shared bill paid by A with ₹4,000 charged to B requires approval and links both companies', async ({
    appPage,
  }) => {
    // Single-company user cannot see Inter-company link and cannot create an inter-company doc.
    await signIn(appPage, singleUser);
    await expect(sideNav(appPage).getByRole('link', { name: 'Inter-company' })).toHaveCount(0);
    const forbiddenCreate = await singleCompanyApi.post('/api/inter-company', {
      data: {
        txnDate: todayInIndia(),
        txnType: 'loan',
        sourceCompanyId: companyA.id,
        targetCompanyId: companyB.id,
        totalAmountPaise: 100_000,
        allocatedAmountPaise: 100_000,
        sourceSettlementLedgerId: bankA.id,
        sourceIntercompanyLedgerId: dueFromB.id,
        targetPrimaryLedgerId: bankB.id,
        targetIntercompanyLedgerId: dueToA.id,
        narration: 'Should be forbidden',
      },
    });
    expect(forbiddenCreate.status()).toBe(403);
    await signOut(appPage);

    // Dual-company Accountant creates Ex 16 shared expense draft and submits for approval.
    await signIn(appPage, accountant);
    await sideNav(appPage).getByRole('link', { name: 'Inter-company', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Inter-company transactions' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New inter-company transaction' }).click();
    const formDialog = appPage.getByRole('dialog', { name: 'New inter-company transaction' });
    await expect(formDialog).toBeVisible();

    await selectMuiOption(appPage, 'Transaction type', 'Shared expense');
    await selectMuiOption(
      appPage,
      'Company A (Source)',
      `${companyA.code} · ${companyA.legalName}`,
    );
    await selectMuiOption(
      appPage,
      'Company B (Target)',
      `${companyB.code} · ${companyB.legalName}`,
    );

    await formDialog.getByLabel(/^Total amount \(INR\)/).fill('12000');
    await formDialog.getByLabel(/^Allocated to Company B \(INR\)/).fill('4000');
    await expect(formDialog).toContainText(`Company A own share: ${formatPaise(800_000)}`);

    await selectMuiOption(appPage, 'Paid from / Payable ledger (Company A)', bankA.name);
    await selectMuiOption(appPage, 'Company A own expense / asset ledger', electricityA.name);
    await selectMuiOption(appPage, 'Due from Company B ledger (Company A)', dueFromB.name);

    await selectMuiOption(appPage, 'Expense / Asset ledger (Company B)', electricityB.name);
    await selectMuiOption(appPage, 'Due to Company A ledger (Company B)', dueToA.name);

    await formDialog.getByLabel('Narration').fill('Ex 16 shared electricity bill');

    const preview = formDialog.getByRole('alert', { name: 'Posting preview' });
    await expect(preview).toContainText(
      `Company A (${companyA.code}): Dr ${electricityA.name} ${formatPaise(800_000)}, Dr ${dueFromB.name} ${formatPaise(400_000)} / Cr ${bankA.name} ${formatPaise(1_200_000)}`,
    );
    await expect(preview).toContainText(
      `Company B (${companyB.code}): Dr ${electricityB.name} ${formatPaise(400_000)} / Cr ${dueToA.name} ${formatPaise(400_000)}`,
    );

    await formDialog.getByRole('button', { name: 'Save draft' }).click();

    // Detail dialog opens with Draft status.
    const detailDialog = appPage.getByRole('dialog', { name: /^IC-\d{5} · Shared expense$/ });
    await expect(detailDialog).toBeVisible();
    const headingText =
      (await detailDialog.getByRole('heading', { level: 2, name: /^IC-\d{5}/ }).textContent()) ??
      '';
    const docMatch = /IC-\d{5}/.exec(headingText);
    expect(docMatch).not.toBeNull();
    const docNumber = docMatch![0];

    await expect(detailDialog.getByLabel('Detail status')).toHaveText('Draft');

    // Look up ID from API so we can assert server-side approval enforcement directly.
    const listRes = await accountantApi.get('/api/inter-company');
    expect(listRes.ok()).toBe(true);
    const createdRow = ((await listRes.json()) as { id: string; documentNumber: string }[]).find(
      (row) => row.documentNumber === docNumber,
    )!;
    expect(createdRow).toBeDefined();

    // Draft cannot be approved directly before submission.
    const skipSubmitRes = await approverApi.post(`/api/inter-company/${createdRow.id}/approve`);
    expect(skipSubmitRes.status()).toBe(409);

    // Submit for approval.
    await detailDialog.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(detailDialog.getByLabel('Detail status')).toHaveText('Submitted');

    // Accountant cannot approve (button hidden and API returns 403).
    await expect(detailDialog.getByRole('button', { name: 'Approve & post' })).toHaveCount(0);
    await expect(detailDialog.getByRole('alert', { name: 'Approval notice' })).toBeVisible();
    const accountantApproveRes = await accountantApi.post(
      `/api/inter-company/${createdRow.id}/approve`,
    );
    expect(accountantApproveRes.status()).toBe(403);

    // Verify ZERO vouchers exist in Company A or Company B while status is Submitted.
    const vouchersABefore = (await (
      await ownerApi.get(`/api/c/${companyA.id}/vouchers`)
    ).json()) as Voucher[];
    const vouchersBBefore = (await (
      await ownerApi.get(`/api/c/${companyB.id}/vouchers`)
    ).json()) as Voucher[];
    expect(vouchersABefore).toHaveLength(0);
    expect(vouchersBBefore).toHaveLength(0);

    await detailDialog.getByRole('button', { name: 'Close' }).click();
    await signOut(appPage);

    // Dual-company Approver signs in, opens the submitted document, and approves & posts.
    await signIn(appPage, approver);
    await sideNav(appPage).getByRole('link', { name: 'Inter-company', exact: true }).click();
    const grid = appPage.getByRole('grid', { name: 'Inter-company transactions' });
    await expect(grid.getByRole('row', { name: new RegExp(docNumber) })).toContainText('Submitted');
    await grid.getByRole('gridcell', { name: docNumber }).click();

    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByLabel('Detail status')).toHaveText('Submitted');
    await detailDialog.getByRole('button', { name: 'Approve & post' }).click();
    await expect(detailDialog.getByLabel('Detail status')).toHaveText('Posted');

    const companyACard = detailDialog.getByLabel('Company A entries');
    const companyBCard = detailDialog.getByLabel('Company B entries');
    await expect(companyACard).toContainText(`Current balance: ${formatPaise(400_000)} Dr`);
    await expect(companyBCard).toContainText(`Current balance: ${formatPaise(400_000)} Cr`);

    const sourceVoucherLink = companyACard.getByRole('link');
    const targetVoucherLink = companyBCard.getByRole('link');
    await expect(sourceVoucherLink).toBeVisible();
    await expect(targetVoucherLink).toBeVisible();
    const sourceVoucherNumber = ((await sourceVoucherLink.textContent()) ?? '').trim();
    const targetVoucherNumber = ((await targetVoucherLink.textContent()) ?? '').trim();
    expect(sourceVoucherNumber.length).toBeGreaterThan(0);
    expect(targetVoucherNumber.length).toBeGreaterThan(0);

    // Click Company A's linked voucher link and verify journal lines.
    await sourceVoucherLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: sourceVoucherNumber }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    const linesA = appPage.getByRole('table', { name: 'Voucher lines' });
    await expect(linesA.getByRole('row', { name: new RegExp(electricityA.name) })).toContainText(
      formatPaise(800_000),
    );
    await expect(linesA.getByRole('row', { name: new RegExp(dueFromB.name) })).toContainText(
      formatPaise(400_000),
    );
    await expect(linesA.getByRole('row', { name: new RegExp(bankA.name) })).toContainText(
      formatPaise(1_200_000),
    );

    // Verify Company A Ledgers & Balance Sheet show Due from B receivable ₹4,000.00 Dr.
    await sideNav(appPage).getByRole('link', { name: 'Ledgers', exact: true }).click();
    const ledgersGridA = appPage.getByRole('grid', { name: 'Ledgers' });
    await expect(ledgersGridA.getByRole('row', { name: new RegExp(dueFromB.name) })).toContainText(
      `${formatPaise(400_000)} Dr`,
    );
    await expect(
      ledgersGridA.getByRole('row', { name: new RegExp(electricityA.name) }),
    ).toContainText(`${formatPaise(800_000)} Dr`);
    await expect(ledgersGridA.getByRole('row', { name: new RegExp(bankA.name) })).toContainText(
      `${formatPaise(1_200_000)} Cr`,
    );

    await sideNav(appPage).getByRole('link', { name: 'Balance sheet', exact: true }).click();
    await expect(appPage.getByRole('grid', { name: 'Assets' })).toContainText(dueFromB.name);
    await expect(appPage.getByRole('grid', { name: 'Assets' })).toContainText(formatPaise(400_000));

    // Switch to Company B and verify Balance Sheet, Ledgers, and linked voucher.
    await selectMuiOption(appPage, 'Current company', companyB.legalName);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Balance sheet' })).toBeVisible();
    await expect(appPage.getByRole('grid', { name: 'Liabilities' })).toContainText(dueToA.name);
    await expect(appPage.getByRole('grid', { name: 'Liabilities' })).toContainText(
      formatPaise(400_000),
    );

    await sideNav(appPage).getByRole('link', { name: 'Ledgers', exact: true }).click();
    const ledgersGridB = appPage.getByRole('grid', { name: 'Ledgers' });
    await expect(ledgersGridB.getByRole('row', { name: new RegExp(dueToA.name) })).toContainText(
      `${formatPaise(400_000)} Cr`,
    );
    await expect(
      ledgersGridB.getByRole('row', { name: new RegExp(electricityB.name) }),
    ).toContainText(`${formatPaise(400_000)} Dr`);

    // Open Company B's linked voucher via Inter-company register link.
    await sideNav(appPage).getByRole('link', { name: 'Inter-company', exact: true }).click();
    const row = appPage
      .getByRole('grid', { name: 'Inter-company transactions' })
      .getByRole('row', { name: new RegExp(docNumber) });
    await expect(row).toContainText('Posted');
    await row
      .getByRole('link', { name: `${companyB.code}: ${targetVoucherNumber}` })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: targetVoucherNumber }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    const linesB = appPage.getByRole('table', { name: 'Voucher lines' });
    await expect(linesB.getByRole('row', { name: new RegExp(electricityB.name) })).toContainText(
      formatPaise(400_000),
    );
    await expect(linesB.getByRole('row', { name: new RegExp(dueToA.name) })).toContainText(
      formatPaise(400_000),
    );
  });

  test('Rejection leaves zero posted vouchers and inter-company loan posts cleanly on Owner approval', async ({
    appPage,
  }) => {
    // 1. Accountant creates and submits an inter-company Loan that Approver rejects.
    const rejectCreate = await accountantApi.post('/api/inter-company', {
      data: {
        txnDate: todayInIndia(),
        txnType: 'loan',
        sourceCompanyId: companyA.id,
        targetCompanyId: companyB.id,
        totalAmountPaise: 5_000_000,
        allocatedAmountPaise: 5_000_000,
        sourceSettlementLedgerId: bankA.id,
        sourceIntercompanyLedgerId: dueFromB.id,
        targetPrimaryLedgerId: bankB.id,
        targetIntercompanyLedgerId: dueToA.id,
        narration: 'Loan to reject',
      },
    });
    expect(rejectCreate.status(), await rejectCreate.text()).toBe(201);
    const toReject = (await rejectCreate.json()) as IntercompanyTransaction;

    const rejectSubmit = await accountantApi.post(`/api/inter-company/${toReject.id}/submit`);
    expect(rejectSubmit.status()).toBe(200);

    await signIn(appPage, approver);
    await sideNav(appPage).getByRole('link', { name: 'Inter-company', exact: true }).click();
    const grid = appPage.getByRole('grid', { name: 'Inter-company transactions' });
    await grid.getByRole('gridcell', { name: toReject.documentNumber }).click();

    const rejectDialog = appPage.getByRole('dialog', {
      name: `${toReject.documentNumber} · Loan`,
    });
    await expect(rejectDialog).toBeVisible();
    await rejectDialog.getByRole('button', { name: 'Reject' }).click();
    await rejectDialog.getByLabel('Rejection reason').fill('Incorrect principal amount');
    await rejectDialog.getByRole('button', { name: 'Confirm rejection' }).click();
    await expect(rejectDialog.getByLabel('Detail status')).toHaveText('Rejected');
    await expect(rejectDialog.getByRole('alert', { name: 'Rejection reason' })).toContainText(
      'Incorrect principal amount',
    );
    await expect(rejectDialog.getByLabel('Company A entries')).toContainText('Not posted yet');
    await expect(rejectDialog.getByLabel('Company B entries')).toContainText('Not posted yet');
    await rejectDialog.getByRole('button', { name: 'Close' }).click();
    await signOut(appPage);

    // 2. Owner creates, submits, and approves an inter-company Loan of ₹25,000.00 through the UI.
    await signIn(appPage, owner);
    await sideNav(appPage).getByRole('link', { name: 'Inter-company', exact: true }).click();
    await appPage.getByRole('button', { name: 'New inter-company transaction' }).click();

    const formDialog = appPage.getByRole('dialog', { name: 'New inter-company transaction' });
    await selectMuiOption(appPage, 'Transaction type', 'Loan');
    await selectMuiOption(
      appPage,
      'Company A (Source)',
      `${companyA.code} · ${companyA.legalName}`,
    );
    await selectMuiOption(
      appPage,
      'Company B (Target)',
      `${companyB.code} · ${companyB.legalName}`,
    );
    await formDialog.getByLabel(/^Amount \(INR\)/).fill('25000');

    await selectMuiOption(appPage, 'Paid from bank / cash ledger (Company A)', bankA.name);
    await selectMuiOption(appPage, 'Due from Company B ledger (Company A)', dueFromB.name);
    await selectMuiOption(appPage, 'Received into bank / cash ledger (Company B)', bankB.name);
    await selectMuiOption(appPage, 'Due to Company A ledger (Company B)', dueToA.name);
    await formDialog.getByLabel('Narration').fill('Working capital loan to B');

    await formDialog.getByRole('button', { name: 'Save draft' }).click();

    const loanDialog = appPage.getByRole('dialog', { name: /^IC-\d{5} · Loan$/ });
    await expect(loanDialog).toBeVisible();
    await loanDialog.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(loanDialog.getByLabel('Detail status')).toHaveText('Submitted');
    await loanDialog.getByRole('button', { name: 'Approve & post' }).click();
    await expect(loanDialog.getByLabel('Detail status')).toHaveText('Posted');

    // Balances reflect Ex 16 (₹4,000) + Loan (₹25,000) = ₹29,000.00; rejection added ₹0.
    await expect(loanDialog.getByLabel('Company A entries')).toContainText(
      `Current balance: ${formatPaise(2_900_000)} Dr`,
    );
    await expect(loanDialog.getByLabel('Company B entries')).toContainText(
      `Current balance: ${formatPaise(2_900_000)} Cr`,
    );
    await loanDialog.getByRole('button', { name: 'Close' }).click();

    // Confirm Company B's Bank Account B increased by ₹25,000.00 Dr.
    await openCompanySection(appPage, companyB, 'Ledgers');
    await expect(
      appPage
        .getByRole('grid', { name: 'Ledgers' })
        .getByRole('row', { name: new RegExp(bankB.name) }),
    ).toContainText(`${formatPaise(2_500_000)} Dr`);
  });
});
