/**
 * Read comments as text: each comment's lines without their markers, and runs of `//` comments
 * on adjacent lines grouped into one comment, as a reader sees them.
 */

/**
 * One line of comment text, without `//`, `///`, `//!`, `/*` or a leading `*`, and trimmed.
 * `offset` is where the text starts in the source.
 * @typedef {{ readonly offset: number, readonly text: string }} CommentLine
 */

/**
 * One comment as a reader sees it: a block comment, or a run of line comments of one kind on
 * adjacent lines with no code between them. `doc` is as on the tokens.
 * @typedef {{ readonly doc: '' | 'inner' | 'outer', readonly lines: readonly CommentLine[], readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} Comment
 */

/** @typedef {{ readonly source: import('./read-source.mjs').Source }} ReadCommentsInput */

const MARKER = /^(?:\/\/[/!]?|\/\*[*!]?)/u;

/**
 * The text lines of one comment token.
 * @param {{ token: import('./tokenize-source.mjs').Token }} input
 * @returns {readonly CommentLine[]}
 */
export function readCommentLines({ token }) {
  const { start, value } = token;
  const marker = MARKER.exec(value)?.[0] ?? '';
  const body = value.startsWith('/*') ? value.slice(0, -2) : value;
  const lines = [];
  let offset = start;

  for (const [index, raw] of body.split('\n').entries()) {
    const skipped = index === 0 ? marker.length : (/^\s*\*?(?!\/)/u.exec(raw)?.[0].length ?? 0);
    const rest = raw.slice(skipped);
    const lead = rest.length - rest.trimStart().length;

    lines.push({ offset: offset + skipped + lead, text: rest.trim() });
    offset += raw.length + 1;
  }

  return lines;
}

/**
 * Every comment of a source, with adjacent line comments of one kind grouped. A shebang line is
 * not a comment.
 * @param {ReadCommentsInput} input The source.
 * @returns {readonly Comment[]}
 */
export function readComments({ source }) {
  const { text, tokens } = source;
  /** @type {{ doc: '' | 'inner' | 'outer', lines: CommentLine[], tokens: import('./tokenize-source.mjs').Token[] }[]} */
  const comments = [];
  let previous;

  for (const token of tokens) {
    const line = token.kind === 'comment' && token.value.startsWith('//');
    const last = comments.at(-1);
    const between = previous === undefined ? '' : text.slice(previous.end, token.start);
    const joins = line && last !== undefined && previous?.kind === 'comment' && previous.value.startsWith('//') && last.doc === token.doc && /^[ \t]*\r?\n[ \t]*$/u.test(between);

    if (joins) {
      last.lines.push(...readCommentLines({ token }));
      last.tokens.push(token);
    } else if (token.kind === 'comment' && !token.value.startsWith('#!')) {
      comments.push({ doc: token.doc, lines: [...readCommentLines({ token })], tokens: [token] });
    }

    previous = token;
  }

  return comments;
}
