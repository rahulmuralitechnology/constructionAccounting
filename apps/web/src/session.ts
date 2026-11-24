import { redirect } from 'react-router';
import type { ServerConnection, SessionInfo } from '@ledgerworks/core';
import { ApiError, getSession, listMyCompanies } from './api';

export type SignInReason = 'expired' | 'signed-out-everywhere' | 'password-reset' | 'invited';

export const SIGN_IN_NOTICES: Record<SignInReason, string> = {
  expired: 'Your session has expired. Please sign in again.',
  'signed-out-everywhere': 'You have been signed out on all devices.',
  'password-reset': 'Your password has been changed. Sign in with your new password.',
  invited: 'Your account is ready. Sign in with your new password.',
};

/** Where a freshly signed-in user goes: MFA enrolment first if an administrator requires it. */
export function landingPath(session: SessionInfo): string {
  return session.user.mfaSetupRequired ? '/security' : '/home';
}

/** Loader for pages a user may open before completing required MFA enrolment. */
export async function requireAnySession(): Promise<SessionInfo> {
  try {
    return await getSession();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw redirect(error.code === 'SESSION_EXPIRED' ? '/?reason=expired' : '/');
    }
    throw error;
  }
}

/** Loader for pages that need a signed-in user. */
export async function requireSession(): Promise<SessionInfo> {
  const session = await requireAnySession();
  if (session.user.mfaSetupRequired) throw redirect('/security');
  return session;
}

/** Loader for pages only the group owner may open. */
export async function requireOwner(): Promise<SessionInfo> {
  const session = await requireSession();
  if (!session.user.isOwner) throw redirect('/home');
  return session;
}

/** Loader for user management: the owner, or an administrator of at least one company. */
export async function requireUserManager(): Promise<SessionInfo> {
  const session = await requireSession();
  if (session.user.isOwner) return session;
  const companies = await listMyCompanies();
  if (!companies.some((company) => company.role === 'company_admin')) throw redirect('/home');
  return session;
}

export interface LoginData {
  /** The desktop app's server connection; null in the browser. */
  connection: Extract<ServerConnection, { state: 'connected' }> | null;
}

/**
 * Loader for the sign-in page: users who are already signed in go straight on, and the
 * desktop app asks for the server address when it cannot find the server.
 */
export async function loginLoader(): Promise<LoginData> {
  const connection = (await window.ledgerworks?.server.connection()) ?? null;
  if (connection?.state === 'unreachable') throw redirect('/server');
  const session = await getSession().catch(() => null);
  if (session) throw redirect(landingPath(session));
  return { connection };
}
