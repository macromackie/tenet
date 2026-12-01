/** The survey: sorts the project's code into pieces and orders them from the leaves of the import graph upward. */

import { countFolders } from './count-folders.mts';
import { emitPieces } from './emit-pieces.mts';
import { orderPieces } from './order-pieces.mts';
import { buildPathIndex } from './paths/index.mts';
import { planBatches } from './plan-batches.mts';
import { readSizes } from './read-sizes.mts';
import { resolveImports } from './resolve-imports.mts';
import { runSurveyJobs } from './run-survey-jobs.mts';
import { selectCandidates } from './select-candidates.mts';
import type { Sorted, SortPiecesInput } from './types.mts';

/**
 * Surveys the files the person named, folder by folder, in bounded agent jobs. Code an existing contract governs keeps
 * that contract and is not surveyed. Emits one `piece` event per piece, exempt pieces first.
 */
export async function sortPieces({ contracts, emit, exempt, files, model, paths, root, runAgent, tools }: SortPiecesInput): Promise<Sorted> {
  const { exempted, surveyed } = selectCandidates({ contracts, exempt, files, paths });

  emitPieces({ emit, pieces: exempted });

  const sized = await readSizes({ files: surveyed, root });
  const index = buildPathIndex({ files });
  const batches = planBatches({ files: sized });
  const folders = countFolders({ files: surveyed });
  const run = await runSurveyJobs({ batches, folders, index, ports: { emit, model, runAgent, tools }, root });
  const pieces = resolveImports({ contracts, index, surveyed: run.surveyed });
  const order = orderPieces({ pieces });

  return { costUsd: run.costUsd, failure: run.failure, order, pieces: [...exempted, ...pieces] };
}
