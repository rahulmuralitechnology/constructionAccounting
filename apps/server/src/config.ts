import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_VERSION: z.string().default('0.0.0'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Set when the API sits behind Caddy so client IPs come from X-Forwarded-For. */
  TRUST_PROXY: booleanFromEnv,
  DATABASE_URL: z.string().min(1),
  /**
   * Setup job only: password for the restricted `ledgerworks_app` role the API connects as.
   * That role is subject to row-level security; the setup job's admin login is not.
   */
  APP_DB_PASSWORD: z.string().min(16).optional(),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  MIGRATIONS_DIR: z.string().optional(),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(30),
  SESSION_ABSOLUTE_TIMEOUT_HOURS: z.coerce.number().int().positive().default(12),
  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  LOGIN_MAX_FAILURES_PER_IP: z.coerce.number().int().positive().default(50),
  /** Address users open in their browser; used to build links in emails. */
  PUBLIC_URL: z.url().default('https://localhost:8443'),
  /** Without an SMTP host, emails are written to the server log instead of being sent. */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: booleanFromEnv,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('LedgerWorks <no-reply@ledgerworks.local>'),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(60),
  PASSWORD_RESET_FORCED_TTL_HOURS: z.coerce.number().int().positive().default(24),
  PASSWORD_RESET_MAX_PER_HOUR: z.coerce.number().int().positive().default(3),
  /** Encrypts authenticator secrets at rest. Changing it disables every user's MFA enrolment. */
  MFA_ENCRYPTION_KEY: z.string().min(32),
  MFA_CHALLENGE_TTL_MINUTES: z.coerce.number().int().positive().default(5),
  MFA_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid server configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
