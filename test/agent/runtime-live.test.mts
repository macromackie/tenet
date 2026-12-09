/** Tests of the agent runtime against a local fake provider: budget, cost, record mode and resume after SIGKILL. */
import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { Effect, Option, Schema } from 'effect';
import { readRecordingFile } from 'tenet/agent';
import type { AgentOutcome } from 'tenet/protocol';
import {
  buildJob,
  type FakeProvider,
  LISTED_TURN_USD,
  type LiveScenario,
  type RunLiveScenarioInput,
  makeEchoTool,
  makeTempFolder,
  runLiveScenario,
  runReplayScenario,
  runResumeChild,
  startFakeProvider,
  TEST_PRICES,
} from './support/index.mts';

const READ_CALL = { arguments: { path: 'a' }, tool: 'read' } as const;
const SUBMIT_CALL = { arguments: { state: 'holds' }, tool: 'submit' } as const;

/** Dollar amounts closer than this are equal. */
const TOLERANCE_USD = 1e-9;

type AssertCloseToInput = { readonly actual: number; readonly expected: number };

function assertCloseTo({ actual, expected }: AssertCloseToInput): void {
  const gap = Math.abs(actual - expected);

  assert.ok(gap < TOLERANCE_USD, 'the amounts differ');
}

type LiveInput = Omit<RunLiveScenarioInput, 'stateDirectory'>;

/** Runs a live scenario with a fresh state folder. */
async function runLive(input: LiveInput): Promise<LiveScenario> {
  const stateDirectory = await makeTempFolder();

  return await runLiveScenario({ ...input, stateDirectory });
}

type ReadKindInput = { readonly at: number; readonly outcomes: readonly AgentOutcome[] };

function readKind({ at, outcomes }: ReadKindInput): string {
  const outcome = outcomes[at];

  assert.ok(outcome !== undefined && 'failed' in outcome);

  return outcome.failed.kind;
}

/** Clause: keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (a spent budget). */
async function checkSpentBudgetStopsFirstRequest(): Promise<void> {
  const scenario = await runLive({ budgetUsd: 0, jobs: [{}], turns: [{ call: SUBMIT_CALL }] });

  const kind = readKind({ at: 0, outcomes: scenario.outcomes });

  assert.equal(kind, 'budget');
  assert.deepEqual(scenario.served, []);
  assert.equal(scenario.requests, 0);
}

/** Clause: keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (spent mid-job). */
async function checkBudgetStopsNextRequest(): Promise<void> {
  const turns = [{ call: READ_CALL, reportedUsd: 0.5 }, { call: SUBMIT_CALL }];
  const jobs = [{ tools: [makeEchoTool().tool] }, { job: 'answer' }];
  const scenario = await runLive({ budgetUsd: 0.4, jobs, turns });

  const kinds = [readKind({ at: 0, outcomes: scenario.outcomes }), readKind({ at: 1, outcomes: scenario.outcomes })];

  assert.deepEqual(kinds, ['budget', 'budget']);
  assert.deepEqual(scenario.served, [0]);
  assertCloseTo({ actual: scenario.spentUsd, expected: 0.5 });
}

/** Clause: keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (how cost is counted). */
async function checkCostIsReportedOrListed(): Promise<void> {
  const turns = [{ call: READ_CALL, reportedUsd: 0.25 }, { call: SUBMIT_CALL }];
  const echo = makeEchoTool();
  const scenario = await runLive({ jobs: [{ tools: [echo.tool] }], turns });
  const [outcome] = scenario.outcomes;

  assert.ok(outcome !== undefined && 'submitted' in outcome);
  assertCloseTo({ actual: outcome.costUsd, expected: 0.25 + LISTED_TURN_USD });
  assertCloseTo({ actual: scenario.costs[0]?.usd ?? -1, expected: 0.25 });
  assertCloseTo({ actual: scenario.costs[1]?.usd ?? -1, expected: LISTED_TURN_USD });
  assertCloseTo({ actual: scenario.spentUsd, expected: 0.25 + LISTED_TURN_USD });
}

/** A check job with a `read` tool, and the request the runtime builds from it. */
const ECHO_JOB = { tools: [makeEchoTool().tool] };
const ECHO_INPUT = buildJob(ECHO_JOB);

/** Keeps the deterministic outcome fields when comparing replayed results. */
function readCoreOutcome(outcome: AgentOutcome): AgentOutcome {
  if ('submitted' in outcome) {
    return { costUsd: outcome.costUsd, submitted: outcome.submitted, turns: outcome.turns };
  }

  return outcome;
}

/** Clause: keepers/with-tenet-replay-set-to-a-folder-every-model-turn-comes-from-a (record, then replay). */
async function checkRecordThenReplay(): Promise<void> {
  const record = await makeTempFolder();
  const live = await runLive({ jobs: [ECHO_JOB], record, turns: [{ call: READ_CALL }, { call: SUBMIT_CALL }] });
  const file = readRecordingFile({ folder: record, input: ECHO_INPUT, ordinal: 0 });
  const text = await readFile(file, 'utf-8');
  const stateDirectory = await makeTempFolder();
  const replayed = await runReplayScenario({ folder: record, jobs: [ECHO_JOB], recordings: [], stateDirectory });
  const recording: unknown = JSON.parse(text);
  const holds = { costUsd: 0, submitted: { state: 'holds' }, turns: 2 };
  const replayedCore = replayed.outcomes.map((outcome) => readCoreOutcome(outcome));

  // The live pass paid listed prices, so only the replay's outcome is fixed.
  assert.deepEqual([recording, replayedCore, live.outcomes.length], [{ model: 'test/model', turns: [{ calls: [READ_CALL] }, { calls: [SUBMIT_CALL] }] }, [holds], 1]);
}

