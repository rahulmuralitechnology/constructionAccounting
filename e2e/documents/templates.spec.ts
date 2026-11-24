import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Download, Page } from '@playwright/test';
import {
  crc32,
  financialYearDates,
  financialYearStartFor,
  gstinCheckCharacter,
  todayInIndia,
  type Company,
  type DimensionValue,
  type DocumentTemplate,
  type Invoice,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function loginApi(
  requestFactory: {
    newContext: (options?: {
      baseURL?: string;
      ignoreHTTPSErrors?: boolean;
    }) => Promise<APIRequestContext>;
  },
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await requestFactory.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok()).toBe(true);
  return api;
}

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
  ).toBeVisible();
}

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  return readFile(filePath!);
}

async function approveIfPending(
  approverApi: APIRequestContext,
  companyId: string,
  documentType: 'invoice',
  documentId: string,
) {
  const listRes = await approverApi.get(`/api/c/${companyId}/approvals`);
  expect(listRes.ok()).toBe(true);
  const requests = (await listRes.json()) as Array<{
    id: string;
    documentType: string;
    documentId: string;
    status: string;
  }>;
  const pending = requests.find(
    (item) =>
      item.documentType === documentType &&
      item.documentId === documentId &&
      item.status === 'pending',
  );
  if (!pending) return;
  const decideRes = await approverApi.post(`/api/c/${companyId}/approvals/${pending.id}/decisions`, {
    data: { decision: 'approve', comment: '' },
  });
  expect(decideRes.ok()).toBe(true);
}

function buildValidLogoPng(width = 48, height = 24): Buffer {
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = 15;
      raw[px + 1] = 23;
      raw[px + 2] = 42;
      raw[px + 3] = 255;
    }
  }
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const len = data.length;
    out[0] = (len >>> 24) & 0xff;
    out[1] = (len >>> 16) & 0xff;
    out[2] = (len >>> 8) & 0xff;
    out[3] = len & 0xff;
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crc = crc32(out.subarray(4, 8 + data.length));
    const tail = 8 + data.length;
    out[tail] = (crc >>> 24) & 0xff;
    out[tail + 1] = (crc >>> 16) & 0xff;
    out[tail + 2] = (crc >>> 8) & 0xff;
    out[tail + 3] = crc & 0xff;
    return out;
  };
  const ihdr = new Uint8Array(13);
  ihdr[0] = (width >>> 24) & 0xff;
  ihdr[1] = (width >>> 16) & 0xff;
  ihdr[2] = (width >>> 8) & 0xff;
  ihdr[3] = width & 0xff;
  ihdr[4] = (height >>> 24) & 0xff;
  ihdr[5] = (height >>> 16) & 0xff;
  ihdr[6] = (height >>> 8) & 0xff;
  ihdr[7] = height & 0xff;
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = chunk('IHDR', ihdr);
  const idatChunk = chunk('IDAT', new Uint8Array(deflateSync(raw)));
  const iendChunk = chunk('IEND', new Uint8Array(0));
  return Buffer.concat([sig, ihdrChunk, idatChunk, iendChunk]);
}

function validMaharashtraGstin(): string {
  const first14 = `27AABCM${randomDigits(4)}C1Z`;
  return first14 + gstinCheckCharacter(first14);
}

