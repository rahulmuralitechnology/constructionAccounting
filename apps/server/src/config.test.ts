import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const validEnv = {
  DATABASE_URL: 'postgres://ledgerworks:secret@localhost:5432/ledgerworks',
  S3_ENDPOINT: 'http://localhost:8333',
  S3_ACCESS_KEY: 'access',
  S3_SECRET_KEY: 'secret',
  S3_BUCKET: 'ledgerworks-attachments',
  MFA_ENCRYPTION_KEY: 'a-test-key-that-is-at-least-32-characters',
};

describe('loadConfig', () => {
  it('[NFR-001] [evidence:unit_test] applies defaults for optional settings', () => {
    const config = loadConfig(validEnv);
    expect(config.PORT).toBe(3000);
    expect(config.S3_REGION).toBe('us-east-1');
    expect(config.NODE_ENV).toBe('development');
  });

  it('names every missing required setting', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL[\s\S]*S3_ENDPOINT/);
  });

  it('rejects a malformed storage endpoint', () => {
    expect(() => loadConfig({ ...validEnv, S3_ENDPOINT: 'not a url' })).toThrow(/S3_ENDPOINT/);
  });
});
