/** The docstrings of one source, shared by the checks of this contract. */
import { findDefinitions, readStringBody } from './lib/index.mjs';

/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

/**
 * One docstring: the kind of block it opens, the statement of its `def` or `class`, its text
 * with escapes as written, and the offset of its first token.
 * @typedef {{ readonly definition: Statement | undefined, readonly kind: 'class' | 'def' | 'module', readonly offset: number, readonly text: string }} Docstring
 */

/**
 * Read the docstring that opens a block, if its first statement is a plain string.
 * @param {{ block: readonly Statement[], code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {{ offset: number, text: string } | undefined}
 */
function readOpening({ block, code }) {
  const first = block[0];

  if (first === undefined || first.compound || first.keyword !== '' || first.to <= first.from) {
    return undefined;
  }

  const tokens = code.slice(first.from, first.to);

  if (!tokens.every((token) => token.kind === 'string' && !(token.prefix ?? '').includes('f') && !(token.prefix ?? '').includes('b'))) {
    return undefined;
  }

  return { offset: tokens[0]?.start ?? 0, text: tokens.map((token) => readStringBody({ token })).join('') };
}

/**
 * Every docstring of a source: the module's and those of its classes and functions.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Docstring[]}
 */
export function readDocstrings({ source }) {
  const found = [];
  const module = readOpening({ block: source.statements, code: source.code });

  if (module !== undefined) {
    found.push({ ...module, definition: undefined, kind: 'module' });
  }

  for (const definition of findDefinitions({ source })) {
    const opening = readOpening({ block: definition.statement.body, code: source.code });

    if (opening !== undefined) {
      found.push({ ...opening, definition: definition.statement, kind: definition.kind });
    }
  }

  return found;
}
