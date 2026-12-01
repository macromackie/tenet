/** The work of `improve`: one round on each piece, weakest first, until the budget is spent or the job is cancelled. */
import { Option, Result } from 'effect';
import { runImprovement, type OnRoundInput, type Sorted } from '../../../lead/index.mts';
import type { JobError, Request } from '../../../protocol/index.mts';
import { listRunContracts } from '../list-run-contracts.mts';
import type { LeadWorkInput } from '../open-lead-job.mts';
import { sortNamedPaths } from '../sort-named-paths.mts';
import { buildImproveSteps } from './build-improve-steps.mts';
import { FunnelReport } from './funnel-report.mts';
import { LoopState } from './loop-state.mts';
import { readLoopPieces } from './read-loop-pieces.mts';

/** Input of `runWeakestImprovement`. */
type RunWeakestImprovementInput = LeadWorkInput & { readonly request: Request<'improve'> };

/** Input of `runRounds`. */
type RunRoundsInput = RunWeakestImprovementInput & { readonly sorted: Sorted };

/** Ranks the pieces and runs the rounds, then reports them. */
async function runRounds({ home, lead, models, ports, request, sorted }: RunRoundsInput): Promise<void> {
  const { files, paths } = request.payload;
  const contracts = await listRunContracts({ contracts: request.contracts, files, home, ports });
  const state = new LoopState({ contracts, models });
  const pieces = await readLoopPieces({ contracts: request.contracts, order: sorted.order, paths, root: ports.root });
  const steps = buildImproveSteps({ context: { files, home, lead, order: sorted.order, ports, state } });

  function hasBudget(): boolean {
    return !models.budget.isSpent();
  }

  const funnel = new FunnelReport({ emit: ports.emit, signal: ports.signal });

  function onRound({ rounds }: OnRoundInput): void {
    funnel.keep({ rounds });
  }

  const report = await runImprovement({ hasBudget, model: lead.model, onRound, pieces, runAgent: lead.runAgent, signal: ports.signal, steps });

  funnel.end(report);
}

/**
 * Sorts the named paths into pieces, which emits a `piece` event each, then ranks the pieces with no contract and the
 * contracts under the paths weakest first, and runs one round on each in that order: draft or keep its contract,
 * sharpen and examine, find, judge, fix. It stops before a round once the budget is spent or the job is cancelled. A
 * round that fails gets a `progress` event. The funnel is the one `funnel` event, emitted last, or at once when the
 * job is cancelled, with the rounds finished by then.
 */
export async function runWeakestImprovement(input: RunWeakestImprovementInput): Promise<Option.Option<JobError>> {
  const sorted = await sortNamedPaths(input);

  if (Result.isFailure(sorted)) {
    return Option.some(sorted.failure);
  }

  await runRounds({ ...input, sorted: sorted.success });

  return Option.none();
}
