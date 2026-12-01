/** Find each import below another statement, and each blank line inside the import block. */
import { readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

const BLANK_LINE = /\n[^\S\n]*\n/u;

/**
 * Tell whether a statement is a directive such as `'use client';`, which must come before the imports.
 * @param {{ statement: import('./module-statements.mjs').ModuleStatement }} input
 * @returns {boolean}
 */
function isDirective({ statement }) {
  const [first, second] = statement.tokens;

  return statement.kind === 'other' && first?.kind === 'string' && (second === undefined || second.value === ';');
}

/**
 * Tell whether an import only runs a module for its side effects, such as `import './global.css'`.
 * @param {{ statement: import('./module-statements.mjs').ModuleStatement }} input
 * @returns {boolean}
 */
function isSideEffect({ statement }) {
  return statement.tokens[1]?.kind === 'string';
}

/**
 * The misplaced imports and gaps in one source. A blank line may follow an import for side effects, which splits the
 * sorted imports in two.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const statements = readStatements({ source });
  const prologue = statements.findIndex((statement) => !isDirective({ statement }));
  const firstOther = statements.findIndex((statement, index) => statement.kind !== 'import' && index >= prologue);
  const violations = [];

  for (const [index, statement] of statements.entries()) {
    const start = statement.tokens[0]?.start ?? 0;
    const previous = statements[index - 1];

    if (statement.kind === 'import' && firstOther !== -1 && index > firstOther) {
      violations.push({ label: 'this import sits below other statements; move it into the import block at the top', offset: start });
    } else if (statement.kind === 'import' && previous?.kind === 'import' && !isSideEffect({ statement: previous }) && BLANK_LINE.test(source.text.slice(previous.tokens.at(-1)?.end, start))) {
      violations.push({ label: 'a blank line splits the import block here; keep the imports together', offset: start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
