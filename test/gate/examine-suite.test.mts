/** Tests of the rules that reject a rewrite that breaks the fixed suite and a bug that changes nothing. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import {
  buildCase,
  buildCasesFile,
  buildFakeSuite,
  buildInspectCase,
  buildStandardCases,
  CATCHES_BUG,
  readCaseName,
  readExam,
  runExamScenario,
} from './support/index.mts';

const SECOND_REWRITE = buildCase({ edits: [{ find: 'floor', path: 'src/refunds.ts', replace: 'floorCents' }], kind: 'rewrite', name: 'rename-floor' });

const SECOND_BUG = buildCase({ edits: [{ find: 'cap', path: 'src/refunds.ts', replace: '' }], kind: 'bug', name: 'drop-cap' });

const STANDARD = buildStandardCases();

const ROWS = [['cap', { ...CATCHES_BUG, 'drop-cap': 'violated', 'rename-floor': 'holds' }]] as const;

/** Clause: a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured. */
async function checkRewriteFailingSuiteRejected(): Promise<void> {
  const cases = buildCasesFile({ cases: [...STANDARD, SECOND_REWRITE] });
  const { runSuite, trees } = buildFakeSuite({ failing: ['trunc-for-floor'] });
  const { examined } = await runExamScenario({ overrides: { cases, runSuite }, rows: ROWS });
  const counted = readExam({ examined }).results.map((result) => result.case);
  const suiteCases = trees.map((tree) => readCaseName({ tree }));

  assert.deepEqual(examined.rejectedCases, [
    { name: 'trunc-for-floor', why: 'the fixed suite fails on this rewrite, so it is not equivalent: suite on trunc-for-floor' },
  ]);
  assert.deepEqual(counted, ['as-is', 'ceil-instead-of-floor', 'rename-floor']);
  assert.deepEqual(suiteCases, ['trunc-for-floor', 'rename-floor']);
}

/** Clause: a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured (no rewrite left means no exam). */
async function checkOnlyRewriteRejectedRefuses(): Promise<void> {
  const { runSuite } = buildFakeSuite({ failing: ['trunc-for-floor'] });
  const { examined } = await runExamScenario({ overrides: { runSuite }, rows: ROWS });
  const refusal = Option.getOrElse(examined.refusal, () => 'none');

  assert.equal(refusal, 'missing_kind');
  assert.equal(examined.entry.exam, undefined);
}

/** Clause: a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured (a bug whose edits change nothing). */
async function checkUnchangedBugRejected(): Promise<void> {
  const cases = buildCasesFile({ cases: [...STANDARD, SECOND_BUG] });
  const inspectCase = buildInspectCase({ statuses: { 'ceil-instead-of-floor': 'unchanged' } });
  const { examined } = await runExamScenario({ overrides: { cases, inspectCase }, rows: ROWS });
  const counted = readExam({ examined }).results.map((result) => result.case);

  assert.deepEqual(examined.rejectedCases, [{ name: 'ceil-instead-of-floor', why: 'its edits leave every file unchanged, so it examines nothing' }]);
  assert.deepEqual(counted, ['as-is', 'trunc-for-floor', 'drop-cap']);
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (the code as it is may be the bug). */
async function checkPresentBugIsKept(): Promise<void> {
  const present = buildCase({ kind: 'bug', name: 'ceil-instead-of-floor' });
  const fix = buildCase({ edits: [{ find: 'ceil', path: 'src/refunds.ts', replace: 'floor' }], kind: 'fix', name: 'as-is' });
  const rewrites = STANDARD.filter((exam) => exam.kind === 'rewrite');
  const cases = buildCasesFile({ cases: [fix, present, ...rewrites] });
  const inspectCase = buildInspectCase({ statuses: { 'ceil-instead-of-floor': 'unchanged' } });
  const { examined } = await runExamScenario({ overrides: { cases, inspectCase }, rows: ROWS });

  assert.deepEqual(examined.rejectedCases, []);
  assert.equal(examined.entry.settled_by, 'script');
}

/** Clause: a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured (only when one is configured). */
async function checkNoSuiteKeepsRewrite(): Promise<void> {
  const { examined } = await runExamScenario({ rows: ROWS });

  assert.deepEqual(examined.rejectedCases, []);
  assert.equal(examined.entry.settled_by, 'script');
}

void describe('gate fixed suite and unchanged bugs', () => {
  void it('rejects a rewrite that fails the fixed suite and does not count it', async () => await checkRewriteFailingSuiteRejected());
  void it('refuses the exam when the only rewrite fails the fixed suite', async () => await checkOnlyRewriteRejectedRefuses());
  void it('rejects a bug case whose edits change nothing', async () => await checkUnchangedBugRejected());
  void it('keeps a bug case that is the code as it is', async () => await checkPresentBugIsKept());
  void it('keeps every rewrite when no fixed suite is configured', async () => await checkNoSuiteKeepsRewrite());
});
