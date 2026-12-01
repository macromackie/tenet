/** Find each `if`, `for`, `while`, `loop`, `match` or `return` statement that touches a neighboring statement with no blank line between. */
import { listBlocks, splitStatements } from './blocks.mjs';
import { runCheck } from './lib/index.mjs';

const FLOW = new Set(['for', 'if', 'loop', 'match', 'return', 'while']);

/**
 * The control-flow statements of one source that lack a blank line to a neighbor.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, tokens } = source;
  const comments = tokens.filter((token) => token.kind === 'comment');
  const violations = [];

  /**
   * Tell whether the text between two code tokens holds a blank line, counting the gaps around comments.
   * @param {{ from: number, to: number }} input Offsets of the end of the first token and the start of the second.
   * @returns {boolean}
   */
  const hasBlankLine = ({ from, to }) => {
    const between = comments.filter((comment) => comment.start >= from && comment.end <= to);
    const edges = [from, ...between.flatMap((comment) => [comment.start, comment.end]), to];

    for (let index = 0; index < edges.length; index += 2) {
      if (source.text.slice(edges[index], edges[index + 1]).split('\n').length > 2) {
        return true;
      }
    }

    return false;
  };

  for (const open of listBlocks({ source })) {
    const statements = splitStatements({ open, source });

    for (const [index, statement] of statements.entries()) {
      const next = statements[index + 1];
      const flows = FLOW.has(code[statement.head]?.value ?? '') || FLOW.has(code[next?.head ?? -1]?.value ?? '');

      if (next !== undefined && flows && !hasBlankLine({ from: code[statement.last]?.end ?? 0, to: code[next.first]?.start ?? 0 })) {
        const word = FLOW.has(code[next.head]?.value ?? '') && !FLOW.has(code[statement.head]?.value ?? '') ? code[next.head] : code[statement.head];

        violations.push({ label: `no blank line between this statement and the \`${word?.value}\` statement next to it`, offset: code[next.first]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
