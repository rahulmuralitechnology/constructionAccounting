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
  type PettyCashEntry,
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

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkName: string, heading = linkName) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkName }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

test.describe('F4.10 Petty cash', () => {
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let cashierApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cashier: TestUser;
  let custodian: Party;
  let supplier: Party;
  let pettyCashLedger: Ledger;
  let bankLedger: Ledger;
  let suppliesExpenseLedger: Ledger;
  let refreshmentsExpenseLedger: Ledger;
  let shortageExpenseLedger: Ledger;
  let suppliesCategory: ExpenseCategory;
  let refreshmentsCategory: ExpenseCategory;
  let department: DimensionValue;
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

    const owner = createUser('pc-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Petty cash Ex 6');

    accountant = createUser('pc-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    cashier = createUser('pc-cashier');
    grantCompany(cashier.email, company.code, 'cashier');
    cashierApi = await login(cashier);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    pettyCashLedger = await createLedger('Petty Cash Imprest Box', 'asset');
    bankLedger = await createLedger('HDFC Corporate Current Account', 'asset');
    suppliesExpenseLedger = await createLedger('Site Consumables & Supplies', 'expense');
    refreshmentsExpenseLedger = await createLedger('Staff Welfare & Refreshments', 'expense');
    shortageExpenseLedger = await createLedger('Cash Shortage & Discrepancy', 'expense');

    const deptRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'department', code: `DEPT-PC-${randomDigits(3)}`, name: 'Site Administration' },
    });
    expect(deptRes.status()).toBe(201);
    department = (await deptRes.json()) as DimensionValue;

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-PC-${randomDigits(3)}`, name: 'Pune Metro Viaduct' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `SITE-PC-${randomDigits(3)}`, name: 'Pier 18 Casting Yard' },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-CUST',
        name: 'Anita Deshmukh',
        type: 'employee',
      },
    });
    expect(empRes.status()).toBe(201);
    custodian = (await empRes.json()) as Party;

    const supRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-PC',
        name: 'Shree Stationary Mart',
        type: 'supplier',
      },
    });
    expect(supRes.status()).toBe(201);
    supplier = (await supRes.json()) as Party;

    const cat1Res = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
      data: {
        name: 'Site Petty Supplies',
        defaultLedgerId: suppliesExpenseLedger.id,
        defaultDepartmentId: department.id,
        defaultProjectId: project.id,
        defaultSiteId: site.id,
      },
    });
    expect(cat1Res.status()).toBe(201);
    suppliesCategory = (await cat1Res.json()) as ExpenseCategory;

    const cat2Res = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
      data: {
        name: 'Office Refreshments',
        defaultLedgerId: refreshmentsExpenseLedger.id,
      },
    });
    expect(cat2Res.status()).toBe(201);
    refreshmentsCategory = (await cat2Res.json()) as ExpenseCategory;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await cashierApi.dispose();
  });

  test('verifies Ex 6: ₹10,000 float + ₹5,000 replenishment − ₹3,200 vouchers = ₹11,800 expected, and posts cash-count reconciliation difference', async ({
    appPage,
  }) => {
    const today = todayInIndia();

    // Non-employee parties cannot be assigned as petty cash custodians.
    const rejectedSupplierCustodian = await accountantApi.post(`/api/c/${company.id}/petty-cash`, {
      data: {
        name: 'Invalid Supplier Box',
        custodianId: supplier.id,
        ledgerId: pettyCashLedger.id,
        authorizedFloatPaise: 1_000_000,
      },
    });
    expect(rejectedSupplierCustodian.status()).toBe(400);
    expect(await rejectedSupplierCustodian.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      fieldErrors: {
        custodianId: 'Custodian must be an employee party.',
      },
    });

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Petty cash');

    await expect(appPage.getByLabel('Active petty cash funds')).toHaveText('0');
    await expect(appPage.getByLabel('Total authorized float')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Total expected cash')).toHaveText(formatPaise(0));

    // 1. Create petty cash fund with employee custodian, dedicated Petty Cash ledger, and ₹10,000 float.
    await appPage.getByRole('button', { name: 'New petty cash fund' }).click();
    const createDialog = appPage.getByRole('dialog', { name: 'New petty cash fund' });
    await expect(createDialog).toBeVisible();

    // Petty cash ledger auto-defaults to the Petty Cash asset ledger.
    await expect(
      createDialog.getByRole('combobox', { name: /^Petty cash ledger/ }),
    ).toHaveValue(pettyCashLedger.name);

    await createDialog.getByLabel(/^Fund name/).fill('Head Office Petty Cash');
    const custodianInput = createDialog.getByRole('combobox', { name: /^Custodian/ });
    await custodianInput.click();
    await expect(
      appPage.getByRole('option', { name: `${custodian.code} · ${custodian.name}` }),
    ).toBeVisible();
    await expect(
      appPage.getByRole('option', { name: `${supplier.code} · ${supplier.name}` }),
    ).toHaveCount(0);
    await appPage.getByRole('option', { name: `${custodian.code} · ${custodian.name}` }).click();

    await createDialog.getByLabel(/^Authorized float \(₹\)/).fill('10000');
    await createDialog.getByRole('button', { name: 'Create petty cash fund' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Head Office Petty Cash' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Authorized float')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByLabel('Floats & replenishments')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Petty cash vouchers')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Count adjustments')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Custodian')).toContainText(
      `${custodian.code} · ${custodian.name}`,
    );
    await expect(appPage.getByLabel('Petty cash ledger')).toContainText(pettyCashLedger.name);
    await expect(appPage.getByLabel('Imprest top-up needed')).toHaveText(formatPaise(1_000_000));

    // Extract fundId from current URL so we can also confirm cashier read/access parity.
    const fundId = appPage.url().split('/petty-cash/')[1]?.split(/[?#]/)[0] ?? '';
    expect(fundId.length).toBeGreaterThan(0);
    const cashierReadRes = await cashierApi.get(`/api/c/${company.id}/petty-cash/${fundId}`);
    expect(cashierReadRes.status()).toBe(200);

    // 2. Ex 6 Step 1: Issue ₹10,000 initial float from Bank -> expected cash balance = ₹10,000.00.
    await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
    const floatDialog = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
    await expect(floatDialog).toBeVisible();
    await expect(floatDialog.getByRole('combobox', { name: 'Movement type' })).toHaveText(
      'Initial float',
    );
    await expect(floatDialog.getByLabel(/^Amount \(₹\)/)).toHaveValue('10000');
    await fillDate(floatDialog, appPage, /^Transfer date/, today);
    await floatDialog.getByRole('combobox', { name: /^Paid from/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await floatDialog.getByLabel('UTR / reference number').fill('UTR-FLOAT-10000');
    await floatDialog.getByRole('button', { name: 'Issue float' }).click();

    await expect(floatDialog).toBeHidden();
    await expect(appPage.getByLabel('Floats & replenishments')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByLabel('Imprest top-up needed')).toHaveText(formatPaise(0));

    // 3. Ex 6 Step 2: Record ₹5,000 replenishment -> expected cash balance = ₹15,000.00.
    await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
    const replenishDialog = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
    await expect(replenishDialog).toBeVisible();
    await expect(replenishDialog.getByRole('combobox', { name: 'Movement type' })).toHaveText(
      'Replenishment',
    );
    await fillDate(replenishDialog, appPage, /^Transfer date/, today);
    await replenishDialog.getByLabel(/^Amount \(₹\)/).fill('5000');
    await replenishDialog.getByRole('combobox', { name: /^Paid from/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await replenishDialog.getByLabel('UTR / reference number').fill('UTR-REPL-5000');
    await replenishDialog.getByRole('button', { name: 'Record replenishment' }).click();

    await expect(replenishDialog).toBeHidden();
    await expect(appPage.getByLabel('Floats & replenishments')).toHaveText(formatPaise(1_500_000));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_500_000));

    // 4. Ex 6 Step 3: Record petty cash vouchers totaling ₹3,200 (₹2,000 + ₹1,200).
    // Voucher 1: ₹2,000 with mapped category auto-filling ledger + project + site + department + receipt upload.
    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const voucherDialog1 = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await expect(voucherDialog1).toBeVisible();

    await fillDate(voucherDialog1, appPage, /^Voucher date/, today);
    await voucherDialog1.getByLabel(/^Amount \(₹\)/).fill('2000');

    await voucherDialog1.getByRole('combobox', { name: /^Expense category/ }).click();
    await appPage.getByRole('option', { name: suppliesCategory.name }).click();

    // Selecting the category auto-fills its mapped expense ledger and default dimensions.
    await expect(voucherDialog1.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      suppliesExpenseLedger.name,
    );
    await expect(voucherDialog1.getByRole('combobox', { name: /^Project/ })).toHaveValue(
      `${project.code} · ${project.name}`,
    );
    await expect(voucherDialog1.getByRole('combobox', { name: /^Site/ })).toHaveValue(
      `${site.code} · ${site.name}`,
    );
    await expect(voucherDialog1.getByRole('combobox', { name: /^Department/ })).toHaveValue(
      `${department.code} · ${department.name}`,
    );

    await voucherDialog1.getByLabel(/^Description/).fill('Safety gloves and marking chalk');
    await voucherDialog1.getByLabel(/^Payee/).fill(' Vishwakarma Hardware ');
    await voucherDialog1.getByLabel(/^Slip \/ reference no\./).fill('SLIP-001');
    await voucherDialog1.getByLabel('Receipt file').setInputFiles({
      name: 'gloves-cash-memo.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 petty cash voucher receipt'),
    });
    await expect(voucherDialog1.getByText('gloves-cash-memo.pdf')).toBeVisible();

    await voucherDialog1.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(voucherDialog1).toBeHidden();

    await expect(appPage.getByLabel('Petty cash vouchers')).toHaveText(formatPaise(200_000));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_300_000));

    // Verify receipt attachment was stored on PCV-00001.
    await appPage.getByRole('button', { name: 'Receipts for PCV-00001' }).click();
    const receiptsDialog = appPage.getByRole('dialog', { name: 'Receipts for PCV-00001' });
    await expect(receiptsDialog.getByText('gloves-cash-memo.pdf')).toBeVisible();
    await receiptsDialog.getByRole('button', { name: 'Close' }).click();
    await expect(receiptsDialog).toBeHidden();

    // Voucher 2: ₹1,200 recorded via UI -> total vouchers = ₹3,200, expected balance = ₹11,800 (Ex 6!).
    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const voucherDialog2 = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await expect(voucherDialog2).toBeVisible();

    await fillDate(voucherDialog2, appPage, /^Voucher date/, today);
    await voucherDialog2.getByLabel(/^Amount \(₹\)/).fill('1200');
    await voucherDialog2.getByRole('combobox', { name: /^Expense category/ }).click();
    await appPage.getByRole('option', { name: refreshmentsCategory.name }).click();
    await expect(voucherDialog2.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      refreshmentsExpenseLedger.name,
    );
    await voucherDialog2.getByLabel(/^Description/).fill('Site review meeting refreshments');
    await voucherDialog2.getByLabel(/^Payee/).fill('Ganesh Tea Stall');
    await voucherDialog2.getByLabel(/^Slip \/ reference no\./).fill('SLIP-002');
    await voucherDialog2.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(voucherDialog2).toBeHidden();

    // Ex 6 verification: ₹10,000 + ₹5,000 − ₹3,200 = ₹11,800.00 expected!
    await expect(appPage.getByLabel('Floats & replenishments')).toHaveText(formatPaise(1_500_000));
    await expect(appPage.getByLabel('Petty cash vouchers')).toHaveText(formatPaise(320_000));
    await expect(appPage.getByLabel('Count adjustments')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_180_000));

    const txGrid = appPage.getByRole('grid', { name: 'Petty cash transactions' });
    await expect(txGrid.getByRole('row', { name: /PC-TOP-00001/ })).toContainText(
      formatPaise(1_000_000),
    );
    await expect(txGrid.getByRole('row', { name: /PC-TOP-00002/ })).toContainText(
      formatPaise(500_000),
    );
    await expect(txGrid.getByRole('row', { name: /PCV-00001/ })).toContainText(
      formatPaise(200_000),
    );
    await expect(txGrid.getByRole('row', { name: /PCV-00002/ })).toContainText(
      formatPaise(120_000),
    );

    // Confirm cashier role can also validate/post petty cash movements when needed (excess cash check rejects > available).
    const overSpendRes = await cashierApi.post(`/api/c/${company.id}/petty-cash/${fundId}/vouchers`, {
      data: {
        entryDate: today,
        categoryId: suppliesCategory.id,
        expenseLedgerId: suppliesExpenseLedger.id,
        amountPaise: 1_500_000,
        description: 'Exceeds available cash',
      } satisfies Partial<PettyCashEntry> & Record<string, unknown>,
    });
    expect(overSpendRes.status()).toBe(400);

    // 5. Ex 6 Step 4: Reconcile physical cash count against ₹11,800.00 expected and post difference.
    await appPage.getByRole('button', { name: 'Reconcile cash count' }).click();
    const reconcileDialog = appPage.getByRole('dialog', { name: 'Reconcile cash count' });
    await expect(reconcileDialog).toBeVisible();

    await expect(reconcileDialog.getByLabel('Dialog expected cash balance')).toHaveText(
      formatPaise(1_180_000),
    );

    await fillDate(reconcileDialog, appPage, /^Count date/, today);
    await reconcileDialog.getByLabel(/^Physical cash counted \(₹\)/).fill('11650');

    await expect(reconcileDialog.getByLabel('Dialog cash difference')).toHaveText(
      `−${formatPaise(15_000)} (Shortage)`,
    );
    await expect(reconcileDialog.getByLabel('Cash count difference summary')).toContainText(
      `Shortage of ${formatPaise(15_000)}`,
    );

    // Submitting a non-zero difference without selecting an adjustment ledger is blocked.
    await reconcileDialog.getByRole('button', { name: 'Record cash count' }).click();
    await expect(
      reconcileDialog.getByText('Choose an expense ledger to post the cash shortage.'),
    ).toBeVisible();

    await reconcileDialog.getByRole('combobox', { name: /^Adjustment ledger/ }).click();
    await appPage.getByRole('option', { name: shortageExpenseLedger.name }).click();
    await reconcileDialog
      .getByLabel(/^Notes/)
      .fill('Physical cash box count — ₹150 coin discrepancy');

    await reconcileDialog.getByRole('button', { name: 'Record cash count' }).click();
    await expect(reconcileDialog).toBeHidden();

    // Cash-count reconciliations tab shows PCR-00001 with Expected ₹11,800, Counted ₹11,650, Difference −₹150, Shortage, and posted AJ/... voucher.
    const recGrid = appPage.getByRole('grid', { name: 'Cash-count reconciliations' });
    const recRow = recGrid.getByRole('row', { name: /PCR-00001/ });
    await expect(recRow).toContainText(formatPaise(1_180_000));
    await expect(recRow).toContainText(formatPaise(1_165_000));
    await expect(recRow).toContainText(`−${formatPaise(15_000)}`);
    await expect(recRow).toContainText('Shortage');
    await expect(recRow).toContainText(shortageExpenseLedger.name);

    const ajVoucherLink = recRow.getByRole('link', { name: /^AJ\// });
    await expect(ajVoucherLink).toBeVisible();
    const ajVoucherNumber = (await ajVoucherLink.textContent())?.trim() ?? '';
    expect(ajVoucherNumber).toMatch(/^AJ\//);

    // Fund breakdown now reflects the −₹150.00 count adjustment and ₹11,650.00 book/expected cash balance.
    await expect(appPage.getByLabel('Count adjustments')).toHaveText(`−${formatPaise(15_000)}`);
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(1_165_000));
    await expect(appPage.getByLabel('Last reconciled')).toContainText(
      `${formatPaise(1_165_000)} counted`,
    );

    // Petty cash register reflects the fund's custodian, float, and reconciled ₹11,650.00 balance.
    await appPage.getByRole('button', { name: 'All petty cash funds' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Petty cash' })).toBeVisible();
    await expect(appPage.getByLabel('Active petty cash funds')).toHaveText('1');
    await expect(appPage.getByLabel('Total authorized float')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByLabel('Total expected cash')).toHaveText(formatPaise(1_165_000));

    const fundsGrid = appPage.getByRole('grid', { name: 'Petty cash funds' });
    const fundRow = fundsGrid.getByRole('row', { name: /Head Office Petty Cash/ });
    await expect(fundRow).toContainText(`${custodian.code} · ${custodian.name}`);
    await expect(fundRow).toContainText(formatPaise(1_000_000));
    await expect(fundRow).toContainText(formatPaise(1_165_000));

    // Accounting ledgers match every movement and the posted AJ/... shortage adjustment.
    await openLedger(appPage, company, pettyCashLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(1_165_000, formatPaise),
    );
    await expect(appPage.getByText(ajVoucherNumber)).toBeVisible();

    await openLedger(appPage, company, shortageExpenseLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(15_000, formatPaise),
    );
    await expect(appPage.getByText(ajVoucherNumber)).toBeVisible();

    await openLedger(appPage, company, suppliesExpenseLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(200_000, formatPaise),
    );

    await openLedger(appPage, company, refreshmentsExpenseLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(120_000, formatPaise),
    );

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(-1_500_000, formatPaise),
    );
  });
});
