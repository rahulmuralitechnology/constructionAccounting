import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type net from 'node:net';
import type { Page, PlaywrightWorkerArgs } from '@playwright/test';
import type { SessionInfo } from '@ledgerworks/core';
import type { Company, Ledger } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { createUser, DEPLOY_URL, exportCaddyRootCertificate, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const TAILSCALE_URL = process.env.LEDGERWORKS_TAILSCALE_URL ?? 'https://ledgerworks-ts.localhost:8443';
const AUDITOR_TUNNEL_URL = process.env.LEDGERWORKS_AUDITOR_URL ?? 'https://audit.localhost:8443';
const UNREACHABLE_URL = 'https://127.0.0.1:9';

async function signInUi(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
    timeout: 15_000,
  });
}

async function seedCompanyWithSampleVoucher(
  playwright: PlaywrightWorkerArgs['playwright'],
  label: string,
): Promise<{
  owner: TestUser;
  company: Company;
  ledgers: Ledger[];
  voucherDate: string;
}> {
  const owner = createUser(`${label}-owner`, { owner: true });
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  try {
    const loginRes = await api.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(loginRes.status(), await loginRes.text()).toBe(200);

    const company = await createCompanyViaApi(api, label);
    const fyRes = await api.get(`/api/c/${company.id}/financial-years`);
    expect(fyRes.status()).toBe(200);
    const years = (await fyRes.json()) as Array<{ startDate: string }>;
    const voucherDate = years[0]?.startDate ?? '2026-04-01';

    const groupsRes = await api.get(`/api/c/${company.id}/ledger-groups`);
    expect(groupsRes.status()).toBe(200);
    const groups = (await groupsRes.json()) as Array<{ id: string; nature: string }>;
    const drGroup = groups.find((g) => g.nature === 'asset') ?? groups[0]!;
    const crGroup = groups.find((g) => g.nature === 'equity' || g.nature === 'income') ?? groups[1] ?? drGroup;

    const drRes = await api.post(`/api/c/${company.id}/ledgers`, {
      data: { name: 'Site Imprest Cash', groupId: drGroup.id },
    });
    expect(drRes.status(), await drRes.text()).toBe(201);
    const drLedger = (await drRes.json()) as Ledger;

    const crRes = await api.post(`/api/c/${company.id}/ledgers`, {
      data: { name: 'Working Capital', groupId: crGroup.id },
    });
    expect(crRes.status(), await crRes.text()).toBe(201);
    const crLedger = (await crRes.json()) as Ledger;
    const ledgers = [drLedger, crLedger];

    const voucherRes = await api.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate,
        narration: 'Initial verification entry',
        lines: [
          { ledgerId: drLedger.id, debitPaise: 2500000, creditPaise: 0 },
          { ledgerId: crLedger.id, debitPaise: 0, creditPaise: 2500000 },
        ],
      },
    });
    expect(voucherRes.status(), await voucherRes.text()).toBe(201);
    const draft = (await voucherRes.json()) as { id: string };

    const postRes = await api.post(`/api/c/${company.id}/vouchers/${draft.id}/post`);
    expect(postRes.status(), await postRes.text()).toBe(200);

    return { owner, company, ledgers, voucherDate };
  } finally {
    await api.dispose();
  }
}

/**
 * Starts a local HTTP forwarder representing the office LAN server address so tests can shut down
 * LAN connectivity mid-session while keeping Tailscale reachable on Caddy.
 */
