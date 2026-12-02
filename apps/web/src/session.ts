import { redirect } from 'react-router';
import type { ServerConnection, SessionInfo } from '@ledgerworks/core';
import type { SyncStatus } from '@ledgerworks/domain';
import { ApiError, getSession, getSyncStatus, listMyCompanies } from './api';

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

/**
 * Resolves the post-login destination cleanly: single-company non-owner users land directly on
 * their company's Overview, while multi-company users and owners land on `/home`.
 */
export async function resolveLandingPath(session: SessionInfo): Promise<string> {
  if (session.user.mfaSetupRequired) return '/security';
  if (session.user.isOwner) return '/home';
  const companies = await listMyCompanies().catch(() => []);
  const active = companies.filter((company) => company.status === 'active');
  if (active.length === 1) {
    return `/c/${active[0]!.id}/overview`;
  }
  if (active.length === 0 && companies.length === 1) {
    return `/c/${companies[0]!.id}/overview`;
  }
  return '/home';
}

/** Loader for pages a user may open before completing required MFA enrolment. */
export async function requireAnySession(): Promise<SessionInfo> {
  try {
    return await getSession();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (error.code === 'DEVICE_DEREGISTERED') {
        throw redirect('/register-device');
      }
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

/** Loader for device management: the owner, or an administrator of at least one active company. */
export async function requireDeviceManager(): Promise<SessionInfo> {
  const session = await requireSession();
  if (session.user.isOwner) return session;
  const companies = await listMyCompanies();
  if (
    !companies.some((company) => company.status === 'active' && company.role === 'company_admin')
  ) {
    throw redirect('/home');
  }
  return session;
}

export interface LoginData {
  /** The desktop app's server connection; null in the browser. */
  connection: ServerConnection | null;
  syncStatus?: SyncStatus | null;
}

export interface DeviceRegistrationData {
  connection: ServerConnection | null;
  syncStatus: SyncStatus | null;
}

/**
 * Loader for the sign-in page: users who are already signed in go straight on; when the desktop
 * app cannot reach the server, unsynced installations ask for the server address while approved
 * synced installations stay on sign-in so the user can sign in offline.
 */
export async function loginLoader(): Promise<LoginData> {
  const connection = (await window.ledgerworks?.server.connection()) ?? null;
  const syncStatus = window.ledgerworks ? await getSyncStatus().catch(() => null) : null;
  if (syncStatus?.wipedByAdmin) {
    throw redirect('/register-device');
  }
  if (connection?.state === 'unreachable' && !syncStatus?.offlineReady) {
    throw redirect('/server');
  }
  const session = await getSession().catch(() => null);
  if (session) throw redirect(await resolveLandingPath(session));
  return { connection, syncStatus };
}

/** Loader for the desktop device registration screen shown after an administrator remote wipe. */
export async function deviceRegistrationLoader(): Promise<DeviceRegistrationData> {
  if (!window.ledgerworks) {
    throw redirect('/');
  }
  const [connection, syncStatus] = await Promise.all([
    window.ledgerworks.server.connection(),
    getSyncStatus().catch(() => null),
  ]);
  if (!syncStatus?.wipedByAdmin) {
    throw redirect('/');
  }
  return { connection, syncStatus };
}
