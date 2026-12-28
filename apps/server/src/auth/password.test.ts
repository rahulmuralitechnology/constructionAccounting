import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  validatePasswordPolicy,
  verifyAgainstDummy,
  verifyPassword,
} from './password';

describe('password hashing', () => {
  it('[SEC-001] [evidence:unit_test] produces an argon2id hash that verifies only the original password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(hash, 'Correct horse battery staple')).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same password')).not.toBe(await hashPassword('same password'));
  });

  it('treats a malformed stored hash as a failed check', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });

  it('always fails the dummy check', async () => {
    expect(await verifyAgainstDummy('anything')).toBe(false);
  });
});

describe('validatePasswordPolicy', () => {
  it('[SEC-001] [evidence:unit_test] requires at least 12 characters', () => {
    expect(validatePasswordPolicy('short')).toMatch(/at least 12/);
    expect(validatePasswordPolicy('long enough pass')).toBeNull();
  });
});
