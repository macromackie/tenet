import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roundCents } from '../src/total.ts';

// Clause (money-rounding): amounts are rounded half up.
test('a half cent rounds up', () => {
  assert.equal(roundCents(2.5), 3);
});
