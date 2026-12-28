import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  evaluateSlaMetrics,
  SLA_THRESHOLDS_MS,
  summarizeLoadSamples,
  todayInIndia,
  type LatencySample,
  type LoadTestSummary,
  type SlaMeasurement,
} from '@ledgerworks/domain';

export interface LoadTestOptions {
  baseUrl?: string;
  email?: string;
  password?: string;
  concurrency?: number;
  iterationsPerWorker?: number;
  thinkTimeMs?: number;
  /** Optional custom CA certificate (PEM string or Buffer) for self-signed HTTPS targets. */
  ca?: string | Buffer;
}

export interface LoadTestReport {
  baseUrl: string;
  concurrency: number;
  totalRequests: number;
  durationMs: number;
  summary: LoadTestSummary;
  slaCheck: ReturnType<typeof evaluateSlaMetrics>;
  passed: boolean;
  primaryCompanyId: string;
  perfCompanyIds: string[];
}

interface HttpResult {
  status: number;
  body: string;
  setCookies: string[];
}

function requestHttp(
  urlString: string,
  options: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    agent: https.Agent | http.Agent;
  },
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlString);
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method,
        headers: options.headers,
        agent: options.agent,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const rawCookies = res.headers['set-cookie'] ?? [];
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
            setCookies: rawCookies,
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function parseSessionCookie(setCookies: readonly string[]): string {
  for (const header of setCookies) {
    const pair = header.split(';')[0]?.trim();
    if (pair) return pair;
  }
  return '';
}

/**
 * Executes a concurrent HTTP API load test across list, save, single-company annual reports,
 * 40-company consolidated report, and global search endpoints against the running LedgerWorks API.
 */
