import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Contract } from '../../protocol/index.mts';
import type { FoundCandidate } from '../find/index.mts';
import type { FixTarget } from '../fix/index.mts';
import { rankPieces } from './rank-pieces.mts';
import { sumFunnel } from './sum-funnel.mts';
import type { HasBudget, ImproveReport, ImproveSteps, LoopPiece, RankContext, Round, StepFailure, StepName, StopReason, Tally } from './types.mts';

/** Input of the hook told of every finished round: all rounds so far, in order. */
export type OnRoundInput = { readonly rounds: readonly Round[] };

type ReadStopInput = { readonly hasBudget: HasBudget; readonly signal: AbortSignal };

/**
 * Input of `runImprovement`. `hasBudget` is asked before every round, `signal` cancels the run between rounds, `onRound`
 * hears of each finished round, and `maxParallelPieces` bounds how many pieces run concurrently (1 by default).
 */
type RunImprovementInput = ReadStopInput &
  RankContext & {
    readonly maxParallelPieces?: number;
    readonly onRound: (input: OnRoundInput) => void;
    readonly pieces: readonly LoopPiece[];
    readonly steps: ImproveSteps;
  };

type VisitPiecesInput = ReadStopInput & Pick<RunImprovementInput, 'maxParallelPieces' | 'onRound' | 'pieces' | 'steps'>;
type Visited = { readonly rounds: readonly Round[]; readonly stopped: StopReason };

type RunStepInput<Input, Value> = {
  readonly input: Input;
  readonly name: StepName;
  readonly run: (input: Input) => Promise<Result.Result<Value, string>>;
};

type EndRoundInput = { readonly failure: StepFailure; readonly path: string; readonly tally: Tally };
type JudgeCandidatesInput = { readonly candidates: readonly FoundCandidate[]; readonly steps: ImproveSteps };
type Judged = { readonly failure: Option.Option<StepFailure>; readonly targets: readonly FixTarget[] };

type FindBugsInput = {
  readonly clauses: readonly string[];
  readonly contract: Contract;
  readonly path: string;
  readonly steps: ImproveSteps;
  readonly tally: Tally;
};

type PatchConfirmedInput = Pick<FindBugsInput, 'path' | 'steps' | 'tally'> & { readonly targets: readonly FixTarget[] };
type RunPieceInput = { readonly piece: LoopPiece; readonly steps: ImproveSteps };

const CANCELLED = Option.some<StopReason>('cancelled');
const SPENT = Option.some<StopReason>('budget');
const GO_ON = Option.none<StopReason>();
const NO_FAILURE = Option.none<StepFailure>();
const EMPTY_TALLY = { bugsConfirmed: 0, candidates: 0, clausesPassed: 0, fixesKept: 0 } as const;

/** Why the run must stop before the next round, none when it may go on. A cancelled run stops before a spent one. */
function readStop({ hasBudget, signal }: ReadStopInput): Option.Option<StopReason> {
  if (signal.aborted) {
    return CANCELLED;
  }

  const hasLeft = hasBudget();

  if (!hasLeft) {
    return SPENT;
  }

  return GO_ON;
}

/** A round that a failed step ended early, with what it counted before the step failed. */
function endRound({ failure, path, tally }: EndRoundInput): Round {
  const ended = Option.some(failure);

  return { failure: ended, path, tally };
}

/** Runs one step of a round. A failure the step returns and a throw both become a failure that names the step. */
async function runStep<Input, Value>({ input, name, run }: RunStepInput<Input, Value>): Promise<Result.Result<Value, StepFailure>> {
  async function callStep(): Promise<Result.Result<Value, string>> {
    return await run(input);
  }

  const settled = await settle({ run: callStep });
  const thrown = Result.mapError(settled, (error) => error.message);
  const returned = Result.flatMap(thrown, (result) => result);

  return Result.mapError(returned, (reason) => ({ reason, step: name }));
}

/** Settles each candidate in turn and keeps the confirmed bugs. The first failed judge step stops the judging. */
async function judgeCandidates({ candidates, steps }: JudgeCandidatesInput): Promise<Judged> {
  const targets: FixTarget[] = [];

  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop -- Candidates are settled in turn, because a failed judge step ends the round.
    const judged = await runStep({ input: { candidate }, name: 'judge', run: steps.judgeCandidate });

    if (Result.isFailure(judged)) {
      const failure = Option.some(judged.failure);

      return { failure, targets };
    }

    if (judged.success.shouldFix) {
      targets.push({ clause: candidate.clause, contract: candidate.contract, findings: candidate.findings });
    }
  }

  return { failure: NO_FAILURE, targets };
}

/** The last step of a round: fix the confirmed bugs. No bug means no fix step. */
async function patchConfirmed({ path, steps, tally, targets }: PatchConfirmedInput): Promise<Round> {
  if (targets.length === 0) {
    return { failure: NO_FAILURE, path, tally };
  }

  const fixed = await runStep({ input: { targets }, name: 'fix', run: steps.patchBugs });

  if (Result.isFailure(fixed)) {
    return endRound({ failure: fixed.failure, path, tally });
  }

  return { failure: NO_FAILURE, path, tally: { ...tally, fixesKept: fixed.success.kept.length } };
}

