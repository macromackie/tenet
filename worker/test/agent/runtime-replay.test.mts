/** Tests of the agent runtime through its public API, replaying recordings with the network turned off. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { AgentOutcome, Tool } from '../../protocol/index.mts';
import { CallLog, makeEchoTool, makeTempFolder, type RunReplayScenarioInput, runReplayScenario, type Scenario, SUBMIT_STATE, TestError, type TestTurn } from './support/index.mts';

const READ_THEN_SUBMIT = [
  { calls: [{ arguments: { path: 'src/a.ts' }, tool: 'read' }] },
  { calls: [{ arguments: { state: 'holds' }, tool: 'submit' }] },
];

const SUBMIT_HOLDS = [{ calls: [{ arguments: { state: 'holds' }, tool: 'submit' }] }];

const HOLDS_IN_TWO = { costUsd: 0, submitted: { state: 'holds' }, turns: 2 } as const;

type ReplayInput = Omit<RunReplayScenarioInput, 'folder' | 'stateDirectory'>;

/** Replays in a fresh recording folder and a fresh state folder, and returns the scenario and the folder. */
async function replayAfresh(input: ReplayInput): Promise<Scenario & { readonly folder: string }> {
  const folder = await makeTempFolder();
  const stateDirectory = await makeTempFolder();
  const scenario = await runReplayScenario({ ...input, folder, stateDirectory });

  return { ...scenario, folder };
}

type ReadFailureInput = { readonly at: number; readonly outcomes: readonly AgentOutcome[] };

/** The failure of an outcome that must have failed. */
function readFailure({ at, outcomes }: ReadFailureInput): { readonly kind: string; readonly message: string } {
  const outcome = outcomes[at];

  assert.ok(outcome !== undefined && 'failed' in outcome);

  return outcome.failed;
}

/** Clause: keepers/with-tenet-replay-set-to-a-folder-every-model-turn-comes-from-a. */
async function checkReplayServesEveryTurn(): Promise<void> {
  const echo = makeEchoTool();
  const tools = [echo.tool];
  const scenario = await replayAfresh({ jobs: [{ tools }], recordings: [{ job: 'check', turns: READ_THEN_SUBMIT }] });
  const cost = { model: 'test/model', role: 'keeper', usd: 0 };

  const reads = echo.reads.readEntries();

  assert.deepEqual([scenario.outcomes, reads, scenario.requests, scenario.costs], [[HOLDS_IN_TWO], ['{"path":"src/a.ts"}'], 2, [cost, cost]]);
}

type AssertMissingNamesFileInput = { readonly scenario: Scenario & { readonly folder: string } };

/** Asserts that the first job failed with `replay_missing` and a message that names a file of its job's folder. */
function assertMissingNamesFile({ scenario }: AssertMissingNamesFileInput): void {
  const failure = readFailure({ at: 0, outcomes: scenario.outcomes });
  const file = join(scenario.folder, 'keepers/refunds/check/');
  const named = failure.message.includes(file);

  assert.deepEqual([failure.kind, named], ['replay_missing', true], failure.message);
}

/** Clause: keepers/with-tenet-replay-set-to-a-folder-every-model-turn-comes-from-a (a missing file). */
async function checkMissingRecordingNamesFile(): Promise<void> {
  const scenario = await replayAfresh({ jobs: [{}], recordings: [] });

  assertMissingNamesFile({ scenario });
  assert.equal(scenario.requests, 0);
}

/** Clause: keepers/with-tenet-replay-set-to-a-folder-every-model-turn-comes-from-a (a missing turn). */
async function checkMissingTurnNamesFile(): Promise<void> {
  const turns = READ_THEN_SUBMIT.slice(0, 1);
  const echo = makeEchoTool();
  const tools = [echo.tool];
  const scenario = await replayAfresh({ jobs: [{ tools }], recordings: [{ job: 'check', turns }] });

  assertMissingNamesFile({ scenario });
}

/**
 * Clause: keepers/each-job-runs-in-a-fork-of-the-keeper-s-saved-conversation-so. Replay serves turn k to a request
 * that holds k assistant messages, so the second job gets its first turn only when it does not see the first job's.
 */
async function checkForkLeavesBaseUnchanged(): Promise<void> {
  const echo = makeEchoTool();
  const tools = [echo.tool];
  const recordings = [{ job: 'check', turns: READ_THEN_SUBMIT }, { job: 'answer', turns: SUBMIT_HOLDS }];
  const answer = { job: 'answer', message: 'A question.' };
  const forked = await replayAfresh({ jobs: [{ tools }, answer], recordings });
  const unforked = await replayAfresh({ jobs: [{ fork: false, tools }, answer], recordings });
  const polluted = readFailure({ at: 1, outcomes: unforked.outcomes });

  assert.deepEqual(forked.outcomes, [HOLDS_IN_TWO, { costUsd: 0, submitted: { state: 'holds' }, turns: 1 }]);
  assert.equal(polluted.kind, 'replay_missing');
}

