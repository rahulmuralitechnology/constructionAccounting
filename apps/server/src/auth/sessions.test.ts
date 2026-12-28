import { describe, expect, it } from 'vitest';
import { evaluateSession, hashToken } from './sessions';

const policy = { idleTimeoutMs: 30 * 60_000, absoluteTimeoutMs: 12 * 60 * 60_000 };
const created = new Date('2026-10-25T09:00:00Z');
const minutesAfter = (minutes: number) => new Date(created.getTime() + minutes * 60_000);

describe('evaluateSession', () => {
  const session = { lastSeenAt: created, expiresAt: minutesAfter(12 * 60) };

  it('is active within the idle window', () => {
    expect(evaluateSession(session, minutesAfter(29), policy)).toBe('active');
  });

  it('[SEC-002] [evidence:unit_test] times out after 30 idle minutes', () => {
    expect(evaluateSession(session, minutesAfter(30), policy)).toBe('idle-timeout');
  });

  it('times out at the absolute limit even when recently active', () => {
    const busy = { lastSeenAt: minutesAfter(12 * 60 - 1), expiresAt: session.expiresAt };
    expect(evaluateSession(busy, minutesAfter(12 * 60), policy)).toBe('absolute-timeout');
  });
});

describe('hashToken', () => {
  it('[SEC-002] [evidence:unit_test] is a stable SHA-256 hex digest', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
