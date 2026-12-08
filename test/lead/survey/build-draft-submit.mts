/** Builds a scripted call of the draft submit tool. */

import type { ScriptStep } from './scripted-model.mts';

/** One clause as a test writes it: sentence, source and evidence. */
type ClauseSpec = readonly [string, string, string];

/** Input of `buildDraftSubmit`. */
type BuildDraftSubmitInput = {
  readonly clauses: readonly ClauseSpec[];
  readonly governs: readonly string[];
  readonly kind: string;
  readonly name: string;
};

/** A draft submission with a title and description made from the name, and no prose. */
export function buildDraftSubmit({ clauses, governs, kind, name }: BuildDraftSubmitInput): ScriptStep {
  const submitted = clauses.map(([sentence, source, from]) => ({ from, prose: '', sentence, source }));
  const description = `What must stay true of ${name}.`;

  return { arguments: { clauses: submitted, description, governs, kind, name, title: name }, tool: 'submit' };
}
