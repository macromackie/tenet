/** Builds a scripted call of the place submit tool. */

import type { ScriptStep } from '../survey/index.mts';

/** Input of `buildPlaceSubmit`. Fields left out are empty. */
export type BuildPlaceSubmitInput = {
  readonly action: string;
  readonly clause?: string;
  readonly contract?: string;
  readonly contradicts?: readonly string[];
};

/** A place decision with a one-line reason. */
export function buildPlaceSubmit({ action, clause = '', contract = '', contradicts = [] }: BuildPlaceSubmitInput): ScriptStep {
  return { arguments: { action, clause, contract, contradicts, reason: 'It fits this contract best.' }, tool: 'submit' };
}
