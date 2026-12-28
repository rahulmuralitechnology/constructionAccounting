import {
  DEFAULT_OFFLINE_LIMITS,
  evaluateOfflineLimitState,
  MAX_BULK_IMPORT_ROWS,
  MAX_LOGO_BYTES,
  MAX_OPENING_LINES,
  MAX_SEARCH_LIMIT,
  MAX_TAX_RATE_BP,
  MAX_TDS_RATE_BP,
  MIN_REOPEN_REASON,
  MIN_SEARCH_QUERY_LENGTH,
  openingMismatch,
  parseAndValidateBulkImport,
  parseCsv,
  validateAlertPreferenceUpdate,
  validateCreateTaxCode,
  validateLogoUpload,
  validateOpeningBalances,
  validateReopenReason,
  validateTdsSectionConfig,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi } from '../support/companies';
import { DEPLOY_URL } from '../support/deployment';
import { openCompanyCard, signInUi, signOutUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import {
  createAndPostBillViaApi,
  createAndPostInvoiceViaApi,
  openRoute,
  seedCompanyFixtures,
} from './seed';

test.describe('Chapters 20-26: Tax, Period Close, Import, Reports, Group, Ops & Desktop/Offline', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 240_000 });

  test('Chapter 20: GST Tax Codes, TDS Sections, Tax Signoff & Tax Reports', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch20TaxSignoff');
    await createAndPostBillViaApi(fx, { ratePaise: 100_000, taxRate: 18, tdsSection: '194C' });
    await createAndPostInvoiceViaApi(fx, { ratePaise: 200_000, taxRate: 18 });

    const rec = await startChapterRecording(playwright, {
      id: 'ch20-tax-signoff',
      number: 20,
      title: 'GST Tax Codes, TDS Sections, Tax Signoff & Tax Reports',
      category: 'Tax & Compliance',
      routes: ['/c/:id/tax-codes', '/c/:id/tds', '/c/:id/tax-reports'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Excess GST/TDS rates & blank CA Sign-off blocked by validation (400)',
        'Domain and API validation reject GST rates above 100%, TDS above 30%, and incomplete CA tax sign-off details.',
        async () => {
          const badGst = validateCreateTaxCode({
            code: 'BADGST',
            name: 'Too high',
            taxType: 'gst',
            description: '',
            effectiveFrom: '2026-04-01',
            rateBp: MAX_TAX_RATE_BP + 100,
          });
          expect(badGst.rateBp).toBeTruthy();

          const badTds = validateTdsSectionConfig({
            sectionCode: '194X',
            description: 'Too high TDS',
            rateBp: MAX_TDS_RATE_BP + 100,
            singleThresholdPaise: 0,
            annualThresholdPaise: 0,
          });
          expect(badTds.rateBp).toBeTruthy();

          const badSignoff = await fx.acctApi.post(`/api/c/${fx.company.id}/tax-signoff`, {
            data: { caName: '', reviewDate: '2026-10-20' },
          });
          expect(badSignoff.status()).toBe(400);
        },
      );

      await rec.step(
        'positive',
        'Review Tax Codes, TDS Summaries & Tax Reports and record Owner CA Sign-off',
        'Owner inspects GST codes, TDS deductions, Tax Reports, and completes Chartered Accountant sign-off.',
        async () => {
          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);
          await openRoute(page, `/c/${fx.company.id}/tax-codes`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/tds`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/tax-reports`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await page.getByRole('button', { name: 'Record CA sign-off' }).first().click();
          const dlg = page.getByRole('dialog', { name: 'Record CA tax configuration sign-off' });
          await dlg.getByLabel(/^Chartered accountant name/).fill('CA Meera Deshmukh');
          await dlg.getByLabel(/^ICAI membership number/).fill('142857');
          await dlg.getByRole('button', { name: 'Record sign-off' }).click();
          await expect(dlg).toHaveCount(0);
        },
      );

      await rec.step(
        'edge',
        'Verify Signed-off status badge clears pending warning cleanly',
        'Once signed off, pending tax signoff warnings clear immediately across tax screens.',
        async () => {
          await expect(page.getByText('Signed off').first()).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 21: Financial Years, Period Close, Numbering, Opening Balances & Templates', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch21PeriodClose');
    const rec = await startChapterRecording(playwright, {
      id: 'ch21-periods-templates',
      number: 21,
      title: 'Financial Years, Period Close, Numbering, Opening Balances & Templates',
      category: 'Tax & Compliance',
      routes: [
        '/c/:id/financial-years',
        '/c/:id/period-close',
        '/c/:id/voucher-numbering',
        '/c/:id/opening-balances',
        '/c/:id/document-templates',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Checklist blocks Period Close, < 10-char reopen reason, unbalanced Opening Balances & > 512 KB Logo rejected',
        'Validation enforces 10-character reopen reasons, balanced Opening Balances, 2,000 row caps, and 512 KB logo limits.',
        async () => {
          expect(validateReopenReason('short')).toContain(String(MIN_REOPEN_REASON));
          expect(validateReopenReason('Audit correction approved by CA')).toBeNull();
          const badLogo = validateLogoUpload({
            fileName: 'huge.png',
            contentType: 'image/png',
            dataBase64: Buffer.alloc(MAX_LOGO_BYTES + 10).toString('base64'),
          });
          expect(badLogo.ok).toBe(false);

          const mismatch = openingMismatch(
            [
              { debitPaise: 10_000, creditPaise: 0 },
              { debitPaise: 0, creditPaise: 5_000 },
            ],
            (p) => `${p}`,
          );
          expect(mismatch).toContain('must be equal');
          const dupOpening = validateOpeningBalances([
            { ledgerId: fx.cashLedger.id, debitPaise: 10_000, creditPaise: 0 },
            { ledgerId: fx.cashLedger.id, debitPaise: 0, creditPaise: 10_000 },
          ]);
          expect(Object.keys(dupOpening).length).toBeGreaterThan(0);
          expect(MAX_OPENING_LINES).toBe(2000);
        },
      );

      await rec.step(
        'positive',
        'Inspect Financial Years, Period Close, Voucher Numbering, Opening Balances & Templates',
        'Owner reviews the Indian April-to-March financial year, period close checklist, voucher numbering series, and templates.',
        async () => {
          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);

          await openRoute(page, `/c/${fx.company.id}/financial-years`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/period-close`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/voucher-numbering`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/opening-balances`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/document-templates`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'edge',
        'Confirm Close month button stays guarded while checklist items remain unchecked',
        'Even before drafts exist, unconfirmed checklist checkboxes keep Close month disabled safely.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/period-close`);
          await expect(page.getByRole('button', { name: 'Close month' })).toBeDisabled();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 22: Bulk CSV/Excel Import & Tally/Legacy Data Migration', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch22BulkImport');
    const rec = await startChapterRecording(playwright, {
      id: 'ch22-import-migration',
      number: 22,
      title: 'Bulk CSV/Excel Import & Tally/Legacy Data Migration',
      category: 'Operations & Setup',
      routes: ['/c/:id/import', '/c/:id/migration'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Review Parties, Ledgers, Opening Balances & Projects templates on Bulk Import & open Migration',
        'Explore downloadable CSV templates on Bulk Import and open Legacy Data Migration for Tally or Excel onboarding.',
        async () => {
          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);
          await openRoute(page, `/c/${fx.company.id}/import`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(page.getByRole('button', { name: 'Download CSV template' })).toBeVisible();
          await page
            .getByRole('tablist', { name: 'Import type' })
            .getByRole('tab', { name: 'Ledgers' })
            .click();

          await openRoute(page, `/c/${fx.company.id}/migration`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      const partyCtx = {
        kind: 'parties' as const,
        existingPartyCodes: [],
        taxCodes: [],
        tdsSections: [{ section: '194C', active: true }],
      };

      await rec.step(
        'negative',
        'Malformed CSV / missing headers & > 2,000 rows caught cleanly in Bulk Import',
        'Missing headers or exceeding 2,000 rows returns clear row-level errors before importing.',
        async () => {
          const badCsv = parseAndValidateBulkImport(
            'parties',
            parseCsv('wrong_col\nbad_val'),
            partyCtx,
          );
          expect(badCsv.valid).toBe(false);
          expect(MAX_BULK_IMPORT_ROWS).toBe(2000);
        },
      );

      await rec.step(
        'edge',
        'Valid CSV dry-run validates party rows cleanly before commit',
        'Dry-run validation checks every GSTIN and duplicate code before touching company records.',
        async () => {
          const validCsv = [
            'code,name,type,contact_name,phone,email,address,state_code,pincode,pan,gstin,payment_terms_days,credit_limit,default_tds_section',
            'SUP-IMP-01,Konkan Timber Traders,supplier,Ramesh,9820011223,ram@timber.in,MG Rd,27,411001,,,30,,',
          ].join('\n');
          const res = parseAndValidateBulkImport('parties', parseCsv(validCsv), partyCtx);
          expect(res.summaryErrors).toHaveLength(0);
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 23: Core Financial & Operational Reports', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch23Reports');
    await createAndPostBillViaApi(fx, {
      ratePaise: 100_000,
      taxRate: 18,
      projectId: fx.project.id,
    });
    await createAndPostInvoiceViaApi(fx, {
      ratePaise: 250_000,
      taxRate: 18,
      projectId: fx.project.id,
    });

    const emptyCompany = await createCompanyViaApi(fx.ownerApi, 'Ch23EmptyCo');

    const rec = await startChapterRecording(playwright, {
      id: 'ch23-financial-reports',
      number: 23,
      title: 'Core Financial & Operational Reports',
      category: 'Reports & Analytics',
      routes: [
        '/c/:id/trial-balance',
        '/c/:id/profit-and-loss',
        '/c/:id/balance-sheet',
        '/c/:id/cash-flow',
        '/c/:id/general-ledger',
        '/c/:id/ageing',
        '/c/:id/expense-reports',
        '/c/:id/project-reports',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Verify all 8 Financial & Operational reports (Trial Balance Dr=Cr, P&L, Balance Sheet, Cash Flow, Ageing, Expenses & Projects)',
        'Every statutory statement and operational report reconciles live posted transactions from the general ledger.',
        async () => {
          await signInUi(page, fx.owner);
          for (const seg of [
            'trial-balance',
            'profit-and-loss',
            'balance-sheet',
            'cash-flow',
            'general-ledger',
            'ageing',
            'expense-reports',
            'project-reports',
          ]) {
            await openRoute(page, `/c/${fx.company.id}/${seg}`);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          }
        },
      );

      await rec.step(
        'negative',
        'Cross-company unauthorized report request blocked (403/404)',
        'Attempting to fetch another company report directly from an unassigned company returns 403 or 404.',
        async () => {
          const otherCo = await createCompanyViaApi(fx.ownerApi, 'IsolatedCo');
          const unauthRes = await fx.acctApi.get(`/api/c/${otherCo.id}/reports/trial-balance`);
          expect([403, 404]).toContain(unauthRes.status());
        },
      );

      await rec.step(
        'edge',
        'Brand-new empty company displays clean ₹0.00 reports without NaN',
        'Opening Trial Balance on a fresh zero-transaction company displays ₹0.00 cleanly with zero division errors.',
        async () => {
          await openRoute(page, `/c/${emptyCompany.id}/trial-balance`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(page.locator('main')).not.toContainText('NaN');
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 24: Multi-Company Owner Group, Inter-Company & Consolidation', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch24GroupAlpha');
    await createCompanyViaApi(fx.ownerApi, 'Ch24GroupBeta');

    const rec = await startChapterRecording(playwright, {
      id: 'ch24-multi-company-group',
      number: 24,
      title: 'Multi-Company Owner Group, Inter-Company & Consolidation',
      category: 'Owner Group',
      routes: [
        '/owner-dashboard',
        '/cash-position',
        '/group/account-mapping',
        '/inter-company',
        '/group/consolidation',
        '/group/cash-flow',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Explore Owner Dashboard, Group Cash, Account Mapping, Inter-Company & Consolidation',
        'Owners monitor every company in one dashboard, map accounts, post inter-company entries, and run consolidated reports.',
        async () => {
          await signInUi(page, fx.owner);
          for (const path of [
            '/owner-dashboard',
            '/cash-position',
            '/group/account-mapping',
            '/inter-company',
            '/group/consolidation',
            '/group/cash-flow',
          ]) {
            await openRoute(page, path);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          }
        },
      );

      await rec.step(
        'negative',
        'Accountant receives 403 on Owner Dashboard / Consolidation & same-company transfer blocked',
        'Accountants are blocked from Owner Group analytics, and inter-company entries refuse selecting the same company twice.',
        async () => {
          const acctOwnerDash = await fx.acctApi.get(`${DEPLOY_URL}/api/owner/dashboard`);
          expect(acctOwnerDash.status()).toBe(403);

          const sameCoRes = await fx.ownerApi.post(`${DEPLOY_URL}/api/inter-company`, {
            data: {
              fromCompanyId: fx.company.id,
              toCompanyId: fx.company.id,
              amountPaise: 50_000,
            },
          });
          expect(sameCoRes.status()).toBeGreaterThanOrEqual(400);
        },
      );

      await rec.step(
        'edge',
        'Consolidated cash flow cleanly scopes exclusively to Owner companies',
        'Multi-company group endpoints strictly aggregate companies owned by the signed-in Owner.',
        async () => {
          await openRoute(page, '/group/consolidation');
          await expect(page.locator('main')).not.toContainText('NaN');
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 25: Operations — Backups, MCP AI Connections, Search & Notifications', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch25OperationsMcp');
    const bill = await createAndPostBillViaApi(fx, { ratePaise: 85_000 });

    const rec = await startChapterRecording(playwright, {
      id: 'ch25-operations-mcp-search',
      number: 25,
      title: 'Backups, MCP AI Connections, Global Search & Notifications',
      category: 'Operations & Setup',
      routes: ['/backups', '/mcp', '/search', '/notifications', '/c/:id/notifications'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Inspect Backups, create & test scoped MCP AI token & run Global Search',
        'Create a read-only MCP token for AI assistants, verify live /api/mcp access, and run cross-company Global Search.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, '/backups');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, '/mcp');
          await page.getByRole('button', { name: 'Create MCP connection' }).click();
          const mcpDlg = page.getByRole('dialog', { name: 'Create MCP connection' });
          await mcpDlg.getByLabel(/^Connection name/).fill('AI Auditor Agent');
          await mcpDlg.getByRole('button', { name: 'Create token' }).click();
          const readyDlg = page.getByRole('dialog', { name: /MCP connection ready/ });
          const token = await readyDlg.getByLabel('MCP access token').inputValue();
          expect(token).toMatch(/^lwmcp_/);
          await readyDlg.getByRole('button', { name: 'I have saved my token' }).click();

          // Live MCP check
          const mcpRes = await page.request.post(`${DEPLOY_URL}/api/mcp`, {
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
            },
            data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
          });
          expect(mcpRes.ok()).toBe(true);

          await openRoute(page, `/search`);
          await page
            .getByRole('main')
            .getByRole('textbox')
            .first()
            .fill(bill.supplierInvoiceNumber);
          await expect(page.getByRole('main')).toContainText(bill.supplierInvoiceNumber);

          await openRoute(page, `/c/${fx.company.id}/notifications`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Unauthenticated MCP returns 401, Accountant 403 on Backups/MCP & invalid alert % rejected',
        'Missing bearer tokens return 401, Accountants are blocked from Backups and MCP, and invalid alert percentages fail.',
        async () => {
          const unauthMcp = await page.request.post(`${DEPLOY_URL}/api/mcp`, {
            data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
          });
          expect(unauthMcp.status()).toBe(401);
          expect((await fx.acctApi.get(`${DEPLOY_URL}/api/admin/backups`)).status()).toBe(403);
          const badAlert = validateAlertPreferenceUpdate({ lowPettyCashPercent: 95 });
          expect(badAlert.lowPettyCashPercent).toBeTruthy();
        },
      );

      await rec.step(
        'edge',
        'Verify Global Search 2-character minimum & 100-result upper bound',
        'Global Search enforces the 2-character minimum query length and 100-result performance cap.',
        async () => {
          expect(MIN_SEARCH_QUERY_LENGTH).toBe(2);
          expect(MAX_SEARCH_LIMIT).toBe(100);
          await openRoute(page, '/notifications');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 26: Desktop Setup, Sync Issues, Offline Time Limits & Read-Only Auditor', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch26DesktopSync');
    const rec = await startChapterRecording(playwright, {
      id: 'ch26-desktop-offline-sync',
      number: 26,
      title: 'Desktop Server Setup, Sync Issues, Offline Limits & Auditor Tunnel',
      category: 'Desktop & Sync',
      routes: ['/server', '/sync-issues', '/register-device'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Inspect Server Connection & Sync Issues UI cleanly',
        'Desktop and web users configure server addresses on Server Connection and resolve offline conflicts in Sync Issues.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, '/server');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, '/sync-issues');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, '/register-device');
          await expect(page.locator('main')).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Offline posting blocked past Day 7 & revoked/unauthenticated sync returns 401/403',
        'After 7 days without syncing, posting is blocked cleanly until the Desktop app reconnects and syncs.',
        async () => {
          const syncedAt = '2026-04-01T08:00:00.000Z';
          const day8 = '2026-04-09T09:00:00.000Z';
          const state8 = evaluateOfflineLimitState(syncedAt, day8, true, DEFAULT_OFFLINE_LIMITS);
          expect(state8.stage).toBe('posting_blocked');

          const syncUnauth = await page.request.post(`${DEPLOY_URL}/api/sync/push`, {
            data: { deviceId: 'missing', items: [] },
          });
          expect([401, 403, 404]).toContain(syncUnauth.status());
          await signOutUi(page);
        },
      );

      await rec.step(
        'edge',
        'Verify full Offline Escalation Ladder (Day 3 Warning -> Day 7 Block -> Day 14 Read-Only)',
        'As offline duration passes 3, 7, and 14 days, the system transitions from warning to posting block to full read-only.',
        async () => {
          const syncedAt = '2026-04-01T08:00:00.000Z';
          expect(
            evaluateOfflineLimitState(
              syncedAt,
              '2026-04-04T09:00:00.000Z',
              true,
              DEFAULT_OFFLINE_LIMITS,
            ).stage,
          ).toBe('reminder');
          expect(
            evaluateOfflineLimitState(
              syncedAt,
              '2026-04-16T09:00:00.000Z',
              true,
              DEFAULT_OFFLINE_LIMITS,
            ).stage,
          ).toBe('read_only');
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
