import assert from 'node:assert/strict';
import { test } from 'node:test';

test('counts lines', () => {
  assert.equal('a\nb'.split('\n').length, 2);
});
