import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** The Docker deployment started by `pnpm deploy:up`; every e2e test runs against it. */
export const DEPLOY_URL = process.env.LEDGERWORKS_DEPLOY_URL ?? 'https://localhost:8443';

/** Mailpit's API, from deploy/docker-compose.dev.yml. */
export const MAILPIT_URL = process.env.LEDGERWORKS_MAILPIT_URL ?? 'http://127.0.0.1:8025';

const COMPOSE_FILES = ['-f', 'deploy/docker-compose.yml', '-f', 'deploy/docker-compose.dev.yml'];

export function compose(args: string[], input?: string): string {
  return execFileSync('docker', ['compose', ...COMPOSE_FILES, ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Runs SQL inside the PostgreSQL container and returns unaligned, tuples-only output. */
export function sql(statement: string): string {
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
  compose(
    [
      'exec',
      '-T',
      'api',
      'node',
      'dist/cli.js',
      'create-user',
      '--email',
      user.email,
      '--name',
      user.displayName,
      '--password-stdin',
      ...(options.owner ? ['--owner'] : []),
    ],
    user.password,
  );
  return user;
}

/** What an administrator runs on the server to force a user to choose a new password. */
export function forcePasswordReset(email: string): string {
  return compose([
    'exec',
    '-T',
    'api',
    'node',
    'dist/cli.js',
    'force-password-reset',
    '--email',
    email,
  ]);
}

/** Copies Caddy's root certificate out of the deployment so the desktop app can trust it. */
export function exportCaddyRootCertificate(): string {
  const target = path.resolve('test-results/.certs/caddy-root.crt');
  mkdirSync(path.dirname(target), { recursive: true });
  compose(['cp', 'web:/data/caddy/pki/authorities/local/root.crt', target]);
  return target;
}
