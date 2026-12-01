/** Find each docstring that is empty or has an `Args:`, `Returns:`, `Raises:` or `Yields:` section. */
import { runCheck } from './lib/index.mjs';
import { readDocstrings } from './read-docstrings.mjs';

const SECTION = /^(?:Args|Arguments|Parameters|Raises|Returns|Yields):(?=\s|$)/mu;

/**
 * The docstrings of one source that are not prose.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDocstrings({ source }).flatMap(({ offset, text }) => {
    if (text.trim() === '') {
      return [{ label: 'write the docstring in sentences or remove it; it is empty', offset }];
    }

    const section = SECTION.exec(text.replace(/^[ \t]+/gmu, ''))?.[0].trim();

    return section === undefined ? [] : [{ label: `write the docstring as prose; drop the \`${section}\` section`, offset }];
  });
}

await runCheck({ inspect });
