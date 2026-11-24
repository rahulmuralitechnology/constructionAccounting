import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  forbiddenMessage,
  formatFileSize,
  type Company,
  type Party,
  type StoredDocument,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openParty(page: Page, company: Company, party: Party) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Parties' })
    .click();
  await page
    .getByRole('grid', { name: 'Parties' })
    .getByRole('row', { name: new RegExp(`^${party.code}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: party.name })).toBeVisible();
}

const contract = {
  name: 'Work order 2026.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n% Work order for RCC works, Wakad site\n%%EOF\n'),
};
const bankLetter = {
  name: 'Bank details.txt',
  mimeType: 'text/plain',
  buffer: Buffer.from('Account 001234567890, IFSC HDFC0000123\n'),
};

test.describe('F2.02 Party document storage', () => {
  test.skip(({ target }) => target !== 'web', 'Party documents are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let managerApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let manager: TestUser;
  let party: Party;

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
    ownerApi = await login(createUser('pdoc-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Party documents');
    accountant = createUser('pdoc-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    manager = createUser('pdoc-manager');
    grantCompany(manager.email, company.code, 'project_manager');
    accountantApi = await login(accountant);
    managerApi = await login(manager);

    const created = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUB-01', name: 'Kalpataru RCC Works', type: 'subcontractor' },
    });
    expect(created.status()).toBe(201);
    party = (await created.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await managerApi.dispose();
  });

  test('documents are uploaded to a party and downloaded again', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openParty(appPage, company, party);
    const documents = appPage.getByRole('region', { name: 'Documents' });
    const table = documents.getByRole('table', { name: 'Party documents' });
    await expect(table).toContainText('No documents yet.');

    // The type and the file are both required, and only document formats are accepted.
    await documents.getByRole('button', { name: 'Upload document' }).click();
    await expect(documents).toContainText('Choose what kind of document this is.');
    await expect(documents).toContainText('Choose a file to upload.');
    await documents.getByRole('combobox', { name: /^Document type/ }).click();
    await appPage.getByRole('option', { name: 'Contract', exact: true }).click();
    await documents.getByLabel('Document file').setInputFiles({
      name: 'setup.exe',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('MZ'),
    });
    await documents.getByRole('button', { name: 'Upload document' }).click();
    await expect(documents).toContainText('Upload a PDF, image, Word, Excel, CSV or text file.');

    // A contract and the bank details letter.
    await documents.getByLabel('Document file').setInputFiles(contract);
    await documents.getByRole('button', { name: 'Upload document' }).click();
    await expect(documents.getByRole('alert')).toHaveText(`${contract.name} uploaded.`);
    await documents.getByRole('combobox', { name: /^Document type/ }).click();
    await appPage.getByRole('option', { name: 'Bank details', exact: true }).click();
    await documents.getByLabel('Document file').setInputFiles(bankLetter);
    await documents.getByRole('button', { name: 'Upload document' }).click();
    await expect(documents.getByRole('alert')).toHaveText(`${bankLetter.name} uploaded.`);

    const contractRow = table.getByRole('row', { name: new RegExp(contract.name) });
    await expect(contractRow).toContainText('Contract');
    await expect(contractRow).toContainText(formatFileSize(contract.buffer.length));
    await expect(contractRow).toContainText(accountant.displayName);
    await expect(table.getByRole('row', { name: new RegExp(bankLetter.name) })).toContainText(
      'Bank details',
    );
    await expect(
      appPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: /^Uploaded by/ })
        .filter({ hasText: 'Contract document added' }),
    ).toBeVisible();

    // Downloading returns exactly the uploaded file.
    const downloading = appPage.waitForEvent('download');
    await table.getByRole('button', { name: `Download ${contract.name}` }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(contract.name);
    expect(await readFile(await download.path())).toEqual(contract.buffer);

    // The server applies the same checks when called directly.
    const refused = await accountantApi.post(`/api/c/${company.id}/parties/${party.id}/documents`, {
      data: {
        category: 'contract',
        fileName: 'setup.exe',
        contentType: 'application/octet-stream',
        dataBase64: Buffer.from('MZ').toString('base64'),
      },
    });
    expect(refused.status()).toBe(400);
  });

  test('a user without document permission cannot see them', async ({ appPage }) => {
    const listed = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${party.id}/documents`)
    ).json()) as StoredDocument[];
    const stored = listed.find((document) => document.fileName === contract.name)!;
    expect(stored).toBeDefined();

    // The project manager can open the party but sees no documents.
    await signIn(appPage, manager);
    await openParty(appPage, company, party);
    await expect(appPage.getByRole('region', { name: 'Documents' })).toHaveCount(0);
    await expect(appPage.getByText(contract.name)).toHaveCount(0);

    // Nor can they list or download them through the API.
    const message = forbiddenMessage('project_manager', 'documents', 'view');
    const list = await managerApi.get(`/api/c/${company.id}/parties/${party.id}/documents`);
    expect(list.status()).toBe(403);
    expect(await list.json()).toMatchObject({ message });
    const content = await managerApi.get(
      `/api/c/${company.id}/parties/${party.id}/documents/${stored.id}/content`,
    );
    expect(content.status()).toBe(403);
    expect(await content.json()).toMatchObject({ message });
    const upload = await managerApi.post(`/api/c/${company.id}/parties/${party.id}/documents`, {
      data: {
        category: 'contract',
        fileName: 'note.txt',
        contentType: 'text/plain',
        dataBase64: Buffer.from('x').toString('base64'),
      },
    });
    expect(upload.status()).toBe(403);
  });
});
