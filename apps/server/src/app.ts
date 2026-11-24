import Fastify, { type FastifyBaseLogger } from 'fastify';
import cookie from '@fastify/cookie';
import type { HealthResponse, ServiceHealth } from '@ledgerworks/core';
import { registerAuthRoutes, type AuthOptions } from './auth/routes';
import { companyContext } from './companies/context';
import { registerCompanyRoutes } from './companies/routes';
import { registerDeviceRoutes } from './devices/routes';
import { registerDimensionRoutes } from './dimensions/routes';
import { registerApprovalRoutes } from './approvals/routes';
import { billApprovalEffect, registerBillRoutes } from './bills/routes';
import { registerPaymentRoutes } from './payments/routes';
import { registerChartRoutes } from './chart/routes';
import { registerFinancialYearRoutes } from './financial-years/routes';
import { registerLedgerRoutes } from './ledgers/routes';
import { registerOpeningBalanceRoutes } from './opening-balances/routes';
import { registerPartyDocumentRoutes } from './parties/documents';
import { registerPartyRoutes } from './parties/routes';
import type { FileStore } from './services';
import { registerPeriodRoutes } from './periods/routes';
import { registerBalanceSheetRoutes } from './reports/balance-sheet';
import { registerProfitLossRoutes } from './reports/profit-loss';
import { registerReportRoutes } from './reports/trial-balance';
import { registerVoucherRoutes } from './vouchers/routes';
import { registerProjectRoutes } from './projects/routes';
import { registerUserRoutes } from './users/routes';

export type HealthChecks = Record<string, () => Promise<void>>;

export interface AppOptions {
  healthChecks: HealthChecks;
  auth?: AuthOptions;
  /** Attachment storage; document routes are only registered when it is provided. */
  files?: FileStore;
  logger?: boolean;
  trustProxy?: boolean;
  healthCheckTimeoutMs?: number;
}

export function buildApp({
  healthChecks,
  auth,
  files,
  logger = true,
  trustProxy = false,
  healthCheckTimeoutMs = 3_000,
}: AppOptions) {
  const app = Fastify({ logger, trustProxy });
  void app.register(cookie);

  app.get('/health', async (_request, reply) => {
    const entries = await Promise.all(
      Object.entries(healthChecks).map(
        async ([name, check]) =>
          [name, await runCheck(name, check, healthCheckTimeoutMs, app.log)] as const,
      ),
    );
    const healthy = entries.every(([, result]) => result.status === 'healthy');
    const body: HealthResponse = {
      status: healthy ? 'ok' : 'degraded',
      services: Object.fromEntries(entries),
    };
    return reply
      .code(healthy ? 200 : 503)
      .header('cache-control', 'no-store')
      .send(body);
  });

  if (auth) {
    void app.register(async (scope) => {
      const { requireSession } = registerAuthRoutes(scope, auth);
      const companyAccess = [requireSession, companyContext(auth.db)];
      registerCompanyRoutes(scope, { db: auth.db, requireSession, companyAccess });
      registerLedgerRoutes(scope, { db: auth.db, companyAccess });
      registerChartRoutes(scope, { db: auth.db, companyAccess });
      registerFinancialYearRoutes(scope, { db: auth.db, companyAccess });
      registerVoucherRoutes(scope, { db: auth.db, companyAccess });
      registerOpeningBalanceRoutes(scope, { db: auth.db, companyAccess });
      registerDimensionRoutes(scope, { db: auth.db, companyAccess });
      registerPeriodRoutes(scope, { db: auth.db, companyAccess });
      registerReportRoutes(scope, { db: auth.db, companyAccess });
      registerProfitLossRoutes(scope, { db: auth.db, companyAccess });
      registerBalanceSheetRoutes(scope, { db: auth.db, companyAccess });
      registerProjectRoutes(scope, { db: auth.db, companyAccess });
      registerPartyRoutes(scope, { db: auth.db, companyAccess });
      if (files) registerPartyDocumentRoutes(scope, { db: auth.db, companyAccess, files });
      registerBillRoutes(scope, { db: auth.db, companyAccess, files });
      registerPaymentRoutes(scope, { db: auth.db, companyAccess });
      registerApprovalRoutes(scope, {
        db: auth.db,
        companyAccess,
        effects: { bill: billApprovalEffect },
      });
      registerDeviceRoutes(scope, { db: auth.db, requireSession });
      registerUserRoutes(scope, {
        db: auth.db,
        mailer: auth.mailer,
        publicUrl: auth.publicUrl,
        requireSession,
      });
    });
  }

  return app;
}

async function runCheck(
  name: string,
  check: () => Promise<void>,
  timeoutMs: number,
  log: FastifyBaseLogger,
): Promise<ServiceHealth> {
  const started = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs} ms`)), timeoutMs);
      }),
    ]);
    return { status: 'healthy', latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    // Details stay in the server log; the public response only says the service is unavailable.
    log.warn({ err: error, service: name }, 'Health check failed');
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}
