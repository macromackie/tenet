import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDocs } from '../src/index.ts';
import { makeSlugs } from './support/make-slugs.ts';

test('every page is read', () => {
  assert.equal(readDocs(makeSlugs({ count: 2 })).length, 2);
});