/** The second half of a round: find candidates, judge each, and fix the confirmed bugs. No bug means no fix step. */
async function findBugs({ clauses, contract, path, steps, tally }: FindBugsInput): Promise<Round> {
  const found = await runStep({ input: { clauses, contract }, name: 'find', run: steps.findCandidates });

  if (Result.isFailure(found)) {
    return endRound({ failure: found.failure, path, tally });
  }

  const judged = await judgeCandidates({ candidates: found.success, steps });
  const confirmed = { ...tally, bugsConfirmed: judged.targets.length, candidates: found.success.length };

  if (Option.isSome(judged.failure)) {
    return endRound({ failure: judged.failure.value, path, tally: confirmed });
  }

  return await patchConfirmed({ path, steps, tally: confirmed, targets: judged.targets });
}

/** The first two steps of a round: draft or maintain the piece's contract, then sharpen it. */
async function prepareContract({ piece, steps }: RunPieceInput): Promise<Result.Result<Contract, StepFailure>> {
  const drafted = await runStep({ input: { piece }, name: 'draft', run: steps.writeContract });

  if (Result.isFailure(drafted)) {
    return Result.fail(drafted.failure);
  }

  return await runStep({ input: { contract: drafted.success }, name: 'sharpen', run: steps.updateClauses });
}

/**
 * One round on one piece: draft or maintain its contract, sharpen, examine, find, judge, fix. Each step is a port. A
 * step that fails or throws ends the round, and the round records it with what it counted so far. It never throws.
 */
async function runPieceImprovement({ piece, steps }: RunPieceInput): Promise<Round> {
  const { path } = piece;
  const prepared = await prepareContract({ piece, steps });

  if (Result.isFailure(prepared)) {
    return endRound({ failure: prepared.failure, path, tally: EMPTY_TALLY });
  }

  const contract = prepared.success;
  const examined = await runStep({ input: { contract }, name: 'examine', run: steps.gradeClauses });

  if (Result.isFailure(examined)) {
    return endRound({ failure: examined.failure, path, tally: EMPTY_TALLY });
  }

  return await findBugs({ clauses: examined.success, contract, path, steps, tally: { ...EMPTY_TALLY, clausesPassed: examined.success.length } });
}

/** Shared cursor for parallel piece workers, claiming pieces in weakest-first order until stopped. */
class PieceCursor {
  readonly #pieces: readonly LoopPiece[];
  readonly #state: { index: number; stopped: Option.Option<StopReason> } = { index: 0, stopped: Option.none() };

  constructor(pieces: readonly LoopPiece[]) {
    this.#pieces = pieces;
  }

  /** Claims the next unvisited piece if budget and signal allow, or records the first stop reason. */
  claim({ hasBudget, signal }: ReadStopInput): Option.Option<LoopPiece> {
    if (Option.isSome(this.#state.stopped) || this.#state.index >= this.#pieces.length) {
      return Option.none();
    }

    const stop = readStop({ hasBudget, signal });

    if (Option.isSome(stop)) {
      this.#state.stopped = stop;

      return Option.none();
    }

    const piece = this.#pieces.at(this.#state.index);

    this.#state.index += 1;

    return Option.fromUndefinedOr(piece);
  }

  /** The reason visiting stopped, or `done` when every piece was visited. */
  readStopped(): StopReason {
    return Option.getOrElse(this.#state.stopped, (): StopReason => 'done');
  }
}

/** Runs one round on each piece in weakest-first order, overlapping up to `maxParallelPieces` pieces at a time. */
async function visitPieces({ hasBudget, maxParallelPieces = 1, onRound, pieces, signal, steps }: VisitPiecesInput): Promise<Visited> {
  const rounds: Round[] = [];
  const cursor = new PieceCursor(pieces);
  const capped = Math.min(maxParallelPieces, pieces.length);
  const workers = Math.max(1, capped);

  async function runWorker(): Promise<void> {
    for (;;) {
      const next = cursor.claim({ hasBudget, signal });

      if (Option.isNone(next)) {
        return;
      }

      // oxlint-disable-next-line no-await-in-loop -- Each worker claims and runs pieces in turn until none remain.
      const round = await runPieceImprovement({ piece: next.value, steps });

      rounds.push(round);
      onRound({ rounds: [...rounds] });
    }
  }

  const slots = [...Array.from({ length: workers }).keys()];
  const running = Effect.forEach(slots, () => Effect.promise(async () => await runWorker()), { concurrency: workers, discard: true });

  await Effect.runPromise(running);

  return { rounds, stopped: cursor.readStopped() };
}

/**
 * `tenet improve`: ranks the pieces weakest first, then runs one round on each in that order until the budget is
 * spent or the run is cancelled. It returns the funnel and emits no funnel event; the steps emit their own events.
 */
export async function runImprovement({ hasBudget, maxParallelPieces = 1, model, onRound, pieces, runAgent, signal, steps }: RunImprovementInput): Promise<ImproveReport> {
  const ranked = await rankPieces({ model, pieces, runAgent });
  const visited = await visitPieces({ hasBudget, maxParallelPieces, onRound, pieces: ranked.pieces, signal, steps });
  const funnel = sumFunnel({ rounds: visited.rounds });

  return { costUsd: ranked.costUsd, funnel, rounds: visited.rounds, stopped: visited.stopped };
}
