import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  CLIENT_HEADER,
  DEVICE_ID_HEADER,
  DEVICE_TOKEN_HEADER,
  type DesktopBridge,
} from '@ledgerworks/core';
import {
  EMPTY_PARTY,
  formatFileSize,
  formatPaise,
  type Company,
  type DimensionValue,
  type Ledger,
  type Party,
  type Project,
  type SyncAttachmentUploadRequest,
  type SyncAttachmentUploadResponse,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import {
  createUser,
  DEPLOY_URL,
  exportCaddyRootCertificate,
  type TestUser,
} from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** Builds a valid 16x16 RGB PNG receipt photo so Chromium decodes it with naturalWidth === 16. */
function makeReceiptPng(): Buffer {
  const width = 16;
  const height = 16;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB color
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // filter type None
    for (let x = 0; x < width; x += 1) {
      const border = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      const stripe = y % 4 === 2 && x >= 3 && x <= 12;
      const offset = 1 + x * 3;
      row[offset] = border ? 24 : stripe ? 46 : 250;
      row[offset + 1] = border ? 78 : stripe ? 111 : 248;
      row[offset + 2] = border ? 62 : stripe ? 94 : 242;
    }
    rawRows.push(row);
  }

  const compressed = deflateSync(Buffer.concat(rawRows));
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

interface TransientFailureProxy {
  url: string;
  requestOrder: string[];
  uploadStatuses: number[];
  capturedUploads: SyncAttachmentUploadRequest[];
  holdUploads: boolean;
  close: () => Promise<void>;
}

async function startAttachmentProxy(options: {
  failFirstUploads: number;
  holdAfterFailure?: boolean;
}): Promise<TransientFailureProxy> {
  const target = new URL(DEPLOY_URL);
  const caCert = readFileSync(exportCaddyRootCertificate());
  let remainingFailures = options.failFirstUploads;
  const state: TransientFailureProxy = {
    url: '',
    requestOrder: [],
    uploadStatuses: [],
    capturedUploads: [],
    holdUploads: Boolean(options.holdAfterFailure),
    close: async () => {},
  };

  const server = http.createServer((clientReq, clientRes) => {
    const chunks: Buffer[] = [];
    clientReq.on('data', (chunk: Buffer) => chunks.push(chunk));
    clientReq.on('end', () => {
      const bodyBuf = Buffer.concat(chunks);
      const reqPath = (clientReq.url ?? '/').split('?')[0] ?? '/';
      state.requestOrder.push(reqPath);

      if (clientReq.method === 'POST' && reqPath === '/api/sync/attachments') {
        try {
          state.capturedUploads.push(
            JSON.parse(bodyBuf.toString('utf8')) as SyncAttachmentUploadRequest,
          );
        } catch {
          // ignore malformed test payload
        }

        if (remainingFailures > 0 || state.holdUploads) {
          if (remainingFailures > 0) remainingFailures -= 1;
          state.uploadStatuses.push(503);
          const errPayload = JSON.stringify({
            code: 'UNAVAILABLE',
            message: 'Temporary attachment storage outage.',
          });
          clientRes.writeHead(503, {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(errPayload),
          });
          clientRes.end(errPayload);
          return;
        }
      }

      const upstreamUrl = new URL(clientReq.url ?? '/', target);
      const transport = upstreamUrl.protocol === 'https:' ? https : http;
      const upstreamHeaders: http.OutgoingHttpHeaders = {
        ...clientReq.headers,
        host: upstreamUrl.host,
      };

      const upstreamReq = transport.request(
        upstreamUrl,
        {
          method: clientReq.method,
          headers: upstreamHeaders,
          ...(upstreamUrl.protocol === 'https:'
            ? { ca: caCert, servername: upstreamUrl.hostname }
            : {}),
        },
        (upstreamRes) => {
          if (clientReq.method === 'POST' && reqPath === '/api/sync/attachments') {
            state.uploadStatuses.push(upstreamRes.statusCode ?? 0);
          }
          clientRes.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(clientRes);
        },
      );

      upstreamReq.on('error', (err) => {
        const msg = JSON.stringify({ code: 'BAD_GATEWAY', message: err.message });
        clientRes.writeHead(502, { 'content-type': 'application/json' });
        clientRes.end(msg);
      });

      if (bodyBuf.length > 0) {
        upstreamReq.write(bodyBuf);
      }
      upstreamReq.end();
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  state.url = `http://127.0.0.1:${addr.port}`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  return state;
}

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(user.email);
  await passwordInput.fill(user.password);
  if ((await emailInput.inputValue()) !== user.email) {
    await emailInput.fill(user.email);
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function runAttachmentUploadJourney(
  playwright: PlaywrightWorkerArgs['playwright'],
  webPage: Page,
) {
  const owner = createUser('attbg-owner', { owner: true });
  const accountant = createUser('attbg-acc');
  const prefix = `A${randomDigits(4)}`;

  const ownerApi = await loginApi(playwright, owner);
  const accountantApi = await loginApi(playwright, accountant);
  const proxy = await startAttachmentProxy({ failFirstUploads: 1, holdAfterFailure: true });

  const receiptPng = {
    name: 'receipt-photo.png',
    mimeType: 'image/png',
    buffer: makeReceiptPng(),
  };

  try {
    // 1. Seed company, expense ledger, project, site, and supplier.
    const company: Company = await createCompanyViaApi(ownerApi, 'Sahyadri Earthworks');
    grantCompany(accountant.email, company.code, 'accountant');

    const dieselRes = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Plant Diesel & Fuel ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(dieselRes.status(), await dieselRes.text()).toBe(201);
    const dieselLedger = (await dieselRes.json()) as Ledger;

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `NH48-${randomDigits(3)}`, name: 'NH-48 Flyover Approaches' },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `KTR-${randomDigits(3)}`, name: 'Katraj Batching Camp' },
    });
    expect(siteRes.status(), await siteRes.text()).toBe(201);
    const site = (await siteRes.json()) as DimensionValue;

    const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-BFS',
        name: 'Bharat Fuel & Lubricants',
        type: 'supplier',
        paymentTermsDays: 30,
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    const supplier = (await supplierRes.json()) as Party;

    // 2. Launch desktop online, sign in, approve installation, and download initial bootstrap.
    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    let deviceId = '';
    try {
      await signIn(desktop.page, accountant);
      const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
      await expect(deviceCard).toContainText('Waiting for approval');
      deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

      const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
        data: { numberPrefix: prefix },
      });
      expect(approveRes.status(), await approveRes.text()).toBe(200);

      await desktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(deviceCard).toContainText('Approved');
      await expect(deviceCard).toContainText('Offline ready');
      await expect(deviceCard).toContainText('Offline database synced (1 company cached)');

      // Internal `/sync/attachments` endpoint must never be callable directly from renderer JS.
      const blockedFromRenderer = await desktop.page.evaluate(async () => {
        const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
        try {
          await bridge.request({ method: 'POST', path: '/sync/attachments', body: {} });
          return false;
        } catch {
          return true;
        }
      });
      expect(blockedFromRenderer).toBe(true);
    } finally {
      await desktop.close();
    }

    const deviceIdentity = JSON.parse(
      readFileSync(path.join(profileDir, 'device.json'), 'utf8'),
    ) as { id: string; token: string };
    expect(deviceIdentity.id).toBe(deviceId);

    // 3. Relaunch desktop offline, create a draft supplier bill, and attach a receipt photo locally.
    const offlineInvoiceNo = `BFS/RCPT/2026/${randomDigits(4)}`;
    desktop = await launchDesktop(playwright, {
      profileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = desktop;
      await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
        'Working offline — server unreachable',
      );
      await signIn(page, accountant);

      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: new RegExp(company.legalName) })
        .click();
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();

      await page.getByRole('button', { name: 'New bill' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'New supplier bill' }),
      ).toBeVisible();

      await chooseFrom(page, 'Supplier', supplier.name);
      await page.getByLabel('Supplier invoice number').fill(offlineInvoiceNo);
      await fillDate(page, /^Invoice date/, '2026-10-18');
      await page.getByLabel('Description for line 1').fill('HSD diesel for excavator & roller');
      await chooseFrom(page, 'Ledger for line 1', dieselLedger.name);
      await page.getByLabel('Quantity for line 1').fill('200');
      await page.getByLabel('Rate for line 1').fill('92');
      await selectOption(page, 'GST for line 1', '18%');
      await selectOption(page, 'Project for line 1', new RegExp(project.name));
      await selectOption(page, 'Site for line 1', new RegExp(site.name));

      const totals = page.getByRole('region', { name: 'Bill totals' });
      await expect(totals.getByLabel('Bill total')).toHaveText(money(21_712));

      await page.getByRole('button', { name: 'Save bill' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${offlineInvoiceNo}` }),
      ).toBeVisible();

      // Attach receipt photo while completely offline.
      const attachments = page.getByRole('region', { name: 'Attachments' });
      const table = attachments.getByRole('table', { name: 'Bill attachments' });
      await expect(table).toContainText('No documents yet.');
      await attachments.getByLabel('Document file').setInputFiles(receiptPng);
      await attachments.getByRole('button', { name: 'Upload document' }).click();

      await expect(attachments.getByRole('alert')).toHaveText(`${receiptPng.name} uploaded.`);
      const row = table.getByRole('row', { name: new RegExp(receiptPng.name) });
      await expect(row).toContainText('Queued to upload');
      await expect(row).toContainText('Invoice copy');
      await expect(row).toContainText(formatFileSize(receiptPng.buffer.length));

      await expect(page.getByRole('banner')).toContainText('1 pending change');
      await expect(page.getByRole('banner')).toContainText('1 pending attachment');

      // Preview the receipt photo locally on Desktop while still offline.
      await row.getByRole('button', { name: `View ${receiptPng.name}` }).click();
      const offlineDialog = page.getByRole('dialog', { name: receiptPng.name });
      await expect(offlineDialog).toBeVisible();
      const offlineImg = offlineDialog.getByRole('img', { name: receiptPng.name });
      await expect(offlineImg).toBeVisible();
      await expect
        .poll(() =>
          offlineImg.evaluate((el) => {
            const img = el as HTMLImageElement;
            return img.complete ? img.naturalWidth : 0;
          }),
        )
        .toBe(16);
      await offlineDialog.getByRole('button', { name: 'Close' }).click();
      await expect(offlineDialog).toHaveCount(0);

      // Verify encryption at rest: zero plaintext filename, PNG header, or base64 bytes on disk.
      const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      const pngBase64Snippet = receiptPng.buffer.toString('base64').slice(0, 24);
      const sqliteFiles = readdirSync(profileDir).filter((name) => name.startsWith('offline.db'));
      expect(sqliteFiles.length).toBeGreaterThan(0);
      for (const sqliteFile of sqliteFiles) {
        const rawBytes = readFileSync(path.join(profileDir, sqliteFile));
        const rawText = rawBytes.toString('utf8');
        expect(rawText).not.toContain(receiptPng.name);
        expect(rawText).not.toContain(pngBase64Snippet);
        expect(rawBytes.indexOf(pngSignature)).toBe(-1);
      }

      // Check Home device card shows both queued outbox change and queued attachment.
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Home' })
        .click();
      const offlineCard = page.getByRole('region', { name: 'This device' });
      await expect(offlineCard).toContainText('1 offline change queued to sync');
      await expect(offlineCard).toContainText('1 attachment queued to upload');

      // 4. Reconnect via proxy that fails initial attachment upload with 503:
      //    verify outbox replays first, attachment stays safely queued in 'Retrying upload' state,
      //    and then automatic background retry uploads it cleanly without user intervention!
      await offlineCard.getByRole('link', { name: 'Server connection' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Server connection' }),
      ).toBeVisible();
      await page.getByLabel('Office network (LAN) address').fill(proxy.url);
      await page.getByRole('button', { name: 'Save and connect' }).click();

      await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
      await expect.poll(() => proxy.uploadStatuses.length).toBeGreaterThanOrEqual(1);
      expect(proxy.uploadStatuses[0]).toBe(503);

      // Outbox command MUST have been pushed before `/api/sync/attachments` was attempted.
      const firstPushIdx = proxy.requestOrder.indexOf('/api/sync/push');
      const firstAttIdx = proxy.requestOrder.indexOf('/api/sync/attachments');
      expect(firstPushIdx).toBeGreaterThanOrEqual(0);
      expect(firstAttIdx).toBeGreaterThan(firstPushIdx);

      // Bill outbox is already synced (0 pending changes), while attachment stays queued & retrying!
      const retryingCard = page.getByRole('region', { name: 'This device' });
      await expect(retryingCard).not.toContainText('offline change queued to sync');
      await expect(retryingCard).toContainText('1 attachment queued to upload');
      await expect(retryingCard).toContainText(
        'Attachment upload will retry automatically: Temporary attachment storage outage.',
      );
      await expect(page.getByRole('banner')).toContainText('1 pending attachment');

      // Open the bill while upload is held to confirm 'Retrying upload' chip and local preview work.
      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: new RegExp(company.legalName) })
        .click();
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      await page
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row')
        .filter({ hasText: offlineInvoiceNo })
        .click();
      const retryingRow = page
        .getByRole('table', { name: 'Bill attachments' })
        .getByRole('row', { name: new RegExp(receiptPng.name) });
      await expect(retryingRow).toContainText('Retrying upload');

      // Lift the storage outage so the automatic background retry timer uploads the receipt photo!
      proxy.holdUploads = false;
      await expect.poll(() => proxy.uploadStatuses.includes(201), { timeout: 15_000 }).toBe(true);

      // Navigate back to Home and confirm pending attachment queue has drained to 0.
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Home' })
        .click();
      const syncedCard = page.getByRole('region', { name: 'This device' });
      await expect(syncedCard).not.toContainText('queued to upload');
      await expect(syncedCard).not.toContainText('Attachment upload will retry automatically');
      await expect(page.getByRole('banner')).not.toContainText('pending attachment');
    } finally {
      await desktop.close();
    }

    // 5. Open Web app, navigate to the synced supplier bill, view the receipt photo in the browser,
    //    and verify the downloaded bytes match the exact PNG attached offline!
    await webPage.goto('/');
    await signIn(webPage, accountant);
    await webPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: new RegExp(company.legalName) })
      .click();
    await webPage
      .getByRole('navigation', { name: 'Side navigation' })
      .getByRole('link', { name: 'Supplier bills' })
      .click();
    await expect(webPage.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();

    const webGrid = webPage.getByRole('grid', { name: 'Bills' });
    const billRow = webGrid.getByRole('row').filter({ hasText: offlineInvoiceNo });
    await expect(billRow).toHaveCount(1);
    await billRow.click();

    await expect(
      webPage.getByRole('heading', { level: 1, name: `Bill ${offlineInvoiceNo}` }),
    ).toBeVisible();

    const webAttachments = webPage.getByRole('region', { name: 'Attachments' });
    const webTable = webAttachments.getByRole('table', { name: 'Bill attachments' });
    const webFileRow = webTable.getByRole('row', { name: new RegExp(receiptPng.name) });
    await expect(webFileRow).toContainText('Invoice copy');
    await expect(webFileRow).toContainText(formatFileSize(receiptPng.buffer.length));
    await expect(webFileRow).toContainText(accountant.displayName);
    await expect(
      webPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: `Attached ${receiptPng.name}` }),
    ).toHaveCount(1);

    // Click View on Web and verify the receipt photo renders cleanly inside the preview dialog.
    await webFileRow.getByRole('button', { name: `View ${receiptPng.name}` }).click();
    const webDialog = webPage.getByRole('dialog', { name: receiptPng.name });
    await expect(webDialog).toBeVisible();
    const webImg = webDialog.getByRole('img', { name: receiptPng.name });
    await expect(webImg).toBeVisible();
    await expect
      .poll(() =>
        webImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete ? `${img.naturalWidth}x${img.naturalHeight}` : '0x0';
        }),
      )
      .toBe('16x16');
    await webDialog.getByRole('button', { name: 'Close' }).click();
    await expect(webDialog).toHaveCount(0);

    // Download the receipt photo from Web and assert byte-for-byte identity.
    const downloading = webPage.waitForEvent('download');
    await webFileRow.getByRole('button', { name: `Download ${receiptPng.name}` }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(receiptPng.name);
    const downloadedBytes = await readFile(await download.path());
    expect(downloadedBytes.equals(receiptPng.buffer)).toBe(true);

    // 6. Verify idempotency: replaying the exact same `/api/sync/attachments` payload returns 200
    //    `idempotent: true` without duplicating the attachment or audit entry on Web!
    expect(proxy.capturedUploads.length).toBeGreaterThanOrEqual(1);
    const replayPayload = proxy.capturedUploads[0]!;
    const replayRes = await accountantApi.post('/api/sync/attachments', {
      headers: {
        [CLIENT_HEADER]: 'desktop',
        [DEVICE_ID_HEADER]: deviceIdentity.id,
        [DEVICE_TOKEN_HEADER]: deviceIdentity.token,
      },
      data: replayPayload,
    });
    expect(replayRes.status(), await replayRes.text()).toBe(200);
    const replayBody = (await replayRes.json()) as SyncAttachmentUploadResponse;
    expect(replayBody).toMatchObject({
      status: 'uploaded',
      idempotent: true,
      document: {
        id: replayPayload.attachmentId,
        fileName: receiptPng.name,
      },
    });

    await webPage.reload();
    await expect(
      webPage
        .getByRole('table', { name: 'Bill attachments' })
        .getByRole('row', { name: new RegExp(receiptPng.name) }),
    ).toHaveCount(1);
    await expect(
      webPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: `Attached ${receiptPng.name}` }),
    ).toHaveCount(1);
  } finally {
    await proxy.close();
    await ownerApi.dispose();
    await accountantApi.dispose();
  }
}

test.describe('F3.06 Attachment background upload (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led offline attachment upload journey.');

  test('saves a receipt photo locally offline, retries transient upload failures, and makes it viewable on web after sync', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await runAttachmentUploadJourney(playwright, webPage);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F3.06 Attachment background upload (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led offline attachment upload journey.');

  test('displays and previews on web a receipt photo attached offline on desktop after background sync', async ({
    appPage,
    playwright,
  }) => {
    await runAttachmentUploadJourney(playwright, appPage);
  });
});
