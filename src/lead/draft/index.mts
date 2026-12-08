/** Drafting: one contract for each piece, from its own source and the contracts of what it imports. */

export { composeContract } from './compose-contract.mts';
export { composeContracts } from './compose-contracts.mts';
export { checkSentence } from './check-sentence.mts';
export { FIXED_SUITE_NAME, FIXED_SURFACE_NAME, MAX_LISTED_NAMES, RESERVED_NAMES } from './constants.mts';
export { renderClause } from './render-clause.mts';
export { renderContract } from './render-contract.mts';
export type { ComposeContractInput, Composed, ComposeOutcome, DraftPiece } from './types.mts';
