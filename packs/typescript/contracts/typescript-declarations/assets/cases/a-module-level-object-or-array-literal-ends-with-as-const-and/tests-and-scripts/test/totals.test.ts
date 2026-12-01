import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINES = [1, 2, 3];

test('the lines add up', () => {
  assert.equal(LINES.length, 3);
});
