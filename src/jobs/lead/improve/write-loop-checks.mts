/** The sharpen step of an `improve` round. */
import { Option, Result } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import { splitReportedFailures } from '../../../lead/index.mts';
import { type Contract, type Event, isPackOwned } from '../../../protocol/index.mts';
import { runContractExam } from '../../exam/index.mts';
import { type Budget, type MeasureScope, openExamQueue, type Ports } from '../../ports/index.mts';
import { keepExamEvents } from './keep-exam-events.mts';
import type { LoopContext } from './loop-context.mts';

/** Share of the remaining run budget one piece's exams may spend while other pieces are still waiting. */
const PIECE_EXAM_SHARE = 0.35;

/** Floor in dollars for one piece's exam cap, so a low remaining budget does not starve the current piece. */
const MIN_PIECE_EXAM_USD = 0.5;

/**
 * Maximum weak clauses examined per piece in one `improve` round so each piece reaches `find -> judge -> fix` quickly
 * instead of spending the entire run examining a long tail of clauses.
 */
const MAX_IMPROVE_CLAUSES_PER_ROUND = 5;
const PRIORITY_SOURCES: ReadonlySet<string> = new Set(['derived', 'stated']);

/** Input of `writeLoopChecks`. */
type WriteLoopChecksInput = { readonly context: LoopContext; readonly contract: Contract; readonly hasMorePieces: boolean };

/** Input of `listWeakClauses`. */
type ListWeakClausesInput = { readonly contract: Contract };

/** Input of `buildPieceBudget`. */
type BuildPieceBudgetInput = {
  readonly budget: Budget;
  readonly isWrapUp: () => boolean;
  readonly readPieceSpentUsd: () => number;
};

/** Input of `buildUnboundedPieceBudget`. */
type BuildUnboundedPieceBudgetInput = Pick<BuildPieceBudgetInput, 'budget' | 'isWrapUp'>;

/** Input of `buildExamPorts`. */
type BuildExamPortsInput = {
  readonly context: LoopContext;
  readonly hasMorePieces: boolean;
  readonly readPieceSpentUsd: () => number;
};

/**
 * Selects up to `MAX_IMPROVE_CLAUSES_PER_ROUND` weak clauses to sharpen and examine in this round, prioritizing
 * `stated` and `derived` clauses over `observed` while preserving document order within each tier.
 */
function listWeakClauses({ contract }: ListWeakClausesInput): readonly string[] {
  const weak = contract.clauses.filter((clause) => {
    const entry = contract.receipt?.clauses[clause.id];
    const bytes = Buffer.from(clause.sentence, 'utf-8');

    return entry?.settled_by !== 'script' || entry.exam?.passed !== true || entry.sentence !== hashBytes({ bytes });
  });

  const stated = weak.filter(({ source }) => source.type === 'stated');
  const derived = weak.filter(({ source }) => source.type === 'derived');
  const other = weak.filter(({ source }) => !PRIORITY_SOURCES.has(source.type));
  const ordered = [...stated, ...derived, ...other];
  const batch = ordered.slice(0, MAX_IMPROVE_CLAUSES_PER_ROUND);

  return batch.map((clause) => clause.id);
}

function buildUnboundedPieceBudget({ budget, isWrapUp }: BuildUnboundedPieceBudgetInput): Option.Option<Budget> {
  function isSpent(): boolean {
    return budget.isSpent() || isWrapUp();
  }

  function readLeftUsd(): number {
    if (isWrapUp()) {
      return 0;
    }

    return budget.readLeftUsd();
  }

  function readSpentUsd(): number {
    return budget.readSpentUsd();
  }

  return Option.some({ isSpent, readLeftUsd, readSpentUsd });
}

/** A view of a finite run budget that tracks this piece's own metered spend so parallel pieces never steal each other's share. */
function buildPieceBudget({ budget, isWrapUp, readPieceSpentUsd }: BuildPieceBudgetInput): Option.Option<Budget> {
  const leftUsd = budget.readLeftUsd();

  if (!Number.isFinite(leftUsd)) {
    return buildUnboundedPieceBudget({ budget, isWrapUp });
  }

  const shareUsd = Math.max(MIN_PIECE_EXAM_USD, leftUsd * PIECE_EXAM_SHARE);
  const capUsd = Math.min(leftUsd, shareUsd);

  function readSpentUsd(): number {
    const pieceSpent = readPieceSpentUsd();

    return Math.max(0, pieceSpent);
  }

  function readLeftUsd(): number {
    if (isWrapUp()) {
      return 0;
    }

    const spent = readSpentUsd();
    const pieceLeft = Math.max(0, capUsd - spent);
    const runLeft = budget.readLeftUsd();

    return Math.min(runLeft, pieceLeft);
  }

  function isSpent(): boolean {
    return budget.isSpent() || isWrapUp() || readSpentUsd() >= capUsd;
  }

  return Option.some({ isSpent, readLeftUsd, readSpentUsd });
}

/**
 * Caps this piece's exam queue when other pieces remain or a time limit is active, so one large piece cannot
 * spend every dollar or minute on sharpening and starve its own find/fix steps or later pieces.
 */
function buildExamPorts({ context, hasMorePieces, readPieceSpentUsd }: BuildExamPortsInput): Ports {
  const ports = context.state.readPorts(context.ports);
  const shouldCap = hasMorePieces || ports.settings.time_limit_seconds !== undefined;

  if (!shouldCap || Option.isNone(ports.models)) {
    return ports;
  }

  const isWrapUp = ports.isWrapUp ?? (() => false);
  const pieceBudget = buildPieceBudget({ budget: ports.models.value.budget, isWrapUp, readPieceSpentUsd });
  const reserveExams = openExamQueue({ budget: pieceBudget, signal: ports.signal });

  return { ...ports, reserveExams };
}

/**
 * Has the contract's keeper sharpen its weak clauses, and has the gate examine what it wrote. It runs the `examine`
 * job's own pipeline with sharpening on, so the keeper call and the bound on sharpen rounds per clause are that job's.
 * The gate examines a sharpen in the same pass, because a check the keeper writes counts only once examined. The step
 * emits the exam events and keeps the receipts they leave for the rest of the run. A clause the keeper reports failing
 * on today's code is held as a candidate for the find step instead of a question. A synced pack contract that the
 * project has not edited is never sharpened, because sync owns its checks.
 */
export async function writeLoopChecks({ context, contract, hasMorePieces }: WriteLoopChecksInput): Promise<Result.Result<Contract, string>> {
  const current = context.state.readContract(contract);
  const ids = listWeakClauses({ contract: current });

  if (isPackOwned({ contract: current }) || ids.length === 0) {
    return Result.succeed(current);
  }

  async function runScopedExam(scope: MeasureScope): Promise<readonly Event[]> {
    const ports = buildExamPorts({ context, hasMorePieces, readPieceSpentUsd: scope.readSpentUsd });

    return await runContractExam({ contract: current, feedback: [], ids, listedFirst: [], ports, shouldSharpen: true });
  }

  const { value: events } = await context.ports.meter.measure({ run: runScopedExam });
  const split = splitReportedFailures({ contract: current, events });

  context.state.keepReported({ candidates: split.candidates });

  const sharpened = keepExamEvents({ context, contract: current, events: split.events });

  return Result.succeed(sharpened);
}
