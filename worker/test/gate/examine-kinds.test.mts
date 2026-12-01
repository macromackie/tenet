/** Tests of the rule that an exam needs a case that must hold, a bug and a rewrite. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import type { Case } from '../../protocol/index.mts';
import { buildCase, buildCasesFile, buildStandardCases, CATCHES_BUG, runExamScenario } from './support/index.mts';

type CheckMissingKindRefusedInput = { readonly kind: Case['kind'] };

type CheckCasesRefusedInput = { readonly cases: readonly Case[] };

/** Runs an exam on `cases` and asserts that it was refused for a missing kind, with nothing run and no exam. */
async function checkCasesRefused({ cases }: CheckCasesRefusedInput): Promise<void> {
  const casesFile = buildCasesFile({ cases });
  const { examined, runnerTrees } = await runExamScenario({ overrides: { cases: casesFile }, rows: [['cap', CATCHES_BUG]] });
  const refusal = Option.getOrElse(examined.refusal, () => 'none');

  assert.equal(refusal, 'missing_kind');
  assert.deepEqual(examined.entry, { checks: [], sentence: 'blake3:sentence', settled_by: 'none' });
  assert.equal(runnerTrees.length, 0);
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must. */
async function checkMissingKindRefused({ kind }: CheckMissingKindRefusedInput): Promise<void> {
  const standard = buildStandardCases();
  const cases = standard.filter((exam) => exam.kind !== kind);

  await checkCasesRefused({ cases });
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (a `fix` case must hold). */
async function checkFixCountsAsMustHold(): Promise<void> {
  const standard = buildStandardCases();
  const fix = buildCase({ kind: 'fix', name: 'as-is' });
  const rest = standard.slice(1);
  const cases = buildCasesFile({ cases: [fix, ...rest] });
  const { examined } = await runExamScenario({ overrides: { cases }, rows: [['cap', CATCHES_BUG]] });

  assert.equal(examined.entry.settled_by, 'script');
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (a bug that expects `holds` is no bug). */
async function checkMismatchedBugDoesNotCount(): Promise<void> {
  const standard = buildStandardCases();
  const mismatched: Case = { edits: [], expected: 'holds', kind: 'bug', name: 'ceil-instead-of-floor', why: 'wrong answer' };
  const cases = [...standard.filter((exam) => exam.kind !== 'bug'), mismatched];

  await checkCasesRefused({ cases });
}

void describe('gate case kinds', () => {
  void it('refuses an exam with no case that must hold', async () => await checkMissingKindRefused({ kind: 'good' }));
  void it('refuses an exam with no bug case', async () => await checkMissingKindRefused({ kind: 'bug' }));
  void it('refuses an exam with no rewrite case', async () => await checkMissingKindRefused({ kind: 'rewrite' }));
  void it('counts a fix case as a case that must hold', async () => await checkFixCountsAsMustHold());
  void it('does not count a bug case that expects holds as a bug', async () => await checkMismatchedBugDoesNotCount());
});
