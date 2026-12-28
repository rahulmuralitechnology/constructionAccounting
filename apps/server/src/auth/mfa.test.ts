import { Secret, TOTP } from 'otpauth';
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  deriveMfaKey,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchTotp,
  otpauthUrl,
} from './mfa';

const key = deriveMfaKey('test-key-that-is-long-enough-for-tests');
const now = Date.UTC(2026, 9, 25, 10, 0, 15);
const step = Math.floor(now / 30_000);

function codeAt(secret: string, timestamp: number) {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp });
}

describe('secret encryption', () => {
  it('[SEC-003] [evidence:unit_test] round-trips and never stores the plaintext', () => {
    const encrypted = encryptSecret(key, 'JBSWY3DPEHPK3PXP');
    expect(encrypted).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(key, encrypted)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('[SEC-003] [evidence:unit_test] fails with the wrong key', () => {
    const encrypted = encryptSecret(key, 'JBSWY3DPEHPK3PXP');
    expect(() => decryptSecret(deriveMfaKey('another-key'), encrypted)).toThrow();
  });
});

describe('matchTotp', () => {
  const secret = generateTotpSecret();

  it('accepts the current code and returns its step', () => {
    expect(matchTotp(secret, codeAt(secret, now), null, now)).toBe(step);
  });

  it('tolerates one step of clock drift', () => {
    expect(matchTotp(secret, codeAt(secret, now - 30_000), null, now)).toBe(step - 1);
    expect(matchTotp(secret, codeAt(secret, now + 30_000), null, now)).toBe(step + 1);
    expect(matchTotp(secret, codeAt(secret, now - 90_000), null, now)).toBeNull();
  });

  it('rejects a code whose step was already used', () => {
    expect(matchTotp(secret, codeAt(secret, now), step, now)).toBeNull();
  });

  it('rejects malformed codes', () => {
    expect(matchTotp(secret, 'abcdef', null, now)).toBeNull();
    expect(matchTotp(secret, '12345', null, now)).toBeNull();
  });
});

describe('recovery codes', () => {
  it('generates ten distinct readable codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });

  it('hashes ignoring case, spaces and dashes', () => {
    expect(hashRecoveryCode(key, 'ABCDE-FGHJK')).toBe(hashRecoveryCode(key, 'abcde fghjk'));
  });
});

it('builds an otpauth URL labelled with the issuer and email', () => {
  const url = otpauthUrl('JBSWY3DPEHPK3PXP', 'asha@example.com');
  expect(url).toContain('otpauth://totp/LedgerWorks:asha%40example.com');
  expect(url).toContain('issuer=LedgerWorks');
});
