import { readFile } from 'node:fs/promises';
import type { APIRequestContext } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type Ledger,
  type Party,
  type PartyLedger,
  type ProjectDetail,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanySection, signInUi } from '../support/ui';

test.describe('F2.04 Party ledger with separate payables and receivables', () => {
  test.skip(({ target }) => target !== 'web', 'The party ledger is verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let contractor: Party;
  const ledgers: Record<string, Ledger> = {};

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
    ownerApi = await login(createUser('pled-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Party ledger');
    accountant = createUser('pled-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    for (const [key, name, nature] of [
      ['charges', 'Subcontract charges', 'expense'],
      ['payables', 'Subcontractor payables', 'liability'],
      ['recoverable', 'Material recoverable from contractors', 'asset'],
      ['stores', 'Site stores', 'asset'],
    ] as const) {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      ledgers[key] = (await response.json()) as Ledger;
    }
    const created = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUB-RCC', name: 'Sai RCC Contractors', type: 'subcontractor' },
    });
    expect(created.status()).toBe(201);
    contractor = (await created.json()) as Party;

    const voucher = async (
      narration: string,
      lines: { ledger: Ledger; debit?: number; credit?: number; party?: boolean }[],
      post = true,
    ) => {
      const response = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: todayInIndia(),
          narration,
          lines: lines.map((line) => ({
            ledgerId: line.ledger.id,
            debitPaise: line.debit ?? 0,
            creditPaise: line.credit ?? 0,
            partyId: line.party ? contractor.id : null,
          })),
        },
      });
      expect(response.status()).toBe(201);
      const draft = (await response.json()) as Voucher;
      if (post) {
        const posted = await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`);
        expect(posted.ok()).toBe(true);
      }
    };
    // Ex 2: the contractor bills ₹80,000 for work done ...
    await voucher('RCC work bill for slab 3', [
      { ledger: ledgers.charges!, debit: 8_000_000 },
      { ledger: ledgers.payables!, credit: 8_000_000, party: true },
    ]);
    // ... and owes ₹25,000 for cement issued from site stores.
    await voucher('Cement issued to contractor', [
      { ledger: ledgers.recoverable!, debit: 2_500_000, party: true },
      { ledger: ledgers.stores!, credit: 2_500_000 },
    ]);
    // A draft does not count until it is posted.
    await voucher(
      'Draft extra bill',
      [
        { ledger: ledgers.charges!, debit: 1_000_000 },
        { ledger: ledgers.payables!, credit: 1_000_000, party: true },
      ],
      false,
    );
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('Ex 2: the contractor shows ₹80,000 payable and ₹25,000 receivable, not ₹55,000', async ({
    appPage,
  }) => {
    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: /^SUB-RCC/ })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: contractor.name })).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(section.getByLabel('Payable to party')).toHaveText(formatPaise(8_000_000));
    await expect(section.getByLabel('Receivable from party')).toHaveText(formatPaise(2_500_000));
    await expect(section).not.toContainText(formatPaise(5_500_000));

    const grid = section.getByRole('grid', { name: 'Party transactions' });
    await expect(grid.getByRole('columnheader')).toHaveText([
      'Date',
      'Project name',
      'Type',
      'Type of work',
      'Number of workers',
      'Account',
      'Narration',
      'Debit',
      'Credit',
    ]);
    await expect(grid.getByRole('columnheader', { name: 'Voucher' })).toHaveCount(0);
    await expect(grid.getByRole('columnheader', { name: 'Ledger' })).toHaveCount(0);
    await expect(grid.getByRole('row')).toHaveCount(3);
    const bill = grid.getByRole('row', { name: /RCC work bill/ });
    await expect(bill).toContainText('Payable');
    await expect(bill).toContainText(formatPaise(8_000_000));
    const cement = grid.getByRole('row', { name: /Cement issued/ });
    await expect(cement).toContainText('Receivable');
    await expect(grid).not.toContainText('Draft extra bill');

    // Opening an entry shows its voucher.
    await bill.click();
    await expect(appPage.getByLabel('Status')).toHaveText('Confirmed');
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      'RCC work bill for slab 3',
    );

    const ledger = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${contractor.id}/ledger`)
    ).json()) as PartyLedger;
    expect([ledger.payablePaise, ledger.receivablePaise]).toEqual([8_000_000, 2_500_000]);
  });

  test('shows project name, type of work, and number of workers for a posted labour contractor bill', async ({
    appPage,
  }) => {
    const today = todayInIndia();
    const partyRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'LC-POL',
        name: 'Anand Marble Polishers',
        type: 'labour_contractor',
      },
    });
    expect(partyRes.status()).toBe(201);
    const labourContractor = (await partyRes.json()) as Party;

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PRJ-${randomDigits(4)}`,
        name: 'Skyline Residency',
        status: 'active',
        sites: [{ code: 'BLKA', name: 'Block A', status: 'active' }],
      },
    });
    expect(projectRes.status()).toBe(201);
    const project = (await projectRes.json()) as ProjectDetail;

    const attBillRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${project.id}/attendance/with-bills`,
      {
        data: {
          invoiceDate: today,
          dueDate: today,
          entries: [
            {
              siteId: project.sites[0]!.id,
              contractorId: labourContractor.id,
              workDate: today,
              activity: 'Polishing',
              workers: 6,
              hoursCenti: 4800,
              notes: 'Floor polishing',
              isBillable: false,
              pricingMode: 'per_day',
              ratePaise: 90_000,
              supplierInvoiceNumber: `LAB-${randomDigits(4)}`,
              ledgerId: ledgers.charges!.id,
            },
          ],
        },
      },
    );
    expect(attBillRes.status()).toBe(201);
    const { bills: createdBills } = (await attBillRes.json()) as { bills: Bill[] };
    const draftBill = createdBills[0]!;

    const postedRes = await accountantApi.post(`/api/c/${company.id}/bills/${draftBill.id}/post`, {
      data: { payableLedgerId: ledgers.payables!.id, taxLedgerId: null },
    });
    expect(postedRes.status()).toBe(200);
    expect(((await postedRes.json()) as Bill).status).toBe('posted');

    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: /^LC-POL/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: labourContractor.name }),
    ).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Party ledger' });
    const grid = section.getByRole('grid', { name: 'Party transactions' });
    const row = grid.getByRole('row', { name: /Skyline Residency/ });
    await expect(row).toContainText('Polishing');
    await expect(row).toContainText('6');
    await expect(row).toContainText('Payable');
    await expect(row).toContainText(formatPaise(540_000));

    const ledger = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${labourContractor.id}/ledger`)
    ).json()) as PartyLedger;
    expect(ledger.entries).toHaveLength(1);
    expect(ledger.entries[0]).toMatchObject({
      projectName: 'Skyline Residency',
      workType: 'Polishing',
      workers: 6,
      side: 'payable',
      creditPaise: 540_000,
    });
  });

  test('prints and downloads PDF of the party ledger with debit, credit, and totals', async ({
    appPage,
  }) => {
    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: /^SUB-RCC/ })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: contractor.name })).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(section.getByLabel('Total debit')).toHaveText(formatPaise(2_500_000));
    await expect(section.getByLabel('Total credit')).toHaveText(formatPaise(8_000_000));
    await expect(section.getByLabel('Payable to party')).toHaveText(formatPaise(8_000_000));
    await expect(section.getByLabel('Receivable from party')).toHaveText(formatPaise(2_500_000));

    const printOpenBtn = section.getByRole('button', { name: 'Print / PDF' });
    await expect(printOpenBtn).toBeVisible();
    await printOpenBtn.click();

    const dialog = appPage.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(contractor.name);
    await expect(dialog).not.toContainText(formatPaise(5_500_000));

    const entriesTable = dialog.getByRole('table', { name: 'Party ledger print entries' });
    await expect(entriesTable).toContainText('RCC work bill for slab 3');
    await expect(entriesTable).toContainText('Cement issued to contractor');
    await expect(entriesTable).toContainText(formatPaise(2_500_000));
    await expect(entriesTable).toContainText(formatPaise(8_000_000));
    const footerRow = entriesTable.locator('tfoot tr');
    await expect(footerRow).toContainText('Total (2 entries)');
    await expect(footerRow).toContainText(formatPaise(2_500_000));
    await expect(footerRow).toContainText(formatPaise(8_000_000));

    const totalsTable = dialog.getByRole('table', { name: 'Party ledger print totals' });
    await expect(totalsTable).toContainText('Total debit');
    await expect(totalsTable).toContainText('Total credit');
    await expect(totalsTable).toContainText('Payable to party');
    await expect(totalsTable).toContainText('Receivable from party');
    await expect(totalsTable).toContainText(formatPaise(2_500_000));
    await expect(totalsTable).toContainText(formatPaise(8_000_000));

    await appPage.evaluate(() => {
      const w = window as unknown as {
        __origPrint?: () => void;
        __printCalls?: number;
      };
      w.__origPrint = window.print;
      w.__printCalls = 0;
      window.print = () => {
        w.__printCalls = (w.__printCalls ?? 0) + 1;
      };
    });
    await dialog.getByRole('button', { name: 'Print', exact: true }).click();
    const printCalls = await appPage.evaluate(() => {
      const w = window as unknown as {
        __origPrint?: () => void;
        __printCalls?: number;
      };
      const count = w.__printCalls ?? 0;
      if (w.__origPrint) {
        window.print = w.__origPrint;
      }
      return count;
    });
    expect(printCalls).toBe(1);

    const pdfDownloading = appPage.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download PDF' }).click();
    const pdfDownload = await pdfDownloading;
    expect(pdfDownload.suggestedFilename()).toMatch(/^party-ledger-.*\.pdf$/);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const pdfText = (await readFile(pdfPath!)).toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain(contractor.name);
    expect(pdfText).toContain('25,000.00');
    expect(pdfText).toContain('80,000.00');

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('filters and sorts party ledger entries by project and exports filtered PDF', async ({
    appPage,
  }) => {
    const today = todayInIndia();
    const partyRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUB-PRJ',
        name: 'Project Filter Builders',
        type: 'subcontractor',
      },
    });
    expect(partyRes.status()).toBe(201);
    const filteredParty = (await partyRes.json()) as Party;

    const createProject = async (name: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/projects`, {
        data: {
          code: `PRJ-${randomDigits(4)}`,
          name,
          status: 'active',
          sites: [{ code: 'SITE1', name: 'Main Site', status: 'active' }],
        },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as ProjectDetail;
    };

    const zenith = await createProject('Zenith Plaza');
    const alpha = await createProject('Alpha Tower');

    const postProjectVoucher = async (
      narration: string,
      projectId: string,
      opts: { ledger: Ledger; debit?: number; credit?: number },
    ) => {
      const draftRes = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: today,
          narration,
          lines: [
            {
              ledgerId: opts.ledger.id,
              debitPaise: opts.debit ?? 0,
              creditPaise: opts.credit ?? 0,
              partyId: filteredParty.id,
              projectId,
            },
            {
              ledgerId: opts.debit ? ledgers.stores!.id : ledgers.charges!.id,
              debitPaise: opts.credit ?? 0,
              creditPaise: opts.debit ?? 0,
              projectId,
            },
          ],
        },
      });
      expect(draftRes.status()).toBe(201);
      const draft = (await draftRes.json()) as Voucher;
      const postRes = await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`);
      expect(postRes.ok()).toBe(true);
    };

    await postProjectVoucher('Zenith slab work', zenith.id, {
      ledger: ledgers.payables!,
      credit: 4_000_000,
    });
    await postProjectVoucher('Alpha foundation work', alpha.id, {
      ledger: ledgers.payables!,
      credit: 1_500_000,
    });
    await postProjectVoucher('Alpha steel recovery', alpha.id, {
      ledger: ledgers.recoverable!,
      debit: 500_000,
    });

    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: /^SUB-PRJ/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: filteredParty.name }),
    ).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Party ledger' });
    const grid = section.getByRole('grid', { name: 'Party transactions' });
    await expect(grid.getByRole('row')).toHaveCount(4);

    // Sort by Project (A-Z) -> Alpha Tower rows appear before Zenith Plaza.
    await section.getByLabel('Sort by').click();
    await appPage.getByRole('option', { name: 'Project (A–Z)' }).click();
    const ascRows = grid.locator('[role="row"][data-rowindex]');
    await expect(ascRows.nth(0)).toContainText('Alpha Tower');
    await expect(ascRows.nth(2)).toContainText('Zenith Plaza');

    // Sort by Project (Z-A) -> Zenith Plaza row appears first.
    await section.getByLabel('Sort by').click();
    await appPage.getByRole('option', { name: 'Project (Z–A)' }).click();
    const descRows = grid.locator('[role="row"][data-rowindex]');
    await expect(descRows.nth(0)).toContainText('Zenith Plaza');
    await expect(descRows.nth(1)).toContainText('Alpha Tower');

    // Filter by Alpha Tower -> only Alpha Tower rows remain and totals recalculate.
    await section.getByLabel('Project').click();
    await appPage.getByRole('option', { name: 'Alpha Tower' }).click();
    await expect(grid.getByRole('row')).toHaveCount(3);
    await expect(grid).toContainText('Alpha foundation work');
    await expect(grid).toContainText('Alpha steel recovery');
    await expect(grid).not.toContainText('Zenith slab work');
    await expect(section.getByLabel('Total debit')).toHaveText(formatPaise(500_000));
    await expect(section.getByLabel('Total credit')).toHaveText(formatPaise(1_500_000));
    await expect(section.getByLabel('Payable to party')).toHaveText(formatPaise(1_500_000));
    await expect(section.getByLabel('Receivable from party')).toHaveText(formatPaise(500_000));

    // Print / PDF reflects the active Alpha Tower filter.
    await section.getByRole('button', { name: 'Print / PDF' }).click();
    const dialog = appPage.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Project: Alpha Tower');
    await expect(dialog).toContainText('Alpha foundation work');
    await expect(dialog).not.toContainText('Zenith slab work');

    const pdfDownloading = appPage.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download PDF' }).click();
    const pdfDownload = await pdfDownloading;
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const pdfText = (await readFile(pdfPath!)).toString('latin1');
    expect(pdfText).toContain('Project filter: Alpha Tower');
    expect(pdfText).toContain('Alpha foundation work');
    expect(pdfText).not.toContain('Zenith slab work');

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);

    // Reset restores all projects and combined totals.
    await section.getByRole('button', { name: 'Reset' }).click();
    await expect(grid.getByRole('row')).toHaveCount(4);
    await expect(section.getByLabel('Total debit')).toHaveText(formatPaise(500_000));
    await expect(section.getByLabel('Total credit')).toHaveText(formatPaise(5_500_000));
  });
});
