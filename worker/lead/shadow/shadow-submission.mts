/** The schema of a shadow job's submission. */

import { Schema } from 'effect';

/** What a shadow job submits: the clean module, and a module that generates inputs from a seed. */
export const ShadowSubmission = Schema.Struct({ code: Schema.String, inputs: Schema.String });

/** What a shadow job submits. */
export type ShadowSubmission = typeof ShadowSubmission.Type;
