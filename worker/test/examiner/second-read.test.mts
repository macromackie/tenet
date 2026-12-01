/** Tests of the second reading: the job it runs, what it shows, and each verdict. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Source, Verdict } from '../../protocol/index.mts';
import { EXAMINER_MODEL, GOVERNED, listMissing, readJob, runJudgeCandidate, type Turn } from './support/index.mts';

type BuildVerdictInput = { readonly verdict: string; readonly why: string };

type CheckVerdictReturnedInput = { readonly source: Source; readonly verdict: Verdict };

type CheckIntendedRefusedInput = { readonly source: Source };

/** The model's call of `submit_verdict`. */
function buildVerdict({ verdict, why }: BuildVerdictInput): Turn {
  return { arguments: { verdict, why }, tool: 'submit_verdict' };
}

const DERIVED: Source = { from: 'the doc comment on `refund()`', type: 'derived' };

/** The fields every second reading job runs with. */
const SECOND_READ_JOB = {
  conversation: 'examiner/refunds',
  fork: true,
  job: 'second-read-a-refund-never-exceeds-its-charge',
  model: EXAMINER_MODEL,
  role: 'examiner',
} as const;

/** Clause lead/a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (each verdict comes back). */
async function checkVerdictReturned({ source, verdict }: CheckVerdictReturnedInput): Promise<void> {
  const why = '  The cap at src/refunds.ts:3 is what the doc comment asks for.  ';
  const turn = buildVerdict({ verdict, why });
  const { agent, result } = await runJudgeCandidate({ source, turns: [turn] });
  const { fields } = readJob({ agent });
  const trimmed = why.trim();

  assert.deepEqual(result, { verdict, why: trimmed });
  assert.deepEqual(fields, SECOND_READ_JOB);
}

/** Clause lead/a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (a stated or pack clause wins). */
async function checkIntendedRefused({ source }: CheckIntendedRefusedInput): Promise<void> {
  const intended = buildVerdict({ verdict: 'intended', why: 'The clause is too broad.' });
  const unclear = buildVerdict({ verdict: 'unclear', why: 'The report names no input that breaks the cap.' });
  const { agent, result } = await runJudgeCandidate({ source, turns: [intended, unclear] });

  assert.equal(agent.replies.length, 2);
  assert.deepEqual(result, { verdict: 'unclear', why: 'The report names no input that breaks the cap.' });
}

/** Clause lead/a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (the evidence and the suite). */
async function checkEvidenceShown(): Promise<void> {
  const turns = [buildVerdict({ verdict: 'bug', why: 'The cap is gone.' })];
  const suite = { hasPassed: false, output: 'test refunds cap: expected 100, got 150' };
  const { agent } = await runJudgeCandidate({ source: DERIVED, suite, turns });
  const { prompt } = readJob({ agent });

  const expected = [
    'A refund never exceeds its charge.',
    'derived from the doc comment on `refund()`',
    `"path":"${GOVERNED}"`,
    '["node","--test","cap.test.mjs"]',
    'refund(150, 100) returned 150',
    'The fixed suite failed.',
    suite.output,
  ];

  const missing = listMissing({ expected, text: prompt });

  assert.deepEqual(missing, []);
}

/** Clause lead/a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (no fixed suite is configured). */
async function checkNoSuiteShown(): Promise<void> {
  const turns = [buildVerdict({ verdict: 'bug', why: 'The cap is gone.' })];
  const { agent } = await runJudgeCandidate({ source: DERIVED, turns });
  const { prompt } = readJob({ agent });
  const missing = listMissing({ expected: ['No fixed suite is configured'], text: prompt });

  assert.deepEqual(missing, []);
}

/** Clause clause-state/a-clause-settled-by-reading-is-decided-by-its-keeper-and-a (the second reader sees the keeper's reason). */
async function checkKeeperReasonShown(): Promise<void> {
  const failure = { by: 'reading', why: 'refund() returns the requested amount uncapped.' } as const;
  const turns = [buildVerdict({ verdict: 'bug', why: 'The cap is gone.' })];
  const { agent } = await runJudgeCandidate({ failure, source: DERIVED, turns });
  const { prompt } = readJob({ agent });
  const missing = listMissing({ expected: ['The keeper read the code and said the clause is violated', failure.why], text: prompt });

  assert.deepEqual(missing, []);
}

/** A job that ends without a verdict returns its failure, and a blank why is refused. */
async function checkNoSubmission(): Promise<void> {
  const blank = buildVerdict({ verdict: 'bug', why: '   ' });
  const { result } = await runJudgeCandidate({ source: DERIVED, turns: [blank] });

  assert.equal('kind' in result && result.kind, 'no_submission');
}

void describe('examiner second reading', () => {
  void it('returns bug', async () => await checkVerdictReturned({ source: DERIVED, verdict: 'bug' }));
  void it('returns intended for a derived clause', async () => await checkVerdictReturned({ source: DERIVED, verdict: 'intended' }));
  void it('returns intended for an observed clause', async () => await checkVerdictReturned({ source: { type: 'observed' }, verdict: 'intended' }));
  void it('returns unclear', async () => await checkVerdictReturned({ source: DERIVED, verdict: 'unclear' }));
  void it('refuses intended for a stated clause', async () => await checkIntendedRefused({ source: { by: '@macromackie', on: '2026-11-30', type: 'stated' } }));
  void it('refuses intended for a pack clause', async () => await checkIntendedRefused({ source: { type: 'pack' } }));
  void it('shows the clause, its source, the findings, the check and the suite', async () => await checkEvidenceShown());
  void it('says when no fixed suite is configured', async () => await checkNoSuiteShown());
  void it('shows the keeper reason for a violation found by reading', async () => await checkKeeperReasonShown());
  void it('returns no_submission when no verdict is accepted', async () => await checkNoSubmission());
});
