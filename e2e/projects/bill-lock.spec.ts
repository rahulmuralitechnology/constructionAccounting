import type { APIRequestContext } from '@playwright/test';
import {
  EMPTY_PARTY,
  type ClientBill,
  type Company,
  type Ledger,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openWorkspaceTab, signInUi } from '../support/ui';

/**
 * The Owner's permission is needed only to change data already on a client's bill; everything
 * else an Accountant does needs no approval.
 */
test.describe('Client bill lock', () => {
  test.describe.configure({ timeout: 240_000 });

  test('accountants edit freely until billed, then ask the Owner (web)', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'Verified in the web app.');
    const owner = createUser('lock-owner', { owner: true });
    const clerk = createUser('lock-accountant');
    const signIn = async (user: TestUser): Promise<APIRequestContext> => {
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
    const ownerApi = await signIn(owner);
    const company: Company = await createCompanyViaApi(ownerApi, 'Bill Lock');
    grantCompany(clerk.email, company.code);
    const api = await signIn(clerk);
    const base = `/api/c/${company.id}`;
    const post = async <T>(path: string, data: object): Promise<T> => {
      const res = await api.post(`${base}${path}`, { data });
      expect(res.status(), `${path}: ${await res.text()}`).toBeLessThan(300);
      return (await res.json()) as T;
    };

    const client = await post<Party>('/parties', {
      ...EMPTY_PARTY,
      code: 'CL-1',
      name: 'Lock Client',
      type: 'customer',
    });
    const mason = await post<Party>('/parties', {
      ...EMPTY_PARTY,
      code: 'LB-1',
      name: 'Lock Mason',
      type: 'labour_contractor',
    });

    // No approvals: a draft voucher posts and reverses straight away.
    const ledgers = (await (await api.get(`${base}/ledgers`)).json()) as Ledger[];
    const pick = (nature: string) => ledgers.find((l) => l.nature === nature)!.id;
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const voucher = await post<{ id: string }>('/vouchers', {
      type: 'journal',
      voucherDate: today,
      narration: 'No approval needed',
      lines: [
        { ledgerId: pick('asset'), debitPaise: 1000, creditPaise: 0 },
        { ledgerId: pick('liability'), debitPaise: 0, creditPaise: 1000 },
      ],
    });
    await post(`/vouchers/${voucher.id}/post`, {});
    await post(`/vouchers/${voucher.id}/reverse`, {
      reversalDate: today,
      reason: 'Entered by mistake',
    });

    const project = await post<ProjectDetail>('/projects', {
      code: `LK-${randomDigits(3)}`,
      name: 'Lock Tower',
      clientId: client.id,
      status: 'active',
      contractValuePaise: 0,
    });
    const work = (workDate: string, workers: number) => ({
      siteId: '',
      contractorId: mason.id,
      workDate,
      activity: 'Brickwork',
      workers,
      hoursCenti: 800,
      ratePaise: 100_000,
    });
    const path = `/projects/${project.id}`;
    let detail = await post<ProjectDetail>(`${path}/attendance`, work(today, 2));
    const entry = detail.attendance[0]!;
    const edit = (workers: number) =>
      api.put(`${base}${path}/attendance/${entry.id}`, {
        data: { ...work(today, workers), siteId: entry.siteId },
      });

    // Before billing the accountant corrects the entry freely.
    const free = await edit(3);
    expect(free.status(), await free.text()).toBe(200);
    detail = (await free.json()) as ProjectDetail;
    expect(detail.attendance).toHaveLength(1);
    expect(detail.attendance[0]).toMatchObject({ id: entry.id, workers: 3, amountPaise: 300_000 });

    const bill = await post<ClientBill>('/client-bills', {
      partyId: client.id,
      projectId: project.id,
      from: `${today.slice(0, 8)}01`,
      to: today,
    });
    expect(bill).toMatchObject({ workPaise: 300_000, cpPaise: 30_000 });

    // After billing: no edit, delete or back-dated addition, and the bill cannot be updated.
    for (const res of [
      await edit(5),
      await api.delete(`${base}${path}/attendance/${entry.id}`),
      await api.post(`${base}${path}/attendance`, { data: work(today, 1) }),
    ]) {
      expect(res.status()).toBe(409);
      expect((await res.json()).message).toContain(bill.number);
    }
    expect((await api.post(`${base}/client-bills/${bill.id}/update`, { data: {} })).status()).toBe(
      403,
    );
    // Money received in the billed period is locked too.
    const cash = ledgers.find((l) => l.name === 'Trade Receivables')!;
    const receipt = await api.post(`${base}/receipts`, {
      data: {
        partyId: client.id,
        projectId: project.id,
        receiptDate: today,
        mode: 'bank_transfer',
        reference: 'UTR9',
        receivedIntoLedgerId: ledgers.find((l) => l.nature === 'asset' && l.id !== cash.id)!.id,
        receivableLedgerId: cash.id,
        narration: '',
        amountPaise: 1000,
        allocations: [],
      },
    });
    expect(receipt.status(), await receipt.text()).toBe(409);

    const browser = await playwright.chromium.launch({ headless });
    try {
      const open = async (user: TestUser) => {
        const page = await (
          await browser.newContext({ baseURL, ignoreHTTPSErrors })
        ).newPage();
        await page.goto('/');
        await signInUi(page, user);
        return page;
      };
      // The accountant asks on the bill.
      const page = await open(clerk);
      await page.goto(`/c/${company.id}/projects/${project.id}`);
      await openWorkspaceTab(page, /Billing/);
      const bills = page.getByRole('region', { name: 'Client bills' });
      await bills.getByRole('button', { name: 'Request edit' }).click();
      await page.getByLabel('Reason for edit').fill('Wrong head count');
      await page.getByLabel('Requested changes').fill('5 masons, not 3');
      await page.getByRole('button', { name: 'Submit edit request' }).click();
      await expect(bills).toContainText('Edit waiting for Owner');
      expect((await edit(5)).status()).toBe(409);
      const [pending] = (await (await api.get(`${base}/edit-requests`)).json()) as { id: string }[];
      expect(
        (
          await api.post(`${base}/edit-requests/${pending!.id}/decisions`, {
            data: { decision: 'approve' },
          })
        ).status(),
      ).toBe(403);

      // The Owner allows it.
      const ownerPage = await open(owner);
      await ownerPage.goto('/owner-approvals');
      await ownerPage.getByRole('button', { name: 'Approve edit' }).first().click();
      await ownerPage.getByRole('button', { name: 'Confirm' }).click();
      await expect(ownerPage.getByText('Approved — Ready to Edit').first()).toBeVisible();

      // The accountant corrects the day in the work book and updates the bill, which re-locks it.
      await page.reload();
      await openWorkspaceTab(page, 'Site Operations');
      await page.getByRole('button', { name: /^Edit attendance/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit attendance' });
      await dialog.getByLabel('Workers').fill('5');
      await dialog.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Entry corrected.')).toBeVisible();
      await openWorkspaceTab(page, /Billing/);
      await bills.getByRole('button', { name: 'Update bill' }).click();
      await expect(bills.getByRole('button', { name: 'Request edit' })).toBeVisible();
      await expect(bills).toContainText('5,500');
      expect((await edit(6)).status()).toBe(409);
    } finally {
      await browser.close();
    }
    // The Owner never has to ask.
    const byOwner = await ownerApi.put(`${base}${path}/attendance/${entry.id}`, {
      data: { ...work(today, 4), siteId: entry.siteId },
    });
    expect(byOwner.status(), await byOwner.text()).toBe(200);
  });
});
