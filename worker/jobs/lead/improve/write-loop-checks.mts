/** The sharpen step of an `improve` round. */
import { Result } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import { splitReportedFailures } from '../../../lead/index.mts';
import { type Contract, type Event, isPackOwned } from '../../../protocol/index.mts';
import { runContractExam } from '../../exam/index.mts';
import { keepExamEvents } from './keep-exam-events.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `writeLoopChecks`. */
type WriteLoopChecksInput = { readonly context: LoopContext; readonly contract: Contract };

/** Input of `listWeakClauses`. */
type ListWeakClausesInput = { readonly contract: Contract };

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

/**
 * Has the contract's keeper sharpen its weak clauses, and has the gate examine what it wrote. It runs the `examine`
 * job's own pipeline with sharpening on, so the keeper call and the bound on sharpen rounds per clause are that job's.
 * The gate examines a sharpen in the same pass, because a check the keeper writes counts only once examined. The step
 * emits the exam events and keeps the receipts they leave for the rest of the run. A clause the keeper reports failing
 * on today's code is held as a candidate for the find step instead of a question. A synced pack contract that the
 * project has not edited is never sharpened, because sync owns its checks.
 */
export async function writeLoopChecks({ context, contract }: WriteLoopChecksInput): Promise<Result.Result<Contract, string>> {
  const current = context.state.readContract(contract);
  const ids = listWeakClauses({ contract: current });

  if (isPackOwned({ contract: current }) || ids.length === 0) {
    return Result.succeed(current);
  }

  const ports = context.state.readPorts(context.ports);
  const events: readonly Event[] = await runContractExam({ contract: current, feedback: [], ids, listedFirst: [], ports, shouldSharpen: true });
  const split = splitReportedFailures({ contract: current, events });

  context.state.keepReported({ candidates: split.candidates });

  const sharpened = keepExamEvents({ context, contract: current, events: split.events });

  return Result.succeed(sharpened);
}
