/** A failing listed check whose keeper, woken to explain it, finds the check at fault. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { decideContracts } from '../../jobs/index.mts';
import type { Decision, Event, FailedDecision } from '../../protocol/index.mts';
import { buildCheckRequest, buildProject, type FakeScript, openTestPorts, type TestPorts } from './support/index.mts';

const FAILING = { body: 'echo "AttributeError: stand-in has no select_related"; exit 1\n', name: 'stand-in.sh' };
const BROKEN = { body: 'grep -q ok src/value.txt || { echo "value is not ok"; exit 1; }\n', name: 'value.sh' };
const AT_FAULT = 'The stand-in lacks select_related, which the code now calls; the code keeps the sentence.';
const KEEPER_FINDING = { label: 'the value is bad', line: 1, path: 'src/value.txt' };

/** A keeper that gives `clause` the state `state` with the sentence `why`. */
type AnswerWithInput = { readonly clause: string; readonly state: Decision['state']; readonly why: string };

function answerWith({ clause, state, why }: AnswerWithInput): Decision {
  if (state === 'violated') {
    return { clause, findings: [KEEPER_FINDING], state, why };
  }

  return { clause, findings: [], state, why };
}

/** Input of `decide`. `answers` are the keeper's decisions on the failing clauses. */
type DecideInput = { readonly answers: readonly (Decision | FailedDecision)[]; readonly context: TestContext; readonly script?: FakeScript };

/** Decides two clauses whose checks both fail: `stand-in` fails with a dead stand-in, `value` on a bad value. */
async function decide({ answers, context, script = {} }: DecideInput): Promise<TestPorts> {
  const clauses = [
    { checks: [FAILING], id: 'stand-in' },
    { checks: [BROKEN], id: 'value' },
  ];

  const { contract, root } = await buildProject({ clauses, context, files: { 'src/value.txt': 'bad\n' } });
  const ids = ['stand-in', 'value'];
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: ids } }, root });

  function check(): readonly (Decision | FailedDecision)[] {
    return answers;
  }

  const opened = openTestPorts({ request, script: { check, ...script } });

  await decideContracts({ ports: opened.ports, selected: [{ contract, ids }] });

  return opened;
}

type ClauseEvent = Extract<Event, { readonly event: 'clause' }>;

/** Input of `readClause`. */
type ReadClauseInput = { readonly events: readonly Event[]; readonly id: string };

function readClause({ events, id }: ReadClauseInput): ClauseEvent {
  const found = events.find((event) => event.event === 'clause' && event.clause === id);

  assert.ok(found?.event === 'clause');

  return found;
}

async function checkAtFaultIsCheckError(context: TestContext): Promise<void> {
  const answers = [answerWith({ clause: 'stand-in', state: 'unverified', why: AT_FAULT }), answerWith({ clause: 'value', state: 'unverified', why: AT_FAULT })];
  const { events } = await decide({ answers, context });
  const event = readClause({ events, id: 'stand-in' });

  const located = event.findings.map((finding) => [finding.label, finding.path, finding.line]);

  assert.deepEqual([event.state, event.reason, event.by, event.check?.exit], ['unverified', 'check_error', 'reading', 1]);
  assert.deepEqual(located, [[AT_FAULT, '.contracts/money/CONTRACT.md', 1]]);
}

async function checkHoldsCountsAsAtFault(context: TestContext): Promise<void> {
  const answers = [answerWith({ clause: 'stand-in', state: 'holds', why: AT_FAULT }), answerWith({ clause: 'value', state: 'holds', why: AT_FAULT })];
  const { events } = await decide({ answers, context });
  const states = ['stand-in', 'value'].map((id) => readClause({ events, id })).map((event) => [event.state, event.reason, event.findings[0]?.label]);

  assert.deepEqual(states, [
    ['unverified', 'check_error', AT_FAULT],
    ['unverified', 'check_error', AT_FAULT],
  ]);
}

async function checkEachClauseOwnState(context: TestContext): Promise<void> {
  const answers = [answerWith({ clause: 'stand-in', state: 'unverified', why: AT_FAULT }), answerWith({ clause: 'value', state: 'violated', why: 'The value is bad.' })];
  const { calls, events } = await decide({ answers, context });
  const atFault = readClause({ events, id: 'stand-in' });
  const broken = readClause({ events, id: 'value' });

  assert.equal(calls.check.length, 1);
  assert.deepEqual(calls.check[0]?.clauses, ['stand-in', 'value']);
  assert.deepEqual([atFault.state, atFault.reason], ['unverified', 'check_error']);
  assert.deepEqual([broken.state, broken.reason, broken.by, broken.findings], ['violated', undefined, 'script', [KEEPER_FINDING]]);
}

async function checkFailedJobKeepsTail(context: TestContext): Promise<void> {
  const failure = { kind: 'provider', message: 'the provider failed' } as const;
  const answers = ['stand-in', 'value'].map((clause): FailedDecision => ({ clause, failure, findings: [], state: 'unverified', why: failure.message }));
  const { events } = await decide({ answers, context });
  const states = ['stand-in', 'value'].map((id) => readClause({ events, id })).map((event) => [event.state, event.by, event.findings[0]?.observed]);

  assert.deepEqual(states, [
    ['violated', 'script', 'AttributeError: stand-in has no select_related\n'],
    ['violated', 'script', 'value is not ok\n'],
  ]);
}

async function checkSpentBudgetKeepsViolated(context: TestContext): Promise<void> {
  const answers = [answerWith({ clause: 'stand-in', state: 'unverified', why: AT_FAULT })];
  const { calls, events } = await decide({ answers, context, script: { isSpent: true } });
  const event = readClause({ events, id: 'stand-in' });

  assert.equal(calls.check.length, 0);
  assert.deepEqual([event.state, event.reason], ['violated', undefined]);
}

void describe('decide a check at fault', () => {
  // Clause keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was
  void it('a keeper that finds the check at fault leaves the clause unverified with check_error and its sentence', async (context) => await checkAtFaultIsCheckError(context));
  // Clause keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was
  void it('a keeper that answers holds on a failing check counts as finding the check at fault, never holds', async (context) => await checkHoldsCountsAsAtFault(context));
  // Clause sandbox/a-check-exits-0-for-holds-and-1-for-violated-and-any-other
  void it('each failing clause gets its own state from one keeper job', async (context) => await checkEachClauseOwnState(context));
  // Clause clause-state/a-failing-check-makes-its-clause-violated-unless-its-keeper
  void it('a keeper job that fails leaves each failing clause violated with the tail of its check', async (context) => await checkFailedJobKeepsTail(context));
  // Clause keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent
  void it('with the budget spent the keeper is not woken, and each failing clause stays violated', async (context) => await checkSpentBudgetKeepsViolated(context));
});
