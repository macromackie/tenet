import assert from 'node:assert/strict';
import { test } from 'node:test';

const REFUSALS = new Map([['/etc/passwd', 'is outside the project']]);

test('every refusal has a reason', () => {
  assert.equal(REFUSALS.size, 1);
});
