/** The arguments of the `submit_cases` tool: its JSON Schema for the model and its decoder for the examiner. */

import { Schema } from 'effect';
import { Edit } from '../protocol/index.mts';

/** The name of the submit tool of the case writer. */
export const CASES_TOOL = 'submit_cases';

/** The fewest cases an exam can hold: one that must hold, one bug and one rewrite. */
const MIN_CASES = 3;

/** A case name: lower-case words joined by `-`. */
const CASE_NAME_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

const EDIT_PARAMETERS = {
  additionalProperties: false,
  properties: {
    find: {
      description: 'Text copied exactly from the file today. It must occur once, or set line or occurrence. Empty to add a new file whose whole text is replace.',
      type: 'string',
    },
    line: { description: 'Optional. The 1-based line where the wanted match starts, when find occurs more than once.', minimum: 1, type: 'integer' },
    occurrence: { description: 'Optional. Which match to use, counted from 1, when find occurs more than once.', minimum: 1, type: 'integer' },
    path: { description: 'A path from the project root: a governed file as listed in the message, or a new file under the scope that a governs glob matches.', type: 'string' },
    replace: { description: 'The text that takes the place of find, or the whole text of a new file.', type: 'string' },
  },
  required: ['path', 'find', 'replace'],
  type: 'object',
} as const;

const CASE_PARAMETERS = {
  additionalProperties: false,
  properties: {
    edits: {
      description: 'Replacements applied in order to the code as it is today. An empty list means the code as it is.',
      items: EDIT_PARAMETERS,
      type: 'array',
    },
    kind: {
      description: 'good: correct code. bug: code that breaks the clause. rewrite: the same behavior in another shape. fix: a repair of a violation present today.',
      enum: ['bug', 'fix', 'good', 'rewrite'],
      type: 'string',
    },
    name: { description: 'A short lower-case kebab name, unique in this submission, that says what the case does.', pattern: CASE_NAME_PATTERN, type: 'string' },
    why: { description: 'One sentence, ending with a full stop, that says why the case keeps or breaks the clause.', minLength: 1, type: 'string' },
  },
  required: ['name', 'kind', 'why', 'edits'],
  type: 'object',
} as const;

/** The JSON Schema of the arguments of `submit_cases`. */
export const CASES_PARAMETERS = {
  additionalProperties: false,
  properties: {
    cases: { description: 'Every case of the exam for this clause.', items: CASE_PARAMETERS, minItems: MIN_CASES, type: 'array' },
  },
  required: ['cases'],
  type: 'object',
} as const;

const Edits = Schema.Array(Edit);

const CaseKind = Schema.Literals(['bug', 'fix', 'good', 'rewrite']);

/** One case as the model submits it. Edit paths are relative to the project root. */
export const SubmittedCase = Schema.Struct({
  edits: Edits,
  kind: CaseKind,
  name: Schema.String,
  why: Schema.String,
});

/** One case as the model submits it. Edit paths are relative to the project root. */
export type SubmittedCase = typeof SubmittedCase.Type;

const SubmittedCases = Schema.Array(SubmittedCase);

/** The arguments of `submit_cases`. */
const CasesSubmission = Schema.Struct({ cases: SubmittedCases });

/** Decodes the arguments of `submit_cases` into a `Result`, refusing any unknown field. */
export const decodeCasesSubmission = Schema.decodeUnknownResult(CasesSubmission, { onExcessProperty: 'error' });
