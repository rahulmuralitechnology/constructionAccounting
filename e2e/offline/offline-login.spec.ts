import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type ApprovalRequest,
  type Bill,
  type Invoice,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

async function signInUi(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signInApi(request: APIRequestContext, user: TestUser) {
  const res = await request.post(`${DEPLOY_URL}/api/auth/login`, {
    data: { email: user.email, password: user.password },
  });
  expect(res.status(), await res.text()).toBe(200);
}

async function createLedgerApi(
  request: APIRequestContext,
  companyId: string,
  name: string,
  nature: string,
): Promise<Ledger> {
  const res = await request.post(`${DEPLOY_URL}/api/c/${companyId}/ledgers`, {
    data: { name, nature },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Ledger;
}

async function createPartyApi(
  request: APIRequestContext,
  companyId: string,
  input: { code: string; name: string; type: 'supplier' | 'customer' },
): Promise<Party> {
  const res = await request.post(`${DEPLOY_URL}/api/c/${companyId}/parties`, {
    data: {
      ...EMPTY_PARTY,
      code: input.code,
      name: input.name,
      type: input.type,
      stateCode: '27',
      paymentTermsDays: 30,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Party;
}

test.describe('F3.01 Local encrypted database and offline login', () => {
  test.skip(
    ({ target }) => target !== 'desktop',
    'Offline SQLite database runs in the Electron desktop app.',
  );

  test('downloads permitted companies into an encrypted database, restarts offline, logs in offline, and views records', async ({
    playwright,
  }) => {
    const owner = createUser('offline-owner', { owner: true });
    const accountant = createUser('offline-accountant');
    const prefix = `OF${randomDigits(4)}`;
    const today = todayInIndia();

    const ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const accountantApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });

    try {
      await signInApi(ownerApi, owner);

      // 1. Seed one permitted company with rich accounting records and one unpermitted company.
      const permitted = await createCompanyViaApi(ownerApi, 'OfflinePermitted');
      const unpermitted = await createCompanyViaApi(ownerApi, 'OfflineRestricted');
      grantCompany(accountant.email, permitted.code, 'accountant');
      await signInApi(accountantApi, accountant);

      const concreteLedger = await createLedgerApi(
        ownerApi,
        permitted.id,
        'Ready Mix Concrete M40',
        'expense',
      );
      const payablesLedger = await createLedgerApi(
        ownerApi,
        permitted.id,
        'Trade Payables Offline',
        'liability',
      );
      const receivablesLedger = await createLedgerApi(
        ownerApi,
        permitted.id,
        'Trade Receivables Offline',
        'asset',
      );
      const revenueLedger = await createLedgerApi(
        ownerApi,
        permitted.id,
        'Civil Works Revenue',
        'income',
      );

      const projectRes = await ownerApi.post(`${DEPLOY_URL}/api/c/${permitted.id}/projects`, {
        data: { code: 'PRJ-OFF', name: 'Elevated Corridor Package 2' },
      });
      expect(projectRes.status(), await projectRes.text()).toBe(201);
      const project = (await projectRes.json()) as Project;

      const supplier = await createPartyApi(ownerApi, permitted.id, {
        code: 'SUP-OFF',
        name: 'Sahyadri Ready Mix Pvt Ltd',
        type: 'supplier',
      });
      const customer = await createPartyApi(ownerApi, permitted.id, {
        code: 'CUS-OFF',
        name: 'MahaMetro Rail Corporation',
        type: 'customer',
      });

      const billDraftRes = await accountantApi.post(`${DEPLOY_URL}/api/c/${permitted.id}/bills`, {
        data: {
          partyId: supplier.id,
          supplierInvoiceNumber: 'SRM/26-27/901',
          invoiceDate: today,
          dueDate: today,
          narration: 'M40 concrete pour pier P12',
          lines: [
            {
              description: 'RMC M40 Grade pumpable',
              ledgerId: concreteLedger.id,
              quantityMilli: 1_000,
              ratePaise: 500_000,
              taxRate: 0,
              projectId: project.id,
              siteId: null,
            },
          ],
          tdsSection: null,
          tdsRateBp: 0,
        },
      });
      expect(billDraftRes.status(), await billDraftRes.text()).toBe(201);
      const draftBill = (await billDraftRes.json()) as Bill;

      const submitBillRes = await accountantApi.post(
        `${DEPLOY_URL}/api/c/${permitted.id}/bills/${draftBill.id}/submit`,
      );
      expect(submitBillRes.status(), await submitBillRes.text()).toBe(200);

      const invoiceDraftRes = await accountantApi.post(
        `${DEPLOY_URL}/api/c/${permitted.id}/invoices`,
        {
          data: {
            partyId: customer.id,
            invoiceDate: today,
            dueDate: today,
            projectId: project.id,
            siteId: null,
            placeOfSupply: '27',
            narration: 'RA Bill 01 — Pier P12',
            retentionRateBp: 0,
            retentionReleaseDate: null,
            lines: [
              {
                description: 'Substructure concrete & reinforcement',
                ledgerId: revenueLedger.id,
                quantityMilli: 1_000,
                ratePaise: 800_000,
                taxRate: 0,
              },
            ],
          },
        },
      );
      expect(invoiceDraftRes.status(), await invoiceDraftRes.text()).toBe(201);
      const draftInvoice = (await invoiceDraftRes.json()) as Invoice;

      const submitInvoiceRes = await accountantApi.post(
        `${DEPLOY_URL}/api/c/${permitted.id}/invoices/${draftInvoice.id}/submit`,
      );
      expect(submitInvoiceRes.status(), await submitInvoiceRes.text()).toBe(200);

      const approvalsRes = await ownerApi.get(`${DEPLOY_URL}/api/c/${permitted.id}/approvals`);
      expect(approvalsRes.status(), await approvalsRes.text()).toBe(200);
      const pendingApprovals = (await approvalsRes.json()) as ApprovalRequest[];
      expect(pendingApprovals).toHaveLength(2);
      for (const req of pendingApprovals) {
        const decideRes = await ownerApi.post(
          `${DEPLOY_URL}/api/c/${permitted.id}/approvals/${req.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        );
        expect(decideRes.status(), await decideRes.text()).toBe(200);
      }

      const postBillRes = await ownerApi.post(
        `${DEPLOY_URL}/api/c/${permitted.id}/bills/${draftBill.id}/post`,
        {
          data: {
            payableLedgerId: payablesLedger.id,
            taxLedgerId: null,
            tdsLedgerId: null,
          },
        },
      );
      expect(postBillRes.status(), await postBillRes.text()).toBe(200);

      const postInvoiceRes = await ownerApi.post(
        `${DEPLOY_URL}/api/c/${permitted.id}/invoices/${draftInvoice.id}/post`,
        {
          data: {
            receivableLedgerId: receivablesLedger.id,
            cgstLedgerId: null,
            sgstLedgerId: null,
            igstLedgerId: null,
            retentionLedgerId: null,
          },
        },
      );
      expect(postInvoiceRes.status(), await postInvoiceRes.text()).toBe(200);
      const postedInvoice = (await postInvoiceRes.json()) as Invoice;

      // 2. Launch desktop online, approve the installation, and complete initial sync.
      const profileDir = newProfileDir();
      let desktop = await launchDesktop(playwright, { profileDir });
      try {
        await signInUi(desktop.page, accountant);

        const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
        await expect(deviceCard).toContainText('Waiting for approval');
        const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

        // Approve the device as owner so offline sync is authorized.
        const approveRes = await ownerApi.post(`${DEPLOY_URL}/api/devices/${deviceId}/approve`, {
          data: { numberPrefix: prefix },
        });
        expect(approveRes.status(), await approveRes.text()).toBe(200);

        await desktop.page.getByRole('button', { name: 'Check again' }).click();
        await expect(deviceCard).toContainText('Approved');
        await expect(deviceCard).toContainText('Offline ready');
        await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
        await expect(deviceCard.getByLabel('Number prefix')).toHaveText(prefix);

        // Renderer scripts must never be able to call `/sync/bootstrap` to read passwordHash.
        const bootstrapBlocked = await desktop.page.evaluate(async () => {
          try {
            await window.ledgerworks!.request({ method: 'GET', path: '/sync/bootstrap' });
            return false;
          } catch {
            return true;
          }
        });
        expect(bootstrapBlocked).toBe(true);
      } finally {
        await desktop.close();
      }

      // 3. Inspect the SQLite database on disk while closed: encrypted payloads, zero plaintext.
      const sqliteFiles = readdirSync(profileDir).filter((file) => file.startsWith('offline.db'));
      expect(sqliteFiles).toContain('offline.db');
      for (const file of sqliteFiles) {
        const rawText = readFileSync(path.join(profileDir, file)).toString('utf8');
        if (file === 'offline.db') {
          expect(rawText.startsWith('SQLite format 3')).toBe(true);
        }
        expect(rawText).not.toContain(permitted.legalName);
        expect(rawText).not.toContain(permitted.code);
        expect(rawText).not.toContain(unpermitted.legalName);
        expect(rawText).not.toContain('Sahyadri Ready Mix');
        expect(rawText).not.toContain('Ready Mix Concrete M40');
        expect(rawText).not.toContain('SRM/26-27/901');
        expect(rawText).not.toContain(accountant.email);
        expect(rawText).not.toContain(accountant.displayName);
        expect(rawText).not.toContain('$argon2id$');
      }

      // 4. Disconnect network and restart the app against an unreachable server.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = desktop;
        await expect(
          page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
        ).toBeVisible();
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );

        // Wrong password must be rejected offline.
        await page.getByLabel('Email').fill(accountant.email);
        await page.getByLabel('Password').fill('Wrong-offline-password-99');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toContainText('Incorrect email or password.');

        // Valid cached password logs in offline.
        await signInUi(page, accountant);

        const companiesList = page.getByRole('list', { name: 'Your companies' });
        await expect(companiesList).toContainText(permitted.legalName);
        await expect(companiesList).not.toContainText(unpermitted.legalName);

        const offlineDeviceCard = page.getByRole('region', { name: 'This device' });
        await expect(offlineDeviceCard).toContainText('Approved');
        await expect(offlineDeviceCard).toContainText('Working offline');
        await expect(offlineDeviceCard.getByLabel('Number prefix')).toHaveText(prefix);

        // 5. Open the permitted company offline and browse its synced records.
        await companiesList.getByRole('button', { name: new RegExp(permitted.legalName) }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
        await expect(page.getByText('Working offline')).toBeVisible();

        const ledgersGrid = page.getByRole('grid', { name: 'Ledgers' });
        await expect(ledgersGrid).toContainText('Ready Mix Concrete M40');
        await expect(ledgersGrid).toContainText('₹5,000.00 Dr');

        const nav = page.getByRole('navigation', { name: 'Side navigation' });

        // Parties + Party ledger offline.
        await nav.getByRole('link', { name: 'Parties' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Parties' })).toBeVisible();
        await expect(page.getByText('Sahyadri Ready Mix Pvt Ltd')).toBeVisible();
        await expect(page.getByText('MahaMetro Rail Corporation')).toBeVisible();
        await page.getByText('Sahyadri Ready Mix Pvt Ltd').click();
        await expect(
          page.getByRole('heading', { level: 1, name: /Sahyadri Ready Mix Pvt Ltd/ }),
        ).toBeVisible();
        await expect(page.getByText('₹5,000.00').first()).toBeVisible();

        // Supplier bills + Bill detail offline.
        await nav.getByRole('link', { name: 'Supplier bills' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();
        await expect(page.getByText('SRM/26-27/901')).toBeVisible();
        await page.getByText('SRM/26-27/901').click();
        await expect(page.getByText('RMC M40 Grade pumpable')).toBeVisible();

        // Client invoices offline.
        await nav.getByRole('link', { name: 'Client invoices' }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Client invoices' }),
        ).toBeVisible();
        await expect(page.getByText(postedInvoice.invoiceNumber)).toBeVisible();
        await expect(page.getByText('MahaMetro Rail Corporation')).toBeVisible();

        // Vouchers offline.
        await nav.getByRole('link', { name: 'Vouchers' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
        const vouchersGrid = page.getByRole('grid', { name: 'Vouchers' });
        await expect(
          vouchersGrid.getByText('Bill SRM/26-27/901 from SUP-OFF · Sahyadri Ready Mix Pvt Ltd'),
        ).toBeVisible();
        await expect(
          vouchersGrid.getByText(
            `Invoice ${postedInvoice.invoiceNumber} to CUS-OFF · MahaMetro Rail Corporation`,
          ),
        ).toBeVisible();

        // Trial balance offline.
        await nav.getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(page.getByText('Ready Mix Concrete M40')).toBeVisible();
        await expect(page.getByText('Civil Works Revenue')).toBeVisible();

        // Projects offline.
        await nav.getByRole('link', { name: 'Projects' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
        await expect(page.getByText('Elevated Corridor Package 2')).toBeVisible();

        // Unpermitted company remains strictly inaccessible offline.
        const unpermittedCheck = await page.evaluate(async (restrictedId) => {
          return window.ledgerworks!.request({
            method: 'GET',
            path: `/c/${restrictedId}/ledgers`,
          });
        }, unpermitted.id);
        expect(unpermittedCheck.status).toBe(403);

        // Sign out clears the offline session and returns to the offline sign-in screen.
        await nav.getByRole('link', { name: 'Home' }).click();
        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
        ).toBeVisible();
      } finally {
        await desktop.close();
      }
    } finally {
      await accountantApi.dispose();
      await ownerApi.dispose();
    }
  });
});
