/** Drafts one contract for each piece, leaves of the import graph first. */

import { Option } from 'effect';
import type { AgentFailure, DraftClause } from '../../protocol/index.mts';
import type { KindPiece } from '../survey/index.mts';
import { composeContract } from './compose-contract.mts';
import type { ComposeContractInput, Composed, ComposeOutcome } from './types.mts';

/** Input of `composeContracts`. `order` is the survey's order, leaves first. */
type ComposeContractsInput = Omit<ComposeContractInput, 'drafted' | 'piece' | 'required'> & {
  readonly order: readonly KindPiece[];
};

/** Every contract drafted, what it cost, and the agent failure that stopped the run early. */
type ComposedAll = {
  readonly composed: readonly Composed[];
  readonly costUsd: number;
  readonly failure: Option.Option<AgentFailure>;
};

type ComposeNextInput = {
  readonly composed: readonly Composed[];
  readonly piece: KindPiece;
  readonly rest: Omit<ComposeContractsInput, 'order'>;
};

/** Drafts the next piece, with the contracts drafted so far. */
async function composeNext({ composed, piece, rest }: ComposeNextInput): Promise<ComposeOutcome> {
  const drafted = composed.map((entry) => entry.contract);
  const kind = Option.some(piece.kind);
  const required = Option.none<DraftClause>();

  return await composeContract({ ...rest, drafted, piece: { ...piece, kind }, required });
}

/**
 * Drafts the pieces one at a time in order, so each draft sees the contracts of the pieces it imports. Stops at the
 * first agent failure, such as a spent budget, and keeps what it drafted.
 */
export async function composeContracts({ order, ...rest }: ComposeContractsInput): Promise<ComposedAll> {
  const composed: Composed[] = [];
  let spent = 0;

  for (const piece of order) {
    // oxlint-disable-next-line no-await-in-loop -- Pieces are drafted in order, so a piece's prompt holds the contracts drafted for its imports.
    const outcome = await composeNext({ composed, piece, rest });

    spent += outcome.costUsd;

    if ('failed' in outcome) {
      return { composed, costUsd: spent, failure: Option.some(outcome.failed) };
    }

    composed.push(outcome.composed);
  }

  const none = Option.none<AgentFailure>();

  return { composed, costUsd: spent, failure: none };
}
