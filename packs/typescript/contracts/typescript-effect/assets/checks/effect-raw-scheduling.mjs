/** Find each `setTimeout`, `setInterval`, `new Promise` and `Promise.all`, `allSettled`, `any` or `race` in a file that imports `effect`. */
import { readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

const TIMERS = new Set(['setInterval', 'setTimeout']);
const COMBINATORS = new Set(['all', 'allSettled', 'any', 'race']);
const GLOBALS = new Set(['globalThis', 'self', 'window']);

/**
 * The raw timers and promises of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (readEffectNames({ source }) === undefined) {
    return [];
  }

  const { code } = source;

  return code.flatMap((token, index) => {
    const previous = code[index - 1]?.value ?? '';
    const next = code[index + 1]?.value ?? '';
    const own = previous !== '.' || GLOBALS.has(code[index - 2]?.value ?? '');

    if (TIMERS.has(token.value) && token.kind === 'identifier' && own && next === '(') {
      return [{ label: `\`${token.value}\` runs outside Effect's scheduler; use \`Effect.sleep\` or \`Schedule\``, offset: token.start }];
    }

    if (token.value === 'Promise' && previous === 'new') {
      return [{ label: '`new Promise` runs outside Effect; use `Effect.async` or `Effect.tryPromise`', offset: code[index - 1]?.start ?? token.start }];
    }

    if (token.value === 'Promise' && next === '.' && COMBINATORS.has(code[index + 2]?.value ?? '') && previous !== '.') {
      return [{ label: `\`Promise.${code[index + 2]?.value}\` runs outside Effect; use \`Effect.all\` with a \`concurrency\` option`, offset: token.start }];
    }

    return [];
  });
}

await runCheck({ inspect });
