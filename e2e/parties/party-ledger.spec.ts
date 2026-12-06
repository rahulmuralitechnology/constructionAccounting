import type { APIRequestContext } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
  type PartyLedger,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { postVoucherWithApproval } from '../support/approvals';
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
        const posted = await postVoucherWithApproval(accountantApi, ownerApi, company.id, draft.id);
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
    await expect(grid.getByRole('row')).toHaveCount(3);
    const bill = grid.getByRole('row', { name: /RCC work bill/ });
    await expect(bill).toContainText(ledgers.payables!.name);
    await expect(bill).toContainText('Payable');
    await expect(bill).toContainText(formatPaise(8_000_000));
    const cement = grid.getByRole('row', { name: /Cement issued/ });
    await expect(cement).toContainText(ledgers.recoverable!.name);
    await expect(cement).toContainText('Receivable');
    await expect(grid).not.toContainText('Draft extra bill');

    // Opening an entry shows its voucher.
    await bill.click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      'RCC work bill for slab 3',
    );

    const ledger = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${contractor.id}/ledger`)
    ).json()) as PartyLedger;
    expect([ledger.payablePaise, ledger.receivablePaise]).toEqual([8_000_000, 2_500_000]);
  });
});
