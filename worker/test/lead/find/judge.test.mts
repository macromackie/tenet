/** Tests of asking the second reader through its port. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { judgeCandidate, type Judge } from '../../../lead/index.mts';
import type { Candidate } from '../../../protocol/index.mts';
import { buildCandidate } from './support/index.mts';

const CANDIDATE = buildCandidate({ source: { type: 'observed' } });
const NO_SUITE = Option.none();
const SUITE = Option.some({ hasPassed: false, output: 'suite tail' });

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (the second reader gets the evidence and the suite). */
async function checkPortGetsCandidate(): Promise<void> {
  const seen: Candidate[] = [];

  const judge: Judge = async ({ candidate }) => {
    seen.push(candidate);

    return await Promise.resolve({ verdict: 'bug', why: 'it rounds up' });
  };

  const judgment = await judgeCandidate({ candidate: CANDIDATE, judge, suite: SUITE });
  const { clause, contract, failures, findings } = CANDIDATE;

  assert.deepEqual(judgment, { reason: 'it rounds up', verdict: 'bug' });
  assert.deepEqual(seen, [{ clause, contract, failures, findings, suite: { hasPassed: false, output: 'suite tail' } }]);
}

const judgeFailing: Judge = async () => await Promise.resolve({ kind: 'provider', message: 'timed out' });

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (a failed second reading is unclear). */
async function checkFailureIsUnclear(): Promise<void> {
  const judgment = await judgeCandidate({ candidate: CANDIDATE, judge: judgeFailing, suite: NO_SUITE });

  assert.equal(judgment.verdict, 'unclear');
  assert.match(judgment.reason, /provider: timed out/v);
}

void describe('lead judgeCandidate', () => {
  void it('passes the candidate and the suite to the second reader in its own shape', async () => await checkPortGetsCandidate());
  void it('treats a failed second reading as unclear, with the failure as the reason', async () => await checkFailureIsUnclear());
});
