/** The submit tool of a survey job: its JSON Schema for the model, and the schema the lead decodes with. */

import { Schema } from 'effect';
import { Kind } from '../../protocol/index.mts';

const KINDS = ['boundary', 'function', 'machine', 'package'] as const;
const STRING = { type: 'string' } as const;
const STRINGS = { items: STRING, type: 'array' } as const;

const SPLIT_PART = {
  additionalProperties: false,
  properties: { kind: { enum: KINDS, type: 'string' }, path: STRING },
  required: ['kind', 'path'],
  type: 'object',
} as const;

const PIECE = {
  additionalProperties: false,
  properties: {
    imports: { ...STRINGS, description: 'Project paths of the files or folders this piece uses from the project.' },
    kind: { enum: [...KINDS, 'mixed'], type: 'string' },
    path: { description: 'A file of this job, or the folder itself when the message allows it.', type: 'string' },
    reason: { description: 'Why this kind, when it is not obvious. Required for mixed.', type: 'string' },
    split: { description: 'For mixed only: two or more new paths, each with one kind.', items: SPLIT_PART, type: 'array' },
  },
  required: ['imports', 'kind', 'path', 'reason', 'split'],
  type: 'object',
} as const;

/** The JSON Schema of the survey submit tool. */
export const SURVEY_PARAMETERS = {
  additionalProperties: false,
  properties: {
    not_code: { ...STRINGS, description: 'Files of this job that hold no code.' },
    pieces: { items: PIECE, type: 'array' },
  },
  required: ['not_code', 'pieces'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const SplitPart = Schema.Struct({ kind: Kind, path: Schema.String });
const PieceKinds = Schema.Union([Kind, Schema.Literal('mixed')]);

const SubmittedPiece = Schema.Struct({
  imports: Schema.Array(Schema.String),
  kind: PieceKinds,
  path: Schema.String,
  reason: Schema.String,
  split: Schema.Array(SplitPart),
});

/** What a survey job submits. */
export const SurveyAnswer = Schema.Struct({
  not_code: Schema.Array(Schema.String),
  pieces: Schema.Array(SubmittedPiece),
});
