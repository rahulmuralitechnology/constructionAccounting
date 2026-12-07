import Fastify, { type FastifyBaseLogger } from 'fastify';
import cookie from '@fastify/cookie';
import type { HealthResponse, ServiceHealth } from '@ledgerworks/core';
import { registerAuthRoutes, type AuthOptions } from './auth/routes';
import { companyContext } from './companies/context';
import { registerCompanyRoutes } from './companies/routes';
import { registerDeviceRoutes } from './devices/routes';
import { registerDimensionRoutes } from './dimensions/routes';
import { registerAdvanceRoutes } from './advances/routes';
import { registerApprovalRoutes } from './approvals/routes';
import { registerCancelRoutes } from './approvals/cancel';
import { registerEditRequestRoutes } from './approvals/edit-requests';
import { registerBankAccountRoutes } from './banking/accounts';
import { registerBankReconciliationRoutes } from './banking/reconciliation';
import { registerCashPositionRoutes } from './banking/cash-position';
import { registerChequeRegisterRoutes } from './banking/cheques';
import { registerAccountTransferRoutes } from './banking/transfers';
import { registerBillableCostRoutes } from './billable-costs/routes';
import { billApprovalEffect, registerBillRoutes } from './bills/routes';
import { claimApprovalEffect, registerClaimRoutes } from './claims/routes';
import { expenseApprovalEffect, registerExpenseRoutes } from './expenses/routes';
import { registerExpensePolicyRoutes } from './expenses/policy-routes';
import { invoiceApprovalEffect, registerInvoiceRoutes } from './invoices/routes';
import { nettingApprovalEffect, registerNettingRoutes } from './netting/routes';
import { registerPaymentRoutes } from './payments/routes';
import { registerPettyCashRoutes } from './petty-cash/routes';
import { registerReceiptRoutes } from './receipts/routes';
import { registerClientBillRoutes } from './client-bills/routes';
import { registerRecurringBillRoutes } from './recurring-bills/routes';
import { registerReimbursementRoutes } from './reimbursements/routes';
import { registerChartRoutes } from './chart/routes';
import { registerFinancialYearRoutes } from './financial-years/routes';
import { registerLedgerRoutes } from './ledgers/routes';
import { registerOpeningBalanceRoutes } from './opening-balances/routes';
import { registerPartyDocumentRoutes } from './parties/documents';
import { registerPartyRoutes } from './parties/routes';
import type { FileStore } from './services';
import { registerPeriodRoutes } from './periods/routes';
import { registerAgeingRoutes } from './reports/ageing';
import { registerBalanceSheetRoutes } from './reports/balance-sheet';
import { registerCashFlowRoutes } from './reports/cash-flow';
import { registerExpenseReportRoutes } from './reports/expense-reports';
import { registerExportRoutes } from './reports/exports';
import { registerProfitLossRoutes } from './reports/profit-loss';
import { registerProjectReportRoutes } from './reports/project-reports';
import { registerTaxReportRoutes } from './reports/tax-reports';
import { registerReportRoutes } from './reports/trial-balance';
import { registerDocumentTemplateRoutes } from './documents/templates';
import { registerGroupAccountMappingRoutes } from './group/account-mapping';
import { registerConsolidationRoutes } from './group/consolidation';
import { registerIntercompanyRoutes } from './group/intercompany';
import { registerOwnerDashboardRoutes } from './group/owner-dashboard';
import { registerTaxSignoffRoutes } from './tax/signoff';
import { registerTaxCodeRoutes } from './tax/tax-codes';
import { registerTdsRoutes } from './tax/tds';
import { registerVoucherRoutes } from './vouchers/routes';
import { registerProjectRoutes } from './projects/routes';
import { registerBulkImportRoutes } from './import/bulk-import';
import { registerDataMigrationRoutes } from './import/data-migration';
import { registerSearchRoutes } from './search/routes';
import { registerSyncRoutes } from './sync/routes';
import { registerNotificationRoutes } from './notifications/routes';
import { registerBackupRoutes } from './operations/backups';
import {
  registerRemoteAccessEnforcement,
  registerRemoteAccessRoutes,
  type RemoteAccessOptions,
} from './operations/remote-access';
import {
  registerDesktopUpdateAdminRoutes,
  registerDesktopUpdateFeedRoutes,
} from './operations/updates';
import { registerUserRoutes } from './users/routes';
import { registerMcpRoutes } from './mcp/routes';

