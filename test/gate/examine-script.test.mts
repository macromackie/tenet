/** Tests of the script exam of one clause. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import type { CheckRun } from 'tenet/protocol';
import { buildCheck, CATCHES_BUG, CLAUSE, FALSE_ALARM, LAX, readCaseName, readExam, runExamScenario } from './support/index.mts';

/** A runner that returns no run for any check. */
async function runNothing(): Promise<readonly CheckRun[]> {
  return await Promise.resolve([]);
}

/** Clauses: a-clause-is-settled-by-script-only-when-its-listed-checks-alone, a-keeper-s-verdict-on-a-clause-counts-only-after-the-keeper. */
async function checkSettledByScript(): Promise<void> {
  const { examined } = await runExamScenario({ rows: [['cap', CATCHES_BUG]] });
  const check = buildCheck({ files: {}, name: 'cap' });

  const results = [
    { by: 'script', case: 'as-is', expected: 'holds', got: ['holds', 'holds', 'holds'] },
    { by: 'script', case: 'ceil-instead-of-floor', expected: 'violated', got: ['violated', 'violated', 'violated'] },
    { by: 'script', case: 'trunc-for-floor', expected: 'holds', got: ['holds', 'holds', 'holds'] },
  ];

  const exam = { cases: 'blake3:cases', examiner: 'examiner/large', keeper: 'keeper/small', passed: true, results };
  const refused = Option.isSome(examined.refusal);

  assert.deepEqual(examined.entry, { checks: [check], exam, sentence: 'blake3:sentence', settled_by: 'script' });
  assert.deepEqual(examined.feedback, []);
  assert.equal(refused, false);
}

function countCaseNames(names: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();

  for (const name of names) {
    const next = (counts.get(name) ?? 0) + 1;

    counts.set(name, next);
  }

  return counts;
}

/** Clauses: a-script-or-a-reading-is-examined-three-times-on-every-case-and, the-gate-applies-a-case-to-a-copy-of-the-project-and-never. */
async function checkEachCheckRunsThreeTimesPerCaseCopy(): Promise<void> {
  const { runnerTrees } = await runExamScenario({ rows: [['cap', CATCHES_BUG], ['noise', FALSE_ALARM]] });
  const names = runnerTrees.map((tree) => readCaseName({ tree }));
  const roots = runnerTrees.map((tree) => tree.root);
  const counts = countCaseNames(names);
  const seenRoots = new Set(roots);
  const expectedCounts = new Map([['as-is', 3], ['trunc-for-floor', 3], ['ceil-instead-of-floor', 3]]);

  assert.deepEqual(counts, expectedCounts);
  assert.deepEqual([...seenRoots], ['/project']);
}

/** Clauses: the-share-of-bug-cases-answered-violated-is-the-catch-rate, a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the. */
async function checkErrorOnBugDoesNotCatchIt(): Promise<void> {
  const { examined } = await runExamScenario({ rows: [['flaky', { ...CATCHES_BUG, 'ceil-instead-of-floor': 'error' }]] });
  const exam = readExam({ examined });
  const bugResult = exam.results.at(1);

  assert.equal(examined.entry.settled_by, 'none');
  assert.equal(exam.passed, false);
  assert.deepEqual(bugResult, { by: 'script', case: 'ceil-instead-of-floor', expected: 'violated', got: ['unverified'] });
  assert.deepEqual(examined.feedback, [{ case: 'ceil-instead-of-floor', clause: CLAUSE, got: ['unverified'], kind: 'bug' }]);
}

/** Clause: a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the. */
async function checkFailedExamNamesFirstFailedCase(): Promise<void> {
  const { examined } = await runExamScenario({ rows: [['lax', LAX]] });
  const exam = readExam({ examined });
  const check = buildCheck({ files: {}, name: 'lax' });

  assert.equal(examined.entry.settled_by, 'none');
  assert.equal(exam.passed, false);
  assert.deepEqual(examined.feedback, [{ case: 'ceil-instead-of-floor', clause: CLAUSE, got: ['holds'], kind: 'bug' }]);
  assert.deepEqual(examined.entry.checks, [check]);
}

/** Clause: a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every (a run the runner left out is not `holds`). */
async function checkMissingRunIsDropped(): Promise<void> {
  const { examined } = await runExamScenario({ overrides: { runChecks: runNothing }, rows: [['cap', CATCHES_BUG]] });
  const check = buildCheck({ files: {}, name: 'cap' });
  const alarm = examined.feedback.at(0);

  assert.deepEqual(examined.dropped, [check]);
  assert.deepEqual(alarm?.got, ['unverified']);
}

/** Clause: a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every (dropping every check reports only the false alarm, not a vacuous bug miss). */
async function checkDroppedFalseAlarmOmitsVacuousBugMiss(): Promise<void> {
  const { examined } = await runExamScenario({ rows: [['noise', FALSE_ALARM]] });

  assert.equal(examined.entry.settled_by, 'none');
  assert.deepEqual(examined.entry.checks, []);
  assert.deepEqual(examined.feedback, [{ case: 'as-is', clause: CLAUSE, got: ['violated'], kind: 'good' }]);
}

/** A false-alarm check fails fast after round 1 and skips bug cases when no check survives holds cases. */
async function checkFalseAlarmSkipsBugCases(): Promise<void> {
  const { runnerTrees } = await runExamScenario({ rows: [['noise', FALSE_ALARM]] });
  const names = runnerTrees.map((tree) => readCaseName({ tree }));
  const ranBug = names.includes('ceil-instead-of-floor');
  const asIsCount = names.filter((name) => name === 'as-is').length;

  assert.equal(ranBug, false);
  assert.equal(asIsCount, 1);
}

void describe('gate script exam', () => {
  void it('settles a clause by script when its listed checks alone give every expected answer', async () => await checkSettledByScript());
  void it('runs each candidate check three times on every case, on a copy that carries the case', async () => await checkEachCheckRunsThreeTimesPerCaseCopy());
  void it('does not count a check that errors on a bug case as catching it', async () => await checkErrorOnBugDoesNotCatchIt());
  void it('fails the exam and names the first failed case when no reading is given', async () => await checkFailedExamNamesFirstFailedCase());
  void it('drops a check that the runner returned no result for', async () => await checkMissingRunIsDropped());
  void it('reports only the false alarm when every candidate script is dropped', async () => await checkDroppedFalseAlarmOmitsVacuousBugMiss());
  void it('fails fast on round 1 false alarms and skips bug cases when no check survives', async () => await checkFalseAlarmSkipsBugCases());
});
