import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readClauseId } from '../../../../protocol/clause/parts/read-clause-id.ts';

test('an id is lower case', () => {
  assert.equal(readClauseId('A'), 'a');
});
