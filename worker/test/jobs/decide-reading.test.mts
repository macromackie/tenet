/** The decision pipeline on clauses settled by reading, with a fake keeper and a fake second reader. */
import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { decideContracts } from '../../jobs/index.mts';
import type { Decision, Event, Source } from '../../protocol/index.mts';
import { buildCheckRequest, buildProject, commitBase, type FakeScript, openTestPorts, type TestPorts } from './support/index.mts';

const FINDING = { label: 'refunds too much', line: 1, path: 'src/value.txt' };

/** Input of `read`. */
type ReadInput = {
  readonly context: TestContext;
  readonly hasBase?: boolean;
  readonly script?: FakeScript;
  readonly source?: Source;
};

/** Input of `answerAll`. */
type AnswerAllInput = { readonly state: Decision['state'] };

/** A keeper that reports every clause it is asked about in the given state. */
function answerAll({ state }: AnswerAllInput): NonNullable<FakeScript['check']> {
  return ({ clauses }) => clauses.map((clause) => ({ clause, findings: [FINDING], state, why: 'it refunds too much' }));
}

const HOLDS = answerAll({ state: 'holds' });
const VIOLATED = answerAll({ state: 'violated' });
const UNVERIFIED = answerAll({ state: 'unverified' });

/** Input of `readBase`. */
type ReadBaseInput = { readonly hasBase: boolean; readonly root: string };

/** With `hasBase`, commits the project and then changes its value file, so the diff has one change. */
async function readBase({ hasBase, root }: ReadBaseInput): Promise<Option.Option<string>> {
  if (!hasBase) {
    return Option.none();
  }

  const commit = await commitBase({ root });
  const path = join(root, 'src/value.txt');

  await writeFile(path, 'new\n');

  return Option.some(commit);
}

/** Decides one clause settled by reading. */
async function read({ context, hasBase = false, script, source }: ReadInput): Promise<TestPorts> {
  const clauses = [{ id: 'read', settledBy: 'reading' as const, ...(source !== undefined && { source }) }];
  const { contract, root } = await buildProject({ clauses, context, files: { 'src/value.txt': 'old\n' } });
  const base = await readBase({ hasBase, root });
  const commit = Option.getOrNull(base);
  const request = buildCheckRequest({ contracts: [contract], payload: { base: commit, changed: [], clauses: { money: ['read'] } }, root });
  const opened = openTestPorts({ request, ...(commit !== null && { base: commit }), ...(script !== undefined && { script }) });

  await decideContracts({ ports: opened.ports, selected: [{ contract, ids: ['read'] }] });

  return opened;
}

/** The kind of every question raised. */
function readQuestionKinds(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event !== 'question') {
      return [];
    }

    return [event.question.kind];
  });
}

/** The fields of the clause events that tell a verdict. */
function readVerdicts(events: readonly Event[]): readonly (readonly unknown[])[] {
  return events.flatMap((event) => {
    if (event.event !== 'clause') {
      return [];
    }

    return [[event.state, event.reason, event.by]];
  });
}

async function checkReadingThatHoldsStandsAnd(context: TestContext): Promise<void> {
  const { calls, events } = await read({ context, hasBase: true, script: { check: HOLDS } });
  const verdicts = readVerdicts(events);
  const diff = calls.check[0]?.diff ?? '';

  assert.deepEqual(verdicts, [['holds', undefined, 'reading']]);
  assert.match(diff, /-old\n\+new/v);
  assert.equal(calls.readSecond.length, 0);
}

