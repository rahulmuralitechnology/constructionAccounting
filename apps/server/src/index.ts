import { buildApp } from './app';
import { deriveMfaKey } from './auth/mfa';
import { loadConfig } from './config';
import { createMailer } from './mailer';
import { backfillEquipmentHireBills } from './projects/equipment-hires';
import { backfillMaterialReceiptBills } from './projects/materials';
import { backfillCashExpenseAndClaimPartyLines } from './vouchers/backfill-party-lines';
import {
  createFileStore,
  createHealthChecks,
  createServices,
  inspectBackupBucket,
} from './services';

const config = loadConfig();
const services = createServices(config);
const mailer = createMailer(config, {
  info: (object, message) => app.log.info(object, message),
  warn: (object, message) => app.log.warn(object, message),
});

const app = buildApp({
  healthChecks: createHealthChecks(services, config),
  appVersion: config.APP_VERSION,
  deploySlot: config.DEPLOY_SLOT,
  trustProxy: config.TRUST_PROXY,
  updatesDir: config.UPDATES_DIR,
  remoteAccess: {
    tailscaleHost: config.LEDGERWORKS_TAILSCALE_HOST,
    cloudflareAuditorHost: config.CLOUDFLARE_AUDITOR_HOST,
    trustProxy: config.TRUST_PROXY,
    cloudflareAccessTeamDomain: config.CLOUDFLARE_ACCESS_TEAM_DOMAIN,
    cloudflareAccessAud: config.CLOUDFLARE_ACCESS_AUD,
    cloudflareAccessRequired: config.CLOUDFLARE_ACCESS_REQUIRED,
  },
  files: createFileStore(services, config.S3_BUCKET),
  backup: {
    s3Bucket: config.BACKUP_S3_BUCKET,
    s3Endpoint: config.S3_ENDPOINT,
    inspectS3Bucket: () =>
      inspectBackupBucket(services, config.BACKUP_S3_BUCKET, config.S3_ENDPOINT),
  },
  auth: {
    db: services.db,
    mailer,
    publicUrl: config.PUBLIC_URL,
    sessionPolicy: {
      idleTimeoutMs: config.SESSION_IDLE_TIMEOUT_MINUTES * 60_000,
      absoluteTimeoutMs: config.SESSION_ABSOLUTE_TIMEOUT_HOURS * 60 * 60_000,
    },
    throttlePolicy: {
      maxFailures: config.LOGIN_MAX_FAILURES,
      lockoutMs: config.LOGIN_LOCKOUT_MINUTES * 60_000,
      maxFailuresPerIp: config.LOGIN_MAX_FAILURES_PER_IP,
    },
    resetPolicy: {
      ttlMs: config.PASSWORD_RESET_TTL_MINUTES * 60_000,
      forcedTtlMs: config.PASSWORD_RESET_FORCED_TTL_HOURS * 60 * 60_000,
      maxRequestsPerHour: config.PASSWORD_RESET_MAX_PER_HOUR,
    },
    mfaPolicy: {
      key: deriveMfaKey(config.MFA_ENCRYPTION_KEY),
      challengeTtlMs: config.MFA_CHALLENGE_TTL_MINUTES * 60_000,
      maxChallengeAttempts: config.MFA_MAX_ATTEMPTS,
    },
  },
});

// Without a listener, an idle connection dropped by PostgreSQL would crash the process.
services.pool.on('error', (error) => app.log.warn({ err: error }, 'Idle database connection lost'));
app.addHook('onClose', () => services.close());

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'Shutting down');
    void app.close().then(() => process.exit(0));
  });
}

try {
  await backfillEquipmentHireBills(services.db, app.log);
} catch (error) {
  app.log.warn({ err: error }, 'Equipment hire bill backfill failed');
}

try {
  await backfillMaterialReceiptBills(services.db, app.log);
} catch (error) {
  app.log.warn({ err: error }, 'Material receipt bill backfill failed');
}

try {
  await backfillCashExpenseAndClaimPartyLines(services.db, app.log);
} catch (error) {
  app.log.warn({ err: error }, 'Cash expense/claim party line backfill failed');
}

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
