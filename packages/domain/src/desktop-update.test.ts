import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  formatGenericUpdateManifest,
  isUpdateAvailable,
  parseGenericUpdateManifest,
} from './desktop-update';

describe('Desktop auto-update manifest & semver (F8.05)', () => {
  it('compares semantic versions accurately including multi-digit components and prereleases', () => {
    expect(compareSemver('1.10.0', '1.2.0')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(isUpdateAvailable('1.0.0', '1.1.0')).toBe(true);
    expect(isUpdateAvailable('1.1.0', '1.1.0')).toBe(false);
    expect(isUpdateAvailable('1.2.0', '1.1.0')).toBe(false);
  });

  it('round-trips electron-builder generic latest.yml manifests', () => {
    const yaml = formatGenericUpdateManifest({
      version: '1.2.0',
      path: 'LedgerWorks-Setup-1.2.0.exe',
      sha512: 'abc123==',
      size: 1024,
      releaseDate: '2026-11-21T00:00:00.000Z',
      releaseNotes: 'Bug fixes and GST report improvements',
      files: [{ url: 'LedgerWorks-Setup-1.2.0.exe', sha512: 'abc123==', size: 1024 }],
    });
    const parsed = parseGenericUpdateManifest(yaml);
    expect(parsed.version).toBe('1.2.0');
    expect(parsed.path).toBe('LedgerWorks-Setup-1.2.0.exe');
    expect(parsed.sha512).toBe('abc123==');
    expect(parsed.files[0]?.size).toBe(1024);
    expect(parsed.releaseNotes).toBe('Bug fixes and GST report improvements');
  });
});
