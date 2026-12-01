/** Find each use of `parseFloat` and of the global `parseInt`. */
import { runCheck } from './lib/index.mjs';

const DECLARES = new Set(['class', 'const', 'function', 'let', 'var', 'import']);

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    const previous = code[index - 1]?.value ?? '';
    const next = code[index + 1]?.value ?? '';
    const qualified = previous === '.' && code[index - 2]?.value !== 'Number';
    const skipped = token.kind !== 'identifier' || qualified || next === ':' || next === '=' || DECLARES.has(previous);

    if (skipped) {
      return [];
    }

    if (token.value === 'parseFloat') {
      return [{ label: '`parseFloat` accepts trailing text; call `Number(digits)`', offset: token.start }];
    }

    return token.value === 'parseInt' && previous !== '.'
      ? [{ label: '`parseInt` accepts trailing text; call `Number(digits)`', offset: token.start }]
      : [];
  });
}

await runCheck({ inspect });
