/** Runs the survey jobs one folder batch at a time, and emits each accepted piece. */

import { Array as Arr, Effect, Option, Order } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import { CONTRACTS_FOLDER } from './constants.mts';
import { emitPieces } from './emit-pieces.mts';
import type { PathIndex } from './paths/index.mts';
import type { Surveyed } from './resolve-imports.mts';
import { runSurveyJob, type RunSurveyJobInput } from './run-survey-job.mts';
import type { Batch, SubmittedPiece, SurveySubmission } from './types.mts';

/** Maximum sibling folder batches surveyed concurrently at the same depth. */
const SURVEY_CONCURRENCY = 12;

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

type BatchResult = { readonly batch: Batch; readonly outcome: Awaited<ReturnType<typeof runSurveyJob>> };
type RecordWaveInput = { readonly index: PathIndex; readonly ledger: SurveyLedger; readonly ports: RunSurveyJobInput['ports']; readonly results: readonly BatchResult[] };

/** Depth of a batch's folder path: 0 for the root, 1 for top-level folders, etc. */
function readFolderDepth(folder: string): number {
  if (folder === '') {
    return 0;
  }

  return folder.split('/').length;
}

/** Groups batches into waves by folder depth while preserving their original order within each depth. */
function groupByDepth(batches: readonly Batch[]): readonly (readonly Batch[])[] {
  const depthWaves = new Map<number, readonly Batch[]>();

  for (const batch of batches) {
    const depth = readFolderDepth(batch.folder);
    const wave = depthWaves.get(depth) ?? [];

    depthWaves.set(depth, [...wave, batch]);
  }

  const rawDepths = [...depthWaves.keys()];
  const depths = Arr.sort(rawDepths, Order.Number);

  return depths.map((depth) => depthWaves.get(depth) ?? []);
}

/** Records one completed wave of sibling batches in order, returning the first failure if any. */
function recordWave({ index, ledger, ports, results }: RecordWaveInput): Option.Option<AgentFailure> {
  for (const { batch, outcome } of results) {
    ledger.addCost({ usd: outcome.costUsd });

    if ('failed' in outcome) {
      return Option.some(outcome.failed);
    }

    const found = buildSurveyed({ answer: outcome.accepted, batch, index });
    const pieces = found.map((entry) => entry.piece);

    emitPieces({ emit: ports.emit, pieces });
    ledger.recordBatch({ batch, found });
  }

  return Option.none();
}

type RunWaveInput = Omit<RunSurveyJobInput, 'batch'> & { readonly ledger: SurveyLedger; readonly wave: readonly Batch[] };

/** Runs all uncovered batches in one depth wave concurrently, then records their results in order. */
async function runWave({ ledger, wave, ...rest }: RunWaveInput): Promise<Option.Option<AgentFailure>> {
  const active = wave.filter((batch) => !ledger.isCovered({ batch }));

  if (active.length === 0) {
    return Option.none();
  }

  const concurrency = Math.min(SURVEY_CONCURRENCY, active.length);

  const running = Effect.forEach(
    active,
    (batch) => Effect.promise(async (): Promise<BatchResult> => ({ batch, outcome: await runSurveyJob({ ...rest, batch }) })),
    { concurrency },
  );

  const results = await Effect.runPromise(running);

  return recordWave({ index: rest.index, ledger, ports: rest.ports, results });
}

/** Runs every batch not covered by a folder piece, parallelizing sibling folders at the same depth. */
export async function runSurveyJobs({ batches, ...rest }: RunSurveyJobsInput): Promise<SurveyRun> {
  const ledger = new SurveyLedger();
  const waves = groupByDepth(batches);

  for (const wave of waves) {
    // oxlint-disable-next-line no-await-in-loop -- Depth waves run shallow-first so a folder piece skips its nested children.
    const stop = await runWave({ ...rest, ledger, wave });

    if (Option.isSome(stop)) {
      return ledger.readRun({ failure: stop });
    }
  }

  const failure = Option.none<AgentFailure>();

  return ledger.readRun({ failure });
}
