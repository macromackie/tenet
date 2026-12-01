/** Turns one accepted survey submission into surveyed pieces. */

import { Option } from 'effect';
import { CONTRACTS_FOLDER } from './constants.mts';
import type { PathIndex } from './paths/index.mts';
import type { Surveyed } from './resolve-imports.mts';
import type { Batch, SubmittedPiece, SurveySubmission } from './types.mts';

/** Input of `buildSurveyed`. */
type BuildSurveyedInput = { readonly answer: SurveySubmission; readonly batch: Batch; readonly index: PathIndex };

type ReadFilesInput = { readonly batch: Batch; readonly index: PathIndex; readonly submitted: SubmittedPiece };

/** A folder piece covers every project file under its folder, except contract files. A file piece covers itself. */
function readFiles({ batch, index, submitted }: ReadFilesInput): readonly string[] {
  if (submitted.path !== batch.folder) {
    return [submitted.path];
  }

  const under = index.folders.get(submitted.path) ?? [];

  return under.filter((path) => !path.split('/').includes(CONTRACTS_FOLDER));
}

/** Builds one surveyed piece for each submitted piece. An empty reason is no reason. */
export function buildSurveyed({ answer, batch, index }: BuildSurveyedInput): readonly Surveyed[] {
  return answer.pieces.map((submitted) => {
    const files = readFiles({ batch, index, submitted });
    const trimmed = submitted.reason.trim();
    const reason = Option.liftPredicate(trimmed, (text) => text !== '');
    const { imports, kind, path, split } = submitted;

    return { imports, piece: { files, imports: [], kind, path, reason, split } };
  });
}
