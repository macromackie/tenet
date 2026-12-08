/** Runs the survey jobs one folder batch at a time, and emits each accepted piece. */

import { Option } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import { CONTRACTS_FOLDER } from './constants.mts';
import { emitPieces } from './emit-pieces.mts';
import type { PathIndex } from './paths/index.mts';
import type { Surveyed } from './resolve-imports.mts';
import { runSurveyJob, type RunSurveyJobInput } from './run-survey-job.mts';
import type { Batch, SubmittedPiece, SurveySubmission } from './types.mts';

/** Input of `runSurveyJobs`. */
type RunSurveyJobsInput = Omit<RunSurveyJobInput, 'batch'> & { readonly batches: readonly Batch[] };

type IsCoveredInput = { readonly batch: Batch };
type RecordBatchInput = { readonly batch: Batch; readonly found: readonly Surveyed[] };
type AddCostInput = { readonly usd: number };
type ReadRunInput = { readonly failure: Option.Option<AgentFailure> };
type BuildSurveyedInput = { readonly answer: SurveySubmission; readonly batch: Batch; readonly index: PathIndex };
type ReadFilesInput = { readonly batch: Batch; readonly index: PathIndex; readonly submitted: SubmittedPiece };

/** What the survey jobs found, what they cost, and the failure that stopped them early. */
type SurveyRun = {
  readonly costUsd: number;
  readonly failure: Option.Option<AgentFailure>;
  readonly surveyed: readonly Surveyed[];
};

/** The running record of a survey. */
class SurveyLedger {
  readonly #coveredFolders: string[] = [];
  readonly #state: { spentUsd: number } = { spentUsd: 0 };
  readonly #surveyed: Surveyed[] = [];

  /** Tells whether a folder that already became one piece holds this batch, so it is not surveyed. */
  isCovered({ batch }: IsCoveredInput): boolean {
    return this.#coveredFolders.some((folder) => batch.folder === folder || batch.folder.startsWith(`${folder}/`));
  }

  /** Keeps the pieces of one batch, and notes the batch's folder when it became one piece. */
  recordBatch({ batch, found }: RecordBatchInput): void {
    this.#surveyed.push(...found);

    if (found.some((entry) => entry.piece.path === batch.folder)) {
      this.#coveredFolders.push(batch.folder);
    }
  }

  /** Adds the cost of one job. */
  addCost({ usd }: AddCostInput): void {
    this.#state.spentUsd += usd;
  }

  /** The survey so far, ended by `failure` when there is one. */
  readRun({ failure }: ReadRunInput): SurveyRun {
    return { costUsd: this.#state.spentUsd, failure, surveyed: [...this.#surveyed] };
  }
}

type ScanBatchInput = RunSurveyJobInput & { readonly ledger: SurveyLedger };

/** A folder piece covers every project file under its folder, except contract files. A file piece covers itself. */
function readFiles({ batch, index, submitted }: ReadFilesInput): readonly string[] {
  if (submitted.path !== batch.folder) {
    return [submitted.path];
  }

  const under = index.folders.get(submitted.path) ?? [];

  return under.filter((path) => !path.split('/').includes(CONTRACTS_FOLDER));
}

/** Builds one surveyed piece for each submitted piece. An empty reason is no reason. */
function buildSurveyed({ answer, batch, index }: BuildSurveyedInput): readonly Surveyed[] {
  return answer.pieces.map((submitted) => {
    const files = readFiles({ batch, index, submitted });
    const trimmed = submitted.reason.trim();
    const reason = Option.liftPredicate(trimmed, (text) => text !== '');
    const { imports, kind, path, split } = submitted;

    return { imports, piece: { files, imports: [], kind, path, reason, split } };
  });
}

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
