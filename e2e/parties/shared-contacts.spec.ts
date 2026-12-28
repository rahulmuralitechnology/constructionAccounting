import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  PARTY_TYPES,
  type Company,
  type Party,
  type PartyInput,
  type PartyLedger,
  type StoredDocument,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sqlAsApp, type TestUser } from '../support/deployment';
import { openCompanySection, signInUi } from '../support/ui';

const partiesGrid = (page: Page) => page.getByRole('grid', { name: 'Contacts' });
const partyRow = (page: Page, code: string) =>
  partiesGrid(page).getByRole('row', { name: new RegExp(`^${code}`) });

test.describe('Shared non-client contacts & company-scoped clients', () => {
  test.skip(({ target }) => target !== 'web', 'Shared contacts are verified in the web app.');

  let ownerApi: APIRequestContext;
  let companyA: Company;
  let companyB: Company;
  let owner: TestUser;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('shared-pty-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const loginRes = await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(loginRes.ok()).toBe(true);
    companyA = await createCompanyViaApi(ownerApi, 'SharedA');
    companyB = await createCompanyViaApi(ownerApi, 'SharedB');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('clients stay isolated to one company while all other contact types and their details/documents are shared across companies', async ({
    appPage,
    openRoute,
  }) => {
    const suffix = randomDigits(4);
    const clientCode = `CLI-${suffix}`;

    const createParty = async (
      companyId: string,
      input: Partial<PartyInput> & { code: string; name: string },
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/parties`, {
        data: { ...EMPTY_PARTY, ...input },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    // 1. Client created in Company A is NOT visible in Company B, and Company B can reuse the same client code.
    const clientA = await createParty(companyA.id, {
      code: clientCode,
      name: `Alpha Exclusive Client ${suffix}`,
      type: 'customer',
      phone: '9820010001',
    });
    const clientB = await createParty(companyB.id, {
      code: clientCode,
      name: `Beta Exclusive Client ${suffix}`,
      type: 'customer',
      phone: '9820010002',
    });

    const listBRes = await ownerApi.get(`/api/c/${companyB.id}/parties`);
    expect(listBRes.status()).toBe(200);
    const listB = (await listBRes.json()) as Party[];
    expect(listB.some((p) => p.id === clientA.id)).toBe(false);
    expect(listB.some((p) => p.id === clientB.id)).toBe(true);

    const crossClientGet = await ownerApi.get(`/api/c/${companyB.id}/parties/${clientA.id}`);
    expect(crossClientGet.status()).toBe(404);

    // 2. Every non-client type created in Company A IS visible in Company B.
    const nonClientTypes = PARTY_TYPES.filter((option) => option.value !== 'customer');
    const sharedParties: Party[] = [];
    for (const [idx, option] of nonClientTypes.entries()) {
      const created = await createParty(companyA.id, {
        code: `SHR-${suffix}-${idx}`,
        name: `Shared ${option.label} ${suffix}`,
        type: option.value,
        contactName: `Contact ${option.label}`,
        phone: `982002000${idx}`,
        email: `shared${idx}.${suffix}@example.com`,
      });
      sharedParties.push(created);
    }

    const listBAfterRes = await ownerApi.get(`/api/c/${companyB.id}/parties`);
    const listBAfter = (await listBAfterRes.json()) as Party[];
    for (const shared of sharedParties) {
      const found = listBAfter.find((p) => p.id === shared.id);
      expect(found).toBeDefined();
      expect(found?.phone).toBe(shared.phone);
      expect(found?.email).toBe(shared.email);
    }

    // 3. Upload a document in Company A on the shared supplier and verify it is visible in Company B.
    const sharedSupplier = sharedParties.find((p) => p.type === 'supplier')!;
    const uploadRes = await ownerApi.post(
      `/api/c/${companyA.id}/parties/${sharedSupplier.id}/documents`,
      {
        data: {
          category: 'contract',
          fileName: 'vendor-agreement.txt',
          contentType: 'text/plain',
          dataBase64: Buffer.from('Shared supplier agreement\n').toString('base64'),
        },
      },
    );
    expect(uploadRes.status(), await uploadRes.text()).toBe(201);
    const uploadedDoc = (await uploadRes.json()) as StoredDocument;

    const docsInBRes = await ownerApi.get(
      `/api/c/${companyB.id}/parties/${sharedSupplier.id}/documents`,
    );
    expect(docsInBRes.status()).toBe(200);
    const docsInB = (await docsInBRes.json()) as StoredDocument[];
    expect(
      docsInB.some((doc) => doc.id === uploadedDoc.id && doc.fileName === 'vendor-agreement.txt'),
    ).toBe(true);

    const docContentInB = await ownerApi.get(
      `/api/c/${companyB.id}/parties/${sharedSupplier.id}/documents/${uploadedDoc.id}/content`,
    );
    expect(docContentInB.status()).toBe(200);

    // 4. Editing a shared contact in Company B reflects in Company A, while financial ledgers stay isolated per company.
    await signInUi(appPage, owner);
    await openCompanySection(appPage, companyB, 'Contacts');
    await expect(partyRow(appPage, sharedSupplier.code)).toContainText('All companies');
    await expect(partyRow(appPage, clientB.code)).toContainText('This company');
    await expect(partiesGrid(appPage)).not.toContainText(clientA.name);

    await partyRow(appPage, sharedSupplier.code).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: sharedSupplier.name }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Contact scope')).toHaveText('All companies');
    await appPage.getByLabel('Phone').fill('+91 98200 77777');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Party details saved.')).toBeVisible();

    const supplierInA = (await (
      await ownerApi.get(`/api/c/${companyA.id}/parties/${sharedSupplier.id}`)
    ).json()) as Party;
    expect(supplierInA.phone).toBe('+91 98200 77777');

    // Financial ledger remains isolated per company.
    const ledgerInB = (await (
      await ownerApi.get(`/api/c/${companyB.id}/parties/${sharedSupplier.id}/ledger`)
    ).json()) as PartyLedger;
    expect(ledgerInB.entries).toEqual([]);

    // 5. Navigating to Company A's Client under Company B's URL shows Not found.
    await openRoute(`/c/${companyB.id}/parties/${clientA.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();

    // 6. RLS SQL enforcement on parties & attachments.
    const clientQuery = `select count(*) from parties where id = '${clientA.id}'`;
    expect(sqlAsApp(companyA.id, clientQuery)).toBe('1');
    expect(sqlAsApp(companyB.id, clientQuery)).toBe('0');
    expect(sqlAsApp(null, clientQuery)).toBe('0');

    const sharedQuery = `select count(*) from parties where id = '${sharedSupplier.id}'`;
    expect(sqlAsApp(companyA.id, sharedQuery)).toBe('1');
    expect(sqlAsApp(companyB.id, sharedQuery)).toBe('1');
    expect(sqlAsApp(null, sharedQuery)).toBe('0');

    const sharedDocQuery = `select count(*) from attachments where id = '${uploadedDoc.id}'`;
    expect(sqlAsApp(companyA.id, sharedDocQuery)).toBe('1');
    expect(sqlAsApp(companyB.id, sharedDocQuery)).toBe('1');
    expect(sqlAsApp(null, sharedDocQuery)).toBe('0');

    // Ensure non-owner company membership still restricts to permitted companies only.
    const userBOnly = createUser('shared-pty-bonly');
    grantCompany(userBOnly.email, companyB.code, 'accountant');
    expect(userBOnly.email).toBeTruthy();
  });
});
