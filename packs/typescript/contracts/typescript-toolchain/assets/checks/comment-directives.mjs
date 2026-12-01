/** Read the directive that a comment token starts with, for the toolchain checks. */

/**
 * A lint directive: its keyword, the rules it names and the reason after `--`.
 * @typedef {{ readonly keyword: string, readonly reason: string, readonly rules: string }} LintDirective
 */

const LINT_DIRECTIVE = /^(?:eslint|oxlint)-disable(?:-next-line|-line)?(?=\s|$)/u;
const REASON_MARK = /\s-{2,}(?:\s|$)/u;

/**
 * The text of a comment without its markers and without the `*` that starts each line of a block comment.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {string}
 */
export function readCommentBody({ token }) {
  if (token.value.startsWith('//')) {
    return token.value.slice(2).trim();
  }

  return token.value
    .slice(2, -2)
    .split('\n')
    .map((line) => line.replace(/^\s*\*?/u, ''))
    .join('\n')
    .trim();
}

/**
 * The lint directive that a comment starts with, or undefined when it starts with none.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {LintDirective | undefined}
 */
export function readLintDirective({ token }) {
  if (token.kind !== 'comment') {
    return undefined;
  }

  const body = readCommentBody({ token });
  const keyword = LINT_DIRECTIVE.exec(body)?.[0];

  if (keyword === undefined) {
    return undefined;
  }

  const rest = body.slice(keyword.length);
  const mark = REASON_MARK.exec(rest);

  if (mark === null) {
    return { keyword, reason: '', rules: rest.trim() };
  }

  return { keyword, reason: rest.slice(mark.index + mark[0].length).trim(), rules: rest.slice(0, mark.index).trim() };
}