/** Clause: keepers/each-job-runs-in-a-fork-of-the-keeper-s-saved-conversation-so (parallel jobs). */
async function checkParallelJobsDoNotMix(): Promise<void> {
  const checkEcho = makeEchoTool();
  const answerEcho = makeEchoTool();
  const answerTurns = [{ calls: [{ arguments: { path: 'src/b.ts' }, tool: 'read' }] }, { calls: [{ arguments: { state: 'violated' }, tool: 'submit' }] }];
  const recordings = [{ job: 'check', turns: READ_THEN_SUBMIT }, { job: 'answer', turns: answerTurns }];
  const jobs = [{ tools: [checkEcho.tool] }, { job: 'answer', message: 'A question.', tools: [answerEcho.tool] }];
  const scenario = await replayAfresh({ isParallel: true, jobs, recordings });

  const reads = [checkEcho.reads.readEntries(), answerEcho.reads.readEntries()];

  assert.deepEqual(scenario.outcomes, [HOLDS_IN_TWO, { costUsd: 0, submitted: { state: 'violated' }, turns: 2 }]);
  assert.deepEqual(reads, [['{"path":"src/a.ts"}'], ['{"path":"src/b.ts"}']]);
}

type AssertRecoversAfterInput = { readonly first: TestTurn };

/** Replays `first` and then a valid submission, and asserts that the job ends with that submission. */
async function assertRecoversAfter({ first }: AssertRecoversAfterInput): Promise<void> {
  const turns = [first, ...SUBMIT_HOLDS];
  const scenario = await replayAfresh({ jobs: [{}], recordings: [{ job: 'check', turns }] });

  assert.deepEqual(scenario.outcomes, [HOLDS_IN_TWO]);
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (a schema failure goes back). */
async function checkInvalidSubmissionIsRetried(): Promise<void> {
  await assertRecoversAfter({ first: { calls: [{ arguments: { state: 'maybe' }, tool: 'submit' }] } });
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (a submit tool may reject). */
async function checkSubmitToolCanReject(): Promise<void> {
  const seen = new CallLog<string>();

  async function acceptHoldsOnly(input: { readonly arguments: unknown }): Promise<string> {
    const given = JSON.stringify(input.arguments);

    seen.record(given);

    if (given !== '{"state":"holds"}') {
      throw new TestError({ message: 'only holds is accepted here' });
    }

    return await Promise.resolve('accepted');
  }

  const submit: Tool = { ...SUBMIT_STATE, execute: acceptHoldsOnly };
  const turns = [{ calls: [{ arguments: { state: 'violated' }, tool: 'submit' }] }, ...SUBMIT_HOLDS];
  const scenario = await replayAfresh({ jobs: [{ submit }], recordings: [{ job: 'check', turns }] });

  const submitted = seen.readEntries();

  assert.deepEqual([scenario.outcomes, submitted], [[HOLDS_IN_TWO], ['{"state":"violated"}', '{"state":"holds"}']]);
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (a text turn is nudged). */
async function checkTextTurnIsNudged(): Promise<void> {
  await assertRecoversAfter({ first: { text: 'I think it holds.' } });
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (no valid submission). */
async function checkTextOnlyJobFails(): Promise<void> {
  const turns = [{ text: 'one' }, { text: 'two' }, { text: 'three' }, { text: 'four' }];
  const scenario = await replayAfresh({ jobs: [{}], recordings: [{ job: 'check', turns }] });
  const failure = readFailure({ at: 0, outcomes: scenario.outcomes });

  assert.equal(failure.kind, 'no_submission');
  assert.equal(scenario.requests, 3);
}

/** Clause: keepers/a-killed-run-resumes-without-paying-twice-for-a-finished-model (and the pruning rule). */
async function checkSameRunResumesAndNewRunPrunes(): Promise<void> {
  const stateDirectory = await makeTempFolder();
  const recordings = [{ job: 'check', turns: SUBMIT_HOLDS }];
  const folder = await makeTempFolder();

  await runReplayScenario({ folder, jobs: [{}], recordings, run: 'run-a', stateDirectory });

  const again = await runReplayScenario({ folder, jobs: [{}], recordings: [], run: 'run-a', stateDirectory });
  const next = await runReplayScenario({ folder, jobs: [{}], recordings: [], run: 'run-b', stateDirectory });
  const markerFile = join(stateDirectory, 'keepers/refunds/run.json');
  const marker = await readFile(markerFile, 'utf-8');

  const seen = [again.outcomes, again.requests, next.requests, marker.includes('run-b')];

  assert.deepEqual(seen, [[{ costUsd: 0, submitted: { state: 'holds' }, turns: 1 }], 0, 1, true]);
}

void describe('agent runtime on recordings', () => {
  void it('serves every turn from the recording and makes no network request', async () => await checkReplayServesEveryTurn());
  void it('fails a job whose recording is missing with a message that names the file', async () => await checkMissingRecordingNamesFile());
  void it('fails a job whose recording lacks a turn and names the file', async () => await checkMissingTurnNamesFile());
  void it('leaves the base conversation unchanged after a forked job', async () => await checkForkLeavesBaseUnchanged());
  void it('keeps parallel jobs on one conversation apart', async () => await checkParallelJobsDoNotMix());
  void it('returns a submission that fails its schema to the model, which may try again', async () => await checkInvalidSubmissionIsRetried());
  void it('lets a submit tool reject a submission by throwing, and the job continues', async () => await checkSubmitToolCanReject());
  void it('tells a turn that answers in text to submit', async () => await checkTextTurnIsNudged());
  void it('fails a job that only answers in text with no_submission', async () => await checkTextOnlyJobFails());
  void it('pays nothing for a finished job in the same run, and a new run starts afresh', async () => await checkSameRunResumesAndNewRunPrunes());
});
