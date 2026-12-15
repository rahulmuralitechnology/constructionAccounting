import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** The Docker deployment started by `pnpm deploy:up`; every e2e test runs against it. */
export const DEPLOY_URL = process.env.LEDGERWORKS_DEPLOY_URL ?? 'https://localhost:8443';

/** Mailpit's API, from deploy/docker-compose.dev.yml. */
export const MAILPIT_URL = process.env.LEDGERWORKS_MAILPIT_URL ?? 'http://127.0.0.1:8025';

const COMPOSE_FILES = ['-f', 'deploy/docker-compose.yml', '-f', 'deploy/docker-compose.dev.yml'];

export const isNativeE2e = () => process.env.LEDGERWORKS_E2E_NATIVE === '1';

export function runServerCli(args: string[], input?: string): string {
  return execFileSync(process.execPath, [path.resolve('apps/server/dist/cli.js'), ...args], {
    input,
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_URL: process.env.LEDGERWORKS_E2E_DATABASE_URL,
      MFA_ENCRYPTION_KEY: process.env.LEDGERWORKS_E2E_MFA_KEY,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export function compose(args: string[], input?: string): string {
  return execFileSync('docker', ['compose', ...COMPOSE_FILES, ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Runs SQL inside the PostgreSQL container (or native test psql) and returns unaligned, tuples-only output. */
export function sql(statement: string): string {
  if (isNativeE2e()) {
    return execFileSync(
      process.env.LEDGERWORKS_E2E_PSQL!,
      ['-v', 'ON_ERROR_STOP=1', '-tA', process.env.LEDGERWORKS_E2E_DATABASE_URL!],
      {
        input: statement,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    ).trim();
  }
  return compose(
    [
      'exec',
      '-T',
      'postgres',
      'sh',
      '-c',
      'psql -v ON_ERROR_STOP=1 -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ],
    statement,
  ).trim();
}

/**
 * Runs SQL as the API's restricted database role with `app.company_id` set, exactly as the
 * API sees the data. Returns the last result line.
 */
export function sqlAsApp(companyId: string | null, statement: string): string {
  const lines = sql(
    `begin;
     set local role ledgerworks_app;
     select set_config('app.company_id', '${companyId ?? ''}', true);
     ${statement};
     commit;`,
  ).split('\n');
  return lines
    .filter((line) => !['BEGIN', 'SET', 'COMMIT', companyId ?? ''].includes(line))
    .at(-1)!;
}

export interface TestUser {
  email: string;
  password: string;
  displayName: string;
}

export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export function createUser(label: string, options: { owner?: boolean } = {}): TestUser {
  const user = {
    email: uniqueEmail(label),
    password: 'Correct-horse-battery-staple-42',
    displayName: `E2E ${label}`,
  };
  const cliArgs = [
    'create-user',
    '--email',
    user.email,
    '--name',
    user.displayName,
    '--password-stdin',
    ...(options.owner ? ['--owner'] : []),
  ];
  if (isNativeE2e()) {
    runServerCli(cliArgs, user.password);
  } else {
    compose(['exec', '-T', 'api', 'node', 'dist/cli.js', ...cliArgs], user.password);
  }
  return user;
}

/** What an administrator runs on the server to force a user to choose a new password. */
export function forcePasswordReset(email: string): string {
  const cliArgs = ['force-password-reset', '--email', email];
  if (isNativeE2e()) {
    return runServerCli(cliArgs);
  }
  return compose(['exec', '-T', 'api', 'node', 'dist/cli.js', ...cliArgs]);
}

/** Copies Caddy's root certificate out of the deployment so the desktop app can trust it. */
export function exportCaddyRootCertificate(): string {
  if (isNativeE2e()) return '';
  const target = path.resolve('test-results/.certs/caddy-root.crt');
  mkdirSync(path.dirname(target), { recursive: true });
  compose(['cp', 'web:/data/caddy/pki/authorities/local/root.crt', target]);
  return target;
}
