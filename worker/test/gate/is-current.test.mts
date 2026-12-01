/** Tests of when a receipt entry is current. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { type IsCurrentInput, isCurrent } from '../../gate/index.mts';
import type { ReceiptEntry } from '../../protocol/index.mts';

const ENTRY: ReceiptEntry = {
  checks: [{ files: { 'checks/cap.mjs': 'blake3:cap', 'checks/helper.mjs': 'blake3:helper' }, run: ['node', 'cap.mjs'] }],
  exam: { cases: 'blake3:cases', examiner: 'examiner/large', keeper: 'keeper/small', passed: true, results: [] },
  sentence: 'blake3:sentence',
  settled_by: 'script',
};

const ON_DISK: IsCurrentInput = {
  cases: Option.some('blake3:cases'),
  entry: ENTRY,
  files: new Map([
    ['checks/cap.mjs', 'blake3:cap'],
    ['checks/helper.mjs', 'blake3:helper'],
  ]),
  sentence: 'blake3:sentence',
};

const EDITED_FILES: ReadonlyMap<string, string> = new Map([
  ['checks/cap.mjs', 'blake3:cap'],
  ['checks/helper.mjs', 'blake3:edited'],
]);

const MISSING_FILES: ReadonlyMap<string, string> = new Map([['checks/cap.mjs', 'blake3:cap']]);

/** A clause settled by reading lists no checks, so it records no check file. */
const READING_ENTRY: ReceiptEntry = { ...ENTRY, checks: [], settled_by: 'reading' };

const NEW_CASES = Option.some('blake3:new');

const NO_CASES = Option.none<string>();

type CheckCurrencyInput = { readonly change: Partial<IsCurrentInput>; readonly isExpectedCurrent: boolean };

/** Clause: contract-format receipt (an entry is current when `sentence`, every hash in `files` and `cases` match). */
function checkCurrency({ change, isExpectedCurrent }: CheckCurrencyInput): void {
  const current = isCurrent({ ...ON_DISK, ...change });

  assert.equal(current, isExpectedCurrent);
}

void describe('gate isCurrent', () => {
  void it('says an entry whose three hashes all match is current', () => checkCurrency({ change: {}, isExpectedCurrent: true }));
  void it('says an entry is not current when the sentence changed', () => checkCurrency({ change: { sentence: 'blake3:other' }, isExpectedCurrent: false }));
  void it('says an entry is not current when a check file changed', () => checkCurrency({ change: { files: EDITED_FILES }, isExpectedCurrent: false }));
  void it('says an entry is not current when a check file is gone', () => checkCurrency({ change: { files: MISSING_FILES }, isExpectedCurrent: false }));
  void it('says an entry is not current when the cases file changed', () => checkCurrency({ change: { cases: NEW_CASES }, isExpectedCurrent: false }));
  void it('says an entry is not current when the cases file is gone', () => checkCurrency({ change: { cases: NO_CASES }, isExpectedCurrent: false }));
  void it('keeps an entry with no listed checks current when a check file it never ran changes', () =>
    checkCurrency({ change: { entry: READING_ENTRY, files: EDITED_FILES }, isExpectedCurrent: true }));
  void it('says an entry with no exam is not current', () =>
    checkCurrency({ change: { entry: { checks: ENTRY.checks, sentence: ENTRY.sentence, settled_by: 'none' } }, isExpectedCurrent: false }));
});