export type HealthChecks = Record<string, () => Promise<void>>;

export interface AppOptions {
  healthChecks: HealthChecks;
  auth?: AuthOptions;
  /** Attachment storage; document routes are only registered when it is provided. */
  files?: FileStore;
  backup?: {
    s3Bucket: string;
    s3Endpoint: string;
    inspectS3Bucket?: () => Promise<{
      bucket: string;
      endpoint: string;
      reachable: boolean;
      objectCount: number | null;
      totalBytes: number | null;
    }>;
  };
  logger?: boolean;
  trustProxy?: boolean;
  healthCheckTimeoutMs?: number;
  updatesDir?: string;
  remoteAccess?: RemoteAccessOptions;
  appVersion?: string;
}

export function buildApp({
  healthChecks,
  auth,
  files,
  backup,
  logger = true,
  trustProxy = false,
  healthCheckTimeoutMs = 3_000,
  updatesDir = '/tmp/ledgerworks-updates',
  remoteAccess,
  appVersion = '0.0.0',
}: AppOptions) {
  const app = Fastify({ logger, trustProxy });
  void app.register(cookie);

  const remoteAccessOptions: RemoteAccessOptions = {
    tailscaleHost: remoteAccess?.tailscaleHost ?? 'ledgerworks-ts.localhost',
    cloudflareAuditorHost: remoteAccess?.cloudflareAuditorHost ?? 'audit.localhost',
    trustProxy: remoteAccess?.trustProxy ?? trustProxy,
    cloudflareAccessTeamDomain: remoteAccess?.cloudflareAccessTeamDomain,
    cloudflareAccessAud: remoteAccess?.cloudflareAccessAud,
    cloudflareAccessRequired: remoteAccess?.cloudflareAccessRequired,
  };
  registerRemoteAccessEnforcement(app, remoteAccessOptions);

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
      const { requireSession } = registerAuthRoutes(scope, {
        ...auth,
        remoteAccess: auth.remoteAccess ?? remoteAccessOptions,
      });
      const companyAccess = [requireSession, companyContext(auth.db)];
      registerCompanyRoutes(scope, { db: auth.db, requireSession, companyAccess });
      registerLedgerRoutes(scope, { db: auth.db, companyAccess });
      registerBankAccountRoutes(scope, { db: auth.db, companyAccess });
      registerCashPositionRoutes(scope, { db: auth.db, requireSession, companyAccess });
      registerBankReconciliationRoutes(scope, { db: auth.db, companyAccess });
      registerAccountTransferRoutes(scope, { db: auth.db, companyAccess });
      registerChequeRegisterRoutes(scope, { db: auth.db, companyAccess });
      registerChartRoutes(scope, { db: auth.db, companyAccess });
      registerFinancialYearRoutes(scope, { db: auth.db, companyAccess });
      registerTaxCodeRoutes(scope, { db: auth.db, companyAccess });
      registerTdsRoutes(scope, { db: auth.db, companyAccess });
      registerTaxSignoffRoutes(scope, { db: auth.db, companyAccess });
      registerVoucherRoutes(scope, { db: auth.db, companyAccess });
      registerOpeningBalanceRoutes(scope, { db: auth.db, companyAccess });
      registerDimensionRoutes(scope, { db: auth.db, companyAccess });
      registerPeriodRoutes(scope, { db: auth.db, companyAccess });
      registerReportRoutes(scope, { db: auth.db, companyAccess });
      registerProfitLossRoutes(scope, { db: auth.db, companyAccess });
      registerBalanceSheetRoutes(scope, { db: auth.db, companyAccess });
      registerCashFlowRoutes(scope, { db: auth.db, requireSession, companyAccess });
      registerAgeingRoutes(scope, { db: auth.db, companyAccess });
      registerExpenseReportRoutes(scope, { db: auth.db, companyAccess });
      registerProjectReportRoutes(scope, { db: auth.db, companyAccess });
      registerTaxReportRoutes(scope, { db: auth.db, companyAccess });
      registerExportRoutes(scope, { db: auth.db, companyAccess });
      registerDocumentTemplateRoutes(scope, { db: auth.db, companyAccess });
      registerProjectRoutes(scope, { db: auth.db, companyAccess });
      registerBulkImportRoutes(scope, { db: auth.db, companyAccess });
      registerDataMigrationRoutes(scope, { db: auth.db, companyAccess });
      registerPartyRoutes(scope, { db: auth.db, companyAccess });
      if (files) registerPartyDocumentRoutes(scope, { db: auth.db, companyAccess, files });
      registerBillRoutes(scope, { db: auth.db, companyAccess, files });
      registerPaymentRoutes(scope, { db: auth.db, companyAccess, files });
      registerRecurringBillRoutes(scope, { db: auth.db, companyAccess });
      registerInvoiceRoutes(scope, { db: auth.db, companyAccess, files });
      registerReceiptRoutes(scope, { db: auth.db, companyAccess, files });
      registerClientBillRoutes(scope, { db: auth.db, companyAccess });
      registerNettingRoutes(scope, { db: auth.db, companyAccess });
      registerExpenseRoutes(scope, { db: auth.db, companyAccess, files });
      registerExpensePolicyRoutes(scope, { db: auth.db, companyAccess });
      registerClaimRoutes(scope, { db: auth.db, companyAccess, files });
      registerAdvanceRoutes(scope, { db: auth.db, companyAccess });
      registerReimbursementRoutes(scope, { db: auth.db, companyAccess });
      registerPettyCashRoutes(scope, { db: auth.db, companyAccess, files });
      registerBillableCostRoutes(scope, { db: auth.db, companyAccess });
      registerApprovalRoutes(scope, { db: auth.db, requireSession });
      registerCancelRoutes(scope, {
        db: auth.db,
        companyAccess,
        effects: {
          bills: billApprovalEffect,
          invoices: invoiceApprovalEffect,
          netting: nettingApprovalEffect,
          expenses: expenseApprovalEffect,
          claims: claimApprovalEffect,
        },
      });
      registerEditRequestRoutes(scope, { db: auth.db, companyAccess });
      registerDeviceRoutes(scope, { db: auth.db, requireSession });
      registerGroupAccountMappingRoutes(scope, { db: auth.db, requireSession });
      registerConsolidationRoutes(scope, { db: auth.db, requireSession });
      registerIntercompanyRoutes(scope, { db: auth.db, requireSession });
      registerOwnerDashboardRoutes(scope, { db: auth.db, requireSession });
      registerNotificationRoutes(scope, {
        db: auth.db,
        mailer: auth.mailer,
        publicUrl: auth.publicUrl,
        requireSession,
      });
      registerSearchRoutes(scope, {
        db: auth.db,
        requireSession,
      });
      registerSyncRoutes(scope, {
        db: auth.db,
        requireSession,
        sessionPolicy: auth.sessionPolicy,
        files,
      });
      registerUserRoutes(scope, {
        db: auth.db,
        mailer: auth.mailer,
        publicUrl: auth.publicUrl,
        requireSession,
      });
      registerBackupRoutes(scope, {
        db: auth.db,
        requireSession,
        s3Bucket: backup?.s3Bucket ?? 'ledgerworks-backups',
        s3Endpoint: backup?.s3Endpoint ?? 'http://storage:8333',
        inspectS3Bucket: backup?.inspectS3Bucket,
      });
      registerDesktopUpdateAdminRoutes(scope, {
        updatesDir,
        requireSession,
      });
      registerRemoteAccessRoutes(scope, {
        requireSession,
        publicUrl: auth.publicUrl,
        remoteAccess: remoteAccessOptions,
      });
      registerMcpRoutes(scope, {
        db: auth.db,
        rootApp: app,
        requireSession,
        publicUrl: auth.publicUrl,
        appVersion,
      });
    });
  }

  registerDesktopUpdateFeedRoutes(app, { updatesDir });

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
