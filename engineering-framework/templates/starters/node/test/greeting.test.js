import assert from 'node:assert/strict';
import { test } from 'node:test';
import { greet } from '../src/greeting.js';

test('[FR-001] [evidence:unit_test] greets a user by name', () => {
  assert.equal(greet('  Asha '), 'Hello, Asha!');
});

test('[FR-002] [evidence:unit_test] rejects blank or non-string names', () => {
  assert.throws(() => greet('   '), TypeError);
  assert.throws(() => greet(42), TypeError);
});