async function checkViolationCountsOnlyAfterSecond(context: TestContext): Promise<void> {
  const confirmed = await read({ context, script: { check: VIOLATED, second: { verdict: 'bug', why: 'yes' } } });
  const denied = await read({ context, script: { check: VIOLATED, second: { verdict: 'intended', why: 'by design' } } });
  const failed = await read({ context, script: { check: VIOLATED } });

  const seen = {
    confirmed: readVerdicts(confirmed.events),
    denied: readVerdicts(denied.events),
    deniedQuestions: readQuestionKinds(denied.events),
    failed: readVerdicts(failed.events),
    failedQuestions: readQuestionKinds(failed.events),
    secondSees: confirmed.calls.readSecond[0]?.decision.state,
  };

  assert.deepEqual(seen, {
    confirmed: [['violated', undefined, 'second_reader']],
    denied: [['unverified', 'disagreement', 'reading']],
    deniedQuestions: ['disagreement'],
    failed: [['unverified', 'disagreement', 'reading']],
    failedQuestions: ['disagreement'],
    secondSees: 'violated',
  });
}

async function checkObservedClauseReadAsViolated(context: TestContext): Promise<void> {
  const observed = await read({ context, script: { check: VIOLATED, second: { verdict: 'bug', why: 'yes' } }, source: { type: 'observed' } });
  const derived = await read({ context, script: { check: VIOLATED, second: { verdict: 'unclear', why: 'hm' } }, source: { from: 'docs', type: 'derived' } });
  const all = [...observed.events, ...derived.events];
  const seen = { derived: readVerdicts(derived.events), kinds: readQuestionKinds(all), observed: readVerdicts(observed.events), seconds: observed.calls.readSecond.length };

  assert.deepEqual(seen, {
    derived: [['unverified', 'disagreement', 'reading']],
    kinds: ['behavior_change', 'failing_derived'],
    observed: [['unverified', 'behavior_changed', 'reading']],
    seconds: 0,
  });
}

async function checkWithoutModelReadingClauseIs(context: TestContext): Promise<void> {
  const none = await read({ context });
  const spent = await read({ context, script: { check: HOLDS, isSpent: true } });
  const failed = await read({ context, script: { check: UNVERIFIED } });
  const silent = await read({ context, script: {} });

  const seen = {
    failed: readVerdicts(failed.events),
    none: readVerdicts(none.events),
    silent: readVerdicts(silent.events),
    spent: readVerdicts(spent.events),
    spentChecks: spent.calls.check.length,
  };

  assert.deepEqual(seen, {
    failed: [['unverified', 'keeper_error', 'none']],
    none: [['unverified', 'no_model', 'none']],
    silent: [['unverified', 'keeper_error', 'none']],
    spent: [['unverified', 'budget', 'none']],
    spentChecks: 0,
  });
}

async function checkClauseEventCarriesModelCost(context: TestContext): Promise<void> {
  const { events } = await read({ context, script: { check: HOLDS, checkCostUsd: 0.25 } });
  const [event] = events;

  assert.ok(event?.event === 'clause');
  assert.equal(event.cost_usd, 0.25);
}

void describe('decide reading', () => {
  // Clause clause-state/a-clause-settled-by-reading-is-decided-by-its-keeper-and-a
  void it('a reading that holds stands, and the keeper is given the diff of its governed files against the base', async (context) => await checkReadingThatHoldsStandsAnd(context));
  // Clause clause-state/a-clause-settled-by-reading-is-decided-by-its-keeper-and-a
  void it('a violation counts only after the second reader confirms it', async (context) => await checkViolationCountsOnlyAfterSecond(context));
  // Clause clause-state/a-failing-observed-clause-is-unverified-and-raises-a-question-and
  void it('an observed clause read as violated raises behavior_change, and a derived one unconfirmed raises failing_derived', async (context) => await checkObservedClauseReadAsViolated(context));
  // Clause clause-state/without-a-model-key-a-clause-that-needs-reading-is-unverified-and
  void it('without a model a reading clause is no_model, a spent budget gives budget, and a keeper failure keeper_error', async (context) => await checkWithoutModelReadingClauseIs(context));
  // Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified
  void it('a clause event carries the model cost of the jobs that decided it', async (context) => await checkClauseEventCarriesModelCost(context));
});
