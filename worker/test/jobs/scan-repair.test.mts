/** `scan` runs the listed checks of examined clauses on the code as it is and repairs a check that cannot be trusted. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { hashBytes } from '../../cases/index.mts';
import type { Decision, Event, FailedDecision, State } from '../../protocol/index.mts';
import {
  buildRepairedWriter,
  type FakeScript,
  type KeeperCheckInput,
  PASSING,
  readOwnEvents,
  REPAIRED_RUN,
  runScan,
  type ScriptInput,
  type TestPorts,
} from './support/index.mts';

const ERRORING = { body: 'echo "cannot load the module"; exit 2\n', name: 'erroring.sh' } as const;
const STAND_IN = { body: 'echo "AttributeError: stand-in has no select_related"; exit 1\n', name: 'stand-in.sh' } as const;
const AT_FAULT = 'The stand-in lacks select_related, which the code now calls.';
const PROVIDER_FAILURE = { kind: 'provider', message: 'the provider failed' } as const;

/** The events a scan writes to a receipt or reports a clause with. */
const DECIDING_EVENTS: ReadonlySet<Event['event']> = new Set(['clause', 'receipt']);

/** Input of `readRepairScript` and `readAtFaultScript`, each its own name. */
type ReadRepairScriptInput = ScriptInput;
type ReadAtFaultScriptInput = ScriptInput;

/** Inputs of the fake keeper jobs, each its own name. */
type AnswerEachInput = KeeperCheckInput;
type FailEachInput = KeeperCheckInput;

/** Input of `buildAnswers`. */
type BuildAnswersInput = { readonly state: Decision['state']; readonly why: string };

/** A keeper check that answers `state` with `why` on every clause it is asked about. */
function buildAnswers({ state, why }: BuildAnswersInput): NonNullable<FakeScript['check']> {
  function answerEach({ clauses }: AnswerEachInput): readonly Decision[] {
    return clauses.map((clause): Decision => ({ clause, findings: [], state, why }));
  }

  return answerEach;
}

/** A keeper check job that fails on every clause. */
function failEach({ clauses }: FailEachInput): readonly FailedDecision[] {
  return clauses.map((clause): FailedDecision => ({ clause, failure: PROVIDER_FAILURE, findings: [], state: 'unverified', why: PROVIDER_FAILURE.message }));
}

/** A keeper that sharpens a repaired check, and is never asked to explain. */
function readRepairScript({ project }: ReadRepairScriptInput): FakeScript {
  return { listChecks: buildRepairedWriter({ project }) };
}

/** A keeper that finds every failing check at fault and writes a check that passes in its place. */
function readAtFaultScript({ project }: ReadAtFaultScriptInput): FakeScript {
  const check = buildAnswers({ state: 'unverified', why: AT_FAULT });

  return { check, listChecks: buildRepairedWriter({ project }) };
}

/** A keeper that says the code breaks the sentence. */
function readViolatedScript(): FakeScript {
  return { check: buildAnswers({ state: 'violated', why: 'The value is bad.' }) };
}

/** A keeper that would find the check at fault, on a run whose budget is spent. */
function readSpentScript(): FakeScript {
  return { check: buildAnswers({ state: 'unverified', why: AT_FAULT }), isSpent: true };
}

/** A keeper whose check job fails. */
function readFailingScript(): FakeScript {
  return { check: failEach };
}

/** A keeper with nothing scripted. */
function readEmptyScript(): FakeScript {
  return {};
}

/** Input of `assertRepaired`. */
type AssertRepairedInput = { readonly id: string; readonly scanned: TestPorts };

/** Input of `assertDropped`. */
type AssertDroppedInput = AssertRepairedInput;

/** The clause's first receipt entry has no exam and no checks: the scan dropped its exam. */
function assertDropped({ id, scanned }: AssertDroppedInput): void {
  const [first] = readOwnEvents({ events: scanned.events, id }).receipts;
  const bytes = Buffer.from(`${id}.`);
  const sentence = hashBytes({ bytes });

  assert.deepEqual(first?.entry, { checks: [], sentence, settled_by: 'none' });
}

/** The entry was dropped, the keeper sharpened, the gate passed the new check, and the clause holds on today's code. */
function assertRepaired({ id, scanned }: AssertRepairedInput): void {
  const { calls, events } = scanned;
  const own = readOwnEvents({ events, id });
  const last = own.receipts.at(-1)?.entry;
  const runs = last?.checks.map((check) => check.run);
  const states = own.clauses.map((event) => [event.state, event.by]);
  const isSharpened = calls.sharpen.some((call) => call.clauses.includes(id));

  assertDropped({ id, scanned });
  assert.deepEqual([last?.exam?.passed, last?.settled_by, runs], [true, 'script', [REPAIRED_RUN]]);
  assert.ok(isSharpened);
  assert.deepEqual(states, [['holds', 'script']]);
}

