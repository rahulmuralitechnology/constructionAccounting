import { describe, expect, it } from 'vitest';
import { normalizeNumberPrefix, suggestNumberPrefix, validateNumberPrefix } from './device';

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
