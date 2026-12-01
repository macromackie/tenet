/** Find each function whose block body holds more than 50 lines of code. */
import { findFunctions, indexLines, runCheck } from './lib/index.mjs';

const MAX_LINES = 50;

/**
 * The lines of a source that hold a token other than a comment.
 * @param {{ source: import('./lib/read-source.mjs').Source, lineOf: (offset: number) => number }} input
 * @returns {ReadonlySet<number>}
 */
function readCodeLines({ lineOf, source }) {
  const lines = new Set();

  for (const token of source.tokens) {
    if (token.kind === 'comment') {
      continue;
    }

    for (let line = lineOf(token.start); line <= lineOf(token.end - 1); line += 1) {
      lines.add(line);
    }
  }

  return lines;
}

/**
 * The functions with long bodies in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const lineOf = indexLines({ text: source.text });
  const codeLines = readCodeLines({ lineOf, source });
  const violations = [];

  for (const found of findFunctions({ source })) {
    const open = source.code[found.body];
    const close = source.code[found.bodyClose];

    if (found.bodyClose === -1 || open === undefined || close === undefined) {
      continue;
    }

    let count = 0;

    for (let line = lineOf(open.start) + 1; line < lineOf(close.start); line += 1) {
      count += codeLines.has(line) ? 1 : 0;
    }

    if (count > MAX_LINES) {
      const offset = source.code[found.name]?.start ?? open.start;

      violations.push({ label: `this function body holds ${count} lines of code; keep it to ${MAX_LINES} by naming its steps`, offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
