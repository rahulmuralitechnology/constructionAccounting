import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../src/slug.js';

test('[FR-001] [evidence:unit_test] converts a title to a lowercase hyphenated slug', () => {
  assert.equal(slugify('Hello World Again'), 'hello-world-again');
});

test('[FR-001] [evidence:unit_test] collapses repeated separators and trims edges', () => {
  assert.equal(slugify('  --Hello,   World!--  '), 'hello-world');
});

test('[FR-002] [evidence:unit_test] removes diacritics', () => {
  assert.equal(slugify('Crème Brûlée à Paris'), 'creme-brulee-a-paris');
});

test('[FR-002] [evidence:unit_test] drops characters outside a-z and 0-9', () => {
  assert.equal(slugify('Price: ₹500 / 50% off'), 'price-500-50-off');
});

test('[FR-003] [evidence:unit_test] limits length without a trailing hyphen', () => {
  assert.equal(slugify('alpha beta gamma', 11), 'alpha-beta');
});

test('[FR-004] [evidence:unit_test] rejects non-string input', () => {
  assert.throws(() => slugify(42), TypeError);
  assert.throws(() => slugify(null), TypeError);
});
