import { buildApp } from './app';
import { deriveMfaKey } from './auth/mfa';
import { loadConfig } from './config';
import { createMailer } from './mailer';
import { createFileStore, createHealthChecks, createServices } from './services';

const config = loadConfig();
const services = createServices(config);
const mailer = createMailer(config, {
  info: (object, message) => app.log.info(object, message),
  warn: (object, message) => app.log.warn(object, message),
});

const app = buildApp({
  healthChecks: createHealthChecks(services, config),
  trustProxy: config.TRUST_PROXY,
  files: createFileStore(services, config.S3_BUCKET),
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
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
