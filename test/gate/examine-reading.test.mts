/** Tests of the reading exam of one clause. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  buildCase,
  buildCheck,
  buildFakeRead,
  buildReadingScript,
  buildStandardCases,
  buildTimedRead,
  CATCHES_BUG,
  CLAUSE,
  FALSE_ALARM,
  readCaseName,
  readExam,
  runExamScenario,
} from './support/index.mts';

/** Clauses: a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every, a-clause-is-settled-by-script-only-when-its-listed-checks-alone. */
async function checkFalseAlarmDroppedThenReadingSettles(): Promise<void> {
  const answers = buildReadingScript({});
  const { read } = buildFakeRead({ answers });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [['noise', FALSE_ALARM]] });
  const { results } = readExam({ examined });
  const shape = results.map((result) => [result.by, result.got.length]);
  const noise = buildCheck({ files: {}, name: 'noise' });
  const alarm = { case: 'as-is', clause: CLAUSE, got: ['violated'], kind: 'good' };

  const outcome = { checks: examined.entry.checks, dropped: examined.dropped, feedback: examined.feedback, settledBy: examined.entry.settled_by, shape };

  assert.deepEqual(outcome, {
    checks: [],
    dropped: [noise],
    feedback: [alarm],
    settledBy: 'reading',
    shape: [['reading', 3], ['reading', 3], ['reading', 3]],
  });
}

type RunBugReadingInput = Readonly<{ bugAnswers: readonly ['holds' | 'violated', 'holds' | 'violated', 'holds' | 'violated'] }>;

async function runBugReading({ bugAnswers }: RunBugReadingInput): Promise<Readonly<{ examined: Awaited<ReturnType<typeof runExamScenario>>['examined']; treeCount: number }>> {
  const answers = buildReadingScript({ changes: { 'ceil-instead-of-floor': bugAnswers } });
  const { read, trees } = buildFakeRead({ answers });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });

  return { examined, treeCount: trees.length };
}

type AssertFailedBugInput = Readonly<{
  bugGot: readonly string[];
  examined: Awaited<ReturnType<typeof runExamScenario>>['examined'];
}>;

function assertFailedBugResults({ bugGot, examined }: AssertFailedBugInput): void {
  const { results } = readExam({ examined });

  assert.equal(examined.entry.settled_by, 'none');
  assert.deepEqual(results, [
    { by: 'reading', case: 'as-is', expected: 'holds', got: ['holds', 'holds', 'holds'] },
    { by: 'reading', case: 'ceil-instead-of-floor', expected: 'violated', got: bugGot },
  ]);
}

/** Clause: a-script-or-a-reading-is-examined-three-times-on-every-case-and. */
async function checkWaveringReadingFails(): Promise<void> {
  const { examined } = await runBugReading({ bugAnswers: ['violated', 'holds', 'violated'] });

  assertFailedBugResults({ bugGot: ['violated', 'holds', 'violated'], examined });
  assert.deepEqual(examined.feedback, [{ case: 'ceil-instead-of-floor', clause: CLAUSE, got: ['violated', 'holds', 'violated'], kind: 'bug' }]);
}

/** Clause: a-script-or-a-reading-is-examined-three-times-on-every-case-and. */
async function checkReadingAskedThreeTimesPerCase(): Promise<void> {
  const answers = buildReadingScript({});
  const { read, trees } = buildFakeRead({ answers });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });
  const names = trees.map((tree) => readCaseName({ tree }));
  const counts = ['as-is', 'ceil-instead-of-floor', 'trunc-for-floor'].map((name) => names.filter((seen) => seen === name).length);

  assert.equal(examined.entry.settled_by, 'reading');
  assert.deepEqual(counts, [3, 3, 3]);
}

/** A wrong answer cancels later slow sibling repeats of the same case immediately. */
async function checkWrongAnswerCancelsLaterReadings(): Promise<void> {
  const answers = buildReadingScript({ changes: { 'ceil-instead-of-floor': ['holds', 'violated', 'violated'] } });
  const delays = new Map([['as-is', [0, 0, 0]], ['ceil-instead-of-floor', [1, 5_000, 5_000]], ['trunc-for-floor', [0, 0, 0]]] as const);
  const { read } = buildTimedRead({ answers, delays });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });

  assertFailedBugResults({ bugGot: ['holds', 'unverified', 'unverified'], examined });
}

/** Clause: a-clause-is-settled-by-script-only-when-its-listed-checks-alone (the listed checks run first). */
async function checkListedChecksAnswerFirst(): Promise<void> {
  const dropCap = buildCase({ edits: [{ find: 'cap', path: 'src/refunds.ts', replace: '' }], kind: 'bug', name: 'drop-cap' });
  const cases = { cases: [...buildStandardCases(), dropCap], clause: CLAUSE, schema: 'tenet.cases/1' } as const;
  const answers = buildReadingScript({});
  const { read, trees } = buildFakeRead({ answers });
  const { examined } = await runExamScenario({ overrides: { cases, read }, rows: [['cap', { ...CATCHES_BUG, 'drop-cap': 'holds' }]] });
  const { results } = readExam({ examined });
  const readBug = trees.some((tree) => readCaseName({ tree }) === 'ceil-instead-of-floor');
  const outcome = { bugResult: results.at(1), readBug, settledBy: examined.entry.settled_by };

  assert.deepEqual(outcome, {
    bugResult: { by: 'script', case: 'ceil-instead-of-floor', expected: 'violated', got: ['violated', 'violated', 'violated'] },
    readBug: false,
    settledBy: 'reading',
  });
}

void describe('gate reading exam', () => {
  void it('drops a false alarm, names the case it failed, then settles the clause by reading', async () => await checkFalseAlarmDroppedThenReadingSettles());
  void it('fails a reading that wavers once in three on one case and stops at that case', async () => await checkWaveringReadingFails());
  void it('asks the reading three times on every case across screening and confirmation rounds', async () => await checkReadingAskedThreeTimesPerCase());
  void it('cancels later repeats and cases when a case gets a wrong answer', async () => await checkWrongAnswerCancelsLaterReadings());
  void it('answers violated from a failing listed check without asking the reading', async () => await checkListedChecksAnswerFirst());
});
