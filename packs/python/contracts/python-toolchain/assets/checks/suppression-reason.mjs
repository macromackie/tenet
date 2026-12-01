/** Find each `# noqa` and `# type: ignore` comment that names no rule code or gives no reason. */
import { runCheck } from './lib/index.mjs';
import { readSegments, startsWithWord } from './read-comment.mjs';

const RULE_CODE = /^[A-Z]+\d+$/u;

/**
 * Tell whether the text after a directive's codes gives a reason: some letter or digit once
 * leading dashes and colons are dropped.
 * @param {{ parts: readonly string[] }} input
 * @returns {boolean}
 */
function hasReason({ parts }) {
  return /[\p{L}\p{N}]/u.test(parts.join(' ').replace(/^[\s\-—:]+/u, ''));
}

/**
 * The problem with the directive at `index` among the parts of a comment, or undefined.
 * @param {{ index: number, segments: readonly string[] }} input
 * @returns {string | undefined}
 */
function judge({ index, segments }) {
  const segment = segments[index] ?? '';
  const later = segments.slice(index + 1);

  if (startsWithWord({ segment, word: 'noqa' })) {
    const rest = segment.slice('noqa'.length).trim();
    const words = rest.startsWith(':') ? rest.slice(1).split(/[\s,]+/u).filter((word) => word !== '') : [];
    const codes = words.findIndex((word) => !RULE_CODE.test(word));
    const named = codes === -1 ? words.length : codes;

    if (named === 0) {
      return '`# noqa` names no rule code; write `# noqa: CODE -- reason`';
    }

    return hasReason({ parts: [...words.slice(named), ...later] }) ? undefined : '`# noqa` gives no reason; write `# noqa: CODE -- reason`';
  }

  const typed = startsWithWord({ segment, word: 'type:' }) ? segment.slice('type:'.length).trim() : '';

  if (startsWithWord({ segment: typed, word: 'ignore' })) {
    const rest = typed.slice('ignore'.length).trim();
    const close = rest.indexOf(']');

    if (!rest.startsWith('[') || close < 2) {
      return '`# type: ignore` names no error code; write `# type: ignore[code] -- reason`';
    }

    return hasReason({ parts: [rest.slice(close + 1), ...later] }) ? undefined : '`# type: ignore` gives no reason; write `# type: ignore[code] -- reason`';
  }

  return undefined;
}

/**
 * The incomplete suppressions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens.filter((found) => found.kind === 'comment')) {
    const segments = readSegments({ token });

    for (const index of segments.keys()) {
      const label = judge({ index, segments });

      if (label !== undefined) {
        violations.push({ label, offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
