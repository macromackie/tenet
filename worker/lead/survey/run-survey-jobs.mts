/** Runs the survey jobs one folder batch at a time, and emits each accepted piece. */

import { Option } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import { buildSurveyed } from './build-surveyed.mts';
import { emitPieces } from './emit-pieces.mts';
import { runSurveyJob, type RunSurveyJobInput } from './run-survey-job.mts';
import { SurveyLedger, type SurveyRun } from './survey-ledger.mts';
import type { Batch } from './types.mts';

/** Input of `runSurveyJobs`. */
type RunSurveyJobsInput = Omit<RunSurveyJobInput, 'batch'> & { readonly batches: readonly Batch[] };

type ScanBatchInput = RunSurveyJobInput & { readonly ledger: SurveyLedger };

/** Surveys one batch and emits its pieces. Returns the failure that stops the run. */
async function scanBatch(input: ScanBatchInput): Promise<Option.Option<AgentFailure>> {
  const { batch, index, ledger, ports } = input;
  const outcome = await runSurveyJob(input);

  ledger.addCost({ usd: outcome.costUsd });

  if ('failed' in outcome) {
    return Option.some(outcome.failed);
  }

  const found = buildSurveyed({ answer: outcome.accepted, batch, index });
  const pieces = found.map((entry) => entry.piece);

  emitPieces({ emit: ports.emit, pieces });
  ledger.recordBatch({ batch, found });

  return Option.none();
}

/** Runs every batch not covered by a folder piece. Stops at the first agent failure, such as a spent budget. */
export async function runSurveyJobs({ batches, ...rest }: RunSurveyJobsInput): Promise<SurveyRun> {
  const ledger = new SurveyLedger();

  for (const batch of batches) {
    if (ledger.isCovered({ batch })) {
      continue;
    }

    // oxlint-disable-next-line no-await-in-loop -- Batches run one at a time, so a shallow folder that becomes one piece can skip the batches under it.
    const stop = await scanBatch({ ...rest, batch, ledger });

    if (Option.isSome(stop)) {
      return ledger.readRun({ failure: stop });
    }
  }

  const failure = Option.none<AgentFailure>();

  return ledger.readRun({ failure });
}
