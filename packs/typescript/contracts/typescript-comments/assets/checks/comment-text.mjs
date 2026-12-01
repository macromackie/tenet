/** The comments of a source, split into lines of plain text with the offset of each line. */

/** A comment that a tool reads, such as `eslint-disable` or `ast-grep-ignore`, and that is not prose. */
export const DIRECTIVE = /^(?:ast-grep|c8|cspell|deno-lint|eslint|biome|istanbul|jscpd|noinspection|oxfmt|oxlint|prettier|region|endregion|sourceMappingURL|spell-checker|tenet|ts-|v8|vite-ignore|webpack|[a-z]+(?:-[a-z]+)*-(?:disable|ignore))/u;

/**
 * One line of a comment: its text without the comment marks, and the offset of that text.
 * @typedef {{ readonly offset: number, readonly text: string }} CommentLine
 */

/**
 * One comment. `kind` is `doc` for a JSDoc block, `block` for any other block and `line` for `//`. `leading` is
 * false for a `//` comment that continues the `//` comment on the line above it.
 * @typedef {{ readonly kind: 'block' | 'doc' | 'line', readonly leading: boolean, readonly lines: readonly CommentLine[], readonly start: number }} Comment
 */

/**
 * Read every comment of a source except a shebang line.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Comment[]}
 */
export function readComments({ source }) {
  const { text, tokens } = source;
  const comments = [];
  let previousLine;

  for (const token of tokens.filter((entry) => entry.kind === 'comment' && !entry.value.startsWith('#!'))) {
    const before = text.slice(text.lastIndexOf('\n', token.start - 1) + 1, token.start);
    const standalone = before.trim() === '';
    const lineNumber = text.slice(0, token.start).split('\n').length;

    if (token.value.startsWith('//')) {
      const leading = !(standalone && previousLine === lineNumber - 1);
      const body = token.value.slice(2);
      const lead = body.length - body.trimStart().length;

      comments.push({ kind: 'line', leading, lines: [{ offset: token.start + 2 + lead, text: body.trim() }], start: token.start });
      previousLine = standalone ? lineNumber : undefined;
    } else {
      comments.push({ kind: token.value.startsWith('/**') && token.value !== '/**/' ? 'doc' : 'block', leading: true, lines: readBlockLines({ token }), start: token.start });
      previousLine = undefined;
    }
  }

  return comments;
}

/**
 * The lines of a block comment, without the opening and closing marks and the leading `*`.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {readonly CommentLine[]}
 */
function readBlockLines({ token }) {
  const marks = token.value.startsWith('/**') && token.value.length > 4 ? 3 : 2;
  const inner = token.value.slice(marks, Math.max(marks, token.value.length - 2));
  const lines = [];
  let offset = token.start + marks;

  for (const raw of inner.split('\n')) {
    const stripped = raw.replace(/^\s*\*?/u, '');
    const lead = raw.length - raw.replace(/^\s*\*?\s*/u, '').length;

    lines.push({ offset: offset + lead, text: stripped.trim() });
    offset += raw.length + 1;
  }

  return lines;
}
