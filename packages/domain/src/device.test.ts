import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OFFLINE_LIMITS,
  DEVICE_STATUS_LABELS,
  evaluateOfflineLimitState,
  isDeviceWipeRequired,
  normalizeNumberPrefix,
  normalizeOfflineTimeLimits,
  offlinePostingBlockedError,
  offlineReadOnlyError,
  suggestNumberPrefix,
  validateNumberPrefix,
  validateOfflineTimeLimits,
} from './device';

describe('device number prefixes', () => {
  it('suggests the first unused prefix', () => {
    expect(suggestNumberPrefix([])).toBe('D01');
    expect(suggestNumberPrefix(['D01', null, 'D03'])).toBe('D02');
  });

  it('validates the format', () => {
    expect(validateNumberPrefix(normalizeNumberPrefix(' d07 '))).toBeNull();
    expect(validateNumberPrefix('')).toBe('Enter a number prefix.');
    expect(validateNumberPrefix('7D')).toBe(
      'Use 2 to 6 letters or digits, starting with a letter.',
    );
    expect(validateNumberPrefix('D-01')).not.toBeNull();
    expect(validateNumberPrefix('DEVICE7')).not.toBeNull();
  });
});

describe('offline time limits', () => {
  it('validates strictly ordered integer thresholds between 1 and 90 days', () => {
    expect(validateOfflineTimeLimits(DEFAULT_OFFLINE_LIMITS)).toEqual({});
    expect(
      validateOfflineTimeLimits({ reminderDays: 1, postingBlockedDays: 2, readOnlyDays: 90 }),
    ).toEqual({});

    expect(
      validateOfflineTimeLimits({ reminderDays: 0, postingBlockedDays: 7, readOnlyDays: 14 }),
    ).toHaveProperty('reminderDays');
    expect(
      validateOfflineTimeLimits({ reminderDays: 5, postingBlockedDays: 5, readOnlyDays: 14 }),
    ).toHaveProperty('postingBlockedDays');
    expect(
      validateOfflineTimeLimits({ reminderDays: 3, postingBlockedDays: 10, readOnlyDays: 9 }),
    ).toHaveProperty('readOnlyDays');
    expect(
      validateOfflineTimeLimits({ reminderDays: 3, postingBlockedDays: 7, readOnlyDays: 91 }),
    ).toHaveProperty('readOnlyDays');
    expect(
      validateOfflineTimeLimits({ reminderDays: 2.5, postingBlockedDays: 7, readOnlyDays: 14 }),
    ).toHaveProperty('reminderDays');
  });

  it('normalizes invalid payloads back to DEFAULT_OFFLINE_LIMITS', () => {
    expect(normalizeOfflineTimeLimits(null)).toEqual(DEFAULT_OFFLINE_LIMITS);
    expect(
      normalizeOfflineTimeLimits({ reminderDays: 10, postingBlockedDays: 5, readOnlyDays: 14 }),
    ).toEqual(DEFAULT_OFFLINE_LIMITS);
    expect(
      normalizeOfflineTimeLimits({ reminderDays: 2, postingBlockedDays: 5, readOnlyDays: 10 }),
    ).toEqual({ reminderDays: 2, postingBlockedDays: 5, readOnlyDays: 10 });
  });

  it('evaluates normal, reminder, posting_blocked, and read_only stages accurately', () => {
    const syncedAt = '2026-04-01T08:00:00.000Z';

    // Online is always normal even if last sync was weeks ago
    expect(
      evaluateOfflineLimitState(
        syncedAt,
        '2026-04-20T08:00:00.000Z',
        false,
        DEFAULT_OFFLINE_LIMITS,
      ),
    ).toEqual({
      stage: 'normal',
      offlineDays: 0,
      limits: DEFAULT_OFFLINE_LIMITS,
      message: null,
    });

    // Never synced yet
    expect(
      evaluateOfflineLimitState(null, '2026-04-20T08:00:00.000Z', true, DEFAULT_OFFLINE_LIMITS),
    ).toEqual({
      stage: 'normal',
      offlineDays: 0,
      limits: DEFAULT_OFFLINE_LIMITS,
      message: null,
    });

    // 2 days 23 hours -> normal
    expect(
      evaluateOfflineLimitState(syncedAt, '2026-04-04T07:59:59.000Z', true, DEFAULT_OFFLINE_LIMITS),
    ).toMatchObject({
      stage: 'normal',
      offlineDays: 2,
      message: null,
    });

    // Day 3 -> reminder
    const day3 = evaluateOfflineLimitState(
      syncedAt,
      '2026-04-04T08:00:00.000Z',
      true,
      DEFAULT_OFFLINE_LIMITS,
    );
    expect(day3.stage).toBe('reminder');
    expect(day3.offlineDays).toBe(3);
    expect(day3.message).toContain('3 days ago');

    // Day 7 -> posting_blocked
    const day7 = evaluateOfflineLimitState(
      syncedAt,
      '2026-04-08T08:00:00.000Z',
      true,
      DEFAULT_OFFLINE_LIMITS,
    );
    expect(day7.stage).toBe('posting_blocked');
    expect(day7.offlineDays).toBe(7);
    expect(day7.message).toContain('7 days ago');

    // Day 14 -> read_only
    const day14 = evaluateOfflineLimitState(
      syncedAt,
      '2026-04-15T08:00:00.000Z',
      true,
      DEFAULT_OFFLINE_LIMITS,
    );
    expect(day14.stage).toBe('read_only');
    expect(day14.offlineDays).toBe(14);
    expect(day14.message).toContain('14 days ago');

    // Custom limits (2 / 5 / 10)
    const custom = { reminderDays: 2, postingBlockedDays: 5, readOnlyDays: 10 };
    expect(
      evaluateOfflineLimitState(syncedAt, '2026-04-06T08:00:00.000Z', true, custom).stage,
    ).toBe('posting_blocked');
    expect(
      evaluateOfflineLimitState(syncedAt, '2026-04-11T08:00:00.000Z', true, custom).stage,
    ).toBe('read_only');
  });

  it('formats clear enforcement messages', () => {
    expect(offlinePostingBlockedError(DEFAULT_OFFLINE_LIMITS)).toContain('7 days');
    expect(offlineReadOnlyError(DEFAULT_OFFLINE_LIMITS)).toBe(
      'Offline time limit reached (14 days). Reconnect and sync to make changes.',
    );
  });
});

describe('device de-registration and remote wipe', () => {
  it('distinguishes de-registered wipe requirement from pending, approved, and revoked statuses', () => {
    expect(DEVICE_STATUS_LABELS.deregistered).toBe('De-registered');
    expect(isDeviceWipeRequired('deregistered')).toBe(true);
    expect(isDeviceWipeRequired('revoked')).toBe(false);
    expect(isDeviceWipeRequired('approved')).toBe(false);
    expect(isDeviceWipeRequired('pending')).toBe(false);
    expect(isDeviceWipeRequired('unregistered')).toBe(false);
    expect(isDeviceWipeRequired(null)).toBe(false);
  });
});
