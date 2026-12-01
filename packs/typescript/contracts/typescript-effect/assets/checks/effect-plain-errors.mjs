/** Find each `catch` clause, promise `then`, `catch` or `finally`, and `new Error` in a file that imports `effect`. */
import { readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

const PROMISE_METHODS = new Set(['catch', 'finally', 'then']);

/**
 * The failures of one source that move outside Effect's error channel.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code } = source;
  const bound = new Set([...names.values()].flatMap((locals) => [...locals]));

  return code.flatMap((token, index) => {
    const previous = code[index - 1]?.value ?? '';
    const next = code[index + 1]?.value ?? '';

    if (token.value === 'catch' && previous !== '.' && ['(', '{'].includes(next)) {
      return [{ label: 'a `catch` clause hides a failure from the type; wrap the throwing call in `Effect.try`', offset: token.start }];
    }

    if (PROMISE_METHODS.has(token.value) && previous === '.' && next === '(' && !bound.has(code[index - 2]?.value ?? '')) {
      return [{ label: `a promise \`.${token.value}\` moves a failure outside Effect; compose Effects instead`, offset: token.start }];
    }

    if (token.value === 'new' && next === 'Error') {
      return [{ label: '`new Error` is not a typed failure; use a tagged error class', offset: token.start }];
    }

    return [];
  });
}

await runCheck({ inspect });
