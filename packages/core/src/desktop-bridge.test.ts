import { describe, expect, it } from 'vitest';
import { normalizeServerAddresses } from './desktop-bridge';

describe('normalizeServerAddresses', () => {
  it('[NFR-001] [evidence:unit_test] trims addresses and drops trailing slashes', () => {
    expect(
      normalizeServerAddresses({ lan: ' https://ledger.office:8443/ ', tailscale: '' }),
    ).toEqual({ ok: true, addresses: { lan: 'https://ledger.office:8443', tailscale: '' } });
  });

  it('rejects addresses that are not http(s) server roots', () => {
    const result = normalizeServerAddresses({
      lan: 'ftp://ledger.office',
      tailscale: 'https://ledger.ts.net/app',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(['lan', 'tailscale']);
  });

  it('requires at least one address', () => {
    expect(normalizeServerAddresses({ lan: '', tailscale: ' ' })).toEqual({
      ok: false,
      errors: { lan: 'Enter at least one server address.' },
    });
  });
});
