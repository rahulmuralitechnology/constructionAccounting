import { describe, expect, it } from 'vitest';
import {
  CAPACITY_TARGET,
  evaluateSlaMetrics,
  evaluateVolumeTarget,
  FIVE_X_VOLUME_TARGET,
  percentile,
  planScaleDistribution,
  SLA_THRESHOLDS_MS,
  summarizeLoadSamples,
} from './performance';

describe('performance domain targets', () => {
  it('derives 5x volume targets directly from capacity targets', () => {
    expect(FIVE_X_VOLUME_TARGET.companies).toBe(
      CAPACITY_TARGET.maxCompanies * CAPACITY_TARGET.headroomMultiplier,
    );
    expect(FIVE_X_VOLUME_TARGET.users).toBe(
      CAPACITY_TARGET.maxUsers * CAPACITY_TARGET.headroomMultiplier,
    );
    expect(FIVE_X_VOLUME_TARGET.devices).toBe(
      CAPACITY_TARGET.maxDevices * CAPACITY_TARGET.headroomMultiplier,
    );
    expect(FIVE_X_VOLUME_TARGET.transactions).toBe(
      CAPACITY_TARGET.maxMonthlyTransactions * CAPACITY_TARGET.headroomMultiplier,
    );
    expect(FIVE_X_VOLUME_TARGET).toMatchObject({
      companies: 40,
      users: 200,
      devices: 125,
      transactions: 100_000,
      primaryCompanyTransactions: 25_000,
    });
  });

  it('plans an exact 100,000-transaction distribution across 40 PERF companies', () => {
    const plan = planScaleDistribution();
    expect(plan).toHaveLength(40);
    expect(plan[0]?.companyCode).toBe('PERF-01');
    expect(plan[0]?.totalTransactions).toBe(25_000);
    expect(plan[39]?.companyCode).toBe('PERF-40');

    const totalTx = plan.reduce((sum, slice) => sum + slice.totalTransactions, 0);
    const totalFromParts = plan.reduce(
      (sum, slice) =>
        sum + slice.standaloneVouchers + slice.bills + slice.invoices + slice.officeExpenses,
      0,
    );
    const totalClaims = plan.reduce((sum, slice) => sum + slice.claims, 0);
    expect(totalTx).toBe(100_000);
    expect(totalFromParts).toBe(100_000);
    expect(totalClaims).toBe(5_000);
  });

  it('evaluates volume targets cleanly', () => {
    const ok = evaluateVolumeTarget({
      companies: 40,
      users: 200,
      devices: 125,
      transactions: 100_000,
      primaryCompanyTransactions: 25_000,
    });
    expect(ok.met).toBe(true);

    const short = evaluateVolumeTarget({
      companies: 39,
      users: 200,
      devices: 125,
      transactions: 99_999,
      primaryCompanyTransactions: 25_000,
    });
    expect(short.met).toBe(false);
    expect(short.checks.filter((c) => !c.met).map((c) => c.key)).toEqual([
      'companies',
      'transactions',
    ]);
  });

  it('evaluates SLA measurements strictly under thresholds', () => {
    const pass = evaluateSlaMetrics([
      { metric: 'screenOpen', label: 'Bills list', durationMs: 320 },
      { metric: 'save', label: 'Save draft voucher', durationMs: 140 },
      { metric: 'singleCompanyAnnualReport', label: 'Trial balance', durationMs: 850 },
      { metric: 'consolidatedReport', label: '40-company consolidation', durationMs: 2400 },
      { metric: 'search', label: 'Global search', durationMs: 180 },
    ]);
    expect(pass.passed).toBe(true);
    expect(pass.results[0]?.thresholdMs).toBe(SLA_THRESHOLDS_MS.screenOpen);
    expect(pass.results[0]?.headroomMs).toBe(1180);

    const fail = evaluateSlaMetrics([
      { metric: 'save', label: 'Slow save', durationMs: 500 },
    ]);
    expect(fail.passed).toBe(false);
  });

  it('summarizes load test latency percentiles and error rates', () => {
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95)).toBe(100);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 50)).toBe(50);

    const summary = summarizeLoadSamples([
      { endpoint: 'GET /vouchers', category: 'screenOpen', durationMs: 20, status: 200, ok: true },
      { endpoint: 'GET /vouchers', category: 'screenOpen', durationMs: 40, status: 200, ok: true },
      { endpoint: 'POST /vouchers', category: 'save', durationMs: 50, status: 201, ok: true },
      { endpoint: 'POST /vouchers', category: 'save', durationMs: 150, status: 500, ok: false },
    ]);

    expect(summary.totalRequests).toBe(4);
    expect(summary.successCount).toBe(3);
    expect(summary.errorCount).toBe(1);
    expect(summary.errorRate).toBe(0.25);
    expect(summary.minMs).toBe(20);
    expect(summary.maxMs).toBe(150);
    expect(summary.byEndpoint).toHaveLength(2);
  });
});
