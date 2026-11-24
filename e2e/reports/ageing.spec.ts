import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatPaise,
  previousFinancialYear,
  todayInIndia,
  type AgeingReport,
  type Bill,
  type Company,
  type FinancialYear,
  type Invoice,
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

async function openAgeing(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: 'Ageing reports', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ageing reports' })).toBeVisible();
}

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${field}`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** Types a dd/mm/yyyy date into an MUI date field. */
async function typeDate(page: Page, label: string, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);
const cellMoney = (amountRupees: number) => (amountRupees ? rupees(amountRupees) : '');

const shiftDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

async function expectBucketTotals(
  page: Page,
  [current, d1To30, d31To60, d61To90, over90, total]: [
    number,
    number,
    number,
    number,
    number,
    number,
  ],
) {
  const cells = page
    .getByRole('table', { name: 'Ageing bucket totals' })
    .locator('tbody tr')
    .first()
    .getByRole('cell');
  await expect(cells.nth(0)).toHaveText(rupees(current));
  await expect(cells.nth(1)).toHaveText(rupees(d1To30));
  await expect(cells.nth(2)).toHaveText(rupees(d31To60));
  await expect(cells.nth(3)).toHaveText(rupees(d61To90));
  await expect(cells.nth(4)).toHaveText(rupees(over90));
  await expect(cells.nth(5)).toHaveText(rupees(total));
}

async function expectPartyRow(
  page: Page,
  gridName: string,
  partyName: string,
  count: number,
  [current, d1To30, d31To60, d61To90, over90, total]: [
    number,
    number,
    number,
    number,
    number,
    number,
  ],
) {
  const cells = page
    .getByRole('grid', { name: gridName })
    .getByRole('row', { name: new RegExp(partyName) })
    .getByRole('gridcell');
  await expect(cells.nth(2)).toHaveText(String(count));
  await expect(cells.nth(3)).toHaveText(cellMoney(current));
  await expect(cells.nth(4)).toHaveText(cellMoney(d1To30));
  await expect(cells.nth(5)).toHaveText(cellMoney(d31To60));
  await expect(cells.nth(6)).toHaveText(cellMoney(d61To90));
  await expect(cells.nth(7)).toHaveText(cellMoney(over90));
  await expect(cells.nth(8)).toHaveText(rupees(total));
}

test.describe('F2.17 AP and AR ageing reports', () => {
  test.skip(({ target }) => target !== 'web', 'Ageing reports are verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 90_000 });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let otherCompany: Company;
  let accountant: TestUser;
  let towerA: Project;
  let bridgeB: Project;
  let materials: Ledger;
  let creditors: Ledger;
  let tdsPayable: Ledger;
  let bank: Ledger;
  let revenue: Ledger;
  let salesReturns: Ledger;
  let debtors: Ledger;
  let retentionAsset: Ledger;
  let steelSupplier: Party;
  let plumbingContractor: Party;
  let shreeCustomer: Party;
  let metroClient: Party;
  let billCurrent: Bill;
  let bill1To30: Bill;
  let bill31To60: Bill;
  let bill61To90: Bill;
  let billOver90: Bill;
  let billPaid: Bill;
  let draftBillNumber: string;
  let invCurrent: Invoice;
  let inv1To30: Invoice;
  let inv31To60: Invoice;
  let inv61To90: Invoice;
  let invOver90: Invoice;
  let draftInvoice: Invoice;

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

    const owner = createUser('ageing-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Ageing Reports');
    otherCompany = await createCompanyViaApi(ownerApi, 'Ageing Other');

    accountant = createUser('ageing-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(accountant.email, otherCompany.code, 'accountant');
    const approver = createUser('ageing-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    // Ensure invoice dates up to 110 days before today fall inside an open financial year.
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const currentYear = currentPeriod(years, today)!.year;
    if (shiftDays(today, -110) < currentYear.startDate) {
      const prev = previousFinancialYear(currentYear.startDate);
      const fyRes = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
        data: { label: prev.label, startDate: prev.from, endDate: prev.to },
      });
      expect(fyRes.status()).toBe(201);
    }

    const createProject = async (code: string, name: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/projects`, {
        data: { code, name },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Project;
    };
    [towerA, bridgeB] = await Promise.all([
      createProject(`TWR-${randomDigits(4)}`, 'Tower A Residential'),
      createProject(`BRG-${randomDigits(4)}`, 'Bridge B Flyover'),
    ]);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    [materials, creditors, tdsPayable, bank, revenue, salesReturns, debtors, retentionAsset] =
      await Promise.all([
        createLedger('Site materials', 'expense'),
        createLedger('Sundry creditors', 'liability'),
        createLedger('TDS 194C payable', 'liability'),
        createLedger('SBI current account', 'asset'),
        createLedger('Contract revenue', 'income'),
        createLedger('Billing adjustments', 'income'),
        createLedger('Sundry debtors', 'asset'),
        createLedger('Retention receivable', 'asset'),
      ]);

    const createParty = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    [steelSupplier, plumbingContractor, shreeCustomer, metroClient] = await Promise.all([
      createParty('SUP-STL', 'Bharat Steel Suppliers', 'supplier'),
      createParty('SUB-PLB', 'Patil Plumbing Works', 'subcontractor'),
      createParty('CUS-SHR', 'Shree Developers', 'customer'),
      createParty('CUS-MTR', 'Metro Rail Corp', 'customer'),
    ]);

    const postBill = async (input: {
      party: Party;
      invoiceNumber: string;
      invoiceDate: string;
      dueDate: string;
      lines: { amountRupees: number; projectId: string | null }[];
      tdsSection?: string | null;
      tdsRateBp?: number;
    }) => {
      const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: input.party.id,
          supplierInvoiceNumber: input.invoiceNumber,
          invoiceDate: input.invoiceDate,
          dueDate: input.dueDate,
          narration: '',
          tdsSection: input.tdsSection ?? null,
          tdsRateBp: input.tdsRateBp ?? 0,
          lines: input.lines.map((line, index) => ({
            description: `Work item ${index + 1}`,
            ledgerId: materials.id,
            quantityMilli: 1000,
            ratePaise: line.amountRupees * 100,
            taxRate: 0,
            projectId: line.projectId,
          })),
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const draft = (await created.json()) as Bill;
      const submitted = (await (
        await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/submit`)
      ).json()) as Bill;
      const approved = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status()).toBe(200);
      const posted = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
        data: {
          payableLedgerId: creditors.id,
          taxLedgerId: null,
          tdsLedgerId: input.tdsSection ? tdsPayable.id : null,
        },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Bill;
    };

    // AP sample bills across all five ageing buckets:
    billCurrent = await postBill({
      party: steelSupplier,
      invoiceNumber: `STL-CUR-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -5),
      dueDate: shiftDays(today, 10),
      lines: [{ amountRupees: 15_000, projectId: towerA.id }],
    });

    // ₹50,000 less 2% TDS (₹1,000) = ₹49,000 net; ₹19,000 paid below leaves ₹30,000 in 1–30 days.
    bill1To30 = await postBill({
      party: steelSupplier,
      invoiceNumber: `STL-15D-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -25),
      dueDate: shiftDays(today, -15),
      tdsSection: '194C',
      tdsRateBp: 200,
      lines: [{ amountRupees: 50_000, projectId: towerA.id }],
    });

    // Multi-project bill in 31–60 days: ₹25,000 on Tower A + ₹15,000 on Bridge B = ₹40,000.
    bill31To60 = await postBill({
      party: plumbingContractor,
      invoiceNumber: `PLB-45D-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -55),
      dueDate: shiftDays(today, -45),
      lines: [
        { amountRupees: 25_000, projectId: towerA.id },
        { amountRupees: 15_000, projectId: bridgeB.id },
      ],
    });

    bill61To90 = await postBill({
      party: plumbingContractor,
      invoiceNumber: `PLB-75D-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -85),
      dueDate: shiftDays(today, -75),
      lines: [{ amountRupees: 60_000, projectId: bridgeB.id }],
    });

    billOver90 = await postBill({
      party: steelSupplier,
      invoiceNumber: `STL-100D-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -105),
      dueDate: shiftDays(today, -100),
      lines: [{ amountRupees: 80_000, projectId: bridgeB.id }],
    });

    billPaid = await postBill({
      party: steelSupplier,
      invoiceNumber: `STL-PAID-${randomDigits(4)}`,
      invoiceDate: shiftDays(today, -20),
      dueDate: shiftDays(today, -10),
      lines: [{ amountRupees: 12_000, projectId: towerA.id }],
    });

    const payRes = await accountantApi.post(`/api/c/${company.id}/payments`, {
      data: {
        partyId: steelSupplier.id,
        paymentDate: today,
        mode: 'bank_transfer',
        reference: 'UTR-AGEING-1',
        paidFromLedgerId: bank.id,
        narration: '',
        allocations: [
          { billId: bill1To30.id, amountPaise: 19_000 * 100 },
          { billId: billPaid.id, amountPaise: 12_000 * 100 },
        ],
      },
    });
    expect(payRes.status(), await payRes.text()).toBe(201);

    // Unposted draft bill must never appear in ageing.
    draftBillNumber = `STL-DRAFT-${randomDigits(4)}`;
    const draftBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: steelSupplier.id,
        supplierInvoiceNumber: draftBillNumber,
        invoiceDate: today,
        dueDate: today,
        narration: '',
        lines: [
          {
            description: 'Unapproved delivery',
            ledgerId: materials.id,
            quantityMilli: 1000,
            ratePaise: 99_000 * 100,
            taxRate: 0,
            projectId: towerA.id,
          },
        ],
      },
    });
    expect(draftBillRes.status()).toBe(201);

    const postInvoice = async (input: {
      party: Party;
      invoiceDate: string;
      dueDate: string;
      projectId: string | null;
      amountRupees: number;
      retentionRateBp?: number;
      retentionReleaseDate?: string | null;
    }) => {
      const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
        data: {
          partyId: input.party.id,
          invoiceDate: input.invoiceDate,
          dueDate: input.dueDate,
          projectId: input.projectId,
          siteId: null,
          placeOfSupply: '27',
          narration: '',
          retentionRateBp: input.retentionRateBp ?? 0,
          retentionReleaseDate: input.retentionReleaseDate ?? null,
          lines: [
            {
              description: 'RA civil works',
              ledgerId: revenue.id,
              quantityMilli: 1000,
              ratePaise: input.amountRupees * 100,
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const draft = (await created.json()) as Invoice;
      const submitted = (await (
        await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/submit`)
      ).json()) as Invoice;
      const approved = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status()).toBe(200);
      const posted = await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/post`, {
        data: {
          receivableLedgerId: debtors.id,
          taxLedgerId: null,
          retentionLedgerId: input.retentionRateBp ? retentionAsset.id : null,
        },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Invoice;
    };

    // AR sample invoices across all five ageing buckets:
    // ₹1,00,000 with 10% retention held back -> ₹90,000 collectable due today (Current).
    invCurrent = await postInvoice({
      party: shreeCustomer,
      invoiceDate: shiftDays(today, -7),
      dueDate: today,
      projectId: towerA.id,
      amountRupees: 100_000,
      retentionRateBp: 1000,
      retentionReleaseDate: shiftDays(today, 90),
    });

    // ₹1,50,000 less ₹30,000 credit note less ₹20,000 partial receipt = ₹1,00,000 in 1–30 days.
    inv1To30 = await postInvoice({
      party: shreeCustomer,
      invoiceDate: shiftDays(today, -30),
      dueDate: shiftDays(today, -20),
      projectId: towerA.id,
      amountRupees: 150_000,
    });

    const cnRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${inv1To30.id}/credit-notes`,
      {
        data: {
          noteDate: shiftDays(today, -10),
          reason: 'Rate adjustment',
          returnLedgerId: salesReturns.id,
          amountPaise: 30_000 * 100,
          taxRate: 0,
          taxLedgerId: null,
        },
      },
    );
    expect(cnRes.status(), await cnRes.text()).toBe(201);

    const rcptRes = await accountantApi.post(`/api/c/${company.id}/receipts`, {
      data: {
        partyId: shreeCustomer.id,
        receiptDate: today,
        mode: 'bank_transfer',
        reference: 'NEFT-SHR-01',
        receivedIntoLedgerId: bank.id,
        receivableLedgerId: null,
        narration: '',
        amountPaise: 20_000 * 100,
        allocations: [{ invoiceId: inv1To30.id, amountPaise: 20_000 * 100 }],
      },
    });
    expect(rcptRes.status(), await rcptRes.text()).toBe(201);

    inv31To60 = await postInvoice({
      party: metroClient,
      invoiceDate: shiftDays(today, -60),
      dueDate: shiftDays(today, -50),
      projectId: bridgeB.id,
      amountRupees: 75_000,
    });

    inv61To90 = await postInvoice({
      party: metroClient,
      invoiceDate: shiftDays(today, -90),
      dueDate: shiftDays(today, -80),
      projectId: bridgeB.id,
      amountRupees: 120_000,
    });

    invOver90 = await postInvoice({
      party: shreeCustomer,
      invoiceDate: shiftDays(today, -105),
      dueDate: shiftDays(today, -95),
      projectId: bridgeB.id,
      amountRupees: 200_000,
    });

    // Unposted draft invoice must never appear in ageing.
    const draftInvRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: metroClient.id,
        invoiceDate: today,
        dueDate: today,
        projectId: bridgeB.id,
        siteId: null,
        placeOfSupply: '27',
        narration: '',
        lines: [
          {
            description: 'Draft RA bill',
            ledgerId: revenue.id,
            quantityMilli: 1000,
            ratePaise: 500_000 * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(draftInvRes.status()).toBe(201);
    draftInvoice = (await draftInvRes.json()) as Invoice;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('sample bills and invoices land in the right ageing buckets by party', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openAgeing(appPage, company);

    const summary = appPage.getByRole('region', { name: 'Ageing summary' });

    // --- Payables ageing (AP) ---
    await expect(summary.getByLabel('Total payable')).toHaveText(rupees(225_000));
    await expect(summary.getByLabel('Current')).toHaveText(rupees(15_000));
    await expect(summary.getByLabel('Overdue')).toHaveText(rupees(210_000));
    await expectBucketTotals(appPage, [15_000, 30_000, 40_000, 60_000, 80_000, 225_000]);

    await expectPartyRow(
      appPage,
      'Payables ageing by party',
      'Bharat Steel Suppliers',
      3,
      [15_000, 30_000, 0, 0, 80_000, 125_000],
    );
    await expectPartyRow(
      appPage,
      'Payables ageing by party',
      'Patil Plumbing Works',
      2,
      [0, 0, 40_000, 60_000, 0, 100_000],
    );

    const openBills = appPage.getByRole('grid', { name: 'Open bills' });
    await expect(
      openBills.getByRole('row', { name: new RegExp(billCurrent.supplierInvoiceNumber) }),
    ).toContainText('Current');
    await expect(
      openBills.getByRole('row', { name: new RegExp(bill1To30.supplierInvoiceNumber) }),
    ).toContainText('1–30 days');
    await expect(
      openBills.getByRole('row', { name: new RegExp(bill31To60.supplierInvoiceNumber) }),
    ).toContainText('31–60 days');
    await expect(
      openBills.getByRole('row', { name: new RegExp(bill61To90.supplierInvoiceNumber) }),
    ).toContainText('61–90 days');
    await expect(
      openBills.getByRole('row', { name: new RegExp(billOver90.supplierInvoiceNumber) }),
    ).toContainText('90+ days');
    await expect(openBills).not.toContainText(billPaid.supplierInvoiceNumber);
    await expect(openBills).not.toContainText(draftBillNumber);

    // Advancing "As at" by 20 days moves the +10d bill (₹15,000) and -15d bill (₹30,000):
    // +10d becomes 10 days overdue (1–30), -15d becomes 35 days overdue (31–60),
    // -45d becomes 65 days overdue (61–90), -75d becomes 95 days overdue (90+).
    await typeDate(appPage, 'As at', shiftDays(today, 20));
    await expectBucketTotals(appPage, [0, 15_000, 30_000, 40_000, 140_000, 225_000]);
    await typeDate(appPage, 'As at', today);
    await expectBucketTotals(appPage, [15_000, 30_000, 40_000, 60_000, 80_000, 225_000]);

    // --- Receivables ageing (AR) ---
    await appPage.getByRole('tab', { name: 'Receivables ageing (AR)' }).click();
    await expect(summary.getByLabel('Total receivable')).toHaveText(rupees(585_000));
    await expect(summary.getByLabel('Current')).toHaveText(rupees(90_000));
    await expect(summary.getByLabel('Overdue')).toHaveText(rupees(495_000));
    await expectBucketTotals(appPage, [90_000, 100_000, 75_000, 120_000, 200_000, 585_000]);

    await expectPartyRow(
      appPage,
      'Receivables ageing by party',
      'Shree Developers',
      3,
      [90_000, 100_000, 0, 0, 200_000, 390_000],
    );
    await expectPartyRow(
      appPage,
      'Receivables ageing by party',
      'Metro Rail Corp',
      2,
      [0, 0, 75_000, 120_000, 0, 195_000],
    );

    const openInvoices = appPage.getByRole('grid', { name: 'Open invoices' });
    await expect(
      openInvoices.getByRole('row', { name: new RegExp(invCurrent.invoiceNumber) }),
    ).toContainText('Current');
    await expect(
      openInvoices.getByRole('row', { name: new RegExp(inv1To30.invoiceNumber) }),
    ).toContainText('1–30 days');
    await expect(
      openInvoices.getByRole('row', { name: new RegExp(inv31To60.invoiceNumber) }),
    ).toContainText('31–60 days');
    await expect(
      openInvoices.getByRole('row', { name: new RegExp(inv61To90.invoiceNumber) }),
    ).toContainText('61–90 days');
    await expect(
      openInvoices.getByRole('row', { name: new RegExp(invOver90.invoiceNumber) }),
    ).toContainText('90+ days');
    await expect(openInvoices).not.toContainText(draftInvoice.invoiceNumber);

    // Clicking a party row filters to that customer; clicking an open invoice drills into it.
    await appPage
      .getByRole('grid', { name: 'Receivables ageing by party' })
      .getByRole('row', { name: /Metro Rail Corp/ })
      .click();
    await expect(summary.getByLabel('Total receivable')).toHaveText(rupees(195_000));
    await expect(openInvoices.getByRole('row')).toHaveCount(3);
    await openInvoices.getByRole('row', { name: new RegExp(inv31To60.invoiceNumber) }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${inv31To60.invoiceNumber}` }),
    ).toBeVisible();
  });

  test('filtering by project scopes payables and receivables ageing', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openAgeing(appPage, company);

    const towerLabel = `${towerA.code} — ${towerA.name}`;
    const bridgeLabel = `${bridgeB.code} — ${bridgeB.name}`;

    // Filter to Tower A: includes single-project bills/invoices + Tower A's ₹25,000 share of multi-project bill.
    await choose(appPage, 'Project', towerLabel);
    await expect(appPage.getByLabel('Report scope')).toContainText(towerLabel);
    await expectBucketTotals(appPage, [15_000, 30_000, 25_000, 0, 0, 70_000]);
    await expectPartyRow(
      appPage,
      'Payables ageing by party',
      'Bharat Steel Suppliers',
      2,
      [15_000, 30_000, 0, 0, 0, 45_000],
    );
    await expectPartyRow(
      appPage,
      'Payables ageing by party',
      'Patil Plumbing Works',
      1,
      [0, 0, 25_000, 0, 0, 25_000],
    );

    await appPage.getByRole('tab', { name: 'Receivables ageing (AR)' }).click();
    await expectBucketTotals(appPage, [90_000, 100_000, 0, 0, 0, 190_000]);
    await expectPartyRow(
      appPage,
      'Receivables ageing by party',
      'Shree Developers',
      2,
      [90_000, 100_000, 0, 0, 0, 190_000],
    );
    await expect(
      appPage
        .getByRole('grid', { name: 'Receivables ageing by party' })
        .getByRole('row', { name: /Metro Rail Corp/ }),
    ).toHaveCount(0);

    // Filter to Bridge B: shows Bridge B's AR invoices and Bridge B's AP bills (including ₹15,000 share of split bill).
    await choose(appPage, 'Project', bridgeLabel);
    await expect(appPage.getByLabel('Report scope')).toContainText(bridgeLabel);
    await expectBucketTotals(appPage, [0, 0, 75_000, 120_000, 200_000, 395_000]);

    await appPage.getByRole('tab', { name: 'Payables ageing (AP)' }).click();
    await expectBucketTotals(appPage, [0, 0, 15_000, 60_000, 80_000, 155_000]);

    // API agrees with the UI for project-filtered ageing.
    const apiReport = (await (
      await accountantApi.get(`/api/c/${company.id}/ageing?projectId=${towerA.id}`)
    ).json()) as AgeingReport;
    expect(apiReport.payables.totals.totalPaise).toBe(70_000 * 100);
    expect(apiReport.receivables.totals.totalPaise).toBe(190_000 * 100);

    // Switching to another company stays on Ageing reports and isolates company data.
    await appPage.getByRole('combobox', { name: 'Current company' }).click();
    await appPage.getByRole('option', { name: otherCompany.legalName }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ageing reports' })).toBeVisible();
    await expectBucketTotals(appPage, [0, 0, 0, 0, 0, 0]);
    await expect(appPage.getByRole('grid', { name: 'Payables ageing by party' })).toContainText(
      'No open bills match these filters.',
    );
  });
});
