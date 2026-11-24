export type DeviceStatus = 'pending' | 'approved' | 'revoked' | 'deregistered';

export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  revoked: 'Revoked',
  deregistered: 'De-registered',
};

export interface DeviceInfo {
  id: string;
  name: string;
  platform: string;
  status: DeviceStatus;
  /** Starts voucher numbers created offline on this device, e.g. D01-0001. */
  numberPrefix: string | null;
  requestedByName: string | null;
  requestedAt: string;
  approvedAt: string | null;
  deregisteredAt?: string | null;
  wipedAt?: string | null;
  lastSeenAt: string;
}

export interface DeviceCheckResponse {
  status: DeviceStatus | 'unregistered';
  wipeRequired: boolean;
  device: DeviceInfo | null;
}

export interface WipedDeviceNotice {
  wipedAt: string;
  previousDeviceId: string;
}

export function isDeviceWipeRequired(
  status: DeviceStatus | 'unregistered' | null | undefined,
): boolean {
  return status === 'deregistered';
}

export function normalizeNumberPrefix(value: string): string {
  return value.trim().toUpperCase();
}

export function validateNumberPrefix(prefix: string): string | null {
  if (!prefix) return 'Enter a number prefix.';
  if (!/^[A-Z][A-Z0-9]{1,5}$/.test(prefix)) {
    return 'Use 2 to 6 letters or digits, starting with a letter.';
  }
  return null;
}

/** The first unused prefix in the series D01, D02, … */
export function suggestNumberPrefix(used: readonly (string | null)[]): string {
  const taken = new Set(used);
  for (let index = 1; ; index += 1) {
    const candidate = `D${String(index).padStart(2, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export interface OfflineTimeLimits {
  reminderDays: number;
  postingBlockedDays: number;
  readOnlyDays: number;
}

export const DEFAULT_OFFLINE_LIMITS: OfflineTimeLimits = {
  reminderDays: 3,
  postingBlockedDays: 7,
  readOnlyDays: 14,
};

export const MAX_OFFLINE_LIMIT_DAYS = 90;

export type OfflineLimitStage = 'normal' | 'reminder' | 'posting_blocked' | 'read_only';

export interface OfflineLimitState {
  stage: OfflineLimitStage;
  offlineDays: number;
  limits: OfflineTimeLimits;
  message: string | null;
}

export function validateOfflineTimeLimits(input: unknown): Record<string, string> {
  const errors: Record<string, string> = {};
  const record =
    input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  const reminderDays = record.reminderDays;
  const postingBlockedDays = record.postingBlockedDays;
  const readOnlyDays = record.readOnlyDays;

  const reminderValid =
    typeof reminderDays === 'number' && Number.isInteger(reminderDays) && reminderDays >= 1;
  if (!reminderValid) {
    errors.reminderDays = 'Enter a whole number of days (at least 1).';
  }

  const postingValidInt =
    typeof postingBlockedDays === 'number' &&
    Number.isInteger(postingBlockedDays) &&
    postingBlockedDays >= 1;
  if (!postingValidInt) {
    errors.postingBlockedDays = 'Enter a whole number of days.';
  } else if (reminderValid && postingBlockedDays <= reminderDays) {
    errors.postingBlockedDays = 'Must be greater than the reminder threshold.';
  }

  const readOnlyValidInt =
    typeof readOnlyDays === 'number' && Number.isInteger(readOnlyDays) && readOnlyDays >= 1;
  if (!readOnlyValidInt) {
    errors.readOnlyDays = 'Enter a whole number of days.';
  } else if (readOnlyDays > MAX_OFFLINE_LIMIT_DAYS) {
    errors.readOnlyDays = `Cannot exceed ${MAX_OFFLINE_LIMIT_DAYS} days.`;
  } else if (postingValidInt && readOnlyDays <= postingBlockedDays) {
    errors.readOnlyDays = 'Must be greater than the posting-blocked threshold.';
  } else if (!postingValidInt && reminderValid && readOnlyDays <= reminderDays) {
    errors.readOnlyDays = 'Must be greater than the reminder threshold.';
  }

  return errors;
}

export function normalizeOfflineTimeLimits(input: unknown): OfflineTimeLimits {
  if (
    input !== null &&
    typeof input === 'object' &&
    Object.keys(validateOfflineTimeLimits(input)).length === 0
  ) {
    const valid = input as OfflineTimeLimits;
    return {
      reminderDays: valid.reminderDays,
      postingBlockedDays: valid.postingBlockedDays,
      readOnlyDays: valid.readOnlyDays,
    };
  }
  return { ...DEFAULT_OFFLINE_LIMITS };
}

function formatDaysLabel(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

export function evaluateOfflineLimitState(
  lastSyncedAt: string | null,
  nowIso: string,
  offline: boolean,
  limits: OfflineTimeLimits = DEFAULT_OFFLINE_LIMITS,
): OfflineLimitState {
  const safeLimits = normalizeOfflineTimeLimits(limits);
  if (!offline || !lastSyncedAt) {
    return {
      stage: 'normal',
      offlineDays: 0,
      limits: safeLimits,
      message: null,
    };
  }

  const syncedMs = Date.parse(lastSyncedAt);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(syncedMs) || !Number.isFinite(nowMs)) {
    return {
      stage: 'normal',
      offlineDays: 0,
      limits: safeLimits,
      message: null,
    };
  }

  const elapsedMs = Math.max(0, nowMs - syncedMs);
  const offlineDays = Math.floor(elapsedMs / 86_400_000);
  const dayLabel = formatDaysLabel(offlineDays);

  if (offlineDays >= safeLimits.readOnlyDays) {
    return {
      stage: 'read_only',
      offlineDays,
      limits: safeLimits,
      message: `Read-only offline mode: last synced ${dayLabel} ago. Reconnect and sync to create or edit records.`,
    };
  }

  if (offlineDays >= safeLimits.postingBlockedDays) {
    return {
      stage: 'posting_blocked',
      offlineDays,
      limits: safeLimits,
      message: `Offline posting disabled: last synced ${dayLabel} ago. Drafts can still be saved, but reconnect to post entries.`,
    };
  }

  if (offlineDays >= safeLimits.reminderDays) {
    return {
      stage: 'reminder',
      offlineDays,
      limits: safeLimits,
      message: `Offline sync reminder: last synced ${dayLabel} ago. Connect to the server soon to sync your changes.`,
    };
  }

  return {
    stage: 'normal',
    offlineDays,
    limits: safeLimits,
    message: null,
  };
}

export function offlinePostingBlockedError(limits: OfflineTimeLimits): string {
  return `Offline posting is disabled after ${formatDaysLabel(limits.postingBlockedDays)} without syncing. Save as a draft or reconnect and sync to post.`;
}

export function offlineReadOnlyError(limits: OfflineTimeLimits): string {
  return `Offline time limit reached (${formatDaysLabel(limits.readOnlyDays)}). Reconnect and sync to make changes.`;
}
