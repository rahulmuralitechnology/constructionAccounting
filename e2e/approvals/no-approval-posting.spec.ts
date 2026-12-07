import type { Bill, Company, Invoice, Ledger, Party } from '@ledgerworks/domain';
import { EMPTY_PARTY } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { createUser, DEPLOY_URL } from '../support/deployment';
import { signInUi } from '../support/ui';

test('an accountant posts, reverses and cancels without any approval (web)', async ({
  playwright,
  headless,
  baseURL,
  ignoreHTTPSErrors,
  target,
}) => {
  test.skip(target !== 'web', 'Verified in the web app.');
  test.setTimeout(180_000);
  const owner = createUser('free-owner', { owner: true });
  const clerk = createUser('free-accountant');
  const signIn = async (user: typeof owner) => {
    const api = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const res = await api.post('/api/auth/login', {
      data: { email: user.email, password: user.password },
    });
    expect(res.ok(), await res.text()).toBe(true);
    return api;
  };
  const company: Company = await createCompanyViaApi(await signIn(owner), 'No Approval');
  grantCompany(clerk.email, company.code);
  const api = await signIn(clerk);
  const base = `/api/c/${company.id}`;
  const post = async <T>(path: string, data: object = {}): Promise<T> => {
    const res = await api.post(`${base}${path}`, { data });
    expect(res.status(), `${path}: ${await res.text()}`).toBeLessThan(300);
    return (res.status() === 204 ? null : await res.json()) as T;
  };
  const supplier = await post<Party>('/parties', {
    ...EMPTY_PARTY,
    code: 'S-1',
    name: 'Free Supplier',
    type: 'supplier',
  });
  const customer = await post<Party>('/parties', {
    ...EMPTY_PARTY,
    code: 'C-1',
    name: 'Free Client',
    type: 'customer',
  });
  const ledgers = (await (await api.get(`${base}/ledgers`)).json()) as Ledger[];
  const of = (nature: string) => ledgers.find((l) => l.nature === nature)!;
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const line = (ledgerId: string) => [
    { description: 'Work', ledgerId, quantityMilli: 1000, ratePaise: 50_000, taxRate: 0 },
  ];
  const makeBill = (n: string) =>
    post<Bill>('/bills', {
      partyId: supplier.id,
      supplierInvoiceNumber: n,
      invoiceDate: today,
      dueDate: today,
      narration: '',
      lines: line(of('expense').id),
      allowDuplicate: true,
    });
  const makeInvoice = () =>
    post<Invoice>('/invoices', {
      partyId: customer.id,
      invoiceDate: today,
      dueDate: today,
      projectId: null,
      siteId: null,
      placeOfSupply: '27',
      narration: '',
      lines: line(of('income').id),
    });

  const browser = await playwright.chromium.launch({ headless });
  try {
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    page.on('dialog', (d) => void d.accept());
    await page.goto('/');
    await signInUi(page, clerk);

    const bill = await makeBill('FREE-1');
    await page.goto(`/c/${company.id}/bills/${bill.id}`);
    await expect(page.getByText(/approval/i)).toHaveCount(0);
    await page.getByRole('button', { name: 'Post bill' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: /^Supplier payable ledger/ }).click();
    await page.getByRole('option').first().click();
    await dialog.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.getByLabel('Bill status')).toHaveText('Confirmed');
    await expect(page.getByRole('button', { name: 'Cancel & Fix Entry' })).toBeVisible();

    const wrong = await makeBill('FREE-2');
    await page.goto(`/c/${company.id}/bills/${wrong.id}`);
    await page.getByRole('button', { name: 'Cancel draft' }).click();
    await expect(page.getByLabel('Bill status')).toHaveText('Cancelled');
    await page.getByRole('button', { name: 'Edit bill' }).click();
    await expect(page).toHaveURL(/\/edit$/);

    const invoice = await makeInvoice();
    await page.goto(`/c/${company.id}/invoices/${invoice.id}`);
    await page.getByRole('button', { name: 'Post invoice' }).click();
    await expect(page.getByRole('dialog').getByRole('combobox').first()).toBeEnabled();
    const receivable = ledgers.find((l) => l.name === 'Trade Receivables')!;
    await post(`/invoices/${invoice.id}/post`, { receivableLedgerId: receivable.id });

    // The voucher form posts in one step for an accountant.
    await page.goto(`/c/${company.id}/vouchers/new`);
    await expect(page.getByRole('button', { name: 'Post voucher' })).toBeVisible();

    for (const path of ['approvals', 'overview', 'netting', 'claims', 'expenses']) {
      await page.goto(`/c/${company.id}/${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  } finally {
    await browser.close();
  }
});
