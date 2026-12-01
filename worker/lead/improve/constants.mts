/** Constants of `tenet improve`. */

/** The job name of the ranking job. */
export const RANK_JOB = 'rank-pieces';

/** The submit tool of the ranking job. */
export const RANK_SUBMIT_TOOL = 'submit_order';

/** The conversation of the ranking job. */
export const RANK_CONVERSATION = 'lead/improve';

/** The tier of a piece in no contract, the weakest. */
export const TIER_UNGOVERNED = 0;

/** The tier of a piece with an unverified clause. */
export const TIER_UNVERIFIED = 1;

/** The tier of a piece with a clause settled by reading. */
export const TIER_READING = 2;

/** The tier of the rest, ranked by how likely a bug is. */
export const TIER_RANKED = 3;

/** The fewest ranked pieces worth a ranking job. One piece has only one order. */
export const MIN_PIECES_TO_RANK = 2;

/** A round that counted nothing yet. */
export const EMPTY_TALLY = { bugsConfirmed: 0, candidates: 0, clausesPassed: 0, fixesKept: 0 } as const;
