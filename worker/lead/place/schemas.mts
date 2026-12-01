/** The submit tool of a place job: its JSON Schema for the model, and the schema the lead decodes with. */

import { Schema } from 'effect';

/** The JSON Schema of the place submit tool. */
export const PLACE_PARAMETERS = {
  additionalProperties: false,
  properties: {
    action: { enum: ['add', 'conflict', 'new', 'scope'], type: 'string' },
    clause: { description: 'For conflict: the id of the stated or pack clause it contradicts. Empty otherwise.', type: 'string' },
    contract: { description: 'For add, scope and conflict: the name of an existing contract. Empty for new.', type: 'string' },
    contradicts: {
      description: 'For add: ids of derived or observed clauses of that contract the sentence contradicts. Empty otherwise.',
      items: { type: 'string' },
      type: 'array',
    },
    reason: { description: 'One line: why this contract and this action.', type: 'string' },
  },
  required: ['action', 'clause', 'contract', 'contradicts', 'reason'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

/** What a place job submits. */
export const PlaceAnswer = Schema.Struct({
  action: Schema.Literals(['add', 'conflict', 'new', 'scope']),
  clause: Schema.String,
  contract: Schema.String,
  contradicts: Schema.Array(Schema.String),
  reason: Schema.String,
});
