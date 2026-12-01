/** What the survey jobs found so far, what they cost, and which folders became one piece. */

import type { Option } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import type { Surveyed } from './resolve-imports.mts';
import type { Batch } from './types.mts';

/** Input of `isCovered`. */
type IsCoveredInput = { readonly batch: Batch };

/** Input of `recordBatch`. `found` are the pieces the batch's job submitted. */
type RecordBatchInput = { readonly batch: Batch; readonly found: readonly Surveyed[] };

/** Input of `addCost`. */
type AddCostInput = { readonly usd: number };

/** Input of `readRun`. */
type ReadRunInput = { readonly failure: Option.Option<AgentFailure> };

/** What the survey jobs found, what they cost, and the failure that stopped them early. */
export type SurveyRun = {
  readonly costUsd: number;
  readonly failure: Option.Option<AgentFailure>;
  readonly surveyed: readonly Surveyed[];
};

/** The running record of a survey. */
export class SurveyLedger {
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
