import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  evaluateSlaMetrics,
  evaluateVolumeTarget,
  FIVE_X_VOLUME_TARGET,
  SLA_THRESHOLDS_MS,
  type PerformanceVolumeSnapshot,
  type SlaMeasurement,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { compose, DEPLOY_URL, sql } from '../support/deployment';

const PERF_OWNER_EMAIL = 'perf-user-001@perf.ledgerworks.local';
const PERF_USER_PASSWORD = 'Perf-scale-benchmark-42!';

interface ScaleSeedSummary {
  skipped: boolean;
  durationMs: number;
  volumes: PerformanceVolumeSnapshot & {
    voucherLines: number;
    bills: number;
    invoices: number;
    officeExpenses: number;
    claims: number;
    mappedLedgers: number;
  };
  ownerEmail: string;
  primaryCompanyCode: string;
  primaryCompanyId: string;
  companyIds: string[];
}

interface LoadTestReport {
  baseUrl: string;
  concurrency: number;
  totalRequests: number;
  durationMs: number;
  summary: {
    totalRequests: number;
    successCount: number;
    errorCount: number;
    errorRate: number;
    minMs: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
    meanMs: number;
  };
  slaCheck: {
    passed: boolean;
    results: Array<{
      metric: string;
      label: string;
      durationMs: number;
      thresholdMs: number;
      passed: boolean;
    }>;
  };
  passed: boolean;
  primaryCompanyId: string;
  perfCompanyIds: string[];
}

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signInPerfOwner(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(PERF_OWNER_EMAIL);
  await passwordInput.fill(PERF_USER_PASSWORD);
  if ((await emailInput.inputValue()) !== PERF_OWNER_EMAIL) {
    await emailInput.fill(PERF_OWNER_EMAIL);
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
    timeout: 20_000,
  });
}

async function selectLedgerOption(page: Page, inputLabel: string, optionName: string) {
  const field = page.getByRole('combobox', { name: inputLabel });
  await field.click();
  await field.fill(optionName);
  await page.getByRole('option', { name: optionName, exact: true }).click();
}

