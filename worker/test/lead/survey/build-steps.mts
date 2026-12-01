/** Builders of scripted survey submissions. */

import type { ScriptStep } from './scripted-model.mts';

/** One piece as a test writes it: path, kind and import paths. */
export type PieceSpec = readonly [string, string, readonly string[]];

/** Input of `buildSurveySubmit`. */
export type BuildSurveySubmitInput = { readonly notCode: readonly string[]; readonly pieces: readonly PieceSpec[] };

/** A call of the survey submit tool with the given pieces, each with no reason and no split. */
export function buildSurveySubmit({ notCode, pieces }: BuildSurveySubmitInput): ScriptStep {
  const submitted = pieces.map(([path, kind, imports]) => ({ imports, kind, path, reason: '', split: [] }));

  return { arguments: { not_code: notCode, pieces: submitted }, tool: 'submit' };
}
