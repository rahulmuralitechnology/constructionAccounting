import { parseArgs } from 'node:util';
import { and, eq, isNull } from 'drizzle-orm';
import { companies, companyMembers, sessions, users, uuidv7 } from '@ledgerworks/db';
import { COMPANY_ROLES, isCompanyRole, roleLabel } from '@ledgerworks/domain';
import { loadConfig } from './config';
import { hashPassword, validatePasswordPolicy } from './auth/password';
import { disableMfa } from './auth/mfa';
import { issueResetToken, resetEmail, resetLink } from './auth/password-reset';
import { createMailer } from './mailer';
import { recordBackupRunInDb } from './operations/backups';
import { createServices } from './services';

const USAGE = `Usage:
  node dist/cli.js create-user --email <email> --name <display name> --password-stdin [--owner]
  node dist/cli.js force-password-reset --email <email>
  node dist/cli.js require-mfa --email <email>
  node dist/cli.js reset-mfa --email <email>
  node dist/cli.js grant-company --email <email> --company <company code> [--role <role>]
  node dist/cli.js record-backup --json-stdin

create-user reads the password from standard input so it never appears in shell history;
--owner makes the user the group owner, who manages companies.
force-password-reset signs the user out everywhere, blocks sign-in until they set a new
password, and emails them a reset link.
require-mfa makes the user set up two-step verification before they can use the app.
reset-mfa removes a user's authenticator and recovery codes, e.g. after a lost phone.
grant-company lets a user open a company with a role (default auditor; owners can open every
company). Roles: company_admin, accountant, project_manager, approver, cashier, auditor.
record-backup records a backup or staging restore run JSON document from stdin into backup_runs.`;

const COMMANDS = [
  'create-user',
  'force-password-reset',
  'require-mfa',
  'reset-mfa',
  'grant-company',
  'record-backup',
] as const;
type Command = (typeof COMMANDS)[number];

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'password-stdin': { type: 'boolean' },
    owner: { type: 'boolean' },
    company: { type: 'string' },
    role: { type: 'string' },
    'approval-limit-paise': { type: 'string' },
    'json-stdin': { type: 'boolean' },
  },
});

const command = positionals[0] as Command | undefined;
const email = values.email?.trim().toLowerCase();
if (!command || !COMMANDS.includes(command)) fail(USAGE);
if (command !== 'record-backup' && !email) fail(USAGE);

const config = loadConfig();
const services = createServices(config);

async function createUser(userEmail: string) {
  const displayName = values.name?.trim();
  if (!displayName || !values['password-stdin']) fail(USAGE);

  const password = await readStdin();
  const policyError = validatePasswordPolicy(password);
  if (policyError) fail(policyError);

  const id = uuidv7();
  try {
    await services.db.insert(users).values({
      id,
      email: userEmail,
      displayName,
      passwordHash: await hashPassword(password),
      isOwner: values.owner ?? false,
    });
  } catch (error) {
    const pgError = error as { code?: string; cause?: { code?: string } };
    if ((pgError.cause?.code ?? pgError.code) === '23505') {
      fail(`A user with the email ${userEmail} already exists.`);
    }
    throw error;
  }
  console.log(`Created user ${userEmail} (${id})`);
}

async function forcePasswordReset(userEmail: string) {
  const user = await findUser(userEmail);

  const now = new Date();
  await services.db
    .update(users)
    .set({ passwordResetRequired: true, updatedAt: now })
    .where(eq(users.id, user.id));
  await services.db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'forced-password-reset' })
    .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));

  const ttlMs = config.PASSWORD_RESET_FORCED_TTL_HOURS * 60 * 60_000;
  const token = await issueResetToken(services.db, user.id, ttlMs, null, now);
  const mailer = createMailer(config, {
    info: (object, message) => console.log(message, object),
    warn: (object, message) => console.warn(message, object),
  });
  await mailer.send(
    resetEmail({
      to: user.email,
      displayName: user.displayName,
      link: resetLink(config.PUBLIC_URL, token),
      validFor: `${config.PASSWORD_RESET_FORCED_TTL_HOURS} hours`,
      forced: true,
    }),
  );
  console.log(`Password reset required for ${user.email}; reset link emailed.`);
}

async function findUser(userEmail: string) {
  const [user] = await services.db.select().from(users).where(eq(users.email, userEmail)).limit(1);
  if (!user) fail(`No user with the email ${userEmail}.`);
  return user;
}

async function requireMfa(userEmail: string) {
  const user = await findUser(userEmail);
  await services.db
    .update(users)
    .set({ mfaRequired: true, updatedAt: new Date() })
    .where(eq(users.id, user.id));
  console.log(
    user.mfaEnabledAt
      ? `${user.email} already uses two-step verification; it can no longer be turned off.`
      : `${user.email} must set up two-step verification at their next sign-in.`,
  );
}

async function resetMfa(userEmail: string) {
  const user = await findUser(userEmail);
  await disableMfa(services.db, user.id);
  console.log(`Removed two-step verification for ${user.email}.`);
}

async function grantCompany(userEmail: string) {
  const code = values.company?.trim().toUpperCase();
  if (!code) fail(USAGE);
  const user = await findUser(userEmail);
  const [company] = await services.db.select().from(companies).where(eq(companies.code, code));
  if (!company) fail(`No company with the code ${code}.`);
  const role = values.role ?? 'auditor';
  if (!isCompanyRole(role)) {
    fail(`Unknown role ${role}. Use one of: ${COMPANY_ROLES.map((r) => r.value).join(', ')}.`);
  }
  const rawLimit = values['approval-limit-paise']?.trim();
  let approvalLimitPaise: number | null | undefined;
  if (rawLimit !== undefined) {
    if (rawLimit === '' || rawLimit.toLowerCase() === 'null') {
      approvalLimitPaise = null;
    } else {
      const parsedLimit = Number(rawLimit);
      if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 0) {
        fail('Invalid --approval-limit-paise; pass a non-negative integer in paise.');
      }
      approvalLimitPaise = parsedLimit;
    }
  }
  await services.db
    .insert(companyMembers)
    .values({
      userId: user.id,
      companyId: company.id,
      role,
      approvalLimitPaise: approvalLimitPaise ?? null,
    })
    .onConflictDoUpdate({
      target: [companyMembers.userId, companyMembers.companyId],
      set: {
        role,
        ...(approvalLimitPaise !== undefined ? { approvalLimitPaise } : {}),
      },
    });
  console.log(
    `${user.email} can now open ${company.legalName} (${company.code}) as ${roleLabel(role)}.`,
  );
}

async function recordBackupFromStdin() {
  if (!values['json-stdin']) fail(USAGE);
  const raw = await readStdin();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail('Invalid JSON provided to record-backup --json-stdin.');
  }
  const saved = await recordBackupRunInDb(services.db, parsed);
  console.log(`Recorded ${saved.runKind} run ${saved.id} (${saved.status}).`);
}

try {
  if (command === 'record-backup') await recordBackupFromStdin();
  else if (command === 'create-user') await createUser(email!);
  else if (command === 'force-password-reset') await forcePasswordReset(email!);
  else if (command === 'require-mfa') await requireMfa(email!);
  else if (command === 'reset-mfa') await resetMfa(email!);
  else await grantCompany(email!);
} finally {
  await services.close();
}
