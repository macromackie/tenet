/** Property tests of the gate over random check tables. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { ExamResult } from 'tenet/protocol';
import { buildCasesFile, buildFakeRead, buildReadingScript, buildStandardCases, LAX, type RandomTrial, runRandomScenarios } from './support/index.mts';

const MUST_HOLD_CASES: readonly string[] = ['as-is', 'trunc-for-floor'];
const BASE_TRIAL_RUNS = new Map<string, Promise<readonly RandomTrial[]>>();

async function readBaseTrials(): Promise<readonly RandomTrial[]> {
  const cached = BASE_TRIAL_RUNS.get('base');

  if (cached !== undefined) {
    return await cached;
  }

  const running = runRandomScenarios({});

  BASE_TRIAL_RUNS.set('base', running);

  return await running;
}

type IsListedValidInput = { readonly trial: RandomTrial };

/** Every listed check gives `holds` on every case that must hold, according to the trial's own table. */
function isListedValid({ trial }: IsListedValidInput): boolean {
  const listedRuns = trial.examined.entry.checks.map((check) => check.run.join(' '));
  const listedCommands = new Set(listedRuns);
  const listedRows = trial.rows.filter(([name]) => listedCommands.has(`node ${name}`));

  return listedRows.every(([, results]) => MUST_HOLD_CASES.every((name) => results[name] === 'holds'));
}

type IsCaughtOrHoldsInput = { readonly result: ExamResult };

function isCaughtOrHolds({ result }: IsCaughtOrHoldsInput): boolean {
  return result.expected === 'holds' || result.got.every((state) => state === 'violated');
}

/** Clause: a-clause-is-settled-by-script-only-when-its-listed-checks-alone (a check that holds everywhere changes nothing). */
async function checkHoldingCheckKeepsScript(): Promise<void> {
  const before = await readBaseTrials();
  const after = await runRandomScenarios({ extraRows: [['steady', LAX]] });
  const settledBefore = before.map((trial) => trial.examined.entry.settled_by);
  const settledAfter = after.map((trial) => trial.examined.entry.settled_by);
  const scripted = settledBefore.filter((settled) => settled === 'script').length;

  assert.deepEqual(settledAfter, settledBefore);
  assert.ok(scripted > 0, 'no random table settled by script, so the property was not exercised');
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (no bug case can never pass). */
async function checkNoBugNeverPasses(): Promise<void> {
  const withoutBugs = buildStandardCases().filter((exam) => exam.kind !== 'bug');
  const cases = buildCasesFile({ cases: withoutBugs });
  const answers = buildReadingScript({});
  const { read } = buildFakeRead({ answers });
  const trials = await runRandomScenarios({ overrides: { cases, read } });
  const passed = trials.filter((trial) => trial.examined.entry.exam?.passed === true || trial.examined.entry.settled_by !== 'none');

  assert.deepEqual(passed, []);
}

/** Clause: a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every. */
async function checkListedChecksHoldOnMustHold(): Promise<void> {
  const trials = await readBaseTrials();
  const invalid = trials.filter((trial) => !isListedValid({ trial })).map((trial) => trial.seed);

  assert.deepEqual(invalid, []);
}

/** Clause: a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every (every candidate is listed or dropped). */
async function checkListedAndDroppedPartitionCandidates(): Promise<void> {
  const trials = await readBaseTrials();
  const counts = trials.map((trial) => trial.examined.entry.checks.length + trial.examined.dropped.length);
  const candidates = trials.map((trial) => trial.rows.length);

  assert.deepEqual(counts, candidates);
}

/** Clause: the-share-of-bug-cases-answered-violated-is-the-catch-rate (a scripted clause caught every bug). */
async function checkScriptSettlementCatchesEveryBug(): Promise<void> {
  const trials = await readBaseTrials();
  const scripted = trials.filter((trial) => trial.examined.entry.settled_by === 'script');
  const uncaught = scripted.filter((trial) => !(trial.examined.entry.exam?.results ?? []).every((result) => isCaughtOrHolds({ result })));

  assert.deepEqual(uncaught, []);
  assert.ok(scripted.length > 0, 'no random table settled by script, so the property was not exercised');
}

void describe('gate properties', () => {
  void it('never changes a script settlement when a check that holds everywhere is added', async () => await checkHoldingCheckKeepsScript());
  void it('never passes an exam that has no bug case', async () => await checkNoBugNeverPasses());
  void it('lists only checks that hold on every case that must hold', async () => await checkListedChecksHoldOnMustHold());
  void it('lists or drops every candidate check', async () => await checkListedAndDroppedPartitionCandidates());
  void it('settles by script only when every bug case was answered violated', async () => await checkScriptSettlementCatchesEveryBug());
});
