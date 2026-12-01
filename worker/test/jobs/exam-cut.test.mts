/** An exam cut short by the budget or the provider is not a failed exam: the earlier entry stays and the reason is true. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { runContractExams } from '../../jobs/index.mts';
import type { Decision, Event, FailedDecision, State } from '../../protocol/index.mts';
import { buildExamineRequest, buildProject, type FakeScript, type KeeperCheckInput, openTestPorts } from './support/index.mts';

const CLAUSE = 'money';

/** A rate limit that outlasted the runtime's retries, as the agent runtime reports it. */
const RATE_LIMITED = { kind: 'provider', message: '429 Too Many Requests: rate limit exceeded' } as const;

/** The keeper's answer to every reading: `state`, for every clause asked. */
type DecideAllInput = { readonly input: KeeperCheckInput; readonly state: State };

/** The same decision for every clause asked. */
function decideAll({ input, state }: DecideAllInput): readonly Decision[] {
  return input.clauses.map((clause) => ({ clause, findings: [], state, why: 'read' }));
}

/** A keeper whose every reading failed on a rate limit. */
function failOnRateLimit(input: KeeperCheckInput): readonly FailedDecision[] {
  return input.clauses.map((clause) => ({ clause, failure: RATE_LIMITED, findings: [], state: 'unverified', why: RATE_LIMITED.message }));
}

/** A keeper that says every clause holds, so it misses the planted bug. */
function answerHolds(input: KeeperCheckInput): readonly Decision[] {
  return decideAll({ input, state: 'holds' });
}

/** The fields of the events an exam ends with: the receipt's exam result, or the clause's state and reason. */
type Ended = readonly (readonly unknown[])[];

/** The last events of an exam, reduced to what this test compares. */
function readEnded(events: readonly Event[]): Ended {
  return events.flatMap((event) => {
    if (event.event === 'receipt') {
      return [['receipt', event.entry.settled_by, event.entry.exam?.passed]];
    }

    if (event.event === 'clause') {
      return [['clause', event.state, event.reason]];
    }

    return [];
  });
}

/** Input of `runExam`. */
type RunExamInput = { readonly context: TestContext; readonly script: FakeScript };

/** Examines a clause settled by reading whose earlier exam passed, with no sharpen, on the fake keeper `script`. */
async function runExam({ context, script }: RunExamInput): Promise<Ended> {
  const { contract, root } = await buildProject({ clauses: [{ id: CLAUSE, settledBy: 'reading' }], context, files: { 'src/value.txt': 'ok\n' } });
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: [CLAUSE] }, sharpen: false }, root });
  const { events, ports } = openTestPorts({ request, script });

  await runContractExams({ feedback: [], listedFirst: [], ports, selected: [{ contract, ids: [CLAUSE] }], shouldSharpen: false });

  return readEnded(events);
}

async function checkExamBudgetCutShortLeaves(context: TestContext): Promise<void> {
  const ended = await runExam({ context, script: { check: answerHolds, isSpent: true } });

  assert.deepEqual(ended, [['clause', 'unverified', 'budget']]);
}

async function checkExamRateLimitCutShort(context: TestContext): Promise<void> {
  const ended = await runExam({ context, script: { check: failOnRateLimit } });

  assert.deepEqual(ended, [['clause', 'unverified', 'keeper_error']]);
}

async function checkKeeperThatGivesWrongAnswer(context: TestContext): Promise<void> {
  const ended = await runExam({ context, script: { check: answerHolds } });

  assert.deepEqual(ended, [['receipt', 'none', false]]);
}

void describe('exam cut', () => {
  // Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified
  // Clause gate/a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the-receipt
  void it('an exam the budget cut short leaves the earlier entry and reports budget', async (context) => await checkExamBudgetCutShortLeaves(context));
  // Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified
  void it('an exam a rate limit cut short leaves the earlier entry and reports keeper_error', async (context) => await checkExamRateLimitCutShort(context));
  // Clause gate/a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the-receipt
  void it('a keeper that gives a wrong answer still fails its exam', async (context) => await checkKeeperThatGivesWrongAnswer(context));
});