test.describe('F7.07 Document templates', () => {
  test.skip(({ target }) => target !== 'web', 'Document templates are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let auditorApi: APIRequestContext;

  let accountant: TestUser;
  let company: Company;
  let customer: Party;
  let project: Project;
  let site: DimensionValue;
  let invoice: Invoice;

  const narrationText = 'Internal milestone 01 narration hidden by invoice template';

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('tpl-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);
    company = await createCompanyViaApi(ownerApi, 'Template Infra');

    accountant = createUser('tpl-accountant');
    const auditor = createUser('tpl-auditor');
    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(auditor.email, company.code, 'auditor');

    accountantApi = await loginApi(playwright.request, accountant);
    auditorApi = await loginApi(playwright.request, auditor);

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const receivableLedger = await createLedger(`Trade Receivables ${randomDigits(4)}`, 'asset');
    const outputGstLedger = await createLedger(`Output GST ${randomDigits(4)}`, 'liability');
    const revenueLedger = await createLedger(`Contract Revenue ${randomDigits(4)}`, 'income');

    const custGstin = validMaharashtraGstin();
    const custRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        code: `CUS${randomDigits(4)}`,
        name: `Metro Civic Authority ${randomDigits(4)}`,
        type: 'customer',
        contactName: 'Chief Engineer',
        phone: '9822012345',
        email: '',
        address: '101 Civic Chambers, Pune',
        stateCode: '27',
        pincode: '411001',
        pan: custGstin.slice(2, 12),
        gstin: custGstin,
        paymentTermsDays: 15,
        creditLimitPaise: null,
        allowDuplicate: true,
      },
    });
    expect(custRes.status()).toBe(201);
    customer = (await custRes.json()) as Party;

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PRJTPL${randomDigits(3)}`,
        name: 'Elevated Corridor Phase 1',
        clientId: customer.id,
        status: 'active',
        billingType: 'item_rate',
      },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: {
        kind: 'site',
        code: `SITE${randomDigits(3)}`,
        name: 'North Viaduct Yard',
        projectId: project.id,
      },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

    const today = todayInIndia();
    const yearDates = financialYearDates(financialYearStartFor(today, 4), 4);
    const invDate = yearDates.startDate;
    const dueDate = `${invDate.slice(0, 8)}20`;

    const invRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: customer.id,
        invoiceDate: invDate,
        dueDate,
        projectId: project.id,
        siteId: site.id,
        customerGstin: custGstin,
        placeOfSupply: '27',
        narration: narrationText,
        lines: [
          {
            description: 'Pier Pile Cap & Pedestal Works',
            ledgerId: revenueLedger.id,
            quantityMilli: 1000,
            ratePaise: 15_000_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(invRes.status()).toBe(201);
    const draftInvoice = (await invRes.json()) as Invoice;

    const submitRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${draftInvoice.id}/submit`,
    );
    expect(submitRes.ok()).toBe(true);
    const submitted = (await submitRes.json()) as Invoice;
    if (submitted.status !== 'approved') {
      await approveIfPending(ownerApi, company.id, 'invoice', draftInvoice.id);
    }

    const postRes = await ownerApi.post(`/api/c/${company.id}/invoices/${draftInvoice.id}/post`, {
      data: {
        receivableLedgerId: receivableLedger.id,
        taxLedgerId: outputGstLedger.id,
        retentionLedgerId: null,
      },
    });
    expect(postRes.ok(), await postRes.text()).toBe(true);
    invoice = (await postRes.json()) as Invoice;
  });

  test.afterAll(async () => {
    await Promise.all([ownerApi?.dispose(), accountantApi?.dispose(), auditorApi?.dispose()]);
  });

  test('configures all 5 templates, persists uploaded logo and terms, and reflects them in printed invoice PDF', async ({
    appPage,
    openRoute,
  }) => {
    const customTitle = 'TAX INVOICE · SAHYADRI INFRA';
    const customHeaderNote = 'GSTIN verified — subject to Pune jurisdiction.';
    const customTerms = 'Payment due within 15 days. Interest @ 18% p.a. on overdue bills.';
    const customFooter = 'Thank you for your business — Authorised Signatory';
    const logoPng = buildValidLogoPng(48, 24);

    await signIn(appPage, accountant);

    // 1. Verify default Invoice Print Preview and PDF BEFORE editing template.
    await openRoute(`/c/${company.id}/invoices/${invoice.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Print / PDF' }).click();
    const defaultDialog = appPage.getByRole('dialog');
    await expect(defaultDialog).toBeVisible();
    await expect(defaultDialog).toContainText('Tax Invoice');
    await expect(defaultDialog).toContainText(narrationText);
    await expect(defaultDialog.locator('img')).toHaveCount(0);
    await expect(defaultDialog).not.toContainText(customTerms);

    const defaultDownloading = appPage.waitForEvent('download');
    await defaultDialog.getByRole('button', { name: 'Download PDF' }).click();
    const defaultDownload = await defaultDownloading;
    const defaultPdfText = (await readDownloadBytes(defaultDownload)).toString('latin1');
    expect(defaultPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(defaultPdfText).toContain('Tax Invoice');
    expect(defaultPdfText).toContain(narrationText);
    expect(defaultPdfText).not.toContain('/Subtype /Image');
    expect(defaultPdfText).not.toContain(customTerms);
    await defaultDialog.getByRole('button', { name: 'Close' }).click();

    // 2. Navigate via side nav to Document templates and verify all 5 template tabs.
    await appPage
      .getByRole('navigation', { name: 'Side navigation' })
      .getByRole('link', { name: 'Document templates' })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Document templates' }),
    ).toBeVisible();

    const tabs = appPage.getByRole('tablist', { name: 'Document template types' });
    for (const tabLabel of ['Invoice', 'Quotation', 'Purchase order', 'Voucher', 'Expense claim']) {
      await expect(tabs.getByRole('tab', { name: tabLabel })).toBeVisible();
    }

    // 3. Configure Invoice template: title, header note, field toggle, logo upload, terms, footer.
    await appPage.getByLabel(/^Document title/).fill(customTitle);
    await appPage.getByLabel(/^Header note/).fill(customHeaderNote);
    await appPage.getByLabel('Show Narration').uncheck();
    await expect(appPage.getByLabel('Show GSTIN')).toBeChecked();
    await expect(appPage.getByLabel('Show Project')).toBeChecked();

    await appPage.getByLabel('Logo file').setInputFiles({
      name: 'sahyadri-logo.png',
      mimeType: 'image/png',
      buffer: logoPng,
    });
    await expect(appPage.getByText('sahyadri-logo.png')).toBeVisible();

    await appPage.getByLabel(/^Terms & conditions/).fill(customTerms);
    await appPage.getByLabel(/^Footer note/).fill(customFooter);

    const livePreview = appPage.getByRole('region', { name: 'Live layout preview' });
    await expect(livePreview).toContainText(customTitle);
    await expect(livePreview).toContainText(customHeaderNote);
    await expect(livePreview).toContainText(customTerms);
    await expect(livePreview).toContainText(customFooter);
    await expect(livePreview).not.toContainText('Sample narration for layout verification.');
    await expect(livePreview.locator('img')).toBeVisible();

    await appPage.getByRole('button', { name: 'Save template' }).click();
    await expect(appPage.getByText('Customized')).toBeVisible();
    await expect(appPage.getByRole('list', { name: 'History' })).toContainText(
      `Edited by ${accountant.displayName}`,
    );

    // Reload page and confirm persistence.
    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Document templates' }),
    ).toBeVisible();
    await expect(appPage.getByLabel(/^Document title/)).toHaveValue(customTitle);
    await expect(appPage.getByLabel(/^Header note/)).toHaveValue(customHeaderNote);
    await expect(appPage.getByLabel('Show Narration')).not.toBeChecked();
    await expect(appPage.getByLabel(/^Terms & conditions/)).toHaveValue(customTerms);
    await expect(appPage.getByLabel(/^Footer note/)).toHaveValue(customFooter);
    await expect(
      appPage.locator('section').first().getByText('sahyadri-logo.png'),
    ).toBeVisible();
    await expect(appPage.locator('img[alt="sahyadri-logo.png"]').first()).toBeVisible();

    // 4. Configure Purchase order and Voucher tabs and download sample PDF for Purchase order.
    await tabs.getByRole('tab', { name: 'Purchase order' }).click();
    await appPage.getByLabel(/^Document title/).fill('PURCHASE ORDER · SAHYADRI');
    await appPage
      .getByLabel(/^Terms & conditions/)
      .fill('Deliveries require signed weighbridge slip at gate.');
    await appPage.getByRole('button', { name: 'Save template' }).click();
    await expect(appPage.getByText('Customized')).toBeVisible();

    const poSampleDownloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Download sample PDF' }).click();
    const poSampleDownload = await poSampleDownloading;
    const poSampleText = (await readDownloadBytes(poSampleDownload)).toString('latin1');
    expect(poSampleText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(poSampleText).toContain('PURCHASE ORDER - SAHYADRI');
    expect(poSampleText).toContain('Deliveries require signed weighbridge slip at gate.');

    // Verify all 5 templates are returned cleanly via API and Auditor cannot mutate templates.
    const listRes = await auditorApi.get(`/api/c/${company.id}/document-templates`);
    expect(listRes.ok()).toBe(true);
    const listBody = (await listRes.json()) as DocumentTemplate[];
    expect(listBody.map((t) => t.documentType)).toEqual([
      'invoice',
      'quotation',
      'purchase_order',
      'voucher',
      'expense_claim',
    ]);
    const deniedPut = await auditorApi.put(`/api/c/${company.id}/document-templates/invoice`, {
      data: { title: 'Tampered', headerNote: '', termsAndConditions: '', footerNote: '' },
    });
    expect(deniedPut.status()).toBe(403);

    // 5. Return to posted Invoice and verify Print Preview + downloaded PDF reflect logo, terms, and hidden narration.
    await openRoute(`/c/${company.id}/invoices/${invoice.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Print / PDF' }).click();
    const updatedDialog = appPage.getByRole('dialog');
    await expect(updatedDialog).toBeVisible();
    await expect(updatedDialog).toContainText(customTitle);
    await expect(updatedDialog).toContainText(customHeaderNote);
    await expect(updatedDialog).toContainText(customTerms);
    await expect(updatedDialog).toContainText(customFooter);
    await expect(updatedDialog).toContainText(project.name);
    await expect(updatedDialog).toContainText(customer.gstin);
    await expect(updatedDialog).not.toContainText(narrationText);

    const dialogLogoImg = updatedDialog.locator('img[alt="sahyadri-logo.png"]');
    await expect(dialogLogoImg).toBeVisible();
    const logoLoaded = await dialogLogoImg.evaluate(
      (img: HTMLImageElement) => img.complete && img.naturalWidth === 48 && img.naturalHeight === 24,
    );
    expect(logoLoaded).toBe(true);

    const updatedDownloading = appPage.waitForEvent('download');
    await updatedDialog.getByRole('button', { name: 'Download PDF' }).click();
    const updatedDownload = await updatedDownloading;
    expect(updatedDownload.suggestedFilename()).toContain(invoice.invoiceNumber);
    const updatedPdfText = (await readDownloadBytes(updatedDownload)).toString('latin1');
    expect(updatedPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(updatedPdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(updatedPdfText).toContain('TAX INVOICE - SAHYADRI INFRA');
    expect(updatedPdfText).toContain('/Subtype /Image');
    expect(updatedPdfText).toContain('/Filter /FlateDecode');
    expect(updatedPdfText).toContain('/Width 48 /Height 24');
    expect(updatedPdfText).toContain('/Im1 Do');
    expect(updatedPdfText).toContain('% Logo: sahyadri-logo.png');
    expect(updatedPdfText).toContain('GSTIN verified - subject to Pune jurisdiction.');
    expect(updatedPdfText).toContain(customTerms);
    expect(updatedPdfText).toContain('Thank you for your business - Authorised Signatory');
    expect(updatedPdfText).toContain(customer.gstin);
    expect(updatedPdfText).toContain(project.name);
    expect(updatedPdfText).not.toContain(narrationText);
  });
});