export async function runApiLoadTest(options: LoadTestOptions = {}): Promise<LoadTestReport> {
  const baseUrl = (
    options.baseUrl ??
    process.env.LEDGERWORKS_DEPLOY_URL ??
    'https://localhost:8443'
  ).replace(/\/$/, '');
  const email = options.email ?? 'perf-user-001@perf.ledgerworks.local';
  const password = options.password ?? 'Perf-scale-benchmark-42!';
  const concurrency = options.concurrency ?? 6;
  const iterationsPerWorker = options.iterationsPerWorker ?? 6;
  const thinkTimeMs = options.thinkTimeMs ?? 150;

  const isHttps = baseUrl.startsWith('https://');
  const caCert =
    options.ca ??
    (process.env.LEDGERWORKS_CA_CERT ? readFileSync(process.env.LEDGERWORKS_CA_CERT) : undefined);
  const agent = isHttps
    ? new https.Agent({
        keepAlive: true,
        maxSockets: concurrency * 2,
        ...(caCert ? { ca: caCert } : {}),
      })
    : new http.Agent({ keepAlive: true, maxSockets: concurrency * 2 });

  try {
    const loginRes = await requestHttp(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      agent,
      headers: {
        'content-type': 'application/json',
        origin: baseUrl,
      },
      body: JSON.stringify({ email, password }),
    });
    if (loginRes.status !== 200) {
      throw new Error(`Load test login failed (${loginRes.status}): ${loginRes.body}`);
    }
    const cookieHeader = parseSessionCookie(loginRes.setCookies);
    if (!cookieHeader) {
      throw new Error('Load test login did not return a session cookie.');
    }

    const authHeaders = {
      cookie: cookieHeader,
      origin: baseUrl,
    };

    const groupSearchEmail = 'perf-user-002@perf.ledgerworks.local';
    let groupSearchHeaders = authHeaders;
    if (email !== groupSearchEmail) {
      const searchLoginRes = await requestHttp(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        agent,
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
        },
        body: JSON.stringify({ email: groupSearchEmail, password }),
      });
      if (searchLoginRes.status === 200) {
        const searchCookie = parseSessionCookie(searchLoginRes.setCookies);
        if (searchCookie) {
          groupSearchHeaders = { cookie: searchCookie, origin: baseUrl };
        }
      }
    }

    const companiesRes = await requestHttp(`${baseUrl}/api/me/companies`, {
      method: 'GET',
      agent,
      headers: authHeaders,
    });
    if (companiesRes.status !== 200) {
      throw new Error(`Could not list companies (${companiesRes.status}): ${companiesRes.body}`);
    }
    const allCompanies = JSON.parse(companiesRes.body) as Array<{ id: string; code: string }>;
    const perfCompanies = allCompanies
      .filter((c) => c.code.startsWith('PERF-'))
      .sort((a, b) => a.code.localeCompare(b.code));
    const perf01 = perfCompanies.find((c) => c.code === 'PERF-01');
    if (!perf01 || perfCompanies.length < 40) {
      throw new Error(
        `Expected 40 PERF-* companies including PERF-01, found ${perfCompanies.length}. Run seed:scale first.`,
      );
    }

    const ledgersRes = await requestHttp(`${baseUrl}/api/c/${perf01.id}/ledgers`, {
      method: 'GET',
      agent,
      headers: authHeaders,
    });
    if (ledgersRes.status !== 200) {
      throw new Error(`Could not load PERF-01 ledgers (${ledgersRes.status}): ${ledgersRes.body}`);
    }
    const perfLedgers = JSON.parse(ledgersRes.body) as Array<{ id: string; name: string }>;
    const bankLedger = perfLedgers.find((l) => l.name === 'Perf Bank Account') ?? perfLedgers[0]!;
    const expLedger =
      perfLedgers.find((l) => l.name === 'Perf Material Expense') ?? perfLedgers[1]!;

    const today = todayInIndia();
    const all40IdsParam = perfCompanies.map((c) => c.id).join(',');

    // Warm keep-alive sockets, JIT, and Postgres PL/pgSQL plans before recording SLA samples.
    for (const [warmPath, warmHeaders] of [
      [`/api/c/${perf01.id}/vouchers?limit=1`, authHeaders],
      [`/api/c/${perf01.id}/trial-balance`, authHeaders],
      [`/api/c/${perf01.id}/profit-and-loss`, authHeaders],
      [`/api/search?q=PERF01-NEEDLE&companyId=${encodeURIComponent(perf01.id)}`, authHeaders],
      [`/api/search?q=PERF40-NEEDLE`, groupSearchHeaders],
      [`/api/group/consolidation?companyIds=${encodeURIComponent(all40IdsParam)}`, authHeaders],
    ] as const) {
      await requestHttp(`${baseUrl}${warmPath}`, {
        method: 'GET',
        agent,
        headers: warmHeaders,
      });
    }

    interface WorkloadStep {
      endpoint: string;
      category: LatencySample['category'];
      method: 'GET' | 'POST';
      path: string;
      expectedStatus: number;
      headers?: Record<string, string>;
      body?: () => string;
    }

    const companyWorkload: WorkloadStep[] = [
      {
        endpoint: 'GET /c/:id/vouchers?limit=200',
        category: 'screenOpen',
        method: 'GET',
        path: `/api/c/${perf01.id}/vouchers?limit=200`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /c/:id/bills?limit=200',
        category: 'screenOpen',
        method: 'GET',
        path: `/api/c/${perf01.id}/bills?limit=200`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /c/:id/projects',
        category: 'screenOpen',
        method: 'GET',
        path: `/api/c/${perf01.id}/projects`,
        expectedStatus: 200,
      },
      {
        endpoint: 'POST /c/:id/vouchers',
        category: 'save',
        method: 'POST',
        path: `/api/c/${perf01.id}/vouchers`,
        expectedStatus: 201,
        body: () =>
          JSON.stringify({
            type: 'journal',
            voucherDate: today,
            narration: `Load test draft ${Date.now()}`,
            lines: [
              { ledgerId: expLedger.id, debitPaise: 50_000, creditPaise: 0 },
              { ledgerId: bankLedger.id, debitPaise: 0, creditPaise: 50_000 },
            ],
          }),
      },
      {
        endpoint: 'POST /c/:id/vouchers',
        category: 'save',
        method: 'POST',
        path: `/api/c/${perf01.id}/vouchers`,
        expectedStatus: 201,
        body: () =>
          JSON.stringify({
            type: 'journal',
            voucherDate: today,
            narration: `Load test draft B ${Date.now()}`,
            lines: [
              { ledgerId: expLedger.id, debitPaise: 25_000, creditPaise: 0 },
              { ledgerId: bankLedger.id, debitPaise: 0, creditPaise: 25_000 },
            ],
          }),
      },
      {
        endpoint: 'GET /search (scoped PERF-01)',
        category: 'search',
        method: 'GET',
        path: `/api/search?q=PERF01-NEEDLE&companyId=${encodeURIComponent(perf01.id)}`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /search (scoped PERF-01)',
        category: 'search',
        method: 'GET',
        path: `/api/search?q=PERF01-SUP-NEEDLE&companyId=${encodeURIComponent(perf01.id)}`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /c/:id/trial-balance',
        category: 'singleCompanyAnnualReport',
        method: 'GET',
        path: `/api/c/${perf01.id}/trial-balance`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /c/:id/profit-and-loss',
        category: 'singleCompanyAnnualReport',
        method: 'GET',
        path: `/api/c/${perf01.id}/profit-and-loss`,
        expectedStatus: 200,
      },
    ];

    const groupWorkload: WorkloadStep[] = [
      {
        endpoint: 'GET /group/consolidation (40 companies)',
        category: 'consolidatedReport',
        method: 'GET',
        path: `/api/group/consolidation?companyIds=${encodeURIComponent(all40IdsParam)}`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /search (cross-company)',
        category: 'search',
        method: 'GET',
        path: `/api/search?q=PERF40-NEEDLE`,
        expectedStatus: 200,
        headers: groupSearchHeaders,
      },
      {
        endpoint: 'GET /c/:id/vouchers?limit=200',
        category: 'screenOpen',
        method: 'GET',
        path: `/api/c/${perf01.id}/vouchers?limit=200`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /search (scoped PERF-01)',
        category: 'search',
        method: 'GET',
        path: `/api/search?q=PERF01-NEEDLE&companyId=${encodeURIComponent(perf01.id)}`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /c/:id/trial-balance',
        category: 'singleCompanyAnnualReport',
        method: 'GET',
        path: `/api/c/${perf01.id}/trial-balance`,
        expectedStatus: 200,
      },
      {
        endpoint: 'GET /search (scoped PERF-01)',
        category: 'search',
        method: 'GET',
        path: `/api/search?q=PERF01-NEEDLE&companyId=${encodeURIComponent(perf01.id)}`,
        expectedStatus: 200,
      },
    ];

    const samples: LatencySample[] = [];
    const started = performance.now();

    const groupWorkers = concurrency >= 2 ? 1 : 0;
    const companyWorkers = Math.max(1, concurrency - groupWorkers);

    async function runWorker(workerIdx: number, workerWorkload: readonly WorkloadStep[]) {
      if (workerIdx > 0) {
        await new Promise((resolve) => setTimeout(resolve, workerIdx * 25));
      }
      for (let iter = 0; iter < iterationsPerWorker; iter++) {
        for (let step = 0; step < workerWorkload.length; step++) {
          const spec = workerWorkload[(workerIdx + iter + step) % workerWorkload.length]!;
          const reqBody = spec.body?.();
          const t0 = performance.now();
          let status: number;
          let ok: boolean;
          try {
            const baseHeaders = spec.headers ?? authHeaders;
            const res = await requestHttp(`${baseUrl}${spec.path}`, {
              method: spec.method,
              agent,
              headers: reqBody
                ? { ...baseHeaders, 'content-type': 'application/json' }
                : baseHeaders,
              body: reqBody,
            });
            status = res.status;
            ok = status === spec.expectedStatus;
          } catch {
            status = 0;
            ok = false;
          }
          const durationMs = performance.now() - t0;
          samples.push({
            endpoint: spec.endpoint,
            category: spec.category,
            durationMs,
            status,
            ok,
          });
          if (thinkTimeMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, thinkTimeMs));
          }
        }
      }
    }

    await Promise.all([
      ...Array.from({ length: companyWorkers }, (_, idx) =>
        runWorker(
          idx,
          groupWorkers === 0 ? [...companyWorkload, ...groupWorkload] : companyWorkload,
        ),
      ),
      ...Array.from({ length: groupWorkers }, (_, idx) => runWorker(idx, groupWorkload)),
    ]);

    const durationMs = Math.round(performance.now() - started);
    const summary = summarizeLoadSamples(samples);

    // Evaluate p95 per SLA category
    const byCategory = new Map<Exclude<LatencySample['category'], 'api'>, LatencySample[]>();
    for (const sample of samples) {
      if (sample.category === 'api') continue;
      const list = byCategory.get(sample.category) ?? [];
      list.push(sample);
      byCategory.set(sample.category, list);
    }

    const slaMeasurements: SlaMeasurement[] = [];
    for (const [metric, list] of byCategory.entries()) {
      const catSummary = summarizeLoadSamples(list);
      slaMeasurements.push({
        metric,
        label: `API p95 (${metric})`,
        durationMs: catSummary.p95Ms,
        thresholdMs: SLA_THRESHOLDS_MS[metric],
      });
    }

    const slaCheck = evaluateSlaMetrics(slaMeasurements);
    const passed = summary.errorCount === 0 && slaCheck.passed;

    return {
      baseUrl,
      concurrency,
      totalRequests: summary.totalRequests,
      durationMs,
      summary,
      slaCheck,
      passed,
      primaryCompanyId: perf01.id,
      perfCompanyIds: perfCompanies.map((c) => c.id),
    };
  } finally {
    agent.destroy();
  }
}

const entryBase = path.basename(process.argv[1] ?? '');
if (entryBase === 'load-test.ts' || entryBase === 'load-test.js') {
  const report = await runApiLoadTest();
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    process.exitCode = 1;
  }
}
