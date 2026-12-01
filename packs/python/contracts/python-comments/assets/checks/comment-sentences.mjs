/** Find each comment that does not start with a capital letter. */
import { runCheck } from './lib/index.mjs';

const DIRECTIVE = /^(?:-\*-|ast-grep-ignore\b|jscpd:ignore-(?:start|end)\b|[a-z0-9]+(?:-[a-z0-9]+)*-allow\b|[a-z][a-z0-9+.-]*:\/\/|bandit\b|black\b|coding[:=]|cython\b|distutils\b|endregion\b|flake8\b|fmt:|isort\b|language_level\b|mypy:|noqa\b|nosec\b|pragma\b|pylint\b|pyre\b|pyright:|pytype:|region\b|ruff:|skipcq\b|type:|ty:|vim:|yapf\b)/iu;
const CAPITAL = /^\p{Lu}/u;

/**
 * Tell whether a comment is exempt: a tool directive such as `jscpd:ignore-start` or `ast-grep-ignore`, a link, a
 * leading backtick, a shebang, or the start of a comment that has no text.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {boolean}
 */
function isExempt({ token }) {
  const text = token.value.replace(/^#+\s*/u, '');

  return token.value.startsWith('#!') || text === '' || text.startsWith('`') || DIRECTIVE.test(text);
}

/**
 * The comments of one source that open a block of comment lines without a capital letter. A
 * comment on the line after an own-line comment continues that comment's sentence.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];
  const owners = new Set(source.code.flatMap((token) => Array.from({ length: token.endLine - token.line + 1 }, (_, step) => token.line + step)));
  let previous;

  for (const token of source.tokens.filter((found) => found.kind === 'comment')) {
    const isOwnLine = !owners.has(token.line);
    const text = token.value.replace(/^#+\s*/u, '');
    const continues = previous !== undefined && isOwnLine && previous.isOwnLine && previous.line === token.line - 1 && previous.text !== '';

    if (!continues && !isExempt({ token }) && !CAPITAL.test(text)) {
      violations.push({ label: 'start this comment with a capital letter, as a sentence', offset: token.start });
    }

    previous = { isOwnLine, line: token.line, text };
  }

  return violations;
}

await runCheck({ inspect });
