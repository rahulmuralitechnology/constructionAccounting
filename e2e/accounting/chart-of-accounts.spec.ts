import type { APIRequestContext, Page } from '@playwright/test';
import type { Company, Ledger, LedgerGroup } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openChart(page: Page, company: Company) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Chart of accounts' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chart of accounts' })).toBeVisible();
}

/** The branch of the chart under a group: its sub-groups and ledgers. */
const branch = (page: Page, group: string) =>
  page
    .getByRole('list', { name: 'Chart of accounts' })
    .getByRole('list', { name: group, exact: true });

async function chooseGroup(page: Page, label: string, group: string) {
  await page.getByRole('dialog').getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: group, exact: true }).click();
}

/** Posts a balanced journal straight into the database: lines go on the draft, then it is posted. */
function postJournal(company: Company, debit: Ledger, credit: Ledger) {
  sql(`with v as (
         insert into vouchers (id, company_id, type, status, voucher_date)
         values (gen_random_uuid(), '${company.id}', 'journal', 'draft', current_date)
         returning id
       ), l as (
         insert into voucher_lines (id, company_id, voucher_id, ledger_id, line_no, debit_paise, credit_paise)
         select gen_random_uuid(), '${company.id}', v.id, x.ledger_id, x.line_no, x.debit, x.credit
         from v cross join (values ('${debit.id}'::uuid, 1, 2500000, 0),
                                   ('${credit.id}'::uuid, 2, 0, 2500000)) as x(ledger_id, line_no, debit, credit)
       )
       select id from v \\gset
       update vouchers set status = 'posted', number = 'JV-E2E-${randomDigits(6)}', posted_at = now()
       where id = :'id';`);
}

