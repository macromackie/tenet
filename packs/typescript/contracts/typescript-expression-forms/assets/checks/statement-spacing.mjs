/** Find each control-flow statement, `return` or `throw` that touches a neighboring statement without a blank line. */
import { findFunctions, runCheck, splitStatements } from './lib/index.mjs';

const CONTROL = new Set(['do', 'for', 'if', 'return', 'switch', 'throw', 'try', 'while']);

/**
 * Tell whether the text between two statements holds a blank line.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
function hasBlankLine({ text }) {
  return text.split('\n').slice(1, -1).some((line) => line.trim() === '');
}

/**
 * The statements of the block between `start` and `end`, and of every block nested in a
 * statement of it. Function bodies are blocks of their own and come from `findFunctions`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number>, start: number, text: string }} input
 * @returns {readonly (readonly import('./lib/split-statements.mjs').Statement[])[]}
 */
function listBlocks({ code, end, partners, start, text }) {
  const statements = splitStatements({ code, end, partners, start, text });

  return [statements, ...statements.flatMap((statement) => statement.bodies.flatMap((body) => listBlocks({ code, end: body.end, partners, start: body.start, text })))];
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const ranges = [{ end: code.length, start: 0 }];
  const violations = [];

  for (const found of findFunctions({ source })) {
    if (found.bodyClose !== -1) {
      ranges.push({ end: found.bodyClose, start: found.body + 1 });
    }
  }

  for (const range of ranges) {
    for (const statements of listBlocks({ code, end: range.end, partners, start: range.start, text })) {
      for (const [index, statement] of statements.entries()) {
        const previous = statements[index - 1];
        const head = code[statement.start];
        const touching = previous !== undefined && previous.end === statement.start;
        const isControl = (token) => token !== undefined && token.kind === 'identifier' && CONTROL.has(token.value);

        if (!touching || !(isControl(head) || isControl(code[previous.start]))) {
          continue;
        }

        const gap = text.slice(code[previous.end - 1]?.end ?? 0, head?.start ?? 0);

        if (!hasBlankLine({ text: gap })) {
          violations.push({ label: 'set this statement apart from its neighbor with one blank line', offset: head?.start ?? 0 });
        }
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
