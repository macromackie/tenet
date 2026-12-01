/** Find each `unsafe` block without a `// SAFETY:` comment above it, and each `unsafe fn` without a `# Safety` doc section. */
import { findItems, locateOffset, readCommentLines, readComments, runCheck } from './lib/index.mjs';

const SAFETY_SECTION = /^#\s+Safety\s*$/u;
const STARTS = new Set([';', '{', '}']);

/**
 * The lines on which a `SAFETY:` comment ends.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<number>}
 */
function listSafetyLines({ source }) {
  const lines = new Set();

  for (const comment of readComments({ source })) {
    const last = comment.tokens.at(-1);

    if (last !== undefined && comment.lines.some(({ text }) => text.includes('SAFETY:'))) {
      lines.add(locateOffset({ offset: last.end, text: source.text }).line);
    }
  }

  return lines;
}

/**
 * The line where the statement that holds the token at `index` starts.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function readStatementLine({ index, source }) {
  let start = index;

  while (start > 0 && !STARTS.has(source.code[start - 1]?.value ?? ';')) {
    start -= 1;
  }

  return locateOffset({ offset: source.code[start]?.start ?? 0, text: source.text }).line;
}

/**
 * The unsafe blocks and functions of one source that do not explain themselves.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, text } = source;
  const safety = listSafetyLines({ source });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const block = token.value === 'unsafe' && code[index + 1]?.value === '{';
    const own = block ? locateOffset({ offset: token.start, text }).line : 0;

    if (block && !safety.has(own - 1) && !safety.has(readStatementLine({ index, source }) - 1)) {
      violations.push({ label: 'an `unsafe` block without a `// SAFETY:` comment above it', offset: token.start });
    }
  }

  for (const item of findItems({ source }).filter((found) => found.kind === 'fn' && found.qualifiers.includes('unsafe'))) {
    const documented = item.docs.some((token) => readCommentLines({ token }).some((line) => SAFETY_SECTION.test(line.text)));

    if (!documented) {
      violations.push({ label: `\`unsafe fn ${item.name}\` has no \`# Safety\` doc section`, offset: code[item.keyword]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
