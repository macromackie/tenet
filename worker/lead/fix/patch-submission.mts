/** The schema of a patch job's submission. */

import { Schema } from 'effect';
import { Edit } from '../../protocol/index.mts';

const Edits = Schema.Array(Edit);

/** What a patch job submits: edits in the edit shape of a case, with paths from the project root, and a one-line summary. */
export const PatchSubmission = Schema.Struct({ edits: Edits, summary: Schema.String });

/** What a patch job submits. */
export type PatchSubmission = typeof PatchSubmission.Type;