const Usage = Schema.Struct({ cacheReadTokens: Schema.Number, inputTokens: Schema.Number, outputTokens: Schema.Number });
const OptionalUsage = Schema.OptionFromOptionalKey(Usage);
const Submitted = Schema.Struct({ costUsd: Schema.Number, submitted: Schema.Unknown, turns: Schema.Number, usage: OptionalUsage });
const ChildReport = Schema.Struct({ outcome: Submitted, requests: Schema.Number, spentUsd: Schema.Number });
const ChildJson = Schema.fromJsonString(ChildReport);

const decodeChild = Schema.decodeUnknownOption(ChildJson, { onExcessProperty: 'error' });

type KillThenResumeInput = { readonly fake: FakeProvider };

/** Runs the child until SIGKILL, then again to the end, and returns how each ended and what the fake served. */
async function killThenResume({ fake }: KillThenResumeInput): Promise<readonly unknown[]> {
  const folder = await makeTempFolder();
  const stateDirectory = await makeTempFolder();
  const child = { baseUrl: fake.baseUrl, folder, stateDirectory };
  const signal = await runResumeChild({ ...child, shouldKill: true });
  const servedBeforeKill = fake.readRequests();
  const resumed = await runResumeChild({ ...child, shouldKill: false });
  const decoded = decodeChild(resumed);
  const report = Option.getOrThrow(decoded);
  const served = fake.readRequests();

  return [signal, servedBeforeKill, served, report.outcome.submitted, report.requests, Math.abs(report.spentUsd - 0.125) < TOLERANCE_USD];
}

/** Clause: keepers/a-killed-run-resumes-without-paying-twice-for-a-finished-model. */
async function checkKilledJobResumes(): Promise<void> {
  const turns = [{ call: READ_CALL, reportedUsd: 0.25 }, { call: SUBMIT_CALL, reportedUsd: 0.125 }];
  const fake = await startFakeProvider({ prices: TEST_PRICES, turns });

  try {
    const seen = await killThenResume({ fake });

    // The first process paid only for turn 0; the second asked only for turn 1 and paid only for it.
    assert.deepEqual(seen, ['SIGKILL', [0], [0, 1], { state: 'holds' }, 1, true]);
  } finally {
    await fake.close();
  }
}

const QUESTION = { job: 'answer', message: 'Does an empty batch return nothing?' } as const;

/** Two jobs with one name and one conversation that were asked different things, and one request made three times. */
const KEYED = [
  { input: { message: 'Check the first change.' }, ordinal: 0 },
  { input: { message: 'Check the second change.' }, ordinal: 0 },
  { input: QUESTION, ordinal: 0 },
  { input: QUESTION, ordinal: 1 },
  { input: QUESTION, ordinal: 2 },
] as const;

const KEYED_JOBS = KEYED.map((keyed) => keyed.input);

const VIOLATED_RECORDING = JSON.stringify({ model: 'test/model', turns: [{ calls: [{ arguments: { state: 'violated' }, tool: 'submit' }] }] });

type MarkSecondsViolatedInput = { readonly record: string };

/** Marks the second check and the second repeat as violated, so replay shows which recording each job was served. */
async function markSecondsViolated({ record }: MarkSecondsViolatedInput): Promise<readonly string[]> {
  const files = KEYED.map(({ input, ordinal }) => {
    const job = buildJob(input);

    return readRecordingFile({ folder: record, input: job, ordinal });
  });

  const marked = [files[1] ?? '', files[3] ?? ''];
  const writing = Effect.forEach(marked, (file) => Effect.promise(async () => await writeFile(file, VIOLATED_RECORDING, 'utf-8')), { concurrency: 1 });

  await Effect.runPromise(writing);

  return files;
}

/**
 * Clause: keepers/with-tenet-replay-set-to-a-folder-every-model-turn-comes-from-a (one recording per request). Jobs of
 * one name get one file each, and replay serves each its own even when every job runs at once.
 */
async function checkEveryRequestHasItsRecording(): Promise<void> {
  const record = await makeTempFolder();
  const live = await runLive({ jobs: KEYED_JOBS, record, turns: [{ call: SUBMIT_CALL }] });
  const files = await markSecondsViolated({ record });
  const stateDirectory = await makeTempFolder();
  const replayed = await runReplayScenario({ folder: record, isParallel: true, jobs: KEYED_JOBS, recordings: [], stateDirectory });
  const distinctFiles = new Set(files);
  const holds = { costUsd: 0, submitted: { state: 'holds' }, turns: 1 };
  const violated = { costUsd: 0, submitted: { state: 'violated' }, turns: 1 };

  const replayedCore = replayed.outcomes.map((outcome) => readCoreOutcome(outcome));

  assert.deepEqual([live.served.length, distinctFiles.size, replayed.requests, replayedCore], [5, 5, 5, [holds, violated, holds, violated, holds]]);
}

void describe('agent runtime against a fake provider', () => {
  void it('stops a job before its first request once the budget is spent', async () => await checkSpentBudgetStopsFirstRequest());
  void it('stops the next request once a turn spends the budget', async () => await checkBudgetStopsNextRequest());
  void it('counts the reported cost, or the listed price when none is reported', async () => await checkCostIsReportedOrListed());
  void it('writes a recording in record mode that replay serves again', async () => await checkRecordThenReplay());
  void it('records each request of one job name apart and replays each its own, all at once', async () => await checkEveryRequestHasItsRecording());
  void it('resumes a job killed with SIGKILL without paying for its finished turn', async () => await checkKilledJobResumes());
});
