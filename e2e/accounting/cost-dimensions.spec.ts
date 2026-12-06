import type { APIRequestContext, Page } from '@playwright/test';
import {
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type Ledger,
  type Project,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { postVoucherFormWithApproval } from '../support/approvals';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import {
  openCompanySection,
  signInUi as signIn,
  signOutUi as signOut,
} from '../support/ui';

async function openSection(page: Page, company: Company, section: string) {
  await openCompanySection(page, company, section);
}

async function newVoucher(page: Page, company: Company, type: string) {
  await openSection(page, company, 'Vouchers');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Voucher type' }).click();
  await page.getByRole('option', { name: type, exact: true }).click();
  const manualToggle = page.getByRole('button', { name: 'Switch to Debit / Credit view' });
  if (await manualToggle.isVisible()) {
    await manualToggle.click();
  }
}

async function fillLine(
  page: Page,
  n: number,
  ledger: Ledger,
  side: 'Debit' | 'Credit',
  amount: string,
) {
  const lines = page.getByRole('table', { name: 'Voucher lines' });
  await lines.getByRole('combobox', { name: `Ledger for line ${n}` }).fill(ledger.name);
  await page.getByRole('option', { name: ledger.name, exact: true }).click();
  await lines.getByLabel(`${side} for line ${n}`).fill(amount);
}

async function choose(page: Page, label: string, option: RegExp) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

test.describe('F1.07 Cost allocation dimensions', () => {
  test.skip(({ target }) => target !== 'web', 'Cost dimensions are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let admin: TestUser;
  let accountant: TestUser;
  let wages: Ledger;
  let cash: Ledger;
  let project: Project;
  const costCode = `CC-${randomDigits(3)}`;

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
    ownerApi = await login(createUser('dim-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Dimensions');
    admin = createUser('dim-admin');
    grantCompany(admin.email, company.code);
    accountant = createUser('dim-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    wages = await ledger('Site wages', 'expense');
    cash = await ledger('Site cash', 'asset');
    const created = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ${randomDigits(4)}`, name: 'Wakad residency' },
    });
    expect(created.status()).toBe(201);
    project = (await created.json()) as Project;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('a voucher line is tagged with a project and a cost code', async ({ appPage }) => {
    // An administrator sets up the cost code list and enables Cost code tags on forms.
    await signIn(appPage, admin);
    await openSection(appPage, company, 'Extra Tracking Tags');
    await appPage.getByLabel('Enable Cost code on forms').check();
    const costCodes = appPage.getByRole('region', { name: 'Cost codes' });
    await expect(costCodes).toContainText('No cost codes yet.');
    await costCodes.getByRole('button', { name: 'Add cost code' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Add cost code' });
    await dialog.getByLabel('Code').fill(costCode.toLowerCase());
    await dialog.getByLabel('Name').fill('Concrete works');
    await dialog.getByRole('button', { name: 'Add cost code' }).click();
    await expect(appPage.getByText(`Cost code ${costCode} added.`)).toBeVisible();
    await expect(
      costCodes.getByRole('table', { name: 'Cost codes' }).getByRole('row', { name: costCode }),
    ).toContainText('Concrete works');

    // The accountant tags the wage line.
    await signOut(appPage);
    await signIn(appPage, accountant);
    await newVoucher(appPage, company, 'Payment');
    await appPage.getByLabel('Narration').fill('Mason wages, week 42');
    await fillLine(appPage, 1, wages, 'Debit', '12000');
    await choose(appPage, 'Project for line 1', new RegExp(`^${project.code}`));
    await choose(appPage, 'Cost code for line 1', new RegExp(`^${costCode}`));
    await fillLine(appPage, 2, cash, 'Credit', '12000');
    await postVoucherFormWithApproval(appPage, ownerApi, company.id);
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Confirmed');

    const wageLine = appPage
      .getByRole('table', { name: 'Voucher lines' })
      .getByRole('row', { name: new RegExp(wages.name) });
    await expect(wageLine).toContainText(`Project: ${project.code}`);
    await expect(wageLine).toContainText(`Cost code: ${costCode}`);
    await expect(wageLine).toContainText(formatPaise(1_200_000));
    const cashLine = appPage
      .getByRole('table', { name: 'Voucher lines' })
      .getByRole('row', { name: new RegExp(cash.name) });
    await expect(cashLine).not.toContainText('Project:');

    const voucherId = appPage.url().split('/').pop()!;
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${voucherId}`)
    ).json()) as Voucher;
    expect(voucher.lines[0]!.tags.map((tag) => [tag.dimension, tag.code])).toEqual([
      ['project', project.code],
      ['cost_code', costCode],
    ]);

    // A value of the wrong kind is refused.
    const values = (await (
      await accountantApi.get(`/api/c/${company.id}/dimensions`)
    ).json()) as DimensionValue[];
    const concrete = values.find((value) => value.code === costCode)!;
    const wrongKind = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: voucher.voucherDate,
        narration: '',
        lines: [
          {
            ledgerId: wages.id,
            debitPaise: 100,
            creditPaise: 0,
            dimensions: { site: concrete.id },
          },
          { ledgerId: cash.id, debitPaise: 0, creditPaise: 100 },
        ],
      },
    });
    expect(wrongKind.status()).toBe(400);
  });

  test('a ledger requiring a project blocks posting without one', async ({ appPage }) => {
    await signIn(appPage, admin);
    await openSection(appPage, company, 'Ledgers');
    await appPage
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row', { name: new RegExp(wages.name) })
      .click();
    await appPage.getByRole('button', { name: 'Edit ledger' }).click();
    await appPage.getByRole('checkbox', { name: 'Requires project' }).check();
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByRole('main').getByLabel('Required dimensions')).toHaveText('Project');
    await expect(
      appPage.getByRole('list', { name: 'History' }).getByRole('listitem').first(),
    ).toContainText('Required dimensions');

    await signOut(appPage);
    await signIn(appPage, accountant);
    await newVoucher(appPage, company, 'Payment');
    await fillLine(appPage, 1, wages, 'Debit', '5000');
    await fillLine(appPage, 2, cash, 'Credit', '5000');
    // Drafts may be saved without the tag, but submitting for approval runs the posting checks.
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Submit for approval' }).first().click();
    const reason = `Line 1 (${wages.name}) needs a project before the voucher can be posted.`;
    await expect(appPage.getByRole('alert').filter({ hasText: reason })).toBeVisible();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Draft');

    // The server enforces the rule too; drafts may still be saved without the tag.
    const draft = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'payment',
        voucherDate: todayInIndia(),
        narration: 'Untagged wages',
        lines: [
          { ledgerId: wages.id, debitPaise: 500_000, creditPaise: 0 },
          { ledgerId: cash.id, debitPaise: 0, creditPaise: 500_000 },
        ],
      },
    });
    expect(draft.status()).toBe(201);
    const { id } = (await draft.json()) as Voucher;
    const refused = await accountantApi.post(`/api/c/${company.id}/vouchers/${id}/submit`);
    expect(refused.status()).toBe(422);
    expect(await refused.json()).toMatchObject({ code: 'DIMENSION_REQUIRED', message: reason });

    // With the project chosen, it is submitted, approved by the Owner and posted.
    await appPage.getByRole('button', { name: 'Edit draft' }).first().click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Edit draft voucher' }),
    ).toBeVisible();
    const manualToggle = appPage.getByRole('button', { name: 'Switch to Debit / Credit view' });
    if (await manualToggle.isVisible()) await manualToggle.click();
    await choose(appPage, 'Project for line 1', new RegExp(`^${project.code}`));
    await postVoucherFormWithApproval(appPage, ownerApi, company.id);
    await expect(
      appPage
        .getByRole('table', { name: 'Voucher lines' })
        .getByRole('row', { name: new RegExp(wages.name) }),
    ).toContainText(`Project: ${project.code}`);
  });
});