/**
 * Clauses lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the, gate/a-keeper-never-sees-the-cases-of-an-exam:
 * an error is repaired, never a violation, and the keeper is told the tail of the check's output.
 */
async function checkErrorRepaired(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [ERRORING], id: 'value' }], context, readScript: readRepairScript });

  assertRepaired({ id: 'value', scanned });
  assert.equal(scanned.calls.check.length, 0);
  assert.deepEqual(scanned.calls.sharpen[0]?.feedback, [{ case: 'as-is', clause: 'value', got: ['unverified'], kind: 'good', why: 'cannot load the module' }]);
}

/**
 * Clauses lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the, gate/a-keeper-never-sees-the-cases-of-an-exam:
 * a check at fault is repaired, and the keeper is told its own sentence.
 */
async function checkFaultRepaired(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [STAND_IN], id: 'value' }], context, readScript: readAtFaultScript });

  assertRepaired({ id: 'value', scanned });
  assert.equal(scanned.calls.check.length, 1);
  assert.deepEqual(scanned.calls.sharpen[0]?.feedback, [{ case: 'as-is', clause: 'value', got: ['violated'], kind: 'good', why: AT_FAULT }]);
}

/** Input of `assertKept`. */
type AssertKeptInput = { readonly scanned: TestPorts; readonly state: State };

/** The receipt is left alone, no keeper sharpened, and the clause is reported as `check` reports it. */
function assertKept({ scanned, state }: AssertKeptInput): void {
  const { clauses, receipts } = readOwnEvents({ events: scanned.events, id: 'value' });
  const states = clauses.map((event) => event.state);

  assert.deepEqual(receipts, []);
  assert.equal(scanned.calls.sharpen.length, 0);
  assert.deepEqual(states, [state]);
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: a keeper that says `violated`. */
async function checkViolatedKept(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [STAND_IN], id: 'value' }], context, readScript: readViolatedScript });

  assertKept({ scanned, state: 'violated' });
  assert.equal(scanned.calls.check.length, 1);
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: a spent budget wakes no keeper. */
async function checkSpentKept(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [STAND_IN], id: 'value' }], context, readScript: readSpentScript });

  assertKept({ scanned, state: 'violated' });
  assert.equal(scanned.calls.check.length, 0);
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: a failed keeper job is no answer. */
async function checkFailedJobKept(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [STAND_IN], id: 'value' }], context, readScript: readFailingScript });

  assertKept({ scanned, state: 'violated' });
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: nothing to repair. */
async function checkPassingUntouched(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [PASSING], id: 'value' }], context, readScript: readEmptyScript });

  assertKept({ scanned, state: 'holds' });
  assert.equal(scanned.calls.check.length, 0);
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: woken once per contract. */
async function checkWokenOnce(context: TestContext): Promise<void> {
  const clauses = [{ checks: [STAND_IN], id: 'first' }, { checks: [STAND_IN], id: 'second' }];
  const scanned = await runScan({ clauses, context, readScript: readAtFaultScript });
  const asked = scanned.calls.check.map((call) => call.clauses);

  assert.deepEqual(asked, [['first', 'second']]);
  assertRepaired({ id: 'first', scanned });
  assertRepaired({ id: 'second', scanned });
}

/** Clause lead/tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the: sync owns a pack contract's checks. */
async function checkPackUntouched(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [ERRORING], id: 'value' }], context, isOwnedByPack: true, readScript: readEmptyScript });
  const deciding = scanned.events.filter((event) => DECIDING_EVENTS.has(event.event));

  assert.deepEqual(deciding, []);
  assert.equal(scanned.calls.sharpen.length, 0);
}

void describe('scan repairs a check that cannot be trusted', () => {
  void it('drops the entry of a check that errors, sharpens on that feedback and examines again', async (context) => await checkErrorRepaired(context));
  void it('repairs a check that exits 1 when its keeper finds it at fault', async (context) => await checkFaultRepaired(context));
  void it('leaves the receipt alone and reports violated when the keeper says violated', async (context) => await checkViolatedKept(context));
  void it('leaves the receipt alone when the budget is spent', async (context) => await checkSpentKept(context));
  void it('leaves the receipt alone when the keeper job fails', async (context) => await checkFailedJobKept(context));
  void it('calls no model and keeps the entry of a clause whose checks pass', async (context) => await checkPassingUntouched(context));
  void it('wakes the keeper once for two failing clauses of one contract', async (context) => await checkWokenOnce(context));
  void it('never repairs a pack contract that sync owns', async (context) => await checkPackUntouched(context));
});
