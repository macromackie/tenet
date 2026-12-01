/** The schema of a clause rewrite's submission. */

import { Schema } from 'effect';

const ReplaceAction = Schema.Literal('replace');
const DropAction = Schema.Literal('drop');
const Replace = Schema.Struct({ action: ReplaceAction, sentence: Schema.String });
const Drop = Schema.Struct({ action: DropAction });

/** What a clause rewrite submits: a new sentence that today's code satisfies, or `drop`. */
export const RewriteSubmission = Schema.Union([Drop, Replace]);

/** What a clause rewrite submits. */
export type RewriteSubmission = typeof RewriteSubmission.Type;
