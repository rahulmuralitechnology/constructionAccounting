import { describe, expect, it } from 'vitest';
import { addPaise, formatINR, formatPaise, paise, parseRupees, rupeesToPaise } from './money';

describe('parseRupees', () => {
  it('converts whole and fractional rupees to paise', () => {
    expect(parseRupees('1500')).toBe(150000);
    expect(parseRupees('1500.5')).toBe(150050);
    expect(parseRupees('0.05')).toBe(5);
    expect(parseRupees('-25.75')).toBe(-2575);
    expect(parseRupees('1,20,000')).toBe(12000000);
  });

  it('rejects malformed amounts and more than two decimals', () => {
    expect(() => parseRupees('12.345')).toThrow(RangeError);
    expect(() => parseRupees('abc')).toThrow(RangeError);
    expect(() => parseRupees('')).toThrow(RangeError);
  });
});

describe('addPaise', () => {
  it('adds amounts exactly (petty cash example: 10,000 + 5,000 - 3,200)', () => {
    const total = addPaise(parseRupees('10000'), parseRupees('5000'), parseRupees('-3200'));
    expect(total).toBe(parseRupees('11800'));
  });

  it('avoids floating-point drift', () => {
    expect(addPaise(parseRupees('0.1'), parseRupees('0.2'))).toBe(30);
  });
});

describe('paise', () => {
  it('rejects non-integer values', () => {
    expect(() => paise(1.5)).toThrow(RangeError);
  });
});

describe('formatINR', () => {
  it('uses Indian digit grouping', () => {
    expect(formatINR(parseRupees('120000'))).toBe('₹1,20,000.00');
  });
});

describe('rupeesToPaise', () => {
  it('treats blank input as zero and bad input as NaN', () => {
    expect(rupeesToPaise('  ')).toBe(0);
    expect(rupeesToPaise('25,000.50')).toBe(2_500_050);
    expect(rupeesToPaise('12.345')).toBeNaN();
  });
});

describe('formatPaise', () => {
  it('formats plain paise numbers', () => {
    expect(formatPaise(2_500_050)).toBe(formatINR(paise(2_500_050)));
  });
});
