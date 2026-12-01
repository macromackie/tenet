/** The submit tool of a draft job: its JSON Schema for the model, and the schema the lead decodes with. */

import { Schema } from 'effect';
import { Kind } from '../../protocol/index.mts';

const STRING = { type: 'string' } as const;

const CLAUSE = {
  additionalProperties: false,
  properties: {
    from: { description: 'For derived: the evidence, in a few words. Empty for observed.', type: 'string' },
    prose: { description: 'Optional reasons or examples. Empty when there are none.', type: 'string' },
    sentence: { description: 'One checkable sentence of at most 200 characters, ending with a full stop.', type: 'string' },
    source: { enum: ['derived', 'observed'], type: 'string' },
  },
  required: ['from', 'prose', 'sentence', 'source'],
  type: 'object',
} as const;

/** The JSON Schema of the draft submit tool. */
export const DRAFT_PARAMETERS = {
  additionalProperties: false,
  properties: {
    clauses: { items: CLAUSE, type: 'array' },
    description: { description: 'One line: what the contract keeps true.', type: 'string' },
    governs: { description: 'Globs of exactly this piece, relative to the scope.', items: STRING, type: 'array' },
    kind: { enum: ['boundary', 'function', 'machine', 'package'], type: 'string' },
    name: { description: 'Lower-case kebab name, at most 64 characters.', type: 'string' },
    title: { description: 'A short heading.', type: 'string' },
  },
  required: ['clauses', 'description', 'governs', 'kind', 'name', 'title'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const SubmittedClause = Schema.Struct({
  from: Schema.String,
  prose: Schema.String,
  sentence: Schema.String,
  source: Schema.String,
});

/** What a draft job submits. The source is checked by the lead, so a stated clause gets a clear refusal. */
export const DraftAnswer = Schema.Struct({
  clauses: Schema.Array(SubmittedClause),
  description: Schema.String,
  governs: Schema.Array(Schema.String),
  kind: Kind,
  name: Schema.String,
  title: Schema.String,
});