test.describe('F8.01 Performance and capacity targets', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Performance and capacity targets are verified in the web app.',
  );
  test.describe.configure({ mode: 'serial', timeout: 300_000 });

  let seedSummary: ScaleSeedSummary;
  let loadReport: LoadTestReport;
  let dbCompanyCount = 0;
  let dbUserCount = 0;
  let dbDeviceCount = 0;
  let dbTransactionCount = 0;
  let dbPrimaryTxCount = 0;

  test.beforeAll(() => {
    const rawSeed = compose(['exec', '-T', 'api', 'node', 'dist/seed-scale.js']);
    seedSummary = JSON.parse(rawSeed) as ScaleSeedSummary;
    sql(
      'VACUUM ANALYZE vouchers, voucher_lines, bills, invoices, parties, projects, dimension_values;',
    );

    dbCompanyCount = Number(sql("select count(*) from companies where code like 'PERF-%'"));
    dbUserCount = Number(sql("select count(*) from users where email like 'perf-user-%'"));
    dbDeviceCount = Number(sql("select count(*) from devices where number_prefix like 'PD%'"));
    dbTransactionCount = Number(
      sql(
        "select count(*) from vouchers v join companies c on c.id = v.company_id where c.code like 'PERF-%'",
      ),
    );
    dbPrimaryTxCount = Number(
      sql(
        "select count(*) from vouchers v join companies c on c.id = v.company_id where c.code = 'PERF-01'",
      ),
    );

    const loadScriptPath = path.resolve('apps/server/dist/load-test.js');
    const loadResult = spawnSync('node', [loadScriptPath], {
      encoding: 'utf8',
      env: {
        ...process.env,
        LEDGERWORKS_DEPLOY_URL: DEPLOY_URL,
      },
      maxBuffer: 10 * 1024 * 1024,
    });
    if (!loadResult.stdout?.trim()) {
      throw new Error(
        `Load test exited with code ${loadResult.status} and empty stdout. stderr: ${loadResult.stderr}`,
      );
    }
    loadReport = JSON.parse(loadResult.stdout) as LoadTestReport;
    if (loadResult.status !== 0 && loadResult.stderr) {
      console.error('[F8.01 load-test stderr]', loadResult.stderr);
    }
  });

  test.afterAll(() => {
    sql(`
      BEGIN;
      SET LOCAL session_replication_role = replica;
      CREATE TEMP TABLE _perf_co ON COMMIT DROP AS
        SELECT id FROM companies WHERE code LIKE 'PERF-%';
      DELETE FROM sync_changes WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM audit_log WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM group_ledger_mappings WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM opening_balances WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM bill_lines WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM bills WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM invoice_lines WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM invoices WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM office_expenses WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM expense_claims WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM voucher_lines WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM vouchers WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM voucher_number_series WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM dimension_values WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM project_budgets WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM projects WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM parties WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM expense_categories WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM ledgers WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM ledger_groups WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM accounting_periods WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM financial_years WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM company_members WHERE company_id IN (SELECT id FROM _perf_co);
      DELETE FROM companies WHERE id IN (SELECT id FROM _perf_co);
      DELETE FROM devices WHERE number_prefix LIKE 'PD%';
      DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'perf-user-%');
      DELETE FROM audit_log WHERE actor_id IN (SELECT id FROM users WHERE email LIKE 'perf-user-%');
      DELETE FROM users WHERE email LIKE 'perf-user-%';
      COMMIT;
    `);
  });

  test('5x target volume seeded and concurrent API load test satisfies SLA targets', () => {
    expect(seedSummary.companyIds.length).toBeGreaterThanOrEqual(FIVE_X_VOLUME_TARGET.companies);
    expect(dbCompanyCount).toBeGreaterThanOrEqual(FIVE_X_VOLUME_TARGET.companies);
    expect(dbUserCount).toBeGreaterThanOrEqual(FIVE_X_VOLUME_TARGET.users);
    expect(dbDeviceCount).toBeGreaterThanOrEqual(FIVE_X_VOLUME_TARGET.devices);
    expect(dbTransactionCount).toBeGreaterThanOrEqual(FIVE_X_VOLUME_TARGET.transactions);
    expect(dbPrimaryTxCount).toBeGreaterThanOrEqual(
      FIVE_X_VOLUME_TARGET.primaryCompanyTransactions,
    );

    const volumeEval = evaluateVolumeTarget({
      companies: dbCompanyCount,
      users: dbUserCount,
      devices: dbDeviceCount,
      transactions: dbTransactionCount,
      primaryCompanyTransactions: dbPrimaryTxCount,
    });
    expect(volumeEval.met).toBe(true);

    console.log(
      '[F8.01 seed+load]',
      JSON.stringify({
        seed: seedSummary,
        dbCounts: {
          companies: dbCompanyCount,
          users: dbUserCount,
          devices: dbDeviceCount,
          transactions: dbTransactionCount,
          primaryCompanyTransactions: dbPrimaryTxCount,
        },
        loadTest: {
          totalRequests: loadReport.totalRequests,
          durationMs: loadReport.durationMs,
          summary: loadReport.summary,
          slaResults: loadReport.slaCheck.results,
        },
      }),
    );

    expect(loadReport.summary.totalRequests).toBeGreaterThan(0);
    expect(loadReport.summary.errorCount).toBe(0);
    expect(loadReport.passed).toBe(true);
  });

  test('headed web screens, save, annual reports, consolidation and search meet SLAs', async ({
    appPage,
    openRoute,
  }) => {
    await signInPerfOwner(appPage);
    const measurements: SlaMeasurement[] = [];
    const record = (
      metric: SlaMeasurement['metric'],
      label: string,
      durationMs: number,
      thresholdMs: number,
    ) => {
      console.log(`[F8.01 sla] ${metric} | ${label}: ${durationMs}ms (< ${thresholdMs}ms)`);
      measurements.push({ metric, label, durationMs, thresholdMs });
    };

    // Land in PERF-01 workspace so Side navigation links are mounted.
    await openRoute(`/c/${seedSummary.primaryCompanyId}/parties`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Contacts' })).toBeVisible({
      timeout: 15_000,
    });

    // 1. Screen open < 1.5 s: Purchase Bills on heavy PERF-01
    {
      const t0 = performance.now();
      await sideNav(appPage).getByRole('link', { name: 'Purchases', exact: true }).click();
      await expect(
        appPage.getByRole('heading', { level: 1, name: 'Purchase Bills' }),
      ).toBeVisible();
      await expect(
        appPage.getByRole('grid', { name: 'Bills' }).getByRole('row').nth(1),
      ).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record(
        'screenOpen',
        'Screen open: Purchase Bills (PERF-01)',
        durationMs,
        SLA_THRESHOLDS_MS.screenOpen,
      );
    }

    // 2. Screen open < 1.5 s: Money In / Out & Journals on heavy PERF-01
    {
      const t0 = performance.now();
      await sideNav(appPage)
        .getByRole('link', { name: 'Money In / Out & Journals', exact: true })
        .click();
      await expect(
        appPage.getByRole('heading', { level: 1, name: 'Money In / Out & Journals' }),
      ).toBeVisible();
      await expect(
        appPage.getByRole('grid', { name: 'Vouchers' }).getByRole('row').nth(1),
      ).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record(
        'screenOpen',
        'Screen open: Vouchers (PERF-01)',
        durationMs,
        SLA_THRESHOLDS_MS.screenOpen,
      );
    }

    // 3. Screen open < 1.5 s: Projects on heavy PERF-01
    {
      const t0 = performance.now();
      await sideNav(appPage).getByRole('link', { name: 'Projects', exact: true }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
      await expect(appPage.getByText('Perf01 Metro Flyover Phase 1')).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record(
        'screenOpen',
        'Screen open: Projects (PERF-01)',
        durationMs,
        SLA_THRESHOLDS_MS.screenOpen,
      );
    }

    // 4. Save < 0.5 s: Create and save a balanced draft voucher in UI
    await openRoute(`/c/${seedSummary.primaryCompanyId}/vouchers/new`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
    const saveNarration = `Perf SLA browser save ${Date.now()}`;
    await appPage.getByLabel('Narration').fill(saveNarration);
    await selectLedgerOption(appPage, 'Ledger for line 1', 'Perf Office & Travel Expense');
    await appPage.getByLabel('Debit for line 1').fill('150');
    await selectLedgerOption(appPage, 'Ledger for line 2', 'Perf Bank Account');
    await appPage.getByLabel('Credit for line 2').fill('150');

    {
      const t0 = performance.now();
      await appPage.getByRole('button', { name: 'Save draft' }).click();
      await expect(appPage.getByRole('button', { name: 'Edit draft' })).toBeVisible();
      await expect(appPage.getByText(saveNarration)).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record('save', 'Save draft voucher in UI (PERF-01)', durationMs, SLA_THRESHOLDS_MS.save);
    }

    // Expand Reports group before timing single-company annual report renders.
    const reportsToggle = sideNav(appPage).getByRole('button', { name: 'Reports', exact: true });
    if ((await reportsToggle.getAttribute('aria-expanded')) !== 'true') {
      await reportsToggle.click();
    }

    // 5. Single-company annual report < 5 s: Trial Balance on PERF-01 (25,000+ tx)
    {
      const t0 = performance.now();
      await sideNav(appPage).getByRole('link', { name: 'Trial Balance', exact: true }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'Trial Balance' })).toBeVisible();
      await expect(appPage.getByRole('status', { name: 'Totals check' })).toHaveText(
        'Debits equal credits',
      );
      const durationMs = Math.round(performance.now() - t0);
      record(
        'singleCompanyAnnualReport',
        'Annual Trial balance (PERF-01)',
        durationMs,
        SLA_THRESHOLDS_MS.singleCompanyAnnualReport,
      );
    }

    // 6. Single-company annual report < 5 s: Profit & Loss on PERF-01
    {
      const t0 = performance.now();
      await sideNav(appPage).getByRole('link', { name: 'Profit & Loss', exact: true }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'Profit & Loss' })).toBeVisible();
      await expect(appPage.getByRole('table', { name: 'Profit and loss summary' })).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record(
        'singleCompanyAnnualReport',
        'Annual Profit and loss (PERF-01)',
        durationMs,
        SLA_THRESHOLDS_MS.singleCompanyAnnualReport,
      );
    }

    // 7. Consolidated report < 10 s across ALL 40 mapped PERF-* companies (100,000 tx)
    {
      const t0 = performance.now();
      await openRoute(`/group/consolidation?companyIds=${seedSummary.companyIds.join(',')}`);
      await expect(
        appPage.getByRole('heading', { level: 1, name: 'Consolidated financial reports' }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(appPage.getByText('40 companies · Posted vouchers only')).toBeVisible({
        timeout: 20_000,
      });
      await expect(appPage.getByText('Balance sheet balanced')).toBeVisible({
        timeout: 20_000,
      });
      const durationMs = Math.round(performance.now() - t0);
      record(
        'consolidatedReport',
        'Consolidated report (40 companies, 100k tx)',
        durationMs,
        SLA_THRESHOLDS_MS.consolidatedReport,
      );
    }

    // 8. Search < 1 s via Global Search dialog (both PERF-01 needle and cross-company PERF-40 needle)
    await appPage.getByRole('button', { name: 'Global search' }).click();
    const searchDialog = appPage.getByRole('dialog', { name: 'Global search' });
    await expect(searchDialog).toBeVisible();
    const searchInput = searchDialog.getByLabel('Search records');

    {
      await searchInput.fill('PERF01-NEEDLE');
      const t0 = performance.now();
      await searchInput.press('Enter');
      await expect(
        searchDialog.getByText('Scale benchmark milestone invoice PERF01-NEEDLE'),
      ).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record('search', 'Global search: PERF01-NEEDLE', durationMs, SLA_THRESHOLDS_MS.search);
    }

    {
      await searchInput.fill('PERF40-NEEDLE');
      const t0 = performance.now();
      await searchInput.press('Enter');
      await expect(
        searchDialog.getByText('Scale benchmark cross-company PERF40-NEEDLE'),
      ).toBeVisible();
      const durationMs = Math.round(performance.now() - t0);
      record('search', 'Global search: PERF40-NEEDLE', durationMs, SLA_THRESHOLDS_MS.search);
    }

    const evaluation = evaluateSlaMetrics(measurements);
    console.log('[F8.01 browser SLAs]', JSON.stringify(evaluation, null, 2));

    for (const item of evaluation.results) {
      expect(
        item.durationMs,
        `${item.label} (${item.durationMs} ms) exceeded SLA (${item.thresholdMs} ms)`,
      ).toBeLessThan(item.thresholdMs);
    }
    expect(evaluation.passed).toBe(true);
  });
});
