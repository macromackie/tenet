/** Find each `instrument` attribute that is written without `skip_all`. */
import { findAttributes, runCheck } from './lib/index.mjs';

/**
 * The `instrument` attributes of one source that lack `skip_all`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return findAttributes({ source })
    .filter((attribute) => {
      const inside = code.slice(attribute.open + 1, attribute.close);
      const direct = attribute.name === 'instrument' || attribute.name.endsWith('::instrument');
      const wrapped = attribute.name === 'cfg_attr' && inside.some((token, index) => token.value === 'instrument' && inside[index - 1]?.value !== '.' && inside[index + 1]?.value !== '!');

      return (direct || wrapped) && !inside.some((token) => token.kind === 'identifier' && token.value === 'skip_all');
    })
    .map((attribute) => ({ label: '`#[instrument]` without `skip_all` records every argument; write `skip_all` and name each field', offset: attribute.start }));
}

await runCheck({ inspect });
