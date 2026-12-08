/** JSON Schemas of the keeper's submissions, as the model sees them. */

const EDIT = {
  additionalProperties: false,
  properties: {
    find: { description: 'Exact text to replace.', type: 'string' },
    line: { minimum: 1, type: 'integer' },
    occurrence: { minimum: 1, type: 'integer' },
    path: { description: "Relative to the contract's scope.", type: 'string' },
    replace: { type: 'string' },
  },
  required: ['path', 'find', 'replace'],
  type: 'object',
} as const;

/** A finding: a span in a governed file, what was observed against what was expected, and an optional fix. */
export const FINDING_SCHEMA = {
  additionalProperties: false,
  properties: {
    column: { minimum: 1, type: 'integer' },
    end_column: { minimum: 1, type: 'integer' },
    end_line: { minimum: 1, type: 'integer' },
    expected: { type: 'string' },
    fix: {
      additionalProperties: false,
      properties: { edits: { items: EDIT, minItems: 1, type: 'array' }, summary: { type: 'string' } },
      required: ['summary', 'edits'],
      type: 'object',
    },
    label: { description: 'What is wrong here, in a few words.', type: 'string' },
    line: { minimum: 1, type: 'integer' },
    observed: { type: 'string' },
    path: { description: 'A governed file, relative to the project root.', type: 'string' },
  },
  required: ['path', 'line', 'label'],
  type: 'object',
} as const;

/** A check command and the files under `assets/` it needs. */
export const CHECK_SCHEMA = {
  additionalProperties: false,
  properties: {
    clause: { type: 'string' },
    files: { description: 'Paths under your assets folder, such as checks/empty-batch.sh.', items: { type: 'string' }, type: 'array' },
    run: {
      description: 'The command. `{assets}` and `{scope}` expand to your assets folder and your scope.',
      items: { type: 'string' },
      minItems: 1,
      type: 'array',
    },
  },
  required: ['clause', 'run', 'files'],
  type: 'object',
} as const;
