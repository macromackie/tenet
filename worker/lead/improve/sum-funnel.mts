import { EMPTY_TALLY } from './constants.mts';
import type { Funnel, Round } from './types.mts';

/** Input of `sumFunnel`. */
type SumFunnelInput = { readonly rounds: readonly Round[] };

/** The run's funnel: every round is a piece visited, and the rest are the rounds' counts summed. */
export function sumFunnel({ rounds }: SumFunnelInput): Funnel {
  let funnel: Funnel = { ...EMPTY_TALLY, piecesVisited: rounds.length };

  for (const { tally } of rounds) {
    funnel = {
      bugsConfirmed: funnel.bugsConfirmed + tally.bugsConfirmed,
      candidates: funnel.candidates + tally.candidates,
      clausesPassed: funnel.clausesPassed + tally.clausesPassed,
      fixesKept: funnel.fixesKept + tally.fixesKept,
      piecesVisited: funnel.piecesVisited,
    };
  }

  return funnel;
}
