/** Find each comment or module docstring line that is a copyright or license notice. */
import { runCheck } from './lib/index.mjs';
import { readDocstrings } from './read-docstrings.mjs';

const NOTICE = /^(?:copyright\s*(?:\(c\)|©|\d|by\b)|©|\(c\)\s*\d|spdx-license-identifier\s*:|licensed under\b|all rights reserved)/iu;

/**
 * The notices of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const comments = source.tokens.filter((token) => token.kind === 'comment').map((token) => ({ offset: token.start, text: token.value.replace(/^#+\s*/u, '') }));
  const modules = readDocstrings({ source }).filter((docstring) => docstring.kind === 'module').flatMap(({ offset, text }) => text.split('\n').map((line) => ({ offset, text: line.trim() })));

  return [...comments, ...modules]
    .filter(({ text }) => NOTICE.test(text))
    .map(({ offset }) => ({ label: 'remove this copyright or license notice; the repository license file covers it', offset }));
}

await runCheck({ inspect });