async function startLanForwarder(): Promise<{ url: string; close: () => Promise<void> }> {
  const ca = readFileSync(exportCaddyRootCertificate());
  const deployOrigin = new URL(DEPLOY_URL);
  const sockets = new Set<net.Socket>();

  const server = http.createServer((req, res) => {
    const bodyChunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => bodyChunks.push(chunk));
    req.on('end', () => {
      const headers: Record<string, string | string[] | undefined> = {
        ...req.headers,
        host: deployOrigin.host,
      };
      const upstream = https.request(
        {
          hostname: deployOrigin.hostname,
          port: Number(deployOrigin.port || 443),
          path: req.url,
          method: req.method,
          headers,
          ca,
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      if (bodyChunks.length > 0) {
        upstream.write(Buffer.concat(bodyChunks));
      }
      upstream.end();
    });
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as net.AddressInfo;

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

test.describe('F8.06 Remote access (Web)', () => {
  test.skip(({ target }) => target !== 'web', 'Tailscale & Cloudflare Tunnel web checks run on web.');

  test('app is reachable over the Tailscale HTTPS hostname with full read-write access', async ({
    playwright,
  }) => {
    const { owner, company, ledgers, voucherDate } = await seedCompanyWithSampleVoucher(
      playwright,
      'ts-web',
    );

    const context = await playwright.chromium
      .launch()
      .then((browser) => browser.newContext({ baseURL: TAILSCALE_URL, ignoreHTTPSErrors: true }));
    const page = await context.newPage();

    try {
      await page.goto('/');
      await signInUi(page, owner);

      // Even if a client tries to spoof the Cloudflare Tunnel header on Tailscale, Caddy strips it.
      const sessionRes = await page.request.get(`${TAILSCALE_URL}/api/auth/session`, {
        headers: { 'x-ledgerworks-tunnel': 'cloudflare-auditor' },
      });
      expect(sessionRes.status()).toBe(200);
      const session = (await sessionRes.json()) as SessionInfo;
      expect(session.accessChannel).toBe('tailscale');
      expect(session.tunnelReadOnly).toBe(false);

      // Security settings displays configured Tailscale & Cloudflare Auditor endpoints.
      await page.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Security settings' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Remote access' })).toBeVisible();
      await expect(page.getByText('Tailscale HTTPS', { exact: true })).toBeVisible();
      await expect(page.getByText('ledgerworks-ts.localhost')).toBeVisible();
      await expect(page.getByText('audit.localhost')).toBeVisible();

      // Open company over Tailscale and verify read + write API access both succeed.
      await page.goto(`/c/${company.id}/ledgers`);
      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();

      const createVoucher = await page.request.post(`${TAILSCALE_URL}/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration: 'Created over Tailscale HTTPS',
          lines: [
            { ledgerId: ledgers[0]!.id, debitPaise: 500000, creditPaise: 0 },
            { ledgerId: ledgers[1]!.id, debitPaise: 0, creditPaise: 500000 },
          ],
        },
      });
      expect(createVoucher.status(), await createVoucher.text()).toBe(201);
    } finally {
      await context.browser()?.close();
    }
  });

  test('external auditor connecting through Cloudflare Tunnel has strictly read-only access', async ({
    playwright,
  }) => {
    const { owner, company, ledgers, voucherDate } = await seedCompanyWithSampleVoucher(
      playwright,
      'cf-auditor',
    );
    const accountant = createUser('cf-accountant');
    grantCompany(accountant.email, company.code, 'accountant');

    const auditor = createUser('cf-auditor');
    grantCompany(auditor.email, company.code, 'auditor');

    const browser = await playwright.chromium.launch();
    const context = await browser.newContext({
      baseURL: AUDITOR_TUNNEL_URL,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();

    try {
      await page.goto('/');

      // Owners and non-auditor staff are blocked from signing in through the external auditor tunnel.
      for (const nonAuditor of [owner, accountant]) {
        await page.getByLabel('Email').fill(nonAuditor.email);
        await page.getByLabel('Password').fill(nonAuditor.password);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(
          page.getByText(/External auditor tunnel access is restricted to/i),
        ).toBeVisible();
      }

      // External auditor signs in cleanly through the Cloudflare Tunnel hostname.
      await signInUi(page, auditor);
      await expect(
        page.getByRole('status', { name: 'External auditor read-only access' }),
      ).toContainText('External auditor tunnel — read-only access');
      await expect(page.getByText('Read-only tunnel', { exact: true })).toBeVisible();

      const sessionRes = await page.request.get(`${AUDITOR_TUNNEL_URL}/api/auth/session`);
      expect(sessionRes.status()).toBe(200);
      const session = (await sessionRes.json()) as SessionInfo;
      expect(session.accessChannel).toBe('cloudflare_tunnel');
      expect(session.tunnelReadOnly).toBe(true);

      // Reads (Ledgers, Vouchers, Trial Balance) succeed normally for the auditor.
      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: company.legalName })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();

      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Trial balance' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();

      const tbRes = await page.request.get(`${AUDITOR_TUNNEL_URL}/api/c/${company.id}/trial-balance`);
      expect(tbRes.status()).toBe(200);

      // Every write mutation across the Cloudflare Tunnel is rejected with 403 TUNNEL_READ_ONLY.
      for (const attempt of [
        page.request.post(`${AUDITOR_TUNNEL_URL}/api/c/${company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate,
            narration: 'Should be blocked',
            lines: [
              { ledgerId: ledgers[0]!.id, debitPaise: 100000, creditPaise: 0 },
              { ledgerId: ledgers[1]!.id, debitPaise: 0, creditPaise: 100000 },
            ],
          },
        }),
        page.request.post(`${AUDITOR_TUNNEL_URL}/api/companies`, { data: { legalName: 'Blocked' } }),
        page.request.post(`${AUDITOR_TUNNEL_URL}/api/backups/run`, { data: {} }),
        page.request.put(`${AUDITOR_TUNNEL_URL}/api/notifications/preferences`, {
          data: { preferences: [] },
        }),
      ]) {
        const res = await attempt;
        expect(res.status()).toBe(403);
        expect(await res.json()).toMatchObject({ code: 'TUNNEL_READ_ONLY' });
      }
    } finally {
      await browser.close();
    }
  });
});

