export const CAPACITY_TARGET = {
  minCompanies: 3,
  maxCompanies: 8,
  minUsers: 15,
  maxUsers: 40,
  minDevices: 10,
  maxDevices: 25,
  minMonthlyTransactions: 5_000,
  maxMonthlyTransactions: 20_000,
  headroomMultiplier: 5,
} as const;

export const FIVE_X_VOLUME_TARGET = {
  companies: CAPACITY_TARGET.maxCompanies * CAPACITY_TARGET.headroomMultiplier,
  users: CAPACITY_TARGET.maxUsers * CAPACITY_TARGET.headroomMultiplier,
  devices: CAPACITY_TARGET.maxDevices * CAPACITY_TARGET.headroomMultiplier,
  transactions: CAPACITY_TARGET.maxMonthlyTransactions * CAPACITY_TARGET.headroomMultiplier,
  primaryCompanyTransactions: 25_000,
} as const;

export const SLA_THRESHOLDS_MS = {
  screenOpen: 1_500,
  save: 500,
  singleCompanyAnnualReport: 5_000,
  consolidatedReport: 10_000,
  search: 1_000,
} as const;

export type SlaMetricKey = keyof typeof SLA_THRESHOLDS_MS;

export interface PerformanceVolumeSnapshot {
  companies: number;
  users: number;
  devices: number;
  transactions: number;
  primaryCompanyTransactions?: number;
}

export interface VolumeCheckResult {
  key: keyof PerformanceVolumeSnapshot;
  actual: number;
  required: number;
  met: boolean;
}

export interface VolumeEvaluation {
  met: boolean;
  checks: VolumeCheckResult[];
}

export interface SlaMeasurement {
  metric: SlaMetricKey;
  label: string;
  durationMs: number;
  thresholdMs?: number;
}

export interface SlaEvaluationRow {
  metric: SlaMetricKey;
  label: string;
  durationMs: number;
  thresholdMs: number;
  headroomMs: number;
  passed: boolean;
}

export interface SlaEvaluation {
  passed: boolean;
  results: SlaEvaluationRow[];
}

export interface LatencySample {
  endpoint: string;
  category: SlaMetricKey | 'api';
  durationMs: number;
  status: number;
  ok: boolean;
}

export interface EndpointLatencySummary {
  endpoint: string;
  count: number;
  successCount: number;
  errorCount: number;
  errorRate: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  meanMs: number;
}

export interface LoadTestSummary {
  totalRequests: number;
  successCount: number;
  errorCount: number;
  errorRate: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  meanMs: number;
  byEndpoint: EndpointLatencySummary[];
}

export interface CompanyTransactionSlice {
  index: number;
  companyCode: string;
  legalName: string;
  totalTransactions: number;
  standaloneVouchers: number;
  bills: number;
  invoices: number;
  officeExpenses: number;
  claims: number;
}

export interface ScaleDistributionPlanOptions {
  companyCount?: number;
  totalTransactions?: number;
  primaryCompanyTransactions?: number;
  totalClaims?: number;
  codePrefix?: string;
}

function splitProportions(total: number, ratios: readonly [number, number, number, number]) {
  const standaloneVouchers = Math.floor(total * ratios[0]);
  const bills = Math.floor(total * ratios[1]);
  const invoices = Math.floor(total * ratios[2]);
  const officeExpenses = total - standaloneVouchers - bills - invoices;
  return { standaloneVouchers, bills, invoices, officeExpenses };
}

/**
 * Builds a deterministic transaction distribution across `PERF-01..PERF-N` companies,
 * concentrating `primaryCompanyTransactions` in `PERF-01` and spreading the remainder evenly.
 */
export function planScaleDistribution(
  options: ScaleDistributionPlanOptions = {},
): CompanyTransactionSlice[] {
  const companyCount = options.companyCount ?? FIVE_X_VOLUME_TARGET.companies;
  const totalTransactions = options.totalTransactions ?? FIVE_X_VOLUME_TARGET.transactions;
  const primaryTransactions = Math.min(
    totalTransactions,
    options.primaryCompanyTransactions ?? FIVE_X_VOLUME_TARGET.primaryCompanyTransactions,
  );
  const totalClaims = options.totalClaims ?? Math.round(totalTransactions * 0.05);
  const codePrefix = options.codePrefix ?? 'PERF';

  if (companyCount <= 0) return [];
  if (companyCount === 1) {
    const split = splitProportions(totalTransactions, [0.5, 0.25, 0.15, 0.1]);
    return [
      {
        index: 1,
        companyCode: `${codePrefix}-01`,
        legalName: `Perf Scale Infra 01 Private Limited`,
        totalTransactions,
        ...split,
        claims: totalClaims,
      },
    ];
  }

  const remainingTransactions = totalTransactions - primaryTransactions;
  const otherCount = companyCount - 1;
  const basePerOther = Math.floor(remainingTransactions / otherCount);
  const extraTxCount = remainingTransactions % otherCount;

  const primaryClaims = Math.min(
    totalClaims,
    Math.round((primaryTransactions / totalTransactions) * totalClaims),
  );
  const remainingClaims = totalClaims - primaryClaims;
  const baseClaimsPerOther = Math.floor(remainingClaims / otherCount);
  const extraClaimsCount = remainingClaims % otherCount;

  const slices: CompanyTransactionSlice[] = [];
  for (let i = 1; i <= companyCount; i++) {
    const suffix = String(i).padStart(2, '0');
    const txCount = i === 1 ? primaryTransactions : basePerOther + (i - 2 < extraTxCount ? 1 : 0);
    const claims =
      i === 1 ? primaryClaims : baseClaimsPerOther + (i - 2 < extraClaimsCount ? 1 : 0);
    const split = splitProportions(txCount, [0.5, 0.25, 0.15, 0.1]);
    slices.push({
      index: i,
      companyCode: `${codePrefix}-${suffix}`,
      legalName: `Perf Scale Infra ${suffix} Private Limited`,
      totalTransactions: txCount,
      ...split,
      claims,
    });
  }
  return slices;
}

