/** The sharpen step of an `improve` round. */
import { Option, Result } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import { splitReportedFailures } from '../../../lead/index.mts';
import { type Contract, type Event, isPackOwned } from '../../../protocol/index.mts';
import { runContractExam } from '../../exam/index.mts';
import { type Budget, openExamQueue, type Ports } from '../../ports/index.mts';
import { keepExamEvents } from './keep-exam-events.mts';
import type { LoopContext } from './loop-context.mts';

/** Share of the remaining run budget one piece's exams may spend while other pieces are still waiting. */
const PIECE_EXAM_SHARE = 0.35;

/** Floor in dollars for one piece's exam cap, so a low remaining budget does not starve the current piece. */
const MIN_PIECE_EXAM_USD = 0.5;

/** Input of `writeLoopChecks`. */
type WriteLoopChecksInput = { readonly context: LoopContext; readonly contract: Contract; readonly hasMorePieces: boolean };

/** Input of `listWeakClauses`. */
type ListWeakClausesInput = { readonly contract: Contract };

/** Input of `buildPieceBudget`. */
type BuildPieceBudgetInput = { readonly budget: Budget };

/** Input of `buildExamPorts`. */
type BuildExamPortsInput = { readonly context: LoopContext; readonly hasMorePieces: boolean };

/**
 * The ids of the clauses a keeper should write faster checks for, in document order: the unverified ones, which have
 * no receipt entry, a failed exam, an entry for another sentence or nothing that settles them, and the ones settled by
 * reading. A clause settled by script on its current sentence is left alone.
 */
function listWeakClauses({ contract }: ListWeakClausesInput): readonly string[] {
  const weak = contract.clauses.filter((clause) => {
    const entry = contract.receipt?.clauses[clause.id];
    const bytes = Buffer.from(clause.sentence, 'utf-8');

    return entry?.settled_by !== 'script' || entry.exam?.passed !== true || entry.sentence !== hashBytes({ bytes });
  });

  return weak.map((clause) => clause.id);
}

/** A view of a finite run budget that stops one piece's exam queue at its fair share, without exhausting the run. */
function buildPieceBudget({ budget }: BuildPieceBudgetInput): Option.Option<Budget> {
  const leftUsd = budget.readLeftUsd();

  if (!Number.isFinite(leftUsd)) {
    return Option.none();
  }

  const shareUsd = Math.max(MIN_PIECE_EXAM_USD, leftUsd * PIECE_EXAM_SHARE);
  const capUsd = Math.min(leftUsd, shareUsd);
  const startSpentUsd = budget.readSpentUsd();

  function readSpentUsd(): number {
    const spent = budget.readSpentUsd() - startSpentUsd;

    return Math.max(0, spent);
  }

  function readLeftUsd(): number {
    const spent = readSpentUsd();
    const pieceLeft = Math.max(0, capUsd - spent);
    const runLeft = budget.readLeftUsd();

    return Math.min(runLeft, pieceLeft);
  }

  function isSpent(): boolean {
    return budget.isSpent() || readSpentUsd() >= capUsd;
  }

  return Option.some({ isSpent, readLeftUsd, readSpentUsd });
}

/**
 * Caps this piece's exam queue when other pieces remain and the run has a finite budget, so one large piece cannot
 * spend every dollar on sharpening and starve its own find/fix steps or later pieces.
 */
function buildExamPorts({ context, hasMorePieces }: BuildExamPortsInput): Ports {
  const ports = context.state.readPorts(context.ports);

  if (!hasMorePieces || Option.isNone(ports.models)) {
    return ports;
  }

  const pieceBudget = buildPieceBudget({ budget: ports.models.value.budget });

  if (Option.isNone(pieceBudget)) {
    return ports;
  }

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

  const ports = buildExamPorts({ context, hasMorePieces });
  const events: readonly Event[] = await runContractExam({ contract: current, feedback: [], ids, listedFirst: [], ports, shouldSharpen: true });
  const split = splitReportedFailures({ contract: current, events });

  context.state.keepReported({ candidates: split.candidates });

  const sharpened = keepExamEvents({ context, contract: current, events: split.events });

  return Result.succeed(sharpened);
}
