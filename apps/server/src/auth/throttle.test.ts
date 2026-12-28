import { describe, expect, it } from 'vitest';
import { decideThrottle } from './throttle';

const policy = { maxFailures: 5, lockoutMs: 15 * 60_000, maxFailuresPerIp: 50 };

describe('decideThrottle', () => {
  it('allows sign-in below both limits', () => {
    expect(decideThrottle({ emailFailures: 4, ipFailures: 49 }, policy)).toEqual({ allowed: true });
  });

  it('[SEC-001] [evidence:unit_test] locks the account after 5 failures', () => {
    expect(decideThrottle({ emailFailures: 5, ipFailures: 5 }, policy)).toEqual({
      allowed: false,
      reason: 'account-locked',
    });
  });

  it('rate-limits a network address after 50 failures across any accounts', () => {
    expect(decideThrottle({ emailFailures: 0, ipFailures: 50 }, policy)).toEqual({
      allowed: false,
      reason: 'ip-rate-limited',
    });
  });
});
