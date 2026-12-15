import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatBalance,
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type ExpenseCategory,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanySection, signInUi } from '../support/ui';

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompanySection(page, company, 'All Accounts');
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

test.describe('Employee / Site Supervisor Petty Cash Imprest', () => {
  test.skip(({ target }) => target !== 'web', 'Verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let ravi: Party;
  let suresh: Party;
  let pettyCashLedger: Ledger;
  let bankLedger: Ledger;
  let suppliesExpenseLedger: Ledger;
  let travelExpenseLedger: Ledger;
  let suppliesCategory: ExpenseCategory;
  let project: Project;
  let site: DimensionValue;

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

    const owner = createUser('pci-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Petty cash Imprest');

    accountant = createUser('pci-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    pettyCashLedger = await createLedger('Petty Cash Control', 'asset');
    bankLedger = await createLedger('HDFC Main Current Account', 'asset');
    suppliesExpenseLedger = await createLedger('Site Consumables', 'expense');
    travelExpenseLedger = await createLedger('Travel & Conveyance', 'expense');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-PCI-${randomDigits(3)}`, name: 'Highway Package 1' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `SITE-PCI-${randomDigits(3)}`, name: 'Chainage 12 Yard' },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

    const raviRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-RAVI',
        name: 'Ravi Kumar',
        type: 'employee',
      },
    });
    expect(raviRes.status()).toBe(201);
    ravi = (await raviRes.json()) as Party;

    const sureshRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUPV-SUR',
        name: 'Suresh Patil',
        type: 'other',
      },
    });
    expect(sureshRes.status()).toBe(201);
    suresh = (await sureshRes.json()) as Party;

    const catRes = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
      data: {
        name: 'Site Consumables',
        defaultLedgerId: suppliesExpenseLedger.id,
        defaultProjectId: project.id,
        defaultSiteId: site.id,
      },
    });
    expect(catRes.status()).toBe(201);
    suppliesCategory = (await catRes.json()) as ExpenseCategory;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('supports shared Petty Cash ledger across holders, site expenses, self TA, overspend due to holder, handover, and cash return', async ({
    appPage,
  }) => {
    const today = todayInIndia();

    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Petty cash');

    // 1. Create Ravi's fund (employee) sharing Petty Cash Control ledger with Allow overspend ON
    await appPage.getByRole('button', { name: 'New petty cash fund' }).click();
    const dlg1 = appPage.getByRole('dialog', { name: 'New petty cash fund' });
    await dlg1.getByLabel(/^Fund name/).fill('Ravi — Site A Imprest');
    await dlg1.getByRole('combobox', { name: /^Custodian/ }).click();
    await appPage.getByRole('option', { name: `${ravi.code} · ${ravi.name}` }).click();
    await expect(dlg1.getByRole('combobox', { name: /^Petty cash ledger/ })).toHaveValue(
      pettyCashLedger.name,
    );
    await dlg1.getByLabel(/^Authorized float \(₹\)/).fill('10000');
    await dlg1.getByLabel('Allow overspend (track due to holder)').check();
    await dlg1.getByRole('combobox', { name: /^Default project/ }).click();
    await appPage.getByRole('option', { name: `${project.code} · ${project.name}` }).click();
    await dlg1.getByRole('combobox', { name: /^Default site/ }).click();
    await appPage.getByRole('option', { name: `${site.code} · ${site.name}` }).click();
    await dlg1.getByRole('button', { name: 'Create petty cash fund' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Ravi — Site A Imprest' }),
    ).toBeVisible();
    await expect(appPage.getByText('Overspend allowed')).toBeVisible();

    // 2. Create Suresh's fund (other / site supervisor) sharing the SAME Petty Cash Control ledger
    await appPage.getByRole('button', { name: 'All petty cash funds' }).click();
    await appPage.getByRole('button', { name: 'New petty cash fund' }).click();
    const dlg2 = appPage.getByRole('dialog', { name: 'New petty cash fund' });
    await dlg2.getByLabel(/^Fund name/).fill('Suresh — Site B Imprest');
    await dlg2.getByRole('combobox', { name: /^Custodian/ }).click();
    await appPage.getByRole('option', { name: `${suresh.code} · ${suresh.name}` }).click();
    await expect(dlg2.getByRole('combobox', { name: /^Petty cash ledger/ })).toHaveValue(
      pettyCashLedger.name,
    );
    await dlg2.getByLabel(/^Authorized float \(₹\)/).fill('5000');
    await dlg2.getByRole('button', { name: 'Create petty cash fund' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Suresh — Site B Imprest' }),
    ).toBeVisible();

    // Return to Ravi's wallet
    await appPage.getByRole('button', { name: 'All petty cash funds' }).click();
    await appPage
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row', { name: /Ravi — Site A Imprest/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Ravi — Site A Imprest' }),
    ).toBeVisible();

    // 3. Give ₹10,000 float from Bank to Ravi
    await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
    const floatDlg = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
    await fillDate(floatDlg, appPage, /^Transfer date/, today);
    await floatDlg.getByRole('combobox', { name: /^Paid from/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await floatDlg.getByLabel('UTR / reference number').fill('UTR-RAVI-10000');
    await floatDlg.getByRole('button', { name: 'Issue float' }).click();
    await expect(floatDlg).toBeHidden();
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_000_000));

    // 4. Record Site expense voucher (₹6,000 tagged to Project & Site)
    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const siteDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await fillDate(siteDlg, appPage, /^Voucher date/, today);
    await siteDlg.getByLabel(/^Amount \(₹\)/).fill('6000');
    await siteDlg.getByRole('combobox', { name: /^Expense category/ }).click();
    await appPage.getByRole('option', { name: suppliesCategory.name }).click();
    await siteDlg.getByLabel(/^Description/).fill('Cement bags and binding wire');
    await siteDlg.getByLabel(/^Payee/).fill('Balaji Traders');
    await siteDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(siteDlg).toBeHidden();

    await expect(appPage.getByLabel('Site expenses')).toHaveText(formatPaise(600_000));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(400_000));

    // 5. Record Self TA voucher (₹2,500, no category required, Travel ledger & custodian payee auto-filled)
    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const taDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await taDlg.getByRole('button', { name: 'Self TA' }).click();
    await expect(taDlg.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      travelExpenseLedger.name,
    );
    await expect(taDlg.getByLabel(/^Payee/)).toHaveValue(ravi.name);
    await fillDate(taDlg, appPage, /^Voucher date/, today);
    await taDlg.getByLabel(/^Amount \(₹\)/).fill('2500');
    await taDlg.getByLabel(/^Description/).fill('Fuel and meals for site travel');
    await taDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(taDlg).toBeHidden();

    await expect(appPage.getByLabel('Self TA')).toHaveText(formatPaise(250_000));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(150_000));

    const raviGrid = appPage.getByRole('grid', { name: 'Petty cash transactions' });
    await expect(raviGrid.getByRole('row', { name: /PCV-00001/ })).toContainText('Site expense');
    await expect(raviGrid.getByRole('row', { name: /PCV-00002/ })).toContainText('Self TA');

    // 6. Handover ₹2,000 from Ravi to Suresh -> Ravi goes to -₹500.00 (Due to holder)
    await appPage.getByRole('button', { name: 'Handover cash' }).click();
    const xfrDlg = appPage.getByRole('dialog', { name: 'Handover cash to another holder' });
    await xfrDlg.getByRole('combobox', { name: /^Handover to/ }).click();
    await appPage.getByRole('option', { name: /Suresh — Site B Imprest/ }).click();
    await fillDate(xfrDlg, appPage, /^Handover date/, today);
    await xfrDlg.getByLabel(/^Amount \(₹\)/).fill('2000');
    await expect(xfrDlg).toContainText(`Due to ${ravi.name}: ${formatPaise(50_000)}`);
    await xfrDlg.getByRole('button', { name: 'Record handover' }).click();
    await expect(xfrDlg).toBeHidden();

    await expect(appPage.getByLabel('Due to holder banner')).toContainText(
      `Due to ${ravi.name}: ${formatPaise(50_000)}`,
    );
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(-50_000));
    await expect(appPage.getByLabel('Due to holder')).toHaveText(formatPaise(50_000));
    await expect(raviGrid.getByRole('row', { name: /PC-XFR-00001-OUT/ })).toContainText(
      'Handover out',
    );
    await expect(
      raviGrid.getByRole('row', { name: /PC-XFR-00001-OUT/ }).getByRole('link', { name: /^JV\// }),
    ).toBeVisible();

    // 7. Replenish Ravi ₹5,000 -> clears -₹500 due to holder, leaving ₹4,500.00
    await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
    const repDlg = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
    await fillDate(repDlg, appPage, /^Transfer date/, today);
    await repDlg.getByLabel(/^Amount \(₹\)/).fill('5000');
    await repDlg.getByRole('combobox', { name: /^Paid from/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await repDlg.getByLabel('UTR / reference number').fill('UTR-RAVI-5000');
    await repDlg.getByRole('button', { name: 'Record replenishment' }).click();
    await expect(repDlg).toBeHidden();

    await expect(appPage.getByLabel('Due to holder banner')).toHaveCount(0);
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(450_000));

    // 8. Open Suresh's fund -> verify ₹2,000 received via handover, then return ₹1,500 to Bank
    await appPage.getByRole('button', { name: 'All petty cash funds' }).click();
    await appPage
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row', { name: /Suresh — Site B Imprest/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Suresh — Site B Imprest' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(200_000));
    const sureshGrid = appPage.getByRole('grid', { name: 'Petty cash transactions' });
    await expect(sureshGrid.getByRole('row', { name: /PC-XFR-00001-IN/ })).toContainText(
      'Handover in',
    );

    await appPage.getByRole('button', { name: 'Return cash' }).click();
    const retDlg = appPage.getByRole('dialog', { name: 'Return cash to company' });
    await fillDate(retDlg, appPage, /^Return date/, today);
    await retDlg.getByLabel(/^Amount \(₹\)/).fill('1500');
    await retDlg.getByRole('combobox', { name: /^Deposited to/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await retDlg.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer' }).click();
    await retDlg.getByLabel('UTR / reference number').fill('UTR-RET-1500');
    await retDlg.getByRole('button', { name: 'Record cash return' }).click();
    await expect(retDlg).toBeHidden();

    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(50_000));
    await expect(appPage.getByLabel('Cash returned')).toHaveText(formatPaise(150_000));
    await expect(sureshGrid.getByRole('row', { name: /PC-RET-00001/ })).toContainText(
      'Cash return',
    );
    await expect(
      sureshGrid.getByRole('row', { name: /PC-RET-00001/ }).getByRole('link', { name: /^RV\// }),
    ).toBeVisible();

    // 9. Verify General Ledger (Petty Cash Control = ₹4,500 + ₹500 = ₹5,000.00 Dr)
    await openLedger(appPage, company, pettyCashLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(500_000, formatPaise),
    );

    // 10. Verify Party Ledgers for Ravi (₹4,500.00) and Suresh (₹500.00)
    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: new RegExp(`^${ravi.code}`) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: ravi.name })).toBeVisible();
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party'),
    ).toHaveText(formatPaise(450_000));

    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: new RegExp(`^${suresh.code}`) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: suresh.name })).toBeVisible();
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party'),
    ).toHaveText(formatPaise(50_000));
  });
});
