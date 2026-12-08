/** Builds the outcome of an agent job that submitted. */

import type { AgentOutcome } from 'tenet/protocol';

/** Input of `buildSubmitted`. */
type BuildSubmittedInput = { readonly submitted: unknown };

/** An outcome that submitted `submitted` after one turn, for one cent. */
export function buildSubmitted({ submitted }: BuildSubmittedInput): AgentOutcome {
  return { costUsd: 0.01, submitted, turns: 1 };
}
