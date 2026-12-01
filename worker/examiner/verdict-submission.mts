/** The arguments of the `submit_verdict` tool: its JSON Schema for the model and its decoder for the examiner. */

import { Schema } from 'effect';

/** The name of the submit tool of the second reader. */
export const VERDICT_TOOL = 'submit_verdict';

/** The JSON Schema of the arguments of `submit_verdict`. */
export const VERDICT_PARAMETERS = {
  additionalProperties: false,
  properties: {
    verdict: {
      description: 'bug: the code breaks what the clause\'s source asks for. intended: the code is right and the clause is wrong or too broad. unclear: the evidence does not settle it.',
      enum: ['bug', 'intended', 'unclear'],
      type: 'string',
    },
    why: {
      description: 'One or two sentences that name the evidence that decided the verdict: a file and line, a test, or a doc sentence.',
      minLength: 1,
      type: 'string',
    },
  },
  required: ['verdict', 'why'],
  type: 'object',
} as const;

const VerdictKind = Schema.Literals(['bug', 'intended', 'unclear']);

/** The arguments of `submit_verdict`. */
const VerdictSubmission = Schema.Struct({ verdict: VerdictKind, why: Schema.String });

/** Decodes the arguments of `submit_verdict` into a `Result`, refusing any unknown field. */
export const decodeVerdictSubmission = Schema.decodeUnknownResult(VerdictSubmission, { onExcessProperty: 'error' });
