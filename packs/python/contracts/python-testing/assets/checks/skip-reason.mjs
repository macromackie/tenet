/** Find each skip or expected failure of a test that gives no reason, including `@unittest.expectedFailure`, which cannot. */
import { readStringBody, runCheck, splitArguments } from './lib/index.mjs';
import { readChains } from './read-chains.mjs';

const MARKS_WITH_POSITIONAL_REASON = new Set(['mark.skip', 'pytest.mark.skip', 'pytest.skip', 'pytest.xfail', 'self.skipTest']);
const MARKS_WITH_KEYWORD_REASON = new Set(['mark.skipif', 'mark.xfail', 'pytest.mark.skipif', 'pytest.mark.xfail']);
const WITHOUT_REASON = new Set(['expectedFailure', 'unittest.expectedFailure']);
const REASON_KEYWORDS = new Set(['msg', 'reason']);

/**
 * Tell whether the tokens of one argument value are an empty string.
 * @param {{ tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isEmpty({ tokens }) {
  const [only] = tokens;

  return tokens.length === 1 && only?.kind === 'string' && readStringBody({ token: only }).trim() === '';
}

/**
 * Tell whether a call names a non-empty reason, by keyword or, where allowed, by position.
 * @param {{ isPositionalAllowed: boolean, open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function hasReason({ isPositionalAllowed, open, source }) {
  const { code, partners } = source;

  return splitArguments({ code, open, partners }).some((part) => {
    const keyword = code[part.from + 1]?.value === '=' ? (code[part.from]?.value ?? '') : '';
    const value = code.slice(keyword === '' ? part.from : part.from + 2, part.to);
    const named = REASON_KEYWORDS.has(keyword) || (isPositionalAllowed && keyword === '' && !value[0]?.value.startsWith('*'));

    return named && !isEmpty({ tokens: value });
  });
}

/**
 * The skips without a reason in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const { chain, first, open } of readChains({ source })) {
    const isPositionalAllowed = MARKS_WITH_POSITIONAL_REASON.has(chain);
    const isSkip = isPositionalAllowed || MARKS_WITH_KEYWORD_REASON.has(chain);
    const isBare = isSkip && (open === -1 || !hasReason({ isPositionalAllowed, open, source }));
    const isUnexplained = WITHOUT_REASON.has(chain) && source.code[first - 1]?.value === '@';

    if (isBare || isUnexplained) {
      violations.push({ label: `\`${chain}\` names no reason; give it a \`reason=\` that says why the test does not run or pass`, offset: source.code[first]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