/** Verifies seeded entity counts meet or exceed the 5x target volume. */
export function evaluateVolumeTarget(
  actual: PerformanceVolumeSnapshot,
  target: PerformanceVolumeSnapshot = FIVE_X_VOLUME_TARGET,
): VolumeEvaluation {
  const checks: VolumeCheckResult[] = [
    {
      key: 'companies',
      actual: actual.companies,
      required: target.companies,
      met: actual.companies >= target.companies,
    },
    {
      key: 'users',
      actual: actual.users,
      required: target.users,
      met: actual.users >= target.users,
    },
    {
      key: 'devices',
      actual: actual.devices,
      required: target.devices,
      met: actual.devices >= target.devices,
    },
    {
      key: 'transactions',
      actual: actual.transactions,
      required: target.transactions,
      met: actual.transactions >= target.transactions,
    },
  ];
  if (
    actual.primaryCompanyTransactions !== undefined &&
    target.primaryCompanyTransactions !== undefined
  ) {
    checks.push({
      key: 'primaryCompanyTransactions',
      actual: actual.primaryCompanyTransactions,
      required: target.primaryCompanyTransactions,
      met: actual.primaryCompanyTransactions >= target.primaryCompanyTransactions,
    });
  }
  return {
    met: checks.every((check) => check.met),
    checks,
  };
}

/** Evaluates measured browser/API timings against the F8.01 SLA thresholds. */
export function evaluateSlaMetrics(measurements: readonly SlaMeasurement[]): SlaEvaluation {
  const results: SlaEvaluationRow[] = measurements.map((item) => {
    const thresholdMs = item.thresholdMs ?? SLA_THRESHOLDS_MS[item.metric];
    const durationMs = Math.round(item.durationMs * 100) / 100;
    return {
      metric: item.metric,
      label: item.label,
      durationMs,
      thresholdMs,
      headroomMs: Math.round((thresholdMs - durationMs) * 100) / 100,
      passed: durationMs < thresholdMs,
    };
  });
  return {
    passed: results.every((row) => row.passed),
    results,
  };
}

/** Computes nearest-rank percentile from a sorted ascending numeric array. */
export function percentile(sortedValues: readonly number[], pct: number): number {
  if (sortedValues.length === 0) return 0;
  const clamped = Math.min(100, Math.max(0, pct));
  if (clamped === 0) return sortedValues[0]!;
  const index = Math.ceil((clamped / 100) * sortedValues.length) - 1;
  return sortedValues[Math.min(sortedValues.length - 1, Math.max(0, index))]!;
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function summarizeGroup(
  endpoint: string,
  samples: readonly LatencySample[],
): EndpointLatencySummary {
  if (samples.length === 0) {
    return {
      endpoint,
      count: 0,
      successCount: 0,
      errorCount: 0,
      errorRate: 0,
      minMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      maxMs: 0,
      meanMs: 0,
    };
  }
  const sorted = samples.map((s) => s.durationMs).sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const successCount = samples.filter((s) => s.ok).length;
  const errorCount = samples.length - successCount;
  return {
    endpoint,
    count: samples.length,
    successCount,
    errorCount,
    errorRate: Math.round((errorCount / samples.length) * 10_000) / 10_000,
    minMs: roundMs(sorted[0]!),
    p50Ms: roundMs(percentile(sorted, 50)),
    p95Ms: roundMs(percentile(sorted, 95)),
    p99Ms: roundMs(percentile(sorted, 99)),
    maxMs: roundMs(sorted[sorted.length - 1]!),
    meanMs: roundMs(sum / samples.length),
  };
}

/** Aggregates concurrent load test samples into overall and per-endpoint latency summaries. */
export function summarizeLoadSamples(samples: readonly LatencySample[]): LoadTestSummary {
  const overall = summarizeGroup('ALL', samples);
  const grouped = new Map<string, LatencySample[]>();
  for (const sample of samples) {
    const list = grouped.get(sample.endpoint) ?? [];
    list.push(sample);
    grouped.set(sample.endpoint, list);
  }
  const byEndpoint = [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([endpoint, list]) => summarizeGroup(endpoint, list));
  return {
    totalRequests: overall.count,
    successCount: overall.successCount,
    errorCount: overall.errorCount,
    errorRate: overall.errorRate,
    minMs: overall.minMs,
    p50Ms: overall.p50Ms,
    p95Ms: overall.p95Ms,
    p99Ms: overall.p99Ms,
    maxMs: overall.maxMs,
    meanMs: overall.meanMs,
    byEndpoint,
  };
}
