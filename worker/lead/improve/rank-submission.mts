/** The schema of the ranking job's submission. */

import { Schema } from 'effect';

const Paths = Schema.Array(Schema.String);

/** What the ranking job submits: the paths, most likely to hold a bug first. */
export const RankSubmission = Schema.Struct({ order: Paths });

/** What the ranking job submits. */
export type RankSubmission = typeof RankSubmission.Type;
