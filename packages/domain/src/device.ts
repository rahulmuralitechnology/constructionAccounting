export type DeviceStatus = 'pending' | 'approved' | 'revoked';

export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  revoked: 'Revoked',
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
  lastSeenAt: string;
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
