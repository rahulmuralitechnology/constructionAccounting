/** `__Host-` prefix: browsers only accept it over HTTPS, for path `/`, without a Domain attribute. */
export const SESSION_COOKIE = '__Host-lw_session';

/** Sent by the desktop app's main process so sessions record which client created them. */
export const CLIENT_HEADER = 'x-ledgerworks-client';

/** Identify a desktop installation; added by the desktop main process to every API request. */
export const DEVICE_ID_HEADER = 'x-ledgerworks-device-id';
export const DEVICE_TOKEN_HEADER = 'x-ledgerworks-device-token';
/** URI-encoded computer name, shown to administrators when approving the device. */
export const DEVICE_NAME_HEADER = 'x-ledgerworks-device-name';
export const DEVICE_PLATFORM_HEADER = 'x-ledgerworks-device-platform';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  mfaEnabled: boolean;
  /** An administrator requires MFA and the user has not enrolled yet. */
  mfaSetupRequired: boolean;
  /** Group owner: manages companies and sees all of them. */
  isOwner: boolean;
}

export type AccessChannel = 'lan' | 'tailscale' | 'cloudflare_tunnel';

export interface SessionInfo {
  user: AuthUser;
  expiresAt: string;
  idleTimeoutMinutes: number;
  accessChannel?: AccessChannel;
  tunnelReadOnly?: boolean;
}

export interface RemoteAccessConfigStatus {
  currentChannel: AccessChannel;
  readOnly: boolean;
  lanHost: string;
  tailscaleHost: string;
  cloudflareAuditorHost: string;
  cloudflareAccessEnforced: boolean;
}

export type LoginResponse =
  | { mfaRequired: false; session: SessionInfo }
  | { mfaRequired: true; challengeToken: string; expiresAt: string };

export interface MfaSetup {
  /** Base32 key for typing into an authenticator app when the QR code cannot be scanned. */
  secret: string;
  otpauthUrl: string;
  /** PNG data URL of the otpauth URL. */
  qrCode: string;
}

export interface MfaEnabled {
  recoveryCodes: string[];
}

export type ApiErrorCode =
  | 'VALIDATION_FAILED'
  | 'POLICY_VIOLATION'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'RATE_LIMITED'
  | 'UNAUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'PASSWORD_RESET_REQUIRED'
  | 'INVALID_RESET_TOKEN'
  | 'MFA_INVALID_CODE'
  | 'MFA_CHALLENGE_EXPIRED'
  | 'MFA_SETUP_REQUIRED'
  | 'MFA_ALREADY_ENABLED'
  | 'MFA_REQUIRED_BY_ADMIN'
  | 'ACCOUNT_DISABLED'
  | 'INVALID_INVITATION'
  | 'LEDGER_IN_USE'
  | 'VOUCHER_UNBALANCED'
  | 'VOUCHER_ALREADY_POSTED'
  | 'VOUCHER_POSTED'
  | 'VOUCHER_NOT_POSTED'
  | 'VOUCHER_ALREADY_REVERSED'
  | 'OPENING_UNBALANCED'
  | 'DIMENSION_REQUIRED'
  | 'CHECKLIST_PENDING'
  | 'PERIOD_CLOSED'
  | 'PERIOD_NOT_CLOSED'
  | 'YEAR_CLOSED'
  | 'YEAR_NOT_CLOSED'
  | 'PROJECT_CLOSED'
  | 'DRAFTS_PENDING'
  | 'POSSIBLE_DUPLICATE'
  | 'DUPLICATE_VOUCHER_NUMBER'
  | 'OUTSIDE_FINANCIAL_YEAR'
  | 'DEVICE_NOT_APPROVED'
  | 'DEVICE_DEREGISTERED'
  | 'OFFLINE_UNAVAILABLE'
  | 'OFFLINE_POSTING_BLOCKED'
  | 'OFFLINE_READ_ONLY'
  | 'FORBIDDEN'
  | 'TUNNEL_READ_ONLY'
  | 'TUNNEL_ACCESS_DENIED'
  | 'NOT_FOUND'
  | 'DRAFT_CONFLICT'
  | 'UNMAPPED_LEDGERS'
  | 'PERIOD_BILL_LOCKED'
  | 'CONFLICT';

export interface ApiErrorBody {
  code: ApiErrorCode;
  message: string;
  /** Per-field messages for form validation failures, keyed by input field name. */
  fieldErrors?: Record<string, string>;
}