test.describe('F8.06 Remote access (Desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop LAN -> Tailscale failover runs on desktop.');

  test('desktop connects via Tailscale at startup when LAN is unreachable and switches automatically mid-session when LAN drops', async ({
    playwright,
  }) => {
    const { company } = await seedCompanyWithSampleVoucher(playwright, 'desk-failover');
    const accountant = createUser('desk-failover-staff');
    grantCompany(accountant.email, company.code, 'accountant');

    // 1. Cold-start fallback when LAN is unreachable: chooses Tailscale automatically.
    const coldStart = await launchDesktop(playwright, {
      profileDir: newProfileDir(),
      servers: { lan: UNREACHABLE_URL, tailscale: TAILSCALE_URL },
    });
    try {
      await expect(
        coldStart.page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
      ).toBeVisible();
      const note = coldStart.page.getByRole('region', { name: 'Server connection' });
      await expect(note).toContainText('Connected over Tailscale');
      await expect(note).toContainText(TAILSCALE_URL);
    } finally {
      await coldStart.close();
    }

    // 2. Live mid-session failover: starts on LAN proxy, drops LAN while signed in, fails over cleanly to Tailscale.
    const lanProxy = await startLanForwarder();
    const liveDesktop = await launchDesktop(playwright, {
      profileDir: newProfileDir(),
      servers: { lan: lanProxy.url, tailscale: TAILSCALE_URL },
    });
    try {
      const page = liveDesktop.page;
      await expect(
        page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
        'Connected over Office network (LAN)',
      );

      await signInUi(page, accountant);
      await expect(page.getByText('Office LAN', { exact: true })).toBeVisible();

      // Cut off the office LAN proxy while the user remains signed in.
      await lanProxy.close();

      // Clicking into the company triggers an API request over LAN -> fails -> seamlessly retries over Tailscale.
      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: company.legalName })
        .click();

      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText('Tailscale', { exact: true })).toBeVisible();

      // Opening Server Connection confirms the active connection switched to the Tailscale HTTPS URL.
      await page.getByText('Tailscale', { exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Server connection' })).toBeVisible();
      await expect(page.getByRole('status')).toContainText(
        `Connected to ${TAILSCALE_URL} over Tailscale.`,
      );
    } finally {
      await lanProxy.close().catch(() => {});
      await liveDesktop.close();
    }
  });
});
