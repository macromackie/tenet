/** `scan` examines again a clause whose exam failed or whose receipt entry is not current. */
import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { readContractPath } from '../../cases/index.mts';
import type { Decision, Event, ExamResult, ProposedCheck } from '../../protocol/index.mts';
import {
  buildRepairedWriter,
  type ClauseSpec,
  type FakeScript,
  type KeeperCheckInput,
  type KeeperSharpenInput,
  PASSING,
  readOwnEvents,
  REPAIRED_RUN,
  runScan,
  type ScriptInput,
  type TestPorts,
} from './support/index.mts';

const ERRORING = { body: 'echo "cannot load the module"; exit 2\n', name: 'erroring.sh' } as const;
const PASSING_RUN = ['/bin/sh', '{assets}/checks/passing.sh'] as const;

/** The listed check, changed after the exam and still passing on every case. */
const CHANGED = "# changed after the exam\ngrep -q '^ok' src/value.txt\n";

/** The listed check, changed after the exam so it misses the bad value. */
const BLIND = 'exit 0\n';

/** A check that answers `holds` on every case, so it misses the bad value. */
const BLIND_RUN = ['/bin/sh', '{assets}/checks/blind.sh'] as const;

/** Three answers of one case. */
const HELD = ['holds', 'holds', 'holds'] as const;

/** The answers of an exam the keeper failed on the bad value. */
const FAILED_RESULTS: readonly ExamResult[] = [
  { by: 'reading', case: 'as-is', expected: 'holds', got: HELD },
  { by: 'reading', case: 'bad-value', expected: 'violated', got: HELD },
];

/** A clause whose keeper failed its exam on the bad value. */
const FAILED: ClauseSpec = { id: 'value', results: FAILED_RESULTS, settledBy: 'none' };

/** The failure the receipt names, as the keeper is told it: the case, its kind and the answers, and no why. */
const STORED_FAILURE = { case: 'bad-value', clause: 'value', got: HELD, kind: 'bug' } as const;

/** The events a scan writes to a receipt or reports a clause with. */
const DECIDING_EVENTS: ReadonlySet<Event['event']> = new Set(['clause', 'receipt']);

/** Input of the scripts and the alterations, each its own name. */
type ReadRepairScriptInput = ScriptInput;
type ChangeCheckInput = ScriptInput;
type WriteBlindCheckInput = ScriptInput;
type BuildBlindThenRepairedInput = ScriptInput;
type ReadBlindThenRepairedInput = ScriptInput;

/** Inputs of the fake keeper jobs, each its own name. */
type AnswerHoldsInput = KeeperCheckInput;
type WriteBlindThenRepairedInput = KeeperSharpenInput;

/** Input of `writeCheck`. */
type WriteCheckInput = ScriptInput & { readonly body: string; readonly name: string };

/** Writes one check file of the test contract. */
async function writeCheck({ body, name, project }: WriteCheckInput): Promise<void> {
  const path = readContractPath({ contract: project.contract, path: `assets/checks/${name}`, root: project.root });

  await writeFile(path, body);
}

/** Changes the listed check after the exam, so the entry is no longer current, and it still passes. */
async function changeCheck({ project }: ChangeCheckInput): Promise<void> {
  await writeCheck({ body: CHANGED, name: PASSING.name, project });
}

/** Changes the listed check after the exam, so the entry is no longer current, and it misses the bad value. */
async function writeBlindCheck({ project }: WriteBlindCheckInput): Promise<void> {
  await writeCheck({ body: BLIND, name: PASSING.name, project });
}

/** A keeper that sharpens a check passing every case. */
function readRepairScript({ project }: ReadRepairScriptInput): FakeScript {
  return { listChecks: buildRepairedWriter({ project }) };
}

/** A keeper with nothing scripted. */
function readEmptyScript(): FakeScript {
  return {};
}

/** A reading that says every clause holds, so it misses the bad value. */
function answerHolds({ clauses }: AnswerHoldsInput): readonly Decision[] {
  return clauses.map((clause): Decision => ({ clause, findings: [], state: 'holds', why: 'read' }));
}

/** A keeper whose reading misses the bad value, on a run whose budget ends after its first reading. */
function readSpendingScript(): FakeScript {
  return { check: answerHolds, spentAfterChecks: 1 };
}

/** A sharpen that first writes a check that misses the bad value, then one that passes every case. */
function buildBlindThenRepaired({ project }: BuildBlindThenRepairedInput): NonNullable<FakeScript['listChecks']> {
  const writeRepaired = buildRepairedWriter({ project });
  let rounds = 0;

  async function writeBlindThenRepaired(input: WriteBlindThenRepairedInput): Promise<readonly ProposedCheck[]> {
    rounds += 1;

    if (rounds > 1) {
      return await writeRepaired(input);
    }

    await writeCheck({ body: BLIND, name: 'blind.sh', project });

    return input.clauses.map((clause): ProposedCheck => ({ clause, files: ['checks/blind.sh'], run: BLIND_RUN }));
  }

  return writeBlindThenRepaired;
}

/** A keeper whose first check misses the bad value and whose second passes every case. */
function readBlindThenRepaired({ project }: ReadBlindThenRepairedInput): FakeScript {
  return { listChecks: buildBlindThenRepaired({ project }) };
}

/** Input of `readEnded`. */
type ReadEndedInput = { readonly scanned: TestPorts };

