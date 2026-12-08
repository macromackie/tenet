import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Effect, Option } from 'effect';
import { runImprovement, type ImproveReport } from 'tenet/lead';
import { buildFakeAgent } from '../find/index.mts';
import { buildPiece } from './build-piece.mts';
import { buildSteps } from './build-steps.mts';

const PIECE_A = buildPiece({ path: 'src/a.ts', settled: 'no_contract', size: 40 });
const PIECE_B = buildPiece({ path: 'src/b.ts', settled: 'no_contract', size: 30 });
const PIECE_C = buildPiece({ path: 'src/c.ts', settled: 'no_contract', size: 20 });
const PIECE_D = buildPiece({ path: 'src/d.ts', settled: 'no_contract', size: 10 });
const FULL_ROUND = { bugsConfirmed: 1, candidates: 2, clausesPassed: 1, fixesKept: 1 } as const;
const NO_FAILURE = Option.none();
const OPEN_SIGNAL = new AbortController().signal;

/** The tests read the rounds from the report, so the round hook does nothing. */
function onRound(): void {
  // Nothing to keep.
}

type ImproveInput = Parameters<typeof runImprovement>[0];

type RunImproveInput = Pick<ImproveInput, 'hasBudget' | 'pieces' | 'steps'> & { readonly signal?: AbortSignal };

/** Runs `improve` with an agent that is never called, because no piece below has a contract to rank. */
async function runImprove({ hasBudget, pieces, signal = OPEN_SIGNAL, steps }: RunImproveInput): Promise<ImproveReport> {
  const agent = buildFakeAgent({ outcomes: [] });

  return await runImprovement({ hasBudget, model: 'lead/model', onRound, pieces, runAgent: agent.runAgent, signal, steps });
}

type BuildBudgetInput = { readonly rounds: number };

type Budget = { readonly hasBudget: () => boolean; readonly readAsked: () => number };

/** Says yes to the first `rounds` questions, then no, and counts the questions. */
function buildBudget({ rounds }: BuildBudgetInput): Budget {
  let asked = 0;

  function hasBudget(): boolean {
    asked += 1;

    return asked <= rounds;
  }

  function readAsked(): number {
    return asked;
  }

  return { hasBudget, readAsked };
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (it stops when the budget is spent and reports the funnel). */
async function checkBudgetStop(): Promise<void> {
  const scripted = buildSteps({});
  const budget = buildBudget({ rounds: 2 });
  const report = await runImprove({ hasBudget: budget.hasBudget, pieces: [PIECE_C, PIECE_A, PIECE_B], steps: scripted.steps });
  const paths = report.rounds.map((round) => round.path);
  const asked = budget.readAsked();
  const firstCalls = scripted.calls.slice(0, 7);
  const isLastVisited = scripted.calls.some((call) => call.endsWith('src/c.ts'));

  assert.deepEqual([paths, report.stopped, asked, isLastVisited], [['src/a.ts', 'src/b.ts'], 'budget', 3, false]);
  assert.deepEqual([report.funnel, report.rounds[0]], [{ bugsConfirmed: 2, candidates: 4, clausesPassed: 2, fixesKept: 2, piecesVisited: 2 }, { failure: NO_FAILURE, path: 'src/a.ts', tally: FULL_ROUND }]);
  assert.deepEqual(firstCalls, ['draft src/a.ts', 'sharpen src/a.ts', 'examine src/a.ts', 'find src/a.ts', 'judge src/a.ts', 'judge src/a.ts', 'fix src/a.ts']);
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (a failed step, thrown or returned, ends only its round). */
async function checkFailedSteps(): Promise<void> {
  const scripted = buildSteps({ plans: { 'src/a.ts': 'throw_draft', 'src/b.ts': 'fail_exam', 'src/c.ts': 'throw_judge' } });
  const budget = buildBudget({ rounds: 10 });
  const report = await runImprove({ hasBudget: budget.hasBudget, pieces: [PIECE_A, PIECE_B, PIECE_C, PIECE_D], steps: scripted.steps });
  const failures = report.rounds.map((round) => Option.getOrUndefined(round.failure));
  const [judgeRound, fullRound] = report.rounds.slice(2);
  const fixCalls = scripted.calls.filter((call) => call.startsWith('fix'));

  assert.deepEqual(failures, [
    { reason: 'the keeper crashed', step: 'draft' },
    { reason: 'the gate refused every check', step: 'examine' },
    { reason: 'the second reader crashed', step: 'judge' },
    undefined,
  ]);
  assert.deepEqual([judgeRound?.tally, fullRound?.tally, report.stopped], [{ bugsConfirmed: 1, candidates: 2, clausesPassed: 1, fixesKept: 0 }, FULL_ROUND, 'done']);
  assert.deepEqual([report.funnel, fixCalls], [{ bugsConfirmed: 2, candidates: 4, clausesPassed: 2, fixesKept: 1, piecesVisited: 4 }, ['fix src/d.ts']]);
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (a cancelled run stops before the next round). */
async function checkCancel(): Promise<void> {
  const controller = new AbortController();
  const scripted = buildSteps({ controller });
  const budget = buildBudget({ rounds: 10 });
  const report = await runImprove({ hasBudget: budget.hasBudget, pieces: [PIECE_A, PIECE_B], signal: controller.signal, steps: scripted.steps });
  const again = await runImprove({ hasBudget: budget.hasBudget, pieces: [PIECE_A, PIECE_B], signal: controller.signal, steps: scripted.steps });

  assert.deepEqual([report.rounds.length, report.stopped, report.funnel.piecesVisited], [1, 'cancelled', 1]);
  assert.deepEqual([again.rounds, again.stopped], [[], 'cancelled']);
}

function buildOverlappingSteps(): Readonly<{ readMaxActive: () => number; steps: ImproveInput['steps'] }> {
  const scripted = buildSteps({});
  let active = 0;
  let maxActive = 0;

  async function writeContract(input: Parameters<typeof scripted.steps.writeContract>[0]): ReturnType<typeof scripted.steps.writeContract> {
    active += 1;
    maxActive = Math.max(maxActive, active);

    const pause = Effect.sleep(25);

    await Effect.runPromise(pause);

    active -= 1;

    return await scripted.steps.writeContract(input);
  }

  function readMaxActive(): number {
    return maxActive;
  }

  return { readMaxActive, steps: { ...scripted.steps, writeContract } };
}

/** Runs multiple pieces concurrently when `maxParallelPieces > 1` while still honoring budget and reporting every round. */
async function checkParallelPiecesOverlap(): Promise<void> {
  const { readMaxActive, steps } = buildOverlappingSteps();
  const budget = buildBudget({ rounds: 10 });
  const agent = buildFakeAgent({ outcomes: [] });

  const report = await runImprovement({
    hasBudget: budget.hasBudget,
    maxParallelPieces: 3,
    model: 'lead/model',
    onRound,
    pieces: [PIECE_A, PIECE_B, PIECE_C],
    runAgent: agent.runAgent,
    signal: OPEN_SIGNAL,
    steps,
  });

  const maxActive = readMaxActive();

  assert.deepEqual([report.rounds.length, report.stopped], [3, 'done']);
  assert.ok(maxActive >= 2);
}

void describe('improve', () => {
  void it('visits pieces weakest first and stops when the budget is spent', async () => await checkBudgetStop());
  void it('records a failed step and goes on to the next piece', async () => await checkFailedSteps());
  void it('stops when the run is cancelled', async () => await checkCancel());
  void it('overlaps independent pieces when maxParallelPieces is greater than one', async () => await checkParallelPiecesOverlap());
});
