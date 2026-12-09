/** Tests of collecting candidate bugs from today's decisions and check runs. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { collectCandidates, splitReportedFailures } from 'tenet/lead';
import type { CheckRun, Decision, Event } from 'tenet/protocol';
import { buildClause, buildLeadContract } from './support/index.mts';

const SCRIPTED = buildClause({ sentence: 'A refund never exceeds its charge.', source: { type: 'observed' } });
const READ = buildClause({ sentence: 'A refund is logged once.', source: { from: 'the doc comment', type: 'derived' } });
const FINE = buildClause({ sentence: 'An empty batch returns an empty result.', source: { type: 'stated' } });
const CONTRACT = buildLeadContract({ clauses: [SCRIPTED, READ, FINE] });
const FINDING = { label: 'cap ignored', line: 3, path: 'src/refunds.ts' };
const LONG_OUTPUT = `${'x'.repeat(5_000)}tail`;

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (a failing check and a violated reading are candidates). */
function checkCandidatesInClauseOrder(): void {
  const runs: CheckRun[] = [
    { clause: FINE.id, exit: 0, findings: [], ms: 1, output: '', result: 'holds', run: ['ok'] },
    { clause: SCRIPTED.id, exit: 1, findings: [FINDING], ms: 2, output: LONG_OUTPUT, result: 'violated', run: ['node', 'cap.mjs'] },
  ];

  const decisions: Decision[] = [
    { clause: READ.id, findings: [FINDING], state: 'violated', why: 'logged twice' },
    { clause: FINE.id, findings: [], state: 'holds', why: 'fine' },
  ];

  const candidates = collectCandidates({ contract: CONTRACT, decisions, runs });
  const shape = candidates.map((candidate) => [candidate.clause.id, candidate.source, candidate.failures.map((failure) => failure.by), candidate.findings.length]);
  const [failed, read] = candidates.flatMap((candidate) => candidate.failures);

  assert.deepEqual(shape, [[SCRIPTED.id, 'check', ['check'], 1], [READ.id, 'reading', ['reading'], 1]]);
  assert.equal(failed?.by, 'check');

  const head = failed.output.slice(0, 7);

  assert.deepEqual([failed.run, failed.output.length, head], [['node', 'cap.mjs'], 4_007, 'exit 1\n']);
  assert.deepEqual(read, { by: 'reading', why: 'logged twice' });
}

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (a check error or an unverified reading is not a candidate). */
function checkErrorsAreNotCandidates(): void {
  const runs: CheckRun[] = [{ clause: SCRIPTED.id, exit: 2, findings: [], ms: 1, output: 'boom', result: 'error', run: ['x'] }];
  const decisions: Decision[] = [{ clause: READ.id, findings: [], state: 'unverified', why: 'no model' }];
  const candidates = collectCandidates({ contract: CONTRACT, decisions, runs });

  assert.deepEqual(candidates, []);
}

/** `splitReportedFailures` intercepts `disagreement` and `unclear_bug` questions as candidates instead of stalling them as open questions. */
function checkSplitReportedInterceptsDisagreementAndUnclear(): void {
  const events: readonly Event[] = [
    {
      contract: CONTRACT.name,
      event: 'question',
      question: { asked_by: 'keeper', clause: READ.id, id: 'q-disagree', kind: 'disagreement', options: [], text: 'docs contradict code' },
    },
    {
      contract: CONTRACT.name,
      event: 'question',
      question: { asked_by: 'keeper', clause: FINE.id, id: 'q-unclear', kind: 'unclear_bug', options: [], text: 'possible edge bug' },
    },
    {
      contract: CONTRACT.name,
      event: 'question',
      question: { asked_by: 'keeper', clause: SCRIPTED.id, id: 'q-split', kind: 'split', options: [], text: 'should split' },
    },
  ];

  const split = splitReportedFailures({ contract: CONTRACT, events });
  const ids = split.candidates.map((candidate) => candidate.clause.id);

  assert.deepEqual(ids, [READ.id, FINE.id]);
  assert.equal(split.events.length, 1);
}

void describe('lead collectCandidates', () => {
  void it('returns a failing check and a violated reading, in clause order, with the output tail', () => checkCandidatesInClauseOrder());
  void it('ignores a check error and an unverified reading', () => checkErrorsAreNotCandidates());
  void it('converts disagreement and unclear_bug questions into candidates for the second reader', () => checkSplitReportedInterceptsDisagreementAndUnclear());
});