/** The clause's last receipt entry as passed, settled by and check runs, and its reported states. */
function readEnded({ scanned }: ReadEndedInput): readonly unknown[] {
  const own = readOwnEvents({ events: scanned.events, id: 'value' });
  const last = own.receipts.at(-1)?.entry;
  const runs = last?.checks.map((check) => check.run);
  const states = own.clauses.map((event) => [event.state, event.by, event.reason]);

  return [last?.exam?.passed, last?.settled_by, runs, states];
}

/** Clause gate/a-keeper-never-sees-the-cases-of-an-exam: feedback from an exam case never carries why. */
async function checkCaseFeedbackWithoutWhy(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [{ checks: [ERRORING], id: 'value' }], context, readScript: readBlindThenRepaired });
  const told = scanned.calls.sharpen.map((call) => call.feedback.map((entry) => entry.why));

  const [passed, settledBy, , states] = readEnded({ scanned });

  assert.deepEqual(told, [['cannot load the module'], [undefined]]);
  assert.deepEqual([passed, settledBy, states], [true, 'script', [['holds', 'script', undefined]]]);
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: a failed exam is sharpened on its failure. */
async function checkFailedExamined(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [FAILED], context, readScript: readRepairScript });
  const told = scanned.calls.sharpen.map((call) => call.feedback);
  const ended = readEnded({ scanned });

  assert.deepEqual(told, [[STORED_FAILURE]]);
  assert.deepEqual(ended, [true, 'script', [REPAIRED_RUN], [['holds', 'script', undefined]]]);
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: a stale entry sits the exam again. */
async function checkStaleExamined(context: TestContext): Promise<void> {
  const scanned = await runScan({ change: changeCheck, clauses: [{ checks: [PASSING], id: 'value' }], context, readScript: readEmptyScript });
  const calls = [scanned.calls.sharpen.length, scanned.calls.check.length, scanned.calls.writeCases.length];
  const ended = readEnded({ scanned });

  assert.deepEqual(calls, [0, 0, 0]);
  assert.deepEqual(ended, [true, 'script', [PASSING_RUN], [['holds', 'script', undefined]]]);
}

/** Input of `assertUntouched`. */
type AssertUntouchedInput = { readonly scanned: TestPorts };

/** No receipt was written, no clause examined, and no model asked. */
function assertUntouched({ scanned }: AssertUntouchedInput): void {
  const receipts = scanned.events.filter((event) => event.event === 'receipt');
  const calls = [scanned.calls.sharpen.length, scanned.calls.check.length, scanned.calls.writeCases.length];

  assert.deepEqual(receipts, []);
  assert.deepEqual(calls, [0, 0, 0]);
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: a current, passed exam stands. */
async function checkPassedUntouched(context: TestContext): Promise<void> {
  const clauses = [{ checks: [PASSING], id: 'scripted' }, { id: 'read', settledBy: 'reading' }] as const;
  const scanned = await runScan({ clauses, context, readScript: readEmptyScript });

  assertUntouched({ scanned });
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: sync owns a pack contract's exams. */
async function checkPackUntouched(context: TestContext): Promise<void> {
  const clauses = [{ ...FAILED, id: 'failed' }, { checks: [PASSING], id: 'stale' }];
  const scanned = await runScan({ change: changeCheck, clauses, context, isOwnedByPack: true, readScript: readRepairScript });
  const deciding = scanned.events.filter((event) => DECIDING_EVENTS.has(event.event));

  assert.deepEqual(deciding, []);
  assertUntouched({ scanned });
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: a stale entry cut short never decides. */
async function checkStaleSpent(context: TestContext): Promise<void> {
  const scanned = await runScan({ change: writeBlindCheck, clauses: [{ checks: [PASSING], id: 'value' }], context, readScript: readSpendingScript });
  const { clauses, receipts } = readOwnEvents({ events: scanned.events, id: 'value' });
  const reasons = clauses.map((event) => event.reason);

  assert.deepEqual(receipts, []);
  assert.equal(scanned.calls.sharpen.length, 0);
  assert.deepEqual(reasons, ['budget', 'receipt_stale']);
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose: a failed exam cut short stays failed. */
async function checkFailedSpent(context: TestContext): Promise<void> {
  const scanned = await runScan({ clauses: [FAILED], context, readScript: readSpendingScript });
  const { clauses, receipts } = readOwnEvents({ events: scanned.events, id: 'value' });
  const told = scanned.calls.sharpen.map((call) => call.feedback);
  const reasons = clauses.map((event) => event.reason);

  assert.deepEqual(receipts, []);
  assert.deepEqual(told, [[STORED_FAILURE]]);
  assert.deepEqual(reasons, ['budget', 'exam_failed']);
}

void describe('scan examines again a clause whose exam failed or is not current', () => {
  void it('tells why only for the code as it is, never for an exam case', async (context) => await checkCaseFeedbackWithoutWhy(context));
  void it('sharpens a failed exam on the failure the receipt names, then examines and decides it', async (context) => await checkFailedExamined(context));
  void it('examines a stale entry again without a sharpen when its changed check passes', async (context) => await checkStaleExamined(context));
  void it('leaves a current, passed exam alone and calls no model', async (context) => await checkPassedUntouched(context));
  void it('never examines a pack contract that sync owns', async (context) => await checkPackUntouched(context));
  void it('reports a stale entry cut short by the budget as stale, never by its old checks', async (context) => await checkStaleSpent(context));
  void it('leaves a failed exam cut short by the budget failed', async (context) => await checkFailedSpent(context));
});