test.describe('F1.01 Chart of accounts', () => {
  test.skip(({ target }) => target !== 'web', 'The chart of accounts is verified in the web app.');

  let ownerApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('coa-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    company = await createCompanyViaApi(ownerApi, 'Chart');
    accountant = createUser('coa-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  async function createLedgerViaApi(name: string, groupName: string) {
    const groups = (await (
      await ownerApi.get(`/api/c/${company.id}/ledger-groups`)
    ).json()) as LedgerGroup[];
    const group = groups.find((candidate) => candidate.name === groupName)!;
    const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name, groupId: group.id },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as Ledger;
  }

  test('a new company starts with the Indian construction template', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openChart(appPage, company);

    const chart = appPage.getByRole('list', { name: 'Chart of accounts' });
    for (const primary of ['Assets', 'Liabilities', 'Equity', 'Income', 'Expenses']) {
      await expect(branch(appPage, primary)).toBeVisible();
    }
    await expect(chart.getByText('Asset', { exact: true })).toBeVisible();
    await expect(branch(appPage, 'Current Assets')).toContainText('Retention Receivable');
    await expect(branch(appPage, 'Current Assets')).toContainText('GST Input Credit');
    await expect(branch(appPage, 'Current Liabilities')).toContainText('Retention Payable');
    await expect(branch(appPage, 'Direct Expenses')).toContainText('Subcontractor Charges');
    await expect(branch(appPage, 'Income')).toContainText('Contract Revenue');
  });

  test('creates a group and a ledger, and the ledger appears under its group', async ({
    appPage,
  }) => {
    const groupName = `Site imprest ${randomDigits(5)}`;
    const ledgerName = `Tower A petty cash ${randomDigits(5)}`;
    await signIn(appPage, accountant);
    await openChart(appPage, company);

    await appPage.getByRole('button', { name: 'New group' }).click();
    const groupDialog = appPage.getByRole('dialog', { name: 'New group' });
    await groupDialog.getByRole('button', { name: 'Create group' }).click();
    await expect(groupDialog.getByText('Enter the group name.')).toBeVisible();
    await expect(groupDialog.getByText('Choose the group this belongs under.')).toBeVisible();
    await groupDialog.getByLabel(/^Group name/).fill(groupName);
    await chooseGroup(appPage, 'Under', 'Cash-in-Hand');
    await groupDialog.getByRole('button', { name: 'Create group' }).click();
    await expect(groupDialog).toBeHidden();
    await expect(appPage.getByText('Group created.')).toBeVisible();
    await expect(branch(appPage, 'Cash-in-Hand')).toContainText(groupName);

    // Group names are unique within the company.
    await appPage.getByRole('button', { name: 'New group' }).click();
    await groupDialog.getByLabel(/^Group name/).fill(groupName);
    await chooseGroup(appPage, 'Under', 'Bank Accounts');
    await groupDialog.getByRole('button', { name: 'Create group' }).click();
    await expect(
      groupDialog.getByText('This company already has a group with this name.').first(),
    ).toBeVisible();
    await groupDialog.getByRole('button', { name: 'Cancel' }).click();

    await appPage.getByRole('button', { name: 'New ledger' }).click();
    const ledgerDialog = appPage.getByRole('dialog', { name: 'New ledger' });
    await ledgerDialog.getByLabel(/^Ledger name/).fill(ledgerName);
    await chooseGroup(appPage, 'Group', groupName);
    await ledgerDialog.getByRole('button', { name: 'Create ledger' }).click();
    await expect(ledgerDialog).toBeHidden();
    await expect(branch(appPage, groupName).getByRole('link', { name: ledgerName })).toBeVisible();
    await expect(branch(appPage, 'Cash-in-Hand')).toContainText(ledgerName);

    // The ledger list and the ledger itself show the same group.
    await appPage.getByRole('tab', { name: 'Ledgers' }).click();
    const row = appPage
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row')
      .filter({ hasText: ledgerName });
    await expect(row).toContainText(groupName);
    await expect(row).toContainText('Asset');
    await row.click();
    await expect(appPage.getByRole('heading', { level: 1, name: ledgerName })).toBeVisible();
    await expect(appPage.getByRole('main').getByLabel('Group', { exact: true })).toHaveText(
      `Assets › Current Assets › Cash-in-Hand › ${groupName}`,
    );
    await expect(appPage.getByRole('main').getByLabel('Nature', { exact: true })).toHaveText(
      'Asset',
    );
  });

  test('a ledger can be deleted until it has transactions', async ({ appPage, openRoute }) => {
    const unused = await createLedgerViaApi(
      `Old site deposit ${randomDigits(5)}`,
      'Deposits and Advances',
    );
    const used = await createLedgerViaApi(
      `Cement purchases ${randomDigits(5)}`,
      'Materials Consumed',
    );
    const bank = await createLedgerViaApi(`HDFC current ${randomDigits(5)}`, 'Bank Accounts');
    postJournal(company, used, bank);

    await signIn(appPage, accountant);

    // Unused: deleted, and gone from the chart.
    await openRoute(`/c/${company.id}/ledgers/${unused.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: unused.name })).toBeVisible();
    await appPage.getByRole('button', { name: 'Delete ledger' }).click();
    const confirm = appPage.getByRole('dialog', { name: `Delete ${unused.name}?` });
    await confirm.getByRole('button', { name: 'Delete ledger' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Chart of accounts' }),
    ).toBeVisible();
    await expect(branch(appPage, 'Deposits and Advances')).toHaveCount(0);
    await expect(appPage.getByText(unused.name)).toHaveCount(0);

    // Used: blocked, with the reason, and still in the chart.
    await openRoute(`/c/${company.id}/ledgers/${used.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: used.name })).toBeVisible();
    await appPage.getByRole('button', { name: 'Delete ledger' }).click();
    const blocked = appPage.getByRole('dialog', { name: `Delete ${used.name}?` });
    await blocked.getByRole('button', { name: 'Delete ledger' }).click();
    await expect(blocked.getByRole('alert')).toHaveText(
      'This ledger has transactions, so it cannot be deleted.',
    );
    await blocked.getByRole('button', { name: 'Cancel' }).click();
    await openRoute(`/c/${company.id}/chart`);
    await expect(branch(appPage, 'Materials Consumed')).toContainText(used.name);

    // The API and the database enforce the same rule.
    const response = await ownerApi.delete(`/api/c/${company.id}/ledgers/${used.id}`);
    expect(response.status()).toBe(409);
    expect(() => sql(`delete from ledgers where id = '${used.id}'`)).toThrow(/foreign key/);
  });
});
