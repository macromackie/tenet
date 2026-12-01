/** The decision pipeline on clauses settled by script, through the real runner and sandbox. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { decideContracts } from '../../jobs/index.mts';
import type { Decision } from '../../protocol/index.mts';
import { buildCheckRequest, buildProject, type ClauseSpec, type FakeScript, openTestPorts, type TestPorts } from './support/index.mts';

const VALUE_CHECK = { body: 'grep -q ok src/value.txt || { echo "value is not ok"; exit 1; }\n', name: 'value.sh' };
const ERROR_CHECK = { body: 'echo broken; exit 2\n', name: 'broken.sh' };
const KEEPER_FINDING = { label: 'the value is bad', line: 1, path: 'src/value.txt' };

/** A keeper that explains every failure with one finding. */
function explainFailure(): readonly Decision[] {
  return [{ clause: 'stated', findings: [KEEPER_FINDING], state: 'violated', why: 'bad' }];
}

/** The script of a keeper that explains every failure. */
const SCRIPT = { check: explainFailure } as const satisfies FakeScript;

/** Input of `decide`. Without `script` the job has no models. */
type DecideInput = {
  readonly clauses: readonly ClauseSpec[];
  readonly context: TestContext;
  readonly script?: FakeScript;
  readonly value: string;
};

/** Decides the listed clauses of a one-contract project whose value file holds `value`. */
async function decide({ clauses, context, script, value }: DecideInput): Promise<TestPorts> {
  const { contract, root } = await buildProject({ clauses, context, files: { 'src/value.txt': `${value}\n` } });
  const ids = clauses.map((clause) => clause.id);
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: ids } }, root });
  const opened = openTestPorts({ request, ...(script !== undefined && { script }) });

  await decideContracts({ ports: opened.ports, selected: [{ contract, ids }] });

  return opened;
}

async function checkClauseWhoseChecksAllPass(context: TestContext): Promise<void> {
  const { calls, events } = await decide({ clauses: [{ checks: [VALUE_CHECK], id: 'stated' }], context, script: SCRIPT, value: 'ok' });

  assert.deepEqual(events, [{ by: 'script', clause: 'stated', contract: 'money', cost_usd: 0, event: 'clause', findings: [], state: 'holds' }]);
  assert.equal(calls.check.length, 0);
}

async function checkFailingCheckMakesItsClause(context: TestContext): Promise<void> {
  const { events } = await decide({ clauses: [{ checks: [VALUE_CHECK], id: 'stated' }], context, value: 'bad' });
  const [event] = events;

  assert.ok(event?.event === 'clause');
  assert.deepEqual([events.length, event.state, event.by, event.reason], [1, 'violated', 'script', undefined]);
  assert.deepEqual({ ...event.check, ms: 0 }, { exit: 1, ms: 0, output: 'value is not ok\n', run: ['/bin/sh', '{assets}/checks/value.sh'] });
  assert.match(event.findings[0]?.observed ?? '', /value is not ok/v);
}

async function checkWithModelKeeperExplainsFailing(context: TestContext): Promise<void> {
  const { calls, events } = await decide({ clauses: [{ checks: [VALUE_CHECK], id: 'stated' }], context, script: SCRIPT, value: 'bad' });
  const [event] = events;

  assert.ok(event?.event === 'clause');
  assert.equal(event.state, 'violated');
  assert.deepEqual(event.findings, [KEEPER_FINDING]);
  assert.equal(calls.check[0]?.failures[0]?.output, 'value is not ok\n');
  assert.equal(calls.readSecond.length, 0);
}

async function checkCheckThatExitsWithNeither(context: TestContext): Promise<void> {
  const { events } = await decide({ clauses: [{ checks: [ERROR_CHECK], id: 'stated' }], context, value: 'ok' });
  const [event] = events;

  assert.ok(event?.event === 'clause');
  assert.equal(event.state, 'unverified');
  assert.equal(event.reason, 'check_error');
  assert.equal(event.check?.exit, 2);
}

async function checkFailingCheckOnObservedClause(context: TestContext): Promise<void> {
  const { events } = await decide({ clauses: [{ checks: [VALUE_CHECK], id: 'stated', source: { type: 'observed' } }], context, value: 'bad' });
  const [question, clause] = events;

  assert.ok(question?.event === 'question');
  assert.equal(question.question.kind, 'behavior_change');
  assert.equal(question.question.clause, 'stated');
  assert.match(question.question.id, /^q-[0-9a-f]{8}$/v);
  assert.ok(clause?.event === 'clause');
  assert.equal(clause.state, 'unverified');
  assert.equal(clause.reason, 'behavior_changed');
}

async function checkFailingCheckOnDerivedClause(context: TestContext): Promise<void> {
  const { events } = await decide({ clauses: [{ checks: [VALUE_CHECK], id: 'stated', source: { from: 'docs', type: 'derived' } }], context, value: 'bad' });
  const [event] = events;

  assert.ok(event?.event === 'clause');
  assert.equal(event.state, 'violated');
}

async function checkMissingOrFailedReceiptEntry(context: TestContext): Promise<void> {
  const clauses = [
    { checks: [VALUE_CHECK], hasExam: false, id: 'missing' },
    { checks: [VALUE_CHECK], id: 'failed', settledBy: 'none' as const },
  ];

  const { contract, root } = await buildProject({ clauses, context, files: { 'src/value.txt': 'bad\n' } });
  const ids = ['missing', 'failed'];
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: ids } }, root });
  const { events, ports } = openTestPorts({ request });

  await decideContracts({ ports, selected: [{ contract, ids }] });

  const reasons = events.map((event) => event.event === 'clause' && [event.clause, event.state, event.reason, event.by, event.check]);

  assert.deepEqual(reasons, [
    ['missing', 'unverified', 'not_examined', 'none', undefined],
    ['failed', 'unverified', 'exam_failed', 'none', undefined],
  ]);
}

void describe('decide script', () => {
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  void it('a clause whose checks all pass holds by script, and no model is called', async (context) => await checkClauseWhoseChecksAllPass(context));
  // Clause clause-state/a-failing-check-makes-its-clause-violated-unless-its-keeper
  void it('a failing check makes its clause violated by script, and without a model the finding carries the output tail', async (context) => await checkFailingCheckMakesItsClause(context));
  // Clause clause-state/a-failing-check-makes-its-clause-violated-unless-its-keeper
  void it('with a model the keeper explains the failing check and its findings are attached, with no second reader', async (context) => await checkWithModelKeeperExplainsFailing(context));
  // Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified
  void it('a check that exits with neither 0 nor 1 leaves its clause unverified with check_error', async (context) => await checkCheckThatExitsWithNeither(context));
  // Clause clause-state/a-failing-observed-clause-is-unverified-and-raises-a-question-and
  void it('a failing check on an observed clause raises a behavior_change question and is never violated', async (context) => await checkFailingCheckOnObservedClause(context));
  // Clause clause-state/a-failing-observed-clause-is-unverified-and-raises-a-question-and
  void it('a failing check on a derived clause makes it violated', async (context) => await checkFailingCheckOnDerivedClause(context));
  // Clause clause-state/a-clause-whose-receipt-entry-is-missing-or-not-current-is-unverified
  void it('a missing or failed receipt entry leaves its clause unverified and runs no check', async (context) => await checkMissingOrFailedReceiptEntry(context));
});
